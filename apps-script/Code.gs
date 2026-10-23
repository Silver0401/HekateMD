/**
 * HEKATE · relay de Google Apps Script hacia el backend de Cronos.
 *
 * Solo reenvía tres acciones fijas a rutas fijas de Cronos. No guarda nada:
 * sin Logger/console de datos, sin CacheService, Sheets ni Drive. El token de
 * dispositivo de Cronos (solo lectura, revocable) es la única credencial.
 *
 * Configuración: Propiedades del script → CRONOS_BACKEND_URL (https, sin "/" final).
 */

var HEKATE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
var HEKATE_CODE_PATTERN = /^[A-Z0-9]{8}$/;
var HEKATE_TOKEN_MAX = 512;

function doPost(e) {
  try {
    var request = hekateParse_(e);
    var target = hekateRoute_(request);
    var backend = hekateBackendUrl_();
    var options = {
      method: target.method,
      muteHttpExceptions: true,
      followRedirects: false,
      headers: {}
    };
    if (target.token) options.headers['x-hekate-token'] = target.token;
    if (target.body) {
      options.contentType = 'application/json';
      options.payload = JSON.stringify(target.body);
    }
    var response = UrlFetchApp.fetch(backend + target.path, options);
    return hekateEnvelope_(response.getResponseCode(), response.getContentText());
  } catch (error) {
    var status = error && error.hekateStatus ? error.hekateStatus : 502;
    var message = error && error.hekateStatus ? error.message : 'El relay no pudo contactar a Cronos.';
    return hekateJson_({ ok: false, status: status, message: message });
  }
}

function doGet() {
  return hekateJson_({ ok: true, status: 200, data: { service: 'hekate-relay', version: 1 } });
}

function hekateParse_(e) {
  var raw = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  if (!raw || raw.length > 4096) throw hekateError_(400, 'Solicitud inválida.');
  var parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (ignored) {
    throw hekateError_(400, 'Solicitud inválida.');
  }
  if (!parsed || typeof parsed !== 'object') throw hekateError_(400, 'Solicitud inválida.');
  return parsed;
}

function hekateRoute_(request) {
  if (request.action === 'redeem') {
    var code = String(request.code || '').trim().toUpperCase();
    var name = String(request.name || '').trim();
    if (!HEKATE_CODE_PATTERN.test(code) || !name || name.length > 80) throw hekateError_(400, 'Código o nombre inválido.');
    return { method: 'post', path: '/hekate-devices', body: { action: 'redeem', code: code, name: name } };
  }

  var token = typeof request.token === 'string' ? request.token : '';
  if (!token || token.length > HEKATE_TOKEN_MAX) throw hekateError_(401, 'Vincula Hekate con Cronos para continuar.');

  if (request.action === 'list') return { method: 'get', path: '/hekate-data', token: token };
  if (request.action === 'detail') {
    var id = String(request.id || '');
    if (!HEKATE_ID_PATTERN.test(id)) throw hekateError_(400, 'Paciente inválido.');
    return { method: 'get', path: '/hekate-data/' + encodeURIComponent(id), token: token };
  }
  throw hekateError_(400, 'Acción no permitida.');
}

function hekateBackendUrl_() {
  var url = PropertiesService.getScriptProperties().getProperty('CRONOS_BACKEND_URL') || '';
  url = url.replace(/\/+$/, '');
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(url)) throw hekateError_(500, 'Falta configurar CRONOS_BACKEND_URL en el relay.');
  return url;
}

function hekateEnvelope_(status, text) {
  var body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (ignored) {
    body = null;
  }
  if (status >= 200 && status < 300) return hekateJson_({ ok: true, status: status, data: body });
  var message = body && typeof body.message === 'string' ? body.message : 'Cronos no respondió correctamente.';
  return hekateJson_({ ok: false, status: status, message: message });
}

function hekateError_(status, message) {
  var error = new Error(message);
  error.hekateStatus = status;
  return error;
}

function hekateJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
