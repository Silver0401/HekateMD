# Relay de Google Apps Script para EchoMD

Flujo: **EchoMD (cualquier PC con Chrome) → Apps Script (`script.google.com`) → backend de Cronos (Railway)**.

La PC del consultorio solo necesita acceso a dominios de Google. El relay no guarda nada: reenvía tres acciones fijas (`redeem`, `list`, `detail`) a `/hekate-devices` y `/hekate-data` y devuelve la respuesta.

## Requisitos previos

1. El backend de Cronos con el servicio EchoMD (rutas `/hekate-devices` y `/hekate-data`) desplegado en Railway y accesible por HTTPS.
2. Una cuenta de Google. Recomendado: cuenta de Google Workspace de la empresa, no Gmail personal (la PHI transita por la cuenta que despliega el script, aunque no se almacena).

## 1. Crear el proyecto

1. Abre <https://script.google.com> → **Nuevo proyecto**. Nómbralo `EchoMD Relay`.
2. Borra el contenido de `Código.gs` y pega todo `apps-script/Code.gs`.
3. **Configuración del proyecto** (engrane) → activa **Mostrar el archivo de manifiesto "appsscript.json"**. Vuelve al editor, abre `appsscript.json` y reemplázalo con `apps-script/appsscript.json`.

## 2. Configurar el backend

**Configuración del proyecto → Propiedades del script → Agregar propiedad:**

| Propiedad | Valor |
|---|---|
| `CRONOS_BACKEND_URL` | `https://cronos-backend-production.up.railway.app` (o el de desarrollo) |

Solo `https://`, sin `/` final. Si falta o no es https, el relay responde 500 y no llama a nadie.

## 3. Autorizar y desplegar

1. En el editor elige la función `doGet` → **Ejecutar**. Google pedirá permiso para "conectarse a un servicio externo" (`script.external_request`): acéptalo. Es el único permiso.
2. **Implementar → Nueva implementación → Tipo: Aplicación web.**
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier usuario** (anónimo).
3. Copia la **URL de la aplicación web**; termina en `/exec`. No uses la URL `/dev`.

¿Por qué acceso anónimo? La extensión no envía cookies de Google. La seguridad la dan: el token de dispositivo de Cronos (solo lectura, con vencimiento, revocable desde Mi cuenta), la lista cerrada de acciones y que el relay solo habla con `CRONOS_BACKEND_URL`. Sin token válido, Cronos responde 401.

> Si tu cuenta Workspace no permite "Cualquier usuario", el administrador debe habilitar la publicación de apps web externas para esa unidad organizativa.

Prueba rápida: abre la URL `/exec` en el navegador; debe mostrar `{"ok":true,"status":200,"data":{"service":"echomd-relay","version":1}}`.

## 4. Vincular EchoMD

1. En Cronos → **Mi cuenta** → genera un código EchoMD (8 caracteres).
2. En EchoMD → **Opciones → Vincular pacientes de Cronos**:
   - Conexión: **Apps Script de Google (recomendado)**.
   - URL del Apps Script: la URL `/exec`.
   - Código y nombre de la PC → **Vincular**.
3. El indicador debe decir `Vigente hasta … · vía Apps Script`. Abre la vista clínica: pacientes recientes, última evolución y recetas.

## Actualizar el script

Tras editar `Code.gs`: **Implementar → Administrar implementaciones → editar (lápiz) → Versión: Nueva versión → Implementar.** Así la URL `/exec` no cambia. Una "Nueva implementación" genera otra URL y habría que cambiarla en EchoMD.

## Seguridad y PHI

- El relay no usa `Logger`, `console`, `CacheService`, Sheets, Drive ni propiedades para datos clínicos.
- En **Ejecuciones** Google registra solo metadatos (hora, duración, estado), no el contenido.
- Revocar acceso: borra el dispositivo en Cronos (Mi cuenta) o archiva la implementación del script.
- Cambiar de backend: edita `CRONOS_BACKEND_URL`; no hace falta redeployar.

## Problemas comunes

| Síntoma | Causa |
|---|---|
| "El Apps Script no respondió con el formato esperado" | URL `/dev`, implementación sin acceso anónimo, o Google pide iniciar sesión. |
| "Falta configurar CRONOS_BACKEND_URL" | Propiedad ausente o sin `https://`. |
| "El relay no pudo contactar a Cronos" | Backend caído o sin las rutas de EchoMD desplegadas. |
| 401 / "Vincula EchoMD…" | Token vencido o revocado: genera un código nuevo. |
