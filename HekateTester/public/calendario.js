// Calendario del tester: imita el de SOM_Plus. El campo no acepta teclado;
// hay que elegir año → mes → día en ese orden. Escribe dd/mm/aaaa.
(function () {
  var MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  var NOMBRES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  var popup = null;
  var input = null;
  var anio = 0;
  var mes = 0;
  var base = 0;

  function cerrar() { if (popup) popup.remove(); popup = null; input = null; }

  function abrir(campo) {
    cerrar();
    input = campo;
    popup = document.createElement("div");
    popup.className = "calendario";
    var rect = campo.getBoundingClientRect();
    popup.style.left = (rect.left + window.scrollX) + "px";
    popup.style.top = (rect.bottom + window.scrollY + 2) + "px";
    document.body.appendChild(popup);
    var hoy = new Date().getFullYear();
    base = hoy - (hoy % 12);
    vistaAnios();
  }

  function encabezado(titulo, atras, adelante) {
    var h = document.createElement("div");
    h.className = "cal-encabezado";
    h.innerHTML = '<span class="cal-nav cal-prev">&lsaquo;</span><span class="cal-titulo"></span><span class="cal-nav cal-next">&rsaquo;</span>';
    h.querySelector(".cal-titulo").textContent = titulo;
    h.querySelector(".cal-prev").onclick = atras;
    h.querySelector(".cal-next").onclick = adelante;
    if (!atras) h.querySelector(".cal-prev").style.visibility = "hidden";
    if (!adelante) h.querySelector(".cal-next").style.visibility = "hidden";
    return h;
  }

  function rejilla(celdas, columnas, clase, onPick) {
    var t = document.createElement("table");
    var tr = null;
    celdas.forEach(function (celda, i) {
      if (i % columnas === 0) { tr = document.createElement("tr"); t.appendChild(tr); }
      var td = document.createElement("td");
      td.className = clase + (celda.extra ? " " + celda.extra : "");
      td.textContent = celda.texto;
      td.onclick = function () { onPick(celda); };
      tr.appendChild(td);
    });
    return t;
  }

  function vistaAnios() {
    popup.innerHTML = "";
    popup.appendChild(encabezado(base + " - " + (base + 11), function () { base -= 12; vistaAnios(); }, function () { base += 12; vistaAnios(); }));
    var celdas = [];
    for (var y = base; y < base + 12; y++) celdas.push({ texto: String(y), valor: y });
    popup.appendChild(rejilla(celdas, 4, "cal-anio", function (c) { anio = c.valor; vistaMeses(); }));
  }

  function vistaMeses() {
    popup.innerHTML = "";
    popup.appendChild(encabezado(String(anio), null, null));
    popup.appendChild(rejilla(MESES.map(function (m, i) { return { texto: m, valor: i }; }), 4, "cal-mes", function (c) { mes = c.valor; vistaDias(); }));
  }

  function vistaDias() {
    popup.innerHTML = "";
    popup.appendChild(encabezado(NOMBRES[mes] + " " + anio, null, null));
    var primero = new Date(anio, mes, 1).getDay();
    var total = new Date(anio, mes + 1, 0).getDate();
    var previo = new Date(anio, mes, 0).getDate();
    var celdas = [];
    for (var i = primero - 1; i >= 0; i--) celdas.push({ texto: String(previo - i), extra: "cal-otro" });
    for (var d = 1; d <= total; d++) celdas.push({ texto: String(d), valor: d });
    var resto = (7 - (celdas.length % 7)) % 7;
    for (var n = 1; n <= resto; n++) celdas.push({ texto: String(n), extra: "cal-otro" });
    var dias = document.createElement("div");
    dias.className = "cal-semana";
    dias.textContent = "D L M M J V S";
    popup.appendChild(dias);
    popup.appendChild(rejilla(celdas, 7, "cal-dia", function (c) {
      if (!c.valor) return; // días del mes vecino: sin efecto, como en SOM
      var campo = input;
      campo.value = String(c.valor).padStart(2, "0") + "/" + String(mes + 1).padStart(2, "0") + "/" + anio;
      cerrar();
      campo.dispatchEvent(new Event("change", { bubbles: true }));
    }));
  }

  document.addEventListener("click", function (e) {
    var campo = e.target.closest && e.target.closest("input.fecha");
    if (campo) { abrir(campo); return; }
    // La celda pulsada ya se reemplazó por la vista siguiente (desconectada): no cerrar.
    if (popup && e.target.isConnected && !popup.contains(e.target)) cerrar();
  });
  document.addEventListener("keydown", function (e) {
    if (e.target.matches && e.target.matches("input.fecha") && e.key !== "Tab") e.preventDefault();
  });
})();
