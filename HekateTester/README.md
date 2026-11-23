# HekateTester

Portal clínico de prueba que imita **SOM_Plus** (ASP.NET WebForms en la intranet) para probar HEKATE en la Mac antes de subir una versión a Chrome Web Store. Usa Node + Express, sin base de datos: todo vive en memoria y se borra al reiniciar.

## Qué imita

- La misma URL `HistoriaClinica.aspx?pac=N` para todas las secciones: cada **Guardar** hace postback con recarga completa y el servidor tarda 1.2 s (`DELAY_MS`).
- **Datos de identificación**: al guardar abre un modal que exige teléfono ("Continuar" deshabilitado hasta escribir algo).
- **Antecedentes Personales Patológicos / Heredofamiliares / No Patológicos**: "No se proporcionan datos" + 7 checks + observaciones.
- **Consulta**: aviso que tapa la pantalla al cargar ("Enterado"), motivo, PEEA, signos vitales, exploración física (14 checks), IPAS (10 checks), diagnóstico, CIE-10, plan, y confirmación "¿Desea guardar la consulta?" (Aceptar/Cancelar).
- Etiquetas en la celda anterior de una tabla e IDs `ctl00_MainContent_*`, como WebForms. Sexo con valores H/M.

## Uso

```bash
cd ~/Documents/hekate/HekateTester
npm install        # solo la primera vez
npm start          # imprime la URL local y la de LAN
```

Abre la URL **recomendada** (`http://<tu-mac>.local:4000/...`), no `localhost`: así la página es un contexto no seguro, igual que `http://10.0.1.140`, y la dirección no cambia al cambiar de red. Los recorridos y el permiso «Activar en este portal» se guardan por dirección exacta: si usas la IP de LAN y cambias de red, hay que activar y grabar de nuevo.

- `GET /api/estado`: datos que recibió el portal por paciente (para comparar con lo que llenó HEKATE).
- `POST /api/reiniciar?pac=1`: reinicia el paciente (también hay botón en Inicio).

## Prueba con HEKATE

1. `npm run build:store` en `~/Documents/hekate` y carga `dist/` sin empaquetar en Chrome.
2. Inicio → **Abrir historia clínica** → ícono HEKATE → **Activar en este portal**.
3. **Grabar recorrido** y llena las 5 secciones. Pulsa Guardar normalmente: queda como pausa.
4. Revisa las ranuras: sexo (Mujer = `M`, Hombre = `H`), fecha `DD/MM/AAAA`. Los checks quedan como valor fijo.
5. Reinicia el paciente, abre Pacientes de Cronos y **Reproducir**. En cada pausa pulsas Guardar tú.
