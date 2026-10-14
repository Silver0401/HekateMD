# Decisiones de HEKATE

## 2026-10-14 - Bundler: esbuild

Se eligió `esbuild` con un script de build pequeño en lugar de Vite con `@crxjs/vite-plugin`.

**Motivo:** HEKATE tiene cuatro puntos de entrada simples y páginas HTML estáticas. esbuild produce bundles autocontenidos compatibles con la prohibición de código remoto de MV3, evita depender de un plugin en versión beta y mantiene visible la relación entre código fuente y archivos de `dist/`.

**Consecuencia:** `npm run dev` observa cambios TypeScript; los cambios en archivos estáticos requieren reiniciar el comando. Es una limitación aceptable para este scaffold.

## 2026-10-14 - Autenticación: token manual por app

Cada app registrada usa por ahora un token compartido configurado manualmente en la página de opciones. El token se conserva en `chrome.storage.local` junto con su expiración y se compara con la credencial enviada por la app.

No se implementa OAuth en este alcance. Queda como TODO cuando Cronos, Temis y Hermes dispongan de un emisor y flujo de autorización común.

## 2026-10-14 - Entrada externa: `externally_connectable`

Las apps web se comunican mediante `chrome.runtime.sendMessage(EXTENSION_ID, mensaje)`. El manifest restringe `externally_connectable.matches` a los orígenes registrados y el service worker vuelve a validar `sender.url`, la correspondencia entre origen y `app`, la estructura del mensaje y el token.

Se descartó un puente genérico con `window.postMessage`: obligaría a inyectar un content script en cada sistema origen, ampliaría los hosts con acceso al DOM y agregaría una frontera de mensajes que cualquier script de la página podría intentar usar. `externally_connectable` permite que Chrome aporte una identidad de remitente verificable y mantiene el worker como única puerta de entrada.

La ID de una extensión desempaquetada debe comunicarse a las apps en configuración de desarrollo. En distribución administrada deberá fijarse mediante la clave/paquete institucional correspondiente.

## 2026-10-14 - Seguridad y PHI

- Solo se aceptan HTTPS y orígenes exactos registrados; no se usa `<all_urls>`.
- Los permisos se limitan a `storage`, `scripting` y `activeTab`, más hosts explícitos de destino.
- Ningún payload, dato de paciente ni token se escribe en consola o estado persistente.
- Los tokens tienen expiración obligatoria y se eliminan al vencer.
- Las respuestas de error contienen metadatos operativos, nunca el payload recibido.
- Todo JavaScript se empaqueta localmente; no existe ejecución de código remoto.

## 2026-10-14 - Arquitectura extensible

Las apps viven en un registro declarativo y los destinos implementan una interfaz `Connector`. Agregar una cuarta app requiere una entrada de configuración y su patrón en `externally_connectable`; agregar un destino requiere un conector y su host explícito en el manifest.

Se implementa un único conector demo realista. No se anticipan adaptadores para portales aún desconocidos.

## 2026-10-14 - Dirección visual

La interfaz es un producto utilitario de estrategia cromática restringida. Usa superficies blancas/neutras y un oliva derivado de `oklch(0.750 0.090 110)` solo en acciones y foco. La escena de referencia es una estación clínica bien iluminada durante consulta: información legible, controles previsibles y ausencia de ruido decorativo.

## 2026-10-14 - Demo empaquetado

El ejemplo se sirve como una página propia de la extensión y carga el mismo bundle de content script utilizado en destinos reales. El popup pide al service worker abrir la pestaña, espera su carga, ejecuta el router y muestra el resultado.

Esto permite probar el flujo completo sin depender de un servidor, DNS o información clínica. En una página HTTPS real, el worker inyecta el bundle mediante `chrome.scripting.executeScript` si todavía no está presente.

## 2026-10-14 - Verificación del scaffold

Se consideran controles de aceptación del scaffold `tsc --noEmit`, una prueba ejecutable del parser de protocolo y el build de `dist/`. Los tres pasan el 2026-10-14. También se verificó que el árbol generado contiene manifest, worker, content script, popup, opciones y demo, y que las dependencias de producción reportan cero vulnerabilidades.

## 2026-10-14 - Orígenes de Cronos

Cronos puede iniciar mensajes desde `https://www.cronosmd.com`, `https://cronos-frontend-three.vercel.app` y, solo para desarrollo, `http://localhost:3000`. El registro acepta varios orígenes exactos por aplicación y el manifest replica la misma lista en `externally_connectable`.

Temis y Hermes siguen registrados con dominios `.example` marcados como placeholders. No deben considerarse integraciones habilitadas hasta sustituirlos por sus orígenes reales.
