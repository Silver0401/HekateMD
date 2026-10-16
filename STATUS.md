# Estado de HEKATE

**Actualizado:** 2026-10-15

## Estado actual

Fase 3 en curso. Además de Fase 2, HEKATE puede descargar un diagnóstico local del formulario activo que contiene solo estructura de campos (`tag`, `type`, `id`, `name` e índice de iframe same-origin), nunca valores. No se publicó ni se hizo push.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 6 pruebas unitarias aprobadas.
- `npm run test:e2e`: 3 pruebas E2E aprobadas en Chromium persistent context.
- `npm run build`: correcto; manifest y puntos de entrada presentes en `dist/`.
- `npm run package`: correcto; `release/hekate-0.1.0.zip` pasa `unzip -t`.

## Siguiente acción

Instalar `dist/` en una PC del consultorio, descargar primero el diagnóstico sin PHI y usarlo para aprender el primer portal real. Ajustar selectores solo con base en ese DOM.

## Cómo probar

1. Ejecutar `npm run build` y cargar `/Users/ismaelmc/Documents/hekate/dist` como extensión desempaquetada.
2. Configurar en Cronos `NEXT_PUBLIC_HEKATE_EXTENSION_ID=fimdpeonhpgaffmffbchdlljmgbccnoc` y `NEXT_PUBLIC_HEKATE_TOKEN`.
3. Registrar el mismo token para Cronos en Opciones de HEKATE.
4. Para ensayo local, ejecutar `npm run portal` y abrir `http://localhost:3000/portal/patient`.
5. Activar **Aprender formulario**, mapear campos y guardar.
6. Rellenar desde Cronos o desde `http://localhost:3000/emitter`, revisar el reporte y probar **Deshacer**.
7. Confirmar los valores y guardar manualmente solo cuando se pruebe un portal real.

## Bloqueadores

No está disponible el DOM del portal real. Los iframes cross-origin pueden requerir un permiso de host explícito que solo debe añadirse tras conocer su origen. Por diseño, si se revoca `activeTab`, el usuario debe abrir de nuevo el popup sobre la pestaña destino.
