# Estado de HEKATE

**Actualizado:** 2026-10-15

## Estado actual

Fase 2 implementada. HEKATE tiene ID estable, portal clínico mock, cobertura E2E en Chromium, selectores de respaldo, campos en iframe same-origin, reporte por campo, deshacer y paquete ZIP listo para distribución unlisted. No se publicó ni se hizo push.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 5 pruebas unitarias aprobadas.
- `npm run test:e2e`: 2 pruebas E2E aprobadas en Chromium persistent context.
- `npm run build`: correcto; manifest y puntos de entrada presentes en `dist/`.
- `npm run package`: correcto; `release/hekate-0.1.0.zip` pasa `unzip -t`.

## Siguiente acción

Instalar el ZIP o `dist/` en una PC del consultorio y aprender el primer portal real. Ajustar selectores, opciones y cualquier iframe cross-origin según su DOM.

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
