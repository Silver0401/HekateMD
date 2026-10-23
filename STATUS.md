# Estado de HEKATE

**Actualizado:** 2026-10-21

## Estado actual

Fase 4 local completa. HEKATE se vincula mediante un código temporal con el backend de Cronos, lista pacientes recientes, muestra recetas y la última evolución, imprime una receta y reutiliza conectores aprendidos para rellenar un portal. No se publicó, desplegó ni hizo push.

## Verificación

- `npm run typecheck`: correcto.
- `npm test`: 6 pruebas unitarias aprobadas.
- `npm run test:e2e`: 4 pruebas E2E aprobadas en Chromium persistent context, incluida la vinculación contra backend local ficticio en `:3030`.
- `npm run build`: correcto; manifest y puntos de entrada presentes en `dist/`.
- `npm run package`: correcto; `release/hekate-0.1.0.zip` pasa `unzip -t`.

## Siguiente acción

Desplegar el backend con las rutas Hekate, configurar los TTL en Railway si se cambian los defaults, reconstruir y reinstalar `dist/` en la PC del consultorio. Confirmar primero que esa PC alcanza `https://cronos-backend-production.up.railway.app`.

## Cómo probar

1. Ejecutar `npm run build` y cargar `/Users/ismaelmc/Documents/hekate/dist` como extensión desempaquetada.
2. En Mi cuenta de Cronos, generar un código Hekate.
3. En Opciones de Hekate, pegar el código, nombrar la PC y vincular.
4. Abrir **Pacientes de Cronos**, seleccionar paciente, revisar evolución y abrir/imprimir una receta.
5. Para ensayo ficticio, ejecutar `npm run portal`; sirve portal en `:3000` y backend mock en `:3030`. El código es `HEKATE01` seleccionando Localhost.
6. Activar **Aprender formulario** sobre `http://localhost:3000/portal/patient`, mapear campos y guardar.
7. Desde el detalle del paciente elegir el conector y pulsar **Rellenar formulario**. Confirmar que no se envía el formulario.

## Bloqueadores

No está disponible el DOM del portal real. Los iframes cross-origin pueden requerir un permiso de host explícito que solo debe añadirse tras conocer su origen. Por diseño, si se revoca `activeTab`, el usuario debe abrir de nuevo el popup sobre la pestaña destino. El backend de producción aún no contiene estas rutas hasta desplegarlo.

- **2026-10-21:** la PC del consultorio bloquea enlaces externos (cronosmd.com incluido). El flujo Cronos → Hekate por `externally_connectable` no aplica ahí porque necesita Cronos abierto en ese Chrome. Opciones planteadas al usuario: (A) que TI permita cronosmd.com + backend; (B) "paquete de consulta" cifrado exportado por Cronos (receta PDF + datos + nota básica de evolución), llevado por Gmail e importado en Hekate para imprimir y rellenar. Descartado: que Hekate consulte Cronos saltándose el bloqueo. Pendiente del usuario: tipo de pantalla de bloqueo, si Hekate se pudo instalar en esa PC, y elegir A/B. Mientras tanto: receta en PDF por Gmail.
- **2026-10-21 (2):** el usuario quiere acceder a sus datos directo desde Hekate (pacientes recientes, recetas para imprimir, nota básica de evolución para rellenar). Propuesto: vinculación por código desde Cronos, token de solo lectura con caducidad, Hekate consulta el backend `cronos-backend-production.up.railway.app` sin guardar PHI al cerrar. Condición: que ese dominio cargue en la PC del consultorio; si está bloqueado, pedir a TI que lo permita. Pendiente: resultado de esa prueba.
