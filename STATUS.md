# Estado de HEKATE

**Actualizado:** 2026-10-25

## Estado actual

Fase 5 implementada en `feat/fase5-grabar-reproducir`: HEKATE graba una vez un recorrido multi-pantalla sin persistir valores del paciente, guarda una receta versionada por portal/escenario y la reproduce de forma determinista con esperas, pausa segura, undo y revisión. La vinculación Cronos/Apps Script no se modificó. No se publicó, desplegó ni hizo push.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 15 pruebas unitarias aprobadas.
- `npm run test:e2e`: 6 pruebas E2E aprobadas, incluida grabación/reproducción con pantalla 2, modal tardío, combo dependiente, iframe y cero submits.
- `npm run build`: correcto; manifest y puntos de entrada presentes en `dist/`.
- `npm run package`: correcto; `release/hekate-0.2.0.zip` pasa `unzip -t`.

## Siguiente acción

1. Cargar el build en la PC del consultorio y grabar con un paciente ficticio cada escenario del portal real.
2. Confirmar que pantallas, modales, catálogos y tiempos funcionan; ajustar el timeout JSON si algún paso real supera 10 s.
3. Identificar el origen exacto de cualquier iframe cross-origin antes de solicitar un permiso mínimo.

## Cómo probar

1. Ejecutar `npm run build` y cargar `/Users/ismaelmc/Documents/hekate/dist` como extensión desempaquetada.
2. En Mi cuenta de Cronos, generar un código Hekate.
3. En Opciones de Hekate, elegir la conexión (Apps Script + URL `/exec`, o directo), pegar el código, nombrar la PC y vincular. Para ensayo local del relay usar `http://localhost:3030/macros/s/MOCK/exec` con `npm run portal`.
4. Abrir **Pacientes de Cronos**, seleccionar paciente, revisar evolución y abrir/imprimir una receta.
5. Para ensayo ficticio, ejecutar `npm run portal`; sirve portal en `:3000` y backend mock en `:3030`. El código es `HEKATE01` seleccionando Localhost.
6. Activar **Aprender formulario** sobre `http://localhost:3000/portal/patient`, mapear campos y guardar.
7. Desde el detalle del paciente elegir el conector y pulsar **Rellenar formulario**. Confirmar que no se envía el formulario.
8. En el portal mock `/portal/workflow`, pulsar **Grabar recorrido**, completar el flujo ficticio, asignar ranuras y guardar el escenario.
9. Desde el detalle del paciente elegir la receta y pulsar **Reproducir**, o usar el atajo de la receta predeterminada. Revisar el overlay y guardar manualmente.

## Bloqueadores

No está disponible el DOM del portal real. Los iframes cross-origin pueden requerir un permiso de host explícito que solo debe añadirse tras conocer su origen. La grabación v1 cubre cambios de pantalla en el mismo documento/SPA; una recarga completa debe dividirse en otra receta para no persistir PHI entre documentos. Por diseño, si se revoca `activeTab`, el usuario debe abrir de nuevo el popup sobre la pestaña destino. El backend de producción aún no contiene estas rutas hasta desplegarlo.

- **2026-10-21:** la PC del consultorio bloquea enlaces externos (cronosmd.com incluido). El flujo Cronos → Hekate por `externally_connectable` no aplica ahí porque necesita Cronos abierto en ese Chrome. Opciones planteadas al usuario: (A) que TI permita cronosmd.com + backend; (B) "paquete de consulta" cifrado exportado por Cronos (receta PDF + datos + nota básica de evolución), llevado por Gmail e importado en Hekate para imprimir y rellenar. Descartado: que Hekate consulte Cronos saltándose el bloqueo. Pendiente del usuario: tipo de pantalla de bloqueo, si Hekate se pudo instalar en esa PC, y elegir A/B. Mientras tanto: receta en PDF por Gmail.
- **2026-10-21 (2):** el usuario quiere acceder a sus datos directo desde Hekate (pacientes recientes, recetas para imprimir, nota básica de evolución para rellenar). Propuesto: vinculación por código desde Cronos, token de solo lectura con caducidad, Hekate consulta el backend `cronos-backend-production.up.railway.app` sin guardar PHI al cerrar. Condición: que ese dominio cargue en la PC del consultorio; si está bloqueado, pedir a TI que lo permita. Pendiente: resultado de esa prueba.
