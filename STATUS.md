# Estado de HEKATE

**Actualizado:** 2026-10-14

## Estado actual

Fase 1 en ejecución. Hekate ya autoriza los tres orígenes de Cronos y permite aprender, administrar y ejecutar conectores genéricos por host+ruta sin `<all_urls>`. Falta integrar el cliente y botón de Cronos.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 5 pruebas aprobadas.
- `npm run build`: correcto; manifest y todos sus puntos de entrada existen en `dist/`.
- `npm audit --omit=dev`: 0 vulnerabilidades.

## Siguiente acción

Integrar el cliente de Hekate en la vista de expediente de Cronos y completar la prueba de extremo a extremo.

## Bloqueadores

Ninguno técnico. Por diseño, si se revoca la concesión temporal de `activeTab`, el usuario debe volver a abrir el popup de HEKATE sobre la pestaña destino antes de llenar.
