# Chrome Web Store Listing Draft

## Publishing checklist

- [ ] Replace the temporary solid-color icons in `public/icons/` with the approved 16, 48, and 128 px artwork before submission if it is available.
- [ ] The real destination portal has not been identified. It is intentionally not in `host_permissions`; HEKATE uses `activeTab` and `scripting` only after the user invokes it on the destination tab.
- [ ] Publish the privacy-policy draft at a public HTTPS URL and enter that URL in the Chrome Web Store listing.
- [ ] After the store assigns the final extension ID, add that ID to Cronos backend CORS before enabling the Cronos web-to-extension flow.

## Short description

### English
Assist authorized clinical staff in transferring selected Cronos data to forms they open and review.

### Español
Ayuda al personal clínico autorizado a transferir datos seleccionados de Cronos a formularios que abre y revisa.

## Detailed description

### English
HEKATE is a local Chrome extension for authorized clinical and administrative staff using Cronos. It helps reduce duplicate data entry by filling fields in a form that the user has already opened and selected.

The extension connects to the official Cronos service, directly or through the configured Google Apps Script relay, after the user links the device. Clinical data is used only to display the requested Cronos view, print a prescription locally, or fill the selected external form. HEKATE does not submit or save the external form. The user reviews the result and performs any final save manually.

HEKATE stores device tokens, configuration, and form recipes locally. It does not store clinical data, typed form values, or analytics. Form access is temporary and requires a user gesture through the extension.

### Español
HEKATE es una extensión local de Chrome para personal clínico y administrativo autorizado que usa Cronos. Ayuda a reducir la captura duplicada al rellenar campos de un formulario que el usuario ya abrió y seleccionó.

La extensión se conecta al servicio oficial de Cronos, de forma directa o mediante el relay configurado de Google Apps Script, después de que el usuario vincula el dispositivo. Los datos clínicos se usan únicamente para mostrar la vista solicitada de Cronos, imprimir una receta localmente o rellenar el formulario externo seleccionado. HEKATE no envía ni guarda el formulario externo. El usuario revisa el resultado y realiza manualmente cualquier guardado final.

HEKATE guarda localmente tokens de dispositivo, configuración y recetas de formularios. No guarda datos clínicos, valores escritos en formularios ni analítica. El acceso al formulario es temporal y exige una acción del usuario desde la extensión.

## Permission justification

| Permission | English | Español |
| --- | --- | --- |
| `storage` | Stores device tokens, expiration dates, selected connection settings, learned connector configuration, and form recipes locally. It does not store clinical payloads or temporary form values. | Guarda localmente tokens de dispositivo, fechas de expiración, configuración de conexión seleccionada, conectores aprendidos y recetas de formularios. No guarda payloads clínicos ni valores temporales del formulario. |
| `activeTab` | Grants temporary access only to the tab the user explicitly invokes HEKATE on, so the extension can inspect and fill the selected form. It avoids broad access to browsing activity and unknown clinical portals. | Otorga acceso temporal solo a la pestaña donde el usuario invoca explícitamente HEKATE, para inspeccionar y rellenar el formulario seleccionado. Evita acceso amplio a la navegación y a portales clínicos desconocidos. |
| `scripting` | Injects HEKATE's packaged local form-filling code into the user-selected active tab. The code never submits the form; the user reviews and saves it manually. | Inyecta el código local empaquetado de HEKATE para rellenar formularios en la pestaña activa elegida por el usuario. El código nunca envía el formulario; el usuario lo revisa y guarda manualmente. |
| `https://cronos-backend-production.up.railway.app/*` | Allows the linked device to request authorized Cronos data from the official production backend when direct connection is selected. | Permite que el dispositivo vinculado solicite datos autorizados de Cronos al backend oficial de producción cuando se elige conexión directa. |
| `https://script.google.com/*` and `https://script.googleusercontent.com/*` | Allows the configured Google Apps Script relay to forward authorized Cronos requests. Apps Script redirects requests between these two Google domains. | Permite que el relay configurado de Google Apps Script reenvíe solicitudes autorizadas de Cronos. Apps Script redirige solicitudes entre estos dos dominios de Google. |
| `externally_connectable`: `https://www.cronosmd.com/*` | Allows only the production Cronos web application to initiate the restricted extension message protocol. The extension validates the sender, message contract, and token again. | Permite que solo la aplicación web de producción de Cronos inicie el protocolo restringido de mensajes de la extensión. La extensión vuelve a validar remitente, contrato del mensaje y token. |
