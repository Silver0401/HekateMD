# HEKATE

Extensión standalone para Chrome, Manifest V3, que enruta peticiones de aplicaciones clínicas autorizadas hacia formularios abiertos en el navegador. Cronos, Temis y Hermes usan el mismo protocolo; ninguna lógica del router depende de una app específica.

HEKATE no es un backend ni evita las políticas de red del equipo. Ejecuta automatizaciones locales sobre páginas HTTPS que el usuario ya puede abrir y para las que la extensión tiene permiso explícito.

## Estado

Este repositorio contiene un scaffold funcional con un conector demostrativo. Los dominios `.example`, tokens y datos del demo son ficticios. No uses información real de pacientes en la demostración.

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
- `src/connectors/`: interfaz, registro y conector demo.
- `src/popup/`: estado del router y flujo demostrativo.
- `src/options/`: registro y eliminación de tokens por app.
- `public/demo/form.html`: formulario local para probar el recorrido completo sin PHI.

## Requisitos

- Node.js 20 o superior.
- Chrome 120 o superior.

## Instalar y construir

```bash
npm install
npm run typecheck
npm test
npm run build
```

El build crea `dist/`, que contiene todo el JavaScript local y no depende de CDN ni código remoto.

Para desarrollo:

```bash
npm run dev
```

`dev` recompila cambios TypeScript. Reinicia el comando cuando cambies `public/` para volver a copiar manifest o HTML estático.

## Cargar en Chrome

1. Ejecuta `npm run build`.
2. Abre `chrome://extensions`.
3. Activa **Modo de desarrollador**.
4. Selecciona **Cargar extensión sin empaquetar**.
5. Elige `/Users/ismaelmc/Documents/hekate/dist`.
6. Abre el popup de HEKATE y pulsa **Abrir y rellenar demo**.

Para probar una app web real, esa app necesita conocer el ID que Chrome asignó a la extensión desempaquetada. No se publica ni se sube este scaffold a Chrome Web Store.

## Permisos

| Permiso | Uso |
|---|---|
| `storage` | Guardar tokens manuales y su fecha de expiración en `chrome.storage.local`. |
| `scripting` | Inyectar el content script empaquetado cuando una pestaña destino aún no lo tiene. |
| `activeTab` | Autorizar acciones iniciadas explícitamente desde el popup sobre la pestaña activa. |
| `host_permissions` | Buscar e inyectar solo en los hosts de destino enumerados; nunca se usa `<all_urls>`. |

Los placeholders actuales son `https://expediente-local.example/*` y `https://salud.gob.example/*`. Sustitúyelos por dominios reales y exactos antes de integrar un portal.

`externally_connectable` no es un permiso general: restringe qué páginas pueden enviar mensajes al service worker. Sus patrones deben permanecer sincronizados con los orígenes de `src/apps/registry.ts`.

## Protocolo común v1

Las tres apps envían el mismo objeto:

```ts
interface RouterRequest {
  version: 1;
  requestId: string;
  app: "cronos" | "temis" | "hermes";
  action: "fill-form";
  target: string;
  payload: Record<string, unknown>;
  auth?: { token: string };
}
```

| Campo | Contrato |
|---|---|
| `version` | Versión numérica del protocolo. Actualmente `1`. |
| `requestId` | Identificador único de 8 a 128 caracteres para correlacionar la respuesta. |
| `app` | ID registrado de la aplicación origen. Debe coincidir con el origen web remitente. |
| `action` | Operación solicitada. El scaffold implementa `fill-form`. |
| `target` | ID del conector, por ejemplo `demo-patient-form`. |
| `payload` | Datos que el conector valida y mapea; no se guardan ni se escriben en logs. |
| `auth.token` | Token manual compartido con la app. Es obligatorio para mensajes externos. |

Ejemplo desde una app permitida:

```ts
const response = await chrome.runtime.sendMessage(EXTENSION_ID, {
  version: 1,
  requestId: crypto.randomUUID(),
  app: "cronos",
  action: "fill-form",
  target: "demo-patient-form",
  payload: {
    patient: {
      fullName: "Paciente de prueba",
      curp: "CURP_DE_PRUEBA_001",
      birthDate: "1990-01-01",
      sex: "other"
    },
    encounter: { reason: "Prueba de integración" }
  },
  auth: { token: TOKEN_CONFIGURADO_EN_HEKATE }
});
```

La respuesta es discriminada por `ok`. Los errores usan códigos estables como `INVALID_MESSAGE`, `ORIGIN_NOT_ALLOWED`, `AUTH_REQUIRED`, `AUTH_EXPIRED`, `TARGET_NOT_FOUND` y `CONNECTOR_ERROR`.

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
- Todos los orígenes reales deben usar HTTPS.
- MV3 prohíbe código remoto y el build empaqueta todas las dependencias.

Consulta las razones y alternativas evaluadas en [DECISIONS.md](./DECISIONS.md), el estado actual en [STATUS.md](./STATUS.md) y el historial en [PROGRESS.md](./PROGRESS.md).
