# EchoMD

Extensión standalone para Chrome, Manifest V3, que enruta peticiones de aplicaciones clínicas autorizadas hacia formularios abiertos en el navegador. Cronos, Temis y Hermes usan el mismo protocolo; ninguna lógica del router depende de una app específica.

EchoMD no es un backend ni evita las políticas de red del equipo. Ejecuta automatizaciones locales sobre páginas HTTPS que el usuario ya puede abrir y para las que la extensión tiene permiso explícito.

## Estado

Este repositorio contiene una extensión funcional con un conector demostrativo y conectores genéricos aprendidos por el usuario. Los dominios de Temis y Hermes, los tokens y los datos del demo son ficticios. No uses información real de pacientes en la demostración.

## Arquitectura

```text
Cronos / Temis / Hermes
  chrome.runtime.sendMessage(extensionId, request)
                 |
                 v
Service worker / router
  origen + contrato + token + expiración
                 |
                 v
Pestaña HTTPS autorizada
  content script -> Connector -> formulario
```

- `src/apps/registry.ts`: registro declarativo de apps, origen y estrategia de autenticación.
- `src/shared/protocol.ts`: contrato común y validación en la frontera.
- `src/background/index.ts`: entrada externa, autenticación, selección de pestaña e inyección.
- `src/content/index.ts`: selecciona el conector compatible y ejecuta el llenado.
- `src/connectors/`: interfaz, registro, conector demo y almacenamiento de conectores aprendidos.
- `src/popup/`: estado del router, activación del modo aprender y flujo demostrativo.
- `src/options/`: tokens y administración de conectores aprendidos.
- `public/demo/form.html`: formulario local para probar el recorrido completo sin PHI.

## Requisitos

- Node.js 20 o superior.
- Chrome 120 o superior.

## Instalar y construir

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run test:e2e
npm run build
```

El build crea `dist/`, que contiene todo el JavaScript local y no depende de CDN ni código remoto.

Para desarrollo:

```bash
npm run dev
```

`dev` recompila cambios TypeScript. Reinicia el comando cuando cambies `public/` para volver a copiar manifest o HTML estático.

## Probar con el portal mock

El portal local usa exclusivamente datos ficticios e incluye inputs, select, radio, checkbox, fecha, textareas, campos dentro de un iframe same-origin, estado controlado por eventos y dos rutas SPA.

1. Ejecuta `npm run portal` y deja el proceso abierto.
2. Abre `http://localhost:3000/portal/patient` en Chrome.
3. Abre EchoMD sobre esa pestaña, pulsa **Aprender formulario**, asigna claves y guarda el conector.
4. Configura un token para Cronos en las opciones de EchoMD.
5. Abre `http://localhost:3000/emitter`, escribe el ID del conector aprendido y envía los datos ficticios.
6. Abre de nuevo el popup para revisar el resultado de cada campo o deshacer el último llenado.
7. Confirma que el indicador del portal permanece en **Sin envíos**. EchoMD no pulsa Guardar.

Antes de aprender un portal real, usa **Descargar diagnóstico del formulario** desde el popup. El archivo JSON se crea localmente y contiene solo `tag`, `type`, `id`, `name` e índice de iframe same-origin; no incluye valores, etiquetas, payloads ni tokens. Los iframes cross-origin se omiten.

La prueba automatizada reproduce este recorrido en un contexto persistente de Chromium:

```bash
npm run test:e2e
```

Durante el E2E se copia `dist/` a una carpeta temporal y se añade únicamente `http://localhost:3000/*` como permiso de prueba. Ese permiso no forma parte del manifest distribuido.

## Cargar en Chrome

1. Ejecuta `npm run build`.
2. Abre `chrome://extensions`.
3. Activa **Modo de desarrollador**.
4. Selecciona **Cargar extensión sin empaquetar**.
5. Elige `/Users/ismaelmc/Documents/hekate/dist`.
6. Abre el popup de EchoMD y pulsa **Abrir y rellenar demo** para comprobar la instalación.

El manifest incluye una clave pública estable, por lo que la extensión conserva la ID `fimdpeonhpgaffmffbchdlljmgbccnoc` entre builds y PCs. La clave privada está fuera del repositorio en `~/.echomd-keys/echomd.pem` y debe respaldarse de forma segura.

## Configuración completa con Cronos

1. Construye EchoMD con `npm run build`.
2. Abre `chrome://extensions`, activa **Modo de desarrollador** y carga `/Users/ismaelmc/Documents/hekate/dist` con **Cargar extensión sin empaquetar**.
3. Agrega estas variables al archivo `.env` que uses para iniciar Cronos y reinicia Next.js:

```dotenv
NEXT_PUBLIC_HEKATE_EXTENSION_ID=fimdpeonhpgaffmffbchdlljmgbccnoc
NEXT_PUBLIC_HEKATE_TOKEN=TOKEN_MANUAL_DE_AL_MENOS_16_CARACTERES
```

4. Abre **Configurar aplicaciones** en EchoMD, registra para Cronos el mismo token y selecciona una expiración futura.
5. Abre el formulario externo en su ruta exacta, abre el popup de EchoMD y pulsa **Aprender formulario**.
6. Asigna cada campo a una clave, guarda el conector y conserva abierta esa pestaña.
7. En Cronos abre el expediente autenticado del paciente, pulsa **Enviar a sistema externo**, elige el conector y pulsa **Rellenar formulario**.
8. Revisa los valores en el portal externo y usa su botón Guardar manualmente. EchoMD nunca lo pulsa.

Si Cronos indica que EchoMD no está disponible, confirma que usa la ID estable anterior. Si no encuentra la pestaña destino, vuelve a abrir el popup de EchoMD sobre esa pestaña para renovar `activeTab`.

## Consultar pacientes de Cronos sin abrir cronosmd.com

1. En **Mi cuenta** de Cronos, genera un código EchoMD. Dura pocos minutos y funciona una sola vez.
2. Abre **Configurar aplicaciones** en EchoMD y pega el código en **Vincular pacientes de Cronos**.
   Conexión recomendada: **Apps Script de Google** con la URL `/exec` del relay (ver `apps-script/SETUP.md`); la PC solo necesita acceso a dominios de Google. **Directo al backend** queda como alternativa.
3. Nombra la computadora y deja seleccionado **Cronos producción**. `Localhost:3030` es solo para desarrollo.
4. Desde el popup abre **Pacientes de Cronos**.
5. Selecciona un paciente para ver su evolución más reciente y recetas. Cada receta se puede imprimir con el diálogo nativo de Chrome.
6. Para rellenar un portal, mantenlo abierto, aprende primero su formulario y elige ese conector desde el detalle del paciente.

La vinculación usa un token de dispositivo de solo lectura. El token puede revocarse desde Mi cuenta de Cronos; la contraseña nunca entra a EchoMD. Los datos clínicos se consultan al momento y no se guardan en `chrome.storage`.

## Permisos

| Permiso | Uso |
|---|---|
| `storage` | Guardar tokens manuales y su fecha de expiración en `chrome.storage.local`. |
| `scripting` | Inyectar el content script empaquetado cuando una pestaña destino aún no lo tiene. |
| `activeTab` | Aprender y operar sobre cualquier formulario que el usuario active explícitamente desde el popup, incluidas intranets `10.x.x.x`. |
| `host_permissions` | Consultar el backend oficial de Cronos, `localhost:3030` en desarrollo y mantener únicamente conectores estáticos enumerados; los conectores aprendidos no amplían esta lista. |

Los placeholders de conectores estáticos son `https://expediente-local.example/*` y `https://salud.gob.example/*`. El modo aprender no los necesita y nunca agrega `<all_urls>`.

`externally_connectable` no es un permiso general: restringe qué páginas pueden enviar mensajes al service worker. Sus patrones deben permanecer sincronizados con los orígenes de `src/apps/registry.ts`.

## Protocolo común v1

Las tres apps envían el mismo objeto:

```ts
interface RouterRequest {
  version?: 1;
  requestId?: string;
  app: "cronos" | "temis" | "hermes";
  action: "ping" | "list-connectors" | "fill";
  target?: string;
  payload?: Record<string, unknown>;
  token?: string;
}
```

| Campo | Contrato |
|---|---|
| `version` | Versión numérica opcional. Si se envía, debe ser `1`. |
| `requestId` | Identificador opcional de 8 a 128 caracteres; EchoMD genera uno si falta. |
| `app` | ID registrado de la aplicación origen. Debe coincidir con el origen web remitente. |
| `action` | `ping` detecta la extensión, `list-connectors` lista destinos aprendidos y `fill` rellena uno. |
| `target` | ID del conector; obligatorio para `fill`. |
| `payload` | Datos del formulario; obligatorio para `fill`, nunca se guarda ni se escribe en logs. |
| `token` | Token manual compartido; obligatorio para listar y llenar. |

Ejemplo desde una app permitida:

```ts
const response = await chrome.runtime.sendMessage(EXTENSION_ID, {
  app: "cronos",
  action: "fill",
  target: "learned-...",
  payload: {
    nombre: "Paciente",
    apellidos: "De prueba",
    fechaNacimiento: "1990-01-01",
    sexo: "other",
    curp: "CURP_DE_PRUEBA_001"
  },
  token: TOKEN_CONFIGURADO_EN_ECHOMD
});
```

La respuesta es discriminada por `ok`. Los errores usan códigos estables como `INVALID_MESSAGE`, `ORIGIN_NOT_ALLOWED`, `AUTH_REQUIRED`, `AUTH_EXPIRED`, `TARGET_NOT_FOUND` y `CONNECTOR_ERROR`. El llenado devuelve el total y un estado por clave, nunca los valores. El listado devuelve solo ID, nombre, host, ruta y fecha de actualización.

## Aprender un formulario

1. Abre en Chrome la ruta exacta del formulario destino.
2. Abre el popup de EchoMD y pulsa **Aprender formulario**.
3. En el panel flotante, escribe un nombre para el conector.
4. Elige una clave del payload y haz clic en el campo correspondiente. Repite para cada dato necesario.
5. Pulsa **Guardar**. EchoMD guarda selectores y tipos de campo, nunca valores.
6. Revisa, renombra, exporta, importa o borra conectores en **Configurar aplicaciones**.

El matching usa host y ruta exactos, ignorando solo la diagonal final. Cada campo conserva selectores alternativos y puede pertenecer a un iframe same-origin. EchoMD rellena mediante setters nativos, dispara `input`, `change` y `blur`, pero nunca envía el formulario. La revisión y el clic final en Guardar siempre corresponden al usuario.

El popup muestra por campo `Llenado`, `No encontrado` o `Valor inválido`. **Deshacer** restaura los valores anteriores mientras la pestaña y su content script sigan activos; el snapshot vive solo en memoria y no se guarda en `chrome.storage`.

## Grabar y reproducir un recorrido

1. Abre la ruta inicial del portal, abre el popup y pulsa **Grabar recorrido**.
2. Completa una vez el flujo con un paciente ficticio: campos, Siguiente, pestañas, modales y combos. Si pulsas un botón `submit`, EchoMD lo marca como final, lo bloquea y no lo guarda en la receta.
3. Pulsa **Terminar y revisar**. Asigna cada ranura a un dato de Cronos, un valor fijo de catálogo o **Preguntar al reproducir**; los valores temporales solo viven en memoria durante esta revisión.
4. Nombra el escenario, por ejemplo “Primera vez”, y guárdalo. Las recetas se exportan, importan y borran desde Opciones.
5. En el detalle del paciente elige portal y escenario y pulsa **Reproducir**. También puedes ejecutar la receta predeterminada de la pestaña activa con `Alt+Shift+H` (`Control+Shift+H` en macOS; Chrome permite cambiarlo en `chrome://extensions/shortcuts`).

El motor espera cada elemento con `MutationObserver` (10 s por defecto), incluyendo modales, opciones dependientes e iframes same-origin. Dispara eventos de pointer/mouse, `input`, `change` y `blur`. Ante un fallo se detiene y ofrece **Reintentar**, **Saltar** o **Abortar**. Desde 0.4.1 pulsa sola todos los botones grabados, incluidos Guardar/Enviar, y al final muestra una revisión verde/ámbar/roja. Los iframes cross-origin quedan fuera hasta declarar un permiso de host específico para su origen. La grabación v1 cubre pantallas dentro del mismo documento (incluidas SPA); una navegación que recarga el documento reinicia el content script y debe dividirse en otra receta.

El JSON versionado admite condiciones por clave y transforms declarativos `date`, `uppercase`, `sex-map` y `name-part`. `Transform` en `src/recipes/types.ts` es el punto de extensión para futuros transforms sugeridos por backend; esta fase no usa IA ni envía el DOM a servicios externos.

## Configurar tokens

1. Abre el popup y selecciona **Configurar aplicaciones**, o entra a los detalles de la extensión y abre sus opciones.
2. Registra un token de al menos 16 caracteres y una expiración futura para cada app.
3. Configura el mismo secreto en la app origen.

El token vencido se elimina en el siguiente acceso. OAuth queda pendiente hasta contar con un emisor y flujo común para las aplicaciones.

## Agregar una app

1. Añade su ID y configuración en `src/apps/registry.ts`.
2. Añade su patrón HTTPS exacto en `externally_connectable.matches` de `public/manifest.json`.
3. Ejecuta typecheck, pruebas y build.
4. Configura su token en la página de opciones.

No agregues condiciones específicas para la app en el router. Si una app necesita transformar su modelo, debe producir el payload común del conector antes de enviar la petición.

## Agregar un conector

1. Implementa `Connector` desde `src/connectors/types.ts` con `selectors`, `matches`, `validate`, `mapFields` y `fill`.
2. Regístralo y declara sus patrones en `src/connectors/registry.ts`.
3. Añade exclusivamente sus hosts HTTPS a `host_permissions` en `public/manifest.json`.
4. Prueba datos válidos, payload inválido, selector ausente y página no compatible.

El conector debe validar antes de tocar el DOM, disparar los eventos que el formulario espera y devolver solo metadatos operativos. No debe registrar payloads ni persistir PHI.

## Seguridad

- Chrome filtra remitentes con `externally_connectable`; el worker además compara `sender.url` con el origen exacto registrado para `app`.
- Los mensajes externos requieren contrato válido y token vigente.
- Los tokens se almacenan localmente con expiración; nunca se incluyen en respuestas o logs.
- No se registran nombres, identificadores, motivos clínicos ni payloads.
- El diagnóstico de formulario exporta exclusivamente metadatos estructurales de los controles accesibles, sin valores ni etiquetas.
- Todos los orígenes reales deben usar HTTPS.
- MV3 prohíbe código remoto y el build empaqueta todas las dependencias.

## Empaquetar

```bash
npm run package:store
```

El comando reconstruye la extensión para tienda (sin el campo `key` del manifest) y crea `release/echomd-store-<versión>.zip`, listo para cargar en Chrome Web Store. `npm run package` genera `release/echomd-<versión>.zip` para pruebas locales. La política publicable está en [PRIVACY.md](./PRIVACY.md). Este repositorio no publica ni sube el paquete automáticamente.

Consulta las razones y alternativas evaluadas en [DECISIONS.md](./DECISIONS.md), el estado actual en [STATUS.md](./STATUS.md) y el historial en [PROGRESS.md](./PROGRESS.md).
