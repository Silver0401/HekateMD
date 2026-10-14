# Estado de HEKATE

**Actualizado:** 2026-10-14

## Estado actual

Fase 1 implementada. Hekate autoriza los tres orígenes de Cronos, aprende y administra conectores por host+ruta sin `<all_urls>`, y Cronos ya muestra **Enviar a sistema externo** en el expediente autenticado.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 5 pruebas aprobadas.
- `npm run build`: correcto; manifest y todos sus puntos de entrada existen en `dist/`.
- `npm audit --omit=dev`: 0 vulnerabilidades.

## Siguiente acción

Probar el recorrido completo en Chrome contra el primer formulario real del consultorio y ajustar claves u opciones de select/radio según ese DOM.

## Cómo probar

1. Ejecutar `npm run build` y cargar `/Users/ismaelmc/Documents/hekate/dist` como extensión desempaquetada.
2. Copiar su ID y configurar en Cronos `NEXT_PUBLIC_HEKATE_EXTENSION_ID` y `NEXT_PUBLIC_HEKATE_TOKEN`.
3. Registrar el mismo token para Cronos en Opciones de HEKATE.
4. Abrir el formulario destino, activar **Aprender formulario**, mapear campos y guardar.
5. Mantener esa ruta abierta, abrir un expediente autenticado en Cronos, pulsar **Enviar a sistema externo**, elegir el conector y rellenar.
6. Revisar todos los valores en el sistema destino y guardar manualmente.

## Bloqueadores

No se ejecutó una prueba visual en Chrome con un portal real porque su DOM aún no está disponible. Por diseño, si se revoca la concesión temporal de `activeTab`, el usuario debe volver a abrir el popup de HEKATE sobre la pestaña destino antes de llenar.
