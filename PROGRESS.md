# Progreso de HEKATE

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
