# Decisiones de EchoMD

## 2026-12-29 - Respaldo de Tipo de consulta en Subsecuente

- Se usa un respaldo por texto (`PRIMERA VISITA`) en vez de cambiar el valor fijo `"2"`, para no afectar a los subsecuentes que sí tienen la opción habitual y porque no conocemos el valor interno de `PRIMERA VISITA`.
- La causa probable es un paciente registrado sin consultas previas, pero queda sin confirmar en el SOM real.

## 2026-12-29 - Antecedentes en Subsecuente

- Por solicitud del dueño, se implementan siete pasos de antecedentes equivalentes a los de alta antes de «Tipo de consulta», opcionales como grupo mediante `skipTo` si ya aparece la consulta.
- Riesgo: marcar «no proporcionó datos» podría reemplazar antecedentes anteriores. Es necesario confirmar el comportamiento en el SOM real con un paciente ficticio antes de usarlo con pacientes reales.
- Por decisión del dueño, el release que incluye este cambio es la versión 0.5.4, no la 0.5.3.

## 2026-12-28 - Coordinación final del aborto

- Las llamadas concurrentes comparten la ejecución activa; solo una llamada posterior a un aborto puede quedar en espera para iniciar la siguiente, y otro aborto cancela esa espera.
- El background no mantiene el envío de aborto dentro de la cola serial: primero elimina la sesión y después avisa a la pestaña con un límite de 3 segundos.
- `hello()` y `runOnTab()` no usan estado obsoleto: exigen el mismo `startedAt`, paciente y receta vigente.
- Las pruebas unitarias quedaron en 48. Build y E2E siguen sin ejecutarse.

## 2026-12-28 - Abortar un registro sin deshacer el portal

- El aborto es una señal en memoria del content script con `ReplayAborted`; se comprueba justo antes de cada clic y llenado y también cancela esperas pendientes.
- La sesión de replay se elimina en el background antes de avisar a la pestaña. Así `session:hello`, `replay:progress` y `replay:switch` tardíos no pueden retomar ni recrear el registro.
- Abortar no intenta deshacer postbacks ni datos ya guardados en el SOM; el usuario debe revisarlos antes de volver a empezar.
- El popup muestra el resultado fuera del desplegable de estado y mantiene visible el control de aborto en las secciones de avance y bloqueo.
- Build y E2E no se ejecutaron en esta sesión; las unitarias quedaron en 44/44.

## 2026-12-28 - Flujo SOM 0.5.3

- El flujo inicia en `BuscarPaciente.aspx`; no repite clics de menú y vacía los campos de búsqueda faltantes para evitar resultados heredados.
- «Permitir sin MDA» se modela como recorrido separado y reanudable después de postbacks. Al terminar, la rama exige una única tarjeta coincidente antes de pulsar Consulta Médica; si no puede identificarla, deja el recorrido en modo manual.
- Las solicitudes de estudio se distinguen entre contrato ausente y arreglo vacío; ambas salidas se escapan con `escapeHtml` y no se imprimen.
- Build y E2E no se ejecutaron en esta sesión. El modal real desde la tarjeta sigue por confirmar.

## 2026-12-11 - Teléfonos con prefijo de México

- Por decisión del dueño, todo teléfono que EchoMD registre o llene se normaliza como `52` seguido de los últimos 10 dígitos, sin símbolos.

## 2026-12-10 - Renombre de producto a EchoMD

- Se adoptó EchoMD como nombre de producto en código, interfaz, build, pruebas, Apps Script, documentación y herramientas locales para alinear todo el repositorio con la versión 0.5.1.
- Se conservaron `/hekate-data`, `/hekate-data/:id`, `/hekate-devices` y `x-hekate-token` porque son contratos del backend Cronos que vive en otro repositorio.
- Se conservó `hekate-portales` como ID de `chrome.scripting` para que las instalaciones existentes puedan actualizar y sincronizar su content script registrado.

## 2026-10-25 - Fase 5: recetas deterministas, sin agente en el navegador

- La reproducción es un script determinista y versionado, no un agente de IA. Motivos: costo predecible, ejecución auditable y menor riesgo de elegir o enviar información incorrecta en un portal clínico.
- No se usa Playwright ni CDP en producción; Playwright sigue siendo solo una dependencia de desarrollo para E2E. El motor corre enteramente dentro de la extensión MV3 con `activeTab` y `scripting`.
- No se añadió IA. La interfaz `Transform` permite que en el futuro un backend sugiera transforms o valores a través del relay, pero la receta actual solo ejecuta transforms declarativos locales (`date`, `uppercase`, `sex-map`, `name-part`).
- Las recetas persisten acciones, selectores, condiciones y referencias a claves, nunca los valores temporales grabados. Los valores fijos son una elección explícita para catálogos constantes. Payload, prompts y snapshots de undo permanecen en memoria.
- El botón final `submit` se intercepta durante la grabación, se identifica como final y se excluye. El reproductor vuelve a rechazar cualquier submit importado; guardar o enviar siempre queda a cargo del usuario.
- `MutationObserver` más comprobación de actionability espera DOM, modales, opciones dependientes e iframes same-origin con timeout por paso. Ante fallo no continúa: pausa con Reintentar, Saltar o Abortar.
- No se agregaron permisos de host ni dependencias runtime. Los iframes cross-origin siguen fuera de alcance hasta conocer su origen y aprobar un permiso mínimo específico.

## 2026-10-22 - Transporte por Google Apps Script (relay)

Decisión del dueño: HEKATE consulta Cronos a través de una aplicación web de Google Apps Script (`apps-script/Code.gs`) que reenvía a las rutas Hekate del backend. Motivo: que cualquier PC del consultorio (Windows, Mac, redes con filtros) funcione hablando solo con dominios de Google, sin depender de que alcance Railway.

- El relay es una lista cerrada: `redeem` → `POST /hekate-devices`, `list` → `GET /hekate-data`, `detail` → `GET /hekate-data/:id` (id validado). No hay paths libres ni proxy abierto; el backend sale de la propiedad `CRONOS_BACKEND_URL` (solo https).
- Se despliega "Ejecutar como: yo · Acceso: cualquier usuario". La extensión no manda cookies de Google; la autorización sigue siendo el token de dispositivo de Cronos (solo lectura, con vencimiento, revocable). El backend no cambia.
- Apps Script no permite fijar el status HTTP: responde un sobre `{ok, status, data|message}`. La extensión lo desenvuelve y conserva el borrado de sesión ante 401.
- La extensión envía `POST` con `text/plain` y sigue el 302 de `script.google.com` a `script.googleusercontent.com`; son los dos únicos hosts nuevos.
- El modo directo de Fase 4 se conserva como alternativa en Opciones. La URL del relay se guarda en la sesión de dispositivo.
- Trade-off aceptado: la PHI transita por la cuenta de Google que despliega el script, sin almacenarse (sin Logger, CacheService, Sheets ni Drive). Se recomienda desplegar con una cuenta Workspace de la empresa.
- Implementado directamente por Central (Claude) por falta de tokens de OpenAI para workers.

## 2026-10-21 - Cronos directo con token opaco de solo lectura

HEKATE no recibe contraseña ni JWT clínico general. La vinculación canjea un código corto de un solo uso por una credencial revocable con scope fijo, emitida por endpoints exclusivos del backend. El token puede persistir en el almacenamiento local protegido por el perfil de Chrome; la PHI no.

La vista clínica es una página propia de la extensión, no el popup. Esto permite una lista y detalle legibles, responsive e imprimibles sin ampliar el popup utilitario ni introducir un framework.

Las recetas se imprimen como HTML/CSS empaquetado mediante `window.print()`. Se descartó llevar `@react-pdf/renderer` al bundle: no aporta seguridad ni fidelidad necesaria al v1 y aumentaría considerablemente el paquete.

El llenado no crea un segundo pipeline. La página clínica arma el payload plano y envía el mensaje interno `router:dispatch`; el background conserva selección de pestaña, inyección, reporte sanitizado y deshacer.

Los únicos hosts permanentes nuevos son Railway producción y `localhost:3030`. Los portales aprendidos siguen dependiendo de `activeTab`; no se agregó `<all_urls>`.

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

## 2026-10-14 - Conectores aprendidos con `activeTab`

Los destinos cuyo DOM aún no conocemos se configuran desde el popup mediante un gesto explícito del usuario. `activeTab` permite inyectar el content script en esa pestaña, incluso en una intranet HTTP, sin declarar `<all_urls>` ni ampliar `host_permissions`.

El conector persiste solo host, ruta, nombre, tipos de campo y localizadores; nunca valores ni payloads. Los localizadores conservan alternativas en orden `id`, `name`, `aria-label`, texto de `label` y selector CSS estructural. El matching de ruta es exacto salvo la diagonal final.

Como consecuencia del permiso temporal, el llenado requiere que la ruta destino siga abierta con la concesión de `activeTab`; si Chrome ya no expone esa pestaña al worker, el usuario debe abrirla y activar HEKATE desde su popup. Se prefirió esta interacción explícita sobre un permiso global permanente.

## 2026-10-14 - Protocolo v1 operativo

El protocolo externo usa las acciones `ping`, `list-connectors` y `fill`. Acepta `version` y `requestId` opcionales para que el cliente mínimo envíe `{ app, action, target, payload, token }`; el worker normaliza ambos campos. `ping` comprueba instalación sin token, mientras que listado y llenado exigen el token manual vigente.

## 2026-10-14 - Integración mínima en Cronos

Cronos encapsula el protocolo en `src/scripts/hekate/` y lee la ID y el token desde `NEXT_PUBLIC_HEKATE_EXTENSION_ID` y `NEXT_PUBLIC_HEKATE_TOKEN`. El token es público en el bundle por la naturaleza de una integración iniciada desde el navegador; funciona como control local compartido junto con `externally_connectable`, no como secreto de servidor ni como sustituto de identidad de usuario.

El control vive únicamente en el expediente autenticado y no aparece en el expediente compartido. Envía identificación, teléfono y nombres de diagnósticos ya cargados; excluye notas e historia clínica completa. La UI obliga a elegir un conector y recuerda que el guardado final es manual.

## 2026-10-15 - ID estable de extensión

El manifest contiene la clave pública que fija la ID `fimdpeonhpgaffmffbchdlljmgbccnoc` en builds desempaquetados y en instalaciones de distintas PCs. Cronos debe usar esa ID en `NEXT_PUBLIC_HEKATE_EXTENSION_ID`.

La clave privada se conserva exclusivamente en `~/.hekate-keys/hekate.pem`, con permisos de usuario, y nunca forma parte del repositorio ni del paquete de Chrome. Perderla impediría firmar futuras versiones con la misma identidad, por lo que requiere respaldo seguro fuera de Git.

## 2026-10-15 - Portal mock y E2E sin ampliar permisos distribuidos

El portal de prueba usa un servidor HTTP construido con módulos nativos de Node; no se agregó dependencia de producción. Playwright se agregó solo como dependencia de desarrollo para ejecutar Chromium con contexto persistente y la extensión desempaquetada.

El E2E copia temporalmente `dist/` y añade exclusivamente `http://localhost:3000/*` al permiso de host de esa copia. Esto permite automatizar aprendizaje y llenado sin alterar el manifest distribuido, que conserva `activeTab`, `scripting` y hosts estáticos explícitos. Nunca se usa `<all_urls>`.

## 2026-10-15 - Reportes y deshacer sin persistir valores

El resultado de llenado contiene únicamente clave y estado (`filled`, `not-found`, `invalid-value`). El service worker guarda ese reporte sanitizado en `chrome.storage.session` para mostrarlo en el popup.

Los valores anteriores necesarios para deshacer viven solo en memoria del content script y se asocian con una transacción. Navegar, cerrar la pestaña, recargar la extensión o ejecutar deshacer elimina esa posibilidad. Se prefirió este límite sobre persistir potencial PHI.

## 2026-10-15 - Iframes y SPA

El modo aprender escucha el documento principal y los iframes same-origin, y guarda selectores separados para localizar frame y campo. Los iframes cross-origin quedan fuera hasta conocer el origen real, porque requieren autorización explícita. Las rutas SPA se tratan como rutas exactas independientes para evitar aplicar un conector en una pantalla equivocada.

## 2026-10-15 - Empaquetado unlisted

`npm run package` reconstruye `dist/` y crea un ZIP con sus archivos en la raíz mediante la utilidad estándar `zip`; no firma, sube ni publica. `PRIVACY.md` declara procesamiento local, ausencia de telemetría y control del usuario, y queda listo como texto de política para una futura ficha unlisted.

## 2026-10-15 - Fase 3: diagnóstico seguro antes del portal real

La Fase 3 incluye endurecimiento y verificaciones que no dependen del consultorio: se conserva la validación actual de origen exacto, contrato, token con expiración y comparación por digest; se añade una captura explícita desde el popup que descarga solo la estructura de campos accesibles (`tag`, `type`, `id`, `name` y marco same-origin), sin valores ni etiquetas que puedan contener PHI. La captura usa el mismo permiso temporal `activeTab` y no agrega permisos ni telemetría.

La exportación e importación de mapeos no se rehace porque ya existe desde Fase 1 y valida conectores antes de persistirlos. Se posponen OAuth, cambios al token compartido, conectores específicos, hosts nuevos, iframes cross-origin y publicación: requieren respectivamente un emisor común, decisiones de CronosMD, el DOM/origen real del portal o decisión del dueño. La prueba E2E debe asegurar que el diagnóstico no contiene valores de prueba.
