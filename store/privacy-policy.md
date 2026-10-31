# HEKATE Privacy Policy Draft / Borrador de política de privacidad

**Last updated / Última actualización:** October 30, 2026

## English

HEKATE is a local Google Chrome extension that helps transfer data from authorized clinical applications to forms opened by the user. HEKATE only fills fields. It never submits, saves, or confirms an external-system form.

### Data processed

During a fill action, HEKATE receives data sent by the authorized application to complete the form. This can include identification, contact, and clinical-care information. Processing occurs only in the user's browser and only during the requested operation.

HEKATE stores locally: manual tokens and expiration dates; the temporary Cronos device token, expiration, and selected environment; learned connector configuration; saved form recipes; user-requested diagnostic downloads containing only structural field metadata; and the latest sanitized fill report containing field names and status.

Connectors and reports do not contain values sent to a form. During recording, values are held only in memory and discarded when the recording is saved or cancelled. Values needed to undo a fill remain only in the tab's memory and are removed after undo, navigation, or tab closure.

### Use and transfer

HEKATE queries the official Cronos backend, directly or through a Google Apps Script web application controlled by the Cronos owner that forwards the request without storing it, when the user opens the clinical view to list patients, prescriptions, or the most recent progress note. The data is used only to display it, print a prescription, or fill the form open in the user's browser.

HEKATE does not sell, share, analyze, or use this data for advertising. It does not transmit metrics or telemetry to third parties. Clinical data remains in memory and in the clinical-view DOM; it is not written to Chrome storage, files, or logs and is discarded when that page closes.

HEKATE includes no analytics, advertising, tracking, or remote code. All executable code is included in the installed package.

### Chrome permissions and controls

`storage` retains local tokens and configuration. `activeTab` and `scripting` act temporarily on the tab selected by the user. Explicit host permissions are limited to the official Cronos backend and the Google Apps Script relay. HEKATE does not request `<all_urls>` or general browsing-history access.

Users can export, import, or delete recipes and delete learned connectors and tokens from the HEKATE options page. Uninstalling the extension removes its local data.

HEKATE restricts web senders through `externally_connectable`, validates each request's origin, contract, and token, and avoids writing clinical data or tokens to logs. Users must review filled fields and save manually in the external portal.

Relevant changes to this policy will be published with a new version of the extension. For privacy questions, use the support channel listed in the Chrome Web Store listing.

## Español

HEKATE es una extensión local para Google Chrome que ayuda a transferir datos desde aplicaciones clínicas autorizadas hacia formularios abiertos por el usuario. HEKATE únicamente rellena campos; nunca envía, guarda ni confirma el formulario de un sistema externo.

### Datos que procesa

Durante una acción de llenado, HEKATE recibe los datos que la aplicación autorizada envía para completar el formulario. Estos pueden incluir información de identificación, contacto y atención clínica. El procesamiento ocurre exclusivamente en el navegador del usuario y solo durante la operación solicitada.

HEKATE guarda localmente: tokens manuales y sus fechas de expiración; el token temporal de dispositivo de Cronos, vencimiento y entorno seleccionado; configuración de conectores aprendidos; recetas de formularios guardadas; diagnósticos descargados a solicitud del usuario que contienen solo metadatos estructurales de campos; y el último reporte sanitizado de llenado con nombres de claves y estados.

Los conectores y reportes no contienen los valores enviados al formulario. Durante una grabación, los valores viven solo en memoria y se descartan al guardar o cancelar. Los valores necesarios para deshacer un llenado permanecen solo en la memoria de la pestaña y se eliminan al deshacer, navegar o cerrar la pestaña.

### Uso y transmisión

HEKATE consulta el backend oficial de Cronos, directamente o a través de una aplicación web de Google Apps Script controlada por el titular de Cronos que reenvía la solicitud sin almacenarla, cuando el usuario abre la vista clínica para listar pacientes, recetas o la nota de evolución más reciente. Los datos se usan únicamente para mostrarlos, imprimir una receta o rellenar el formulario abierto en el navegador del usuario.

HEKATE no vende, comparte, analiza ni utiliza estos datos con fines publicitarios. No transmite métricas ni telemetría a terceros. Los datos clínicos permanecen en memoria y en el DOM de la vista clínica; no se escriben en el almacenamiento de Chrome, archivos ni registros y se descartan al cerrar esa página.

HEKATE no incorpora analítica, publicidad, seguimiento ni código remoto. Todo el código ejecutable está incluido en el paquete instalado.

### Permisos y controles de Chrome

`storage` conserva tokens y configuración local. `activeTab` y `scripting` actúan temporalmente sobre la pestaña seleccionada por el usuario. Los permisos de host explícitos se limitan al backend oficial de Cronos y al relay de Google Apps Script. HEKATE no solicita `<all_urls>` ni acceso general al historial de navegación.

El usuario puede exportar, importar o borrar recetas, y borrar conectores aprendidos y tokens desde Opciones de HEKATE. Desinstalar la extensión elimina sus datos locales.

HEKATE restringe los emisores web con `externally_connectable`, valida origen, contrato y token de cada petición, y evita escribir datos clínicos o tokens en registros. El usuario debe revisar los campos rellenados y guardar manualmente en el portal externo.

Los cambios relevantes a esta política se publicarán con una nueva versión de la extensión. Para dudas de privacidad, usa el canal de soporte indicado en la ficha de Chrome Web Store.
