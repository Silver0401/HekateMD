# Estado de EchoMD

**Actualizado:** 2026-12-29

## Estado actual

EchoMD 0.5.5 inicia el flujo SOM directamente en el buscador, agrega el recorrido «Permitir sin MDA», muestra solicitudes de estudio y permite abortar un registro desde el popup. El paso «Tipo de consulta» de «Subsecuente» conserva el valor fijo `"2"` cuando existe y respalda por texto `PRIMERA VISITA` cuando no aparece. El aborto elimina la sesión antes de avisar a la pestaña y detiene las acciones posteriores; no deshace lo que el portal ya guardó. Conserva sin cambios las rutas y encabezado `/hekate-*` / `x-hekate-token` del backend Cronos y el ID persistido `hekate-portales`. El código 0.5.5 está en la rama `feat/portal-multipagina` de GitHub; el paquete de tienda 0.5.5 aún no se genera ni se sube.

Subsecuente incluye siete pasos de antecedentes equivalentes a los de alta antes de «Tipo de consulta»; `skipTo` permite omitir el grupo si la consulta ya está disponible. Marcar «no proporcionó datos» podría reemplazar antecedentes anteriores; falta confirmar el comportamiento en el SOM real con un paciente ficticio.

Los teléfonos se normalizan antes de llenar el portal como `52` más 10 dígitos, por decisión del dueño.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 52 pruebas unitarias aprobadas.
- `node --check EchoMDTester/server.js`: correcto.
- `node --check test-portal/server.mjs`: correcto.
- Las E2E y el build de tienda se ejecutaron por última vez antes de este cambio, con 0.5.4 o anterior; no se repitieron para 0.5.5.
- `release/echomd-store-0.5.5.zip` está pendiente de generar con `npm run package:store`.
- Los E2E usan recorridos equivalentes a los incluidos; `builtin:som-permitir` coincide en pasos, IDs y formato de teléfono, pero solo tiene cobertura unitaria.
- No se ha probado en el SOM real.
- Versión actual: `0.5.5`.

## Siguiente acción

1. Generar `release/echomd-store-0.5.5.zip` con `npm run package:store`, cargar `dist/` en Chrome y probar con un paciente ficticio en el SOM, incluido uno con antecedentes ya capturados; después subir el paquete a Chrome Web Store.
2. Desplegar en Cronos el cambio de `studyRequests` (sin commit en el worktree `wt-nutricion`); sin él la sección muestra «Cronos aún no envía las solicitudes de estudio».
3. Confirmar en el SOM real que el modal de teléfono desde la tarjeta usa este recorrido y estos IDs.
4. Confirmar manualmente el aborto durante un postback: conserva lo guardado, pero no retoma después de recargar.
5. Confirmar que pantallas, modales, catálogos y tiempos funcionan; ajustar el timeout JSON si algún paso real supera 10 s.
6. Identificar el origen exacto de cualquier iframe cross-origin antes de solicitar un permiso mínimo.

## Cómo probar

1. Ejecutar `npm run build` y cargar `/Users/ismaelmc/Documents/hekate/dist` como extensión desempaquetada.
2. En Mi cuenta de Cronos, generar un código EchoMD.
3. En Opciones de EchoMD, elegir la conexión (Apps Script + URL `/exec`, o directo), pegar el código, nombrar la PC y vincular. Para ensayo local del relay usar `http://localhost:3030/macros/s/MOCK/exec` con `npm run portal`.
4. Abrir **Pacientes de Cronos**, seleccionar paciente, revisar evolución y abrir/imprimir una receta.
5. Para ensayo ficticio, ejecutar `npm run portal`; sirve portal en `:3000` y backend mock en `:3030`. El código es `ECHOMD01` seleccionando Localhost.
6. Activar **Aprender formulario** sobre `http://localhost:3000/portal/patient`, mapear campos y guardar.
7. Desde el detalle del paciente elegir el conector y pulsar **Rellenar formulario**. Confirmar que no se envía el formulario.
8. En el portal mock `/portal/workflow`, pulsar **Grabar recorrido**, completar el flujo ficticio, asignar ranuras y guardar el escenario.
9. Desde el detalle del paciente elegir la receta y pulsar **Reproducir**, o usar el atajo de la receta predeterminada. Revisar el overlay y guardar manualmente.

## Bloqueadores

No está disponible el DOM del portal real. Los iframes cross-origin pueden requerir un permiso de host explícito que solo debe añadirse tras conocer su origen. La grabación v1 cubre cambios de pantalla en el mismo documento/SPA; una recarga completa debe dividirse en otra receta para no persistir PHI entre documentos. Por diseño, si se revoca `activeTab`, el usuario debe abrir de nuevo el popup sobre la pestaña destino. El backend de producción aún no contiene estas rutas hasta desplegarlo.

- **2026-10-21:** la PC del consultorio bloquea enlaces externos (cronosmd.com incluido). El flujo Cronos → EchoMD por `externally_connectable` no aplica ahí porque necesita Cronos abierto en ese Chrome. Opciones planteadas al usuario: (A) que TI permita cronosmd.com + backend; (B) "paquete de consulta" cifrado exportado por Cronos (receta PDF + datos + nota básica de evolución), llevado por Gmail e importado en EchoMD para imprimir y rellenar. Descartado: que EchoMD consulte Cronos saltándose el bloqueo. Pendiente del usuario: tipo de pantalla de bloqueo, si EchoMD se pudo instalar en esa PC, y elegir A/B. Mientras tanto: receta en PDF por Gmail.
- **2026-10-21 (2):** el usuario quiere acceder a sus datos directo desde EchoMD (pacientes recientes, recetas para imprimir, nota básica de evolución para rellenar). Propuesto: vinculación por código desde Cronos, token de solo lectura con caducidad, EchoMD consulta el backend `cronos-backend-production.up.railway.app` sin guardar PHI al cerrar. Condición: que ese dominio cargue en la PC del consultorio; si está bloqueado, pedir a TI que lo permita. Pendiente: resultado de esa prueba.
