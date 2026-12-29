// Calendario del tester, como SOM_Plus: el campo de texto es de solo lectura; el botón
// imagen abre el selector de fecha nativo del navegador (input type=date oculto) y al
// elegir año → mes → día el script escribe dd/mm/aaaa en el campo de texto.
function hkCalendario(id) {
  var nativo = document.getElementById(id + "_cal");
  try { nativo.showPicker(); } catch (e) { nativo.focus(); }
  return false;
}
function hkFechaElegida(id, valor) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor || "");
  if (m) document.getElementById(id).value = m[3] + "/" + m[2] + "/" + m[1];
}
document.addEventListener("keydown", function (e) {
  if (e.target.matches && e.target.matches("input.fecha") && e.key !== "Tab") e.preventDefault();
});
