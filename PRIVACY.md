# Política de privacidad de HEKATE

**Última actualización:** 25 de octubre de 2026

HEKATE es una extensión local para Google Chrome que ayuda a transferir datos desde aplicaciones clínicas autorizadas hacia formularios abiertos por el usuario. HEKATE rellena campos y, al reproducir un recorrido que el propio usuario grabó, repite sus clics, incluidos los botones de guardar de cada sección. Si un paso falla, se detiene y pregunta al usuario.

## Datos que procesa

Durante una acción de llenado, HEKATE recibe los datos que la aplicación autorizada envía para completar el formulario. Estos datos pueden incluir información de identificación, contacto y atención clínica. El procesamiento ocurre exclusivamente en el navegador del usuario y solo durante la operación solicitada.

HEKATE guarda localmente:

- Tokens manuales y su fecha de expiración.
- El token temporal de dispositivo emitido por Cronos, su vencimiento y el entorno seleccionado.
- Configuración de conectores aprendidos: nombre, host, ruta, claves y selectores de campos.
- Recetas grabadas: portal, ruta, escenario, acciones, selectores, condiciones, transforms y referencias a claves. Pueden incluir valores fijos de catálogo elegidos explícitamente por el usuario, pero no los valores temporales usados durante la grabación.
- Diagnósticos que el usuario descarga explícitamente: `tag`, `type`, `id`, `name` e índice de iframe same-origin; no contienen valores ni etiquetas.
- El último reporte operativo de llenado, con nombres de claves y estados como llenado, no encontrado o valor inválido.

Los conectores y reportes no contienen los valores enviados al formulario. Durante una grabación los valores se conservan solo en memoria para asignar cada ranura y se descartan al guardar o cancelar. Los valores anteriores necesarios para deshacer un llenado se mantienen temporalmente en memoria de la pestaña y se eliminan al deshacer, navegar o cerrar la pestaña.

## Uso y transmisión

HEKATE consulta el backend oficial de Cronos, directamente o a través de una aplicación web de Google Apps Script controlada por el titular de Cronos que solo reenvía la solicitud sin almacenarla, cuando el usuario abre su vista clínica para listar sus pacientes, recetas y la nota de evolución más reciente. Usa esos datos únicamente para mostrarlos, imprimir una receta o rellenar el formulario que el usuario tiene abierto. No vende, comparte, analiza ni utiliza los datos con fines publicitarios. No transmite métricas ni telemetría a terceros.

Los datos clínicos consultados permanecen en memoria y en el DOM de la vista clínica; no se escriben en `chrome.storage`, archivos ni registros y se descartan al cerrar la página.

La extensión no incorpora servicios analíticos, publicidad, seguimiento ni código remoto. Toda su ejecución está incluida en el paquete instalado.

## Permisos de Chrome

- `storage`: conserva tokens y configuración local.
- `activeTab`: permite actuar temporalmente sobre la pestaña elegida por el usuario.
- `scripting`: inyecta el código local de llenado en esa pestaña.
- Permisos de host explícitos: habilitan únicamente el backend oficial de Cronos, el relay de Google Apps Script (`script.google.com` y `script.googleusercontent.com`), su variante local de desarrollo y conectores estáticos declarados.

HEKATE no solicita `<all_urls>` ni acceso general al historial de navegación.

## Control y eliminación

El usuario puede exportar, importar o borrar recetas, y borrar conectores aprendidos y tokens desde la página de opciones de HEKATE. También puede eliminar todos los datos locales desinstalando la extensión desde Chrome.

## Seguridad

HEKATE limita los emisores web mediante `externally_connectable`, valida el origen, contrato y token de cada petición, y evita escribir datos clínicos o tokens en registros. El usuario debe revisar siempre los campos rellenados y guardar manualmente en el portal externo.

## Cambios

Las actualizaciones relevantes de esta política se publicarán junto con una nueva versión de la extensión.

## Contacto

Para dudas sobre privacidad o solicitudes relacionadas con HEKATE, utiliza el canal de soporte indicado en su ficha privada o unlisted de Chrome Web Store.
