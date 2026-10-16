# Progreso de HEKATE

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
