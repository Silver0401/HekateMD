# EchoMDTester

Portal clínico de prueba que imita **SOM_Plus** (ASP.NET WebForms en la intranet) para probar EchoMD en la Mac antes de subir una versión a Chrome Web Store. Usa Node + Express, sin base de datos: todo vive en memoria y se borra al reiniciar.

## Qué imita

- **Entrada**: el flujo de EchoMD parte de `BuscarPaciente.aspx`; el menú sigue disponible para navegación manual.
- **Buscador** (`BuscarPaciente.aspx`): Nombre, Apellido Paterno, Apellido Materno y Fecha de Nacimiento con **calendario sin teclado** (año → mes → día; arranca en la década actual). Lupa `#imgBuscar` y Nuevo `#MainContent_imgNuevo`.
- **Tarjetas de resultado** con nombre, fecha, edad y `ConsultaMedica`. Estados (se cambian en `/tester`):
  - `monedero`: sin avisos → ConsultaMedica abre la Consulta.
  - `permitir`: «Es necesario registrar un Monedero del Ahorro» + enlace «Permitir sin MDA». El enlace abre el modal con `#MainContent_txtPermiteMDATelefono`, `#MainContent_txtPermiteMDATelefonoConfirmar`, `#btnPermiteMDAEnviar` y `#MainContent_btnCerrarModalAlertaPermiteMDA`; el teléfono enviado aparece en `/api/estado` como `permitirTelefonos`.
  - `forzado`: solo el aviso; ConsultaMedica responde con error.
  - Paciente nuevo que se registra sin monedero queda en `permitir`; a las 3 consultas pasa a `forzado`.
- **Alta**: modal «Consulta Médica» → datos básicos (nombre, apellidos, fecha con calendario) → Aceptar (postback; si nombre + fecha ya existen, regresa exigiendo monedero) → aviso de privacidad (Imprimir abre pestaña; Aceptar se habilita al cerrarla) → «Sí» → Datos de identificación.
- **Datos de identificación**: nombre/fecha ya llenos; obligatorios Sexo, Correo, Teléfono, «Permitir sin Monedero» (modal SMS: teléfono ×2 → Enviar → «Mensaje enviado satisfactoriamente» → Salir) e Interrogatorio Directo/Indirecto.
- **Antecedentes** (APP, AHF, APNP) y **Consulta** (Tipo de consulta, motivo, PEEA, signos, EF, IPAS, diagnóstico; aviso al cargar y confirmación al guardar). Cada Guardar es postback con recarga (`DELAY_MS`, 1.2 s).
- Etiquetas en la celda anterior de una tabla e IDs estilo WebForms. Sexo con valores H/M.

## Uso

```bash
cd ~/Documents/hekate/EchoMDTester
npm install        # solo la primera vez
npm start          # imprime la URL local y la de LAN
```

Abre la URL **recomendada** (`http://<tu-mac>.local:4000/...`), no `localhost`: así la página es un contexto no seguro, igual que `http://10.0.1.140`, y la dirección no cambia al cambiar de red. Los recorridos y el permiso «Activar en este portal» se guardan por dirección exacta: si usas la IP de LAN y cambias de red, hay que activar y grabar de nuevo.

- `/tester`: pacientes que «existen» en SOM y su estado. Agrega aquí tu paciente de prueba de Cronos (mismo nombre y fecha) para probar cada rama.
- `GET /api/estado`: pacientes, visitas y datos que recibió el portal.
- `POST /api/reiniciar`: vuelve a los pacientes semilla.
- `NO_PRINT=1`: el aviso de privacidad no abre el diálogo de impresión (pruebas automáticas).

## Prueba con EchoMD (Flujo SOM)

1. `npm run build:store` en `~/Documents/hekate`, carga `dist/` y apaga/prende la extensión.
2. Inicio → ícono EchoMD → **Activar en este portal**.
3. Graba tres recorridos con un paciente de prueba:
   - **Buscar**: desde Inicio, ORIENTACIÓN MEDICA → PACIENTE → nombre, apellidos, fecha (calendario) → lupa.
   - **Paciente nuevo**: en los resultados de un paciente que no existe, desde Nuevo hasta guardar la Consulta.
   - **Subsecuente**: en los resultados de un paciente con monedero, desde el clic en ConsultaMedica de su tarjeta hasta guardar la Consulta (EchoMD salta ese primer clic porque ya lo hace el flujo).
4. Opciones → **Flujo SOM**: asigna Buscar, Paciente nuevo, Permitir sin MDA y Subsecuente; un override antiguo sin Permitir sigue usando el recorrido incluido.
5. Pacientes de Cronos → «Flujo SOM completo» → Reproducir.
