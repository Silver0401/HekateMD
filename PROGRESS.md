# Progreso de HEKATE

## 2026-10-25 - Fase 5: Grabar y reproducir

### Completado

- Rama local `feat/fase5-grabar-reproducir` creada desde `fix/hekate-link-diagnostics`; no se hizo push, merge, publicación ni deploy.
- Grabador ordenado de campos y acciones para pantallas, pestañas, links, botones, modales, combos e iframes same-origin. Conserva valores solo en memoria durante la asignación de ranuras y bloquea/excluye el submit final.
- Receta JSON v1 por `origin`, ruta y escenario, con condiciones y transforms declarativos. Almacenamiento local validado, escenario predeterminado y exportación/importación JSON desde Opciones.
- Reproductor asíncrono con actionability, `MutationObserver`, timeout configurable, espera de opciones dependientes, eventos de frameworks, pausa Reintentar/Saltar/Abortar, undo y revisión verde/ámbar/roja.
- Popup y detalle de Cronos permiten elegir escenario y reproducir. `Alt+Shift+H` / `Control+Shift+H` ejecuta la receta predeterminada con el payload clínico retenido solo en memoria mientras la vista clínica está abierta.
- Portal mock ampliado con pantalla 2, modal retrasado, combo dependiente e iframe dinámico. El E2E graba, descarta valores temporales, reproduce con paciente ficticio y comprueba cero submits.

### Verificación

- `npm run typecheck`: correcto.
- `npm test`: 15/15.
- `npm run test:e2e`: 6/6.
- `npm run build`: correcto.

### Pendiente del dueño

- Probar grabación/reproducción con datos ficticios en el portal real, confirmar selectores y tiempos de carga, y reportar cualquier iframe cross-origin antes de considerar permisos.

## 2026-10-22 - Transporte por Google Apps Script

### Completado

- Commit local de Fase 4 (`7c96da7`), que estaba sin versionar.
- `apps-script/Code.gs`, `appsscript.json` y `SETUP.md`: relay de lista cerrada hacia `/hekate-devices` y `/hekate-data`, sin almacenamiento ni logs de datos.
- `src/cronos/client.ts`: transporte relay (sobre `{ok,status,data}`, 302 seguido, `credentials: omit`) junto al modo directo; error tipado `CronosRequestError` conserva el borrado de sesión en 401.
- Opciones: selector "Apps Script de Google (recomendado) / Directo al backend" y URL validada (`script.google.com/macros/s/…/exec`; `localhost:3030` solo para pruebas).
- Manifest: hosts `script.google.com` y `script.googleusercontent.com`. Sin `<all_urls>` ni dependencias nuevas.
- `test-portal/server.mjs`: relay ficticio en `:3030` que imita el 302 de Apps Script.
- Pruebas: 3 unitarias nuevas (incluye `Code.gs` en `vm` con stubs) y 1 E2E nueva.

### Pendiente del dueño

- Desplegar backend con servicio `hekate` y el Apps Script según `apps-script/SETUP.md`.

## 2026-10-21 - Fase 4: extensión de Cronos con lectura directa

### Completado

- Se añadió una sesión de dispositivo Cronos separada de los tokens manuales del router. Solo persiste token, expiración, ID de dispositivo y entorno; pacientes, notas y recetas permanecen en memoria/DOM y se limpian al cerrar la página clínica.
- Opciones canjea el código temporal contra Railway o `localhost:3030`. El manifest limita los hosts nuevos a esos dos backends.
- La página `clinic/` lista pacientes recientes, abre detalle, muestra la última evolución y recetas, e imprime una receta mediante HTML/CSS local y `window.print`, sin CDN ni dependencia PDF.
- **Rellenar formulario** reutiliza `router:dispatch` y los conectores aprendidos; manda el payload en memoria al content script y nunca pulsa Guardar.
- El popup abre la página clínica. `PRIVACY.md` refleja la consulta al backend oficial y la ausencia de persistencia de PHI.
- `npm run portal` levanta también un backend ficticio en `:3030`. La cuarta E2E cubre vínculo, lista, detalle, impresión, fill, cero submits y ausencia de PHI en `chrome.storage.local/session`.

### Verificación

- `npm run typecheck`: correcto.
- `npm test`: 6/6.
- `npm run test:e2e`: 4/4.
- `npm run build`: correcto.
- `npm run package` y `unzip -t release/hekate-0.1.0.zip`: correctos.

### Pendiente de producción

- Desplegar primero el backend Cronos y configurar TTL si se apartan de 10 minutos/30 días.
- Reinstalar el `dist/` nuevo en la PC del consultorio y comprobar conectividad a Railway.
- Aprender el portal real con datos ficticios y declarar por separado cualquier iframe cross-origin conocido.

## 2026-10-15 - Fase 3: diagnóstico sin PHI

### Completado

- Se verificó el estado previo: árbol Git limpio, historial local consistente con Fase 2, `npm run typecheck`, 5 pruebas unitarias, build y 2 E2E correctos.
- Se agregó al popup **Descargar diagnóstico del formulario**, que genera un JSON local con solo `tag`, `type`, `id`, `name` y el índice de iframe same-origin. No lee ni conserva valores, texto clínico, tokens o payloads.
- Los iframes cross-origin se excluyen de forma explícita y no se amplió `host_permissions` ni se agregó `<all_urls>`.
- Se agregaron una unitaria y una E2E que comprueban la estructura capturada y la ausencia de valores de prueba.

### Pendiente de producto

- Ejecutar el diagnóstico y aprender el primer portal real desde una PC del consultorio, sin usar datos de pacientes.
- Conocer el origen de cualquier iframe cross-origin antes de considerar un permiso de host mínimo.
- Definir con CronosMD un emisor común antes de sustituir el token manual por OAuth u otro esquema institucional.

## 2026-10-15 - Fase 2: preparación para consultorio

### Completado

- Se generó una clave RSA fuera del repositorio en `~/.hekate-keys/hekate.pem` y se fijó la ID `fimdpeonhpgaffmffbchdlljmgbccnoc` mediante la clave pública del manifest.
- Se actualizó la configuración documentada de Cronos para usar la ID estable.
- Se agregó `test-portal/`, servido con Node nativo en localhost, con formulario clínico ficticio, eventos controlados, iframe same-origin, tipos de campo comunes y rutas SPA.
- Los conectores aprendidos conservan selectores alternativos y pueden aprender y rellenar campos dentro de iframes same-origin.
- El llenado usa setters nativos para valores y checked, corrige booleanos string, valida fecha/select/radio y nunca envía formularios.
- Cada operación produce estados por campo: `filled`, `not-found` o `invalid-value`, visibles en el popup sin exponer valores.
- Se agregó **Deshacer** con snapshots temporales en memoria del content script; ningún valor previo se persiste.
- Se agregó Playwright como dependencia exclusiva de desarrollo y dos E2E con Chromium persistent context para aprendizaje, emisor externo, fallback, iframe, SPA, reporte, undo y ausencia de submit.
- Se agregó `npm run package`, que genera `release/hekate-0.1.0.zip`, y `PRIVACY.md` listo para la ficha unlisted.
- Se mantuvieron `activeTab` y `scripting`; no se agregó `<all_urls>` ni una dependencia de producción.
- Se crearon commits locales pequeños por identidad, portal mock, iframe, robustez, E2E y empaquetado. No hubo push ni publicación.

### Verificación

- `npm run typecheck`: correcto.
- `npm test`: 5/5.
- `npm run test:e2e`: 2/2.
- `npm run build`: correcto.
- `npm run package` y `unzip -t release/hekate-0.1.0.zip`: correctos.

### Pendiente de producto

- Inspeccionar el DOM del primer portal real y aprender su conector en una PC del consultorio.
- Confirmar si usa iframes cross-origin y declarar únicamente los hosts estrictamente necesarios.
- Completar la ficha unlisted de Chrome Web Store cuando se decida publicar; esta fase no publicó nada.

## 2026-10-14 - Fase 1: orígenes reales de Cronos

### Completado

- Se inicializó Git y se registró el scaffold sin modificaciones en el commit base.
- Se autorizaron los orígenes de producción, Vercel y desarrollo local de Cronos tanto en el registro como en `externally_connectable`.
- Temis y Hermes permanecen registrados y sus orígenes se documentaron como placeholders.
- Se agregó el modo aprender desde el popup usando exclusivamente `activeTab` y `scripting`.
- El overlay permite asignar claves de payload a inputs, selects, radios, checkboxes, textareas y fechas.
- Los conectores se guardan por host+ruta con selectores alternativos y pueden listarse, renombrarse, exportarse, importarse y borrarse desde Opciones.
- El llenado aprendido dispara `input`, `change` y `blur`, y nunca envía el formulario.
- El router ahora ofrece `ping`, `list-connectors` y `fill` a clientes externos.
- Se agregaron pruebas unitarias del generador de selectores y del matching host+ruta.
- Se creó el cliente de Cronos en `src/scripts/hekate/` con detección de instalación, listado y llenado.
- Se agregó **Enviar a sistema externo** al expediente autenticado, con selector de conector, estados de error y confirmación de campos rellenados.
- Cronos arma el payload desde el paciente y diagnósticos ya cargados; no consulta backend ni registra PHI.
- La integración de Cronos quedó en el commit `585ccdb`; `npx tsc --noEmit` terminó sin errores nuevos.

### En progreso

- Prueba manual de extremo a extremo en Chrome con un formulario real del consultorio.

## 2026-10-14 - Inicio del proyecto

### Completado

- Se verificó que el repositorio estaba vacío.
- Se leyeron las guías Senior FullStack, Senior Frontend, Impeccable y Ponytail.
- Se confirmó el registro de producto, personalidad y objetivo WCAG 2.2 AA.
- Se definió el alcance del scaffold y el flujo de seguridad.
- Se creó el proyecto TypeScript con build de esbuild y manifest MV3.
- Se implementó el protocolo v1, validación de origen y registro extensible para Cronos, Temis y Hermes.
- Se implementó almacenamiento, expiración y verificación de tokens manuales por app.
- Se implementó el router del service worker, búsqueda de pestaña e inyección del content script empaquetado.
- Se creó la interfaz `Connector` y el conector `demo-patient-form` con validación, mapeo y eventos DOM.
- Se crearon popup, opciones y formulario demo responsive con objetivo WCAG 2.2 AA.
- Se documentaron arquitectura, permisos, protocolo, instalación y extensión del proyecto en `README.md`.
- `npm run typecheck`, `npm test` y `npm run build` terminaron correctamente.
- `npm audit --omit=dev` reportó 0 vulnerabilidades de producción.

### En progreso

- Ninguno. El alcance inicial está completo.

### Pendiente de producto

- Sustituir orígenes y hosts `.example` por los dominios reales.
- Definir el mecanismo institucional de distribución y una ID estable de extensión.
- Implementar OAuth cuando exista un proveedor común; hasta entonces se mantiene token manual.
- Inspeccionar y construir conectores reales para cada portal destino.
- Añadir pruebas de integración en Chrome cuando se incorpore el primer portal real.
