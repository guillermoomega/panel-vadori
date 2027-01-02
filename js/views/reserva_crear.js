const ViewReservaCrear = (() => {
  const elEstado = () => document.getElementById("nueva-reserva-estado");
  const elContent = () => document.getElementById("nueva-reserva-content");

  let listenersAttached = false;
  let unidadesDisponibles = [];
  let ocupacionRango = { clave: "", suites: [] }; // reservas que tocan las fechas del formulario (panel/ocupacion)
  let paquetesDisponibles = [];
  let temporadasDisponibles = [];
  let resultadosBusqueda = [];
  let listadoVigentes = false; // true = resultados del listado inicial (búsqueda vacía): reservas activas desde hoy

  let modoEdicion = false;
  let reservaEditId = null;
  let unidadIdAnterior = null;
  let paqueteActual = null;

  // Estadía a medida: opción del selector de paquetes que se cotiza con panel/cotizar (mismo armador que el agente).
  const MEDIDA = "A-MEDIDA";
  let cotizacion = null; // última respuesta del cotizador, con la clave de los datos con que se pidió
  let cotizacionSeq = 0;

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    elContent().addEventListener("submit", async (ev) => {
      const multi = ev.target.closest("#reserva-multiple-form");
      if (multi) {
        ev.preventDefault();
        await handleSubmitMultiple(multi);
        return;
      }
      const form = ev.target.closest("#reserva-crear-form");
      if (!form) return;
      ev.preventDefault();
      await handleSubmit(form);
    });

    elContent().addEventListener("change", (ev) => {
      if (ev.target.id === "multi-todas") {
        document.querySelectorAll(".multi-unidad").forEach(cb => { cb.checked = ev.target.checked; });
        return;
      }
      if (ev.target.classList.contains("multi-unidad")) {
        const todas = document.getElementById("multi-todas");
        const cbs = [...document.querySelectorAll(".multi-unidad")];
        if (todas) todas.checked = cbs.every(cb => cb.checked);
        return;
      }
      if (ev.target.id === "multi-sin-huespedes") {
        const campo = document.getElementById("multi-paquete-campo");
        if (campo) campo.hidden = ev.target.checked;
        return;
      }
      if (ev.target.id === "reserva-tipo-unidad") {
        actualizarOpcionesUnidad();
        actualizarOpcionesCama();
        actualizarOpcionesPaquete();
        completarCostoDesdePaquete();
        actualizarMedida();
      }
      if (ev.target.id === "reserva-paquete") {
        completarCostoDesdePaquete();
        actualizarMedida();
      }
      if (["reserva-checkout", "reserva-menus"].includes(ev.target.id)) {
        actualizarMedida();
      }
      if (["reserva-checkin", "reserva-checkout"].includes(ev.target.id)) {
        actualizarOpcionesUnidad();
        cargarOcupacion();
      }
      // Con 3 adultos en suite el costo de la estadía a medida es el de 3ra persona.
      if (ev.target.id === "reserva-adultos" && esMedidaSel()) {
        completarCostoDesdeCotizacion();
        renderCotizacion();
      }
      if (["reserva-buscar-salida", "reserva-buscar-estado", "reserva-buscar-pago"].includes(ev.target.id) && resultadosBusqueda.length) {
        renderResultados();
      }
      // El precio depende de la temporada del ingreso; al editar no se pisa el costo ya guardado.
      if (ev.target.id === "reserva-checkin") {
        actualizarOpcionesPaquete();
        if (!modoEdicion) completarCostoDesdePaquete();
        actualizarMedida();
      }
    });

    elContent().addEventListener("click", (ev) => {
      if (ev.target.id === "reserva-buscar-btn") {
        handleBuscar();
        return;
      }
      if (ev.target.id === "reserva-edicion-cancelar") {
        salirModoEdicion();
        return;
      }
      const item = ev.target.closest(".reserva-buscar-item");
      if (item) {
        cargarReservaParaEditar(item.dataset.id);
      }
    });

    elContent().addEventListener("keydown", (ev) => {
      if (ev.target.id === "reserva-buscar-nombre" && ev.key === "Enter") {
        ev.preventDefault();
        handleBuscar();
      }
    });
  }

  // Matrimonial + Individual y 3 Individuales solo existen en Suite Premium (3ra persona)
  const CAMAS = ["Matrimonial", "Individual"];
  const CAMAS_PREMIUM = ["Matrimonial + Individual", "3 Individuales"];

  function actualizarOpcionesCama(valorDeseado) {
    const tipoSel = document.getElementById("reserva-tipo-unidad");
    const camaSel = document.getElementById("reserva-tipo-cama");
    if (!tipoSel || !camaSel) return;
    const valor = (valorDeseado !== undefined ? valorDeseado : camaSel.value || "").trim();
    const opciones = tipoSel.value === "suite" ? [...CAMAS, ...CAMAS_PREMIUM] : [...CAMAS];
    // Un valor viejo cargado a mano se conserva para no perderlo al editar
    if (valor && !opciones.includes(valor) && valorDeseado !== undefined) opciones.push(valor);
    camaSel.innerHTML = `<option value="">Sin indicar</option>` +
      opciones.map(o => `<option value="${Utils.escapeHtml(o)}">${Utils.escapeHtml(o)}</option>`).join("");
    camaSel.value = opciones.includes(valor) ? valor : "";
  }

  function actualizarOpcionesUnidad() {
    const tipoSel = document.getElementById("reserva-tipo-unidad");
    const unidadSel = document.getElementById("reserva-unidad");
    if (!tipoSel || !unidadSel) return;
    const tipo = tipoSel.value;
    const valorPrevio = unidadSel.value || unidadIdAnterior || "";
    // Libres en las fechas del formulario (sin contar esta misma reserva al editar). Mientras no llegan las
    // reservas de esas fechas se usa el estado de hoy; n8n igual rechaza una unidad tomada en esas fechas.
    const ci = (document.getElementById("reserva-checkin") || {}).value || "";
    const co = (document.getElementById("reserva-checkout") || {}).value || "";
    const porFechas = ci && co && co > ci && ocupacionRango.clave === ci + "|" + co;
    let opciones = porFechas
      ? Utils.unidadesAsignables({ id: reservaEditId, checkin: ci, checkout: co, tipo_unidad: tipo }, unidadesDisponibles, ocupacionRango.suites)
        .filter(o => !o.upgrade).map(o => o.unidad)
      : unidadesDisponibles.filter(u => u.estado === "Lista" && u.tipo === tipo);
    if (unidadIdAnterior && !opciones.some(u => u.id === unidadIdAnterior)) {
      const actual = unidadesDisponibles.find(u => u.id === unidadIdAnterior && u.tipo === tipo);
      if (actual) opciones = [actual, ...opciones];
    }
    const hoy = Utils.todayISO();
    const texto = (u) => u.nombre + (porFechas && ci === hoy && u.estado && u.estado !== "Lista" ? ` — ${u.estado.toLowerCase()}` : "");
    unidadSel.innerHTML = `<option value="">Sin asignar (elegir después)</option>` +
      opciones.map(u => `<option value="${Utils.escapeHtml(u.id)}">${Utils.escapeHtml(texto(u))}</option>`).join("");
    if (opciones.some(u => u.id === valorPrevio)) unidadSel.value = valorPrevio;
  }

  async function cargarOcupacion() {
    const ci = (document.getElementById("reserva-checkin") || {}).value || "";
    const co = (document.getElementById("reserva-checkout") || {}).value || "";
    if (!ci || !co || co <= ci || ocupacionRango.clave === ci + "|" + co) return;
    try {
      const d = await Api.ocupacion(ci, co);
      ocupacionRango = { clave: ci + "|" + co, suites: d.suites || [] };
    } catch (err) {
      return;
    }
    actualizarOpcionesUnidad();
  }

  // Misma regla que el agente (cons_tarifas): temporada según el ingreso (o hoy), fuera de toda temporada = baja;
  // alta/baja usan su precio propio si está cargado, cualquier otra (media) el precio base.
  function temporadaIngreso() {
    const checkin = document.getElementById("reserva-checkin");
    const fecha = (checkin && checkin.value) || Utils.todayISO();
    const t = temporadasDisponibles.find(x => x.desde <= fecha && x.hasta >= fecha);
    return t ? t.nombre : "baja";
  }

  function precioPaquete(p, tipo, temporada) {
    const base = tipo === "cuarto" ? p.precio_cuarto : p.precio_suite;
    const propio = temporada === "alta" ? (tipo === "cuarto" ? p.precio_cuarto_alta : p.precio_suite_alta)
      : temporada === "baja" ? (tipo === "cuarto" ? p.precio_cuarto_baja : p.precio_suite_baja)
      : null;
    return propio != null ? propio : base;
  }

  function actualizarOpcionesPaquete() {
    const tipoSel = document.getElementById("reserva-tipo-unidad");
    const paqueteSel = document.getElementById("reserva-paquete");
    if (!tipoSel || !paqueteSel) return;
    const tipo = tipoSel.value;
    const temporada = temporadaIngreso();
    // El valor de cada opción es el código del paquete; la reserva guarda el nombre, así que el actual se busca por nombre.
    const opciones = paquetesDisponibles.map(p => {
      const precio = precioPaquete(p, tipo, temporada);
      const etiqueta = precio ? `${p.nombre} — ${Utils.formatMonto(precio)} (temp. ${temporada})` : p.nombre;
      return { valor: valorPaquete(p), nombre: p.nombre, etiqueta };
    });
    const actual = paqueteActual ? opciones.find(o => o.nombre === paqueteActual) : null;
    if (paqueteActual && !actual) {
      // Una estadía a medida ya guardada se conserva tal cual; para recotizarla se elige "Estadía a medida" de nuevo.
      const sufijo = /^Estadía a medida/.test(paqueteActual) ? "(actual)" : "(inactivo)";
      opciones.unshift({ valor: paqueteActual, nombre: paqueteActual, etiqueta: `${paqueteActual} ${sufijo}` });
    }
    opciones.push({ valor: MEDIDA, nombre: MEDIDA, etiqueta: "Estadía a medida (cotizar noches y menús)" });
    const valorPrevio = paqueteSel.value || (actual ? actual.valor : paqueteActual) || "";
    paqueteSel.innerHTML = `<option value="" disabled selected>Elegí un paquete…</option>` +
      opciones.map(o => `<option value="${Utils.escapeHtml(o.valor)}">${Utils.escapeHtml(o.etiqueta)}</option>`).join("");
    if (opciones.some(o => o.valor === valorPrevio)) paqueteSel.value = valorPrevio;
  }

  function valorPaquete(p) {
    return p.codigo || p.nombre;
  }

  // Selector de paquete del formulario múltiple: cada unidad lleva el mismo paquete.
  function opcionesPaqueteMultiple() {
    return `<option value="" disabled selected>Elegí un paquete…</option>` +
      paquetesDisponibles.map(p => `<option value="${Utils.escapeHtml(valorPaquete(p))}">${Utils.escapeHtml(p.nombre)}</option>`).join("");
  }

  // Solo al elegir paquete o cambiar el tipo: el costo sigue siendo editable a mano después.
  function completarCostoDesdePaquete() {
    const tipoSel = document.getElementById("reserva-tipo-unidad");
    const paqueteSel = document.getElementById("reserva-paquete");
    const costoInput = document.getElementById("reserva-costo");
    if (!tipoSel || !paqueteSel || !costoInput || !paqueteSel.value) return;
    const p = paquetesDisponibles.find(x => valorPaquete(x) === paqueteSel.value);
    if (!p) return;
    const precio = precioPaquete(p, tipoSel.value, temporadaIngreso());
    if (precio) costoInput.value = precio;
  }

  function esMedidaSel() {
    const sel = document.getElementById("reserva-paquete");
    return !!sel && sel.value === MEDIDA;
  }

  function datosMedida() {
    const val = (id) => (document.getElementById(id) || {}).value || "";
    const menus = parseInt(val("reserva-menus"), 10);
    return { tipo: val("reserva-tipo-unidad"), checkin: val("reserva-checkin"), checkout: val("reserva-checkout"), menus: Number.isFinite(menus) ? menus : 0 };
  }

  const claveMedida = (d) => [d.tipo, d.checkin, d.checkout, d.menus].join("|");

  // Muestra u oculta el bloque de estadía a medida y, si está elegida, la recotiza con los datos actuales.
  function actualizarMedida() {
    const bloque = document.getElementById("reserva-medida");
    if (!bloque) return;
    bloque.hidden = !esMedidaSel();
    if (bloque.hidden) { cotizacion = null; cotizacionSeq++; return; }
    const d = datosMedida();
    if (cotizacion && cotizacion.clave === claveMedida(d)) return;
    cotizarMedida(d);
  }

  async function cotizarMedida(d) {
    const seq = ++cotizacionSeq;
    cotizacion = null;
    if (!d.checkin || !d.checkout) { renderCotizacion("Completá ingreso y salida para cotizar."); return; }
    if (d.checkout <= d.checkin) { renderCotizacion("La salida debe ser posterior al ingreso."); return; }
    renderCotizacion("Cotizando…");
    try {
      const res = await Api.cotizar(d);
      if (seq !== cotizacionSeq) return; // llegó una cotización más nueva
      cotizacion = { ...res, clave: claveMedida(d) };
      if (res.ok) completarCostoDesdeCotizacion();
      renderCotizacion();
    } catch (err) {
      if (seq === cotizacionSeq) renderCotizacion(err.message);
    }
  }

  function totalCotizacion() {
    if (!cotizacion || !cotizacion.ok) return null;
    const adultos = parseInt((document.getElementById("reserva-adultos") || {}).value, 10) || 0;
    return cotizacion.tipo === "suite" && adultos >= 3 && cotizacion.total_3ra_persona ? cotizacion.total_3ra_persona : cotizacion.total;
  }

  // Igual que con los paquetes: la cotización completa el costo, que sigue siendo editable a mano.
  function completarCostoDesdeCotizacion() {
    const costoInput = document.getElementById("reserva-costo");
    const total = totalCotizacion();
    if (costoInput && total) costoInput.value = total;
  }

  function renderCotizacion(mensaje) {
    const box = document.getElementById("reserva-cotizacion");
    if (!box) return;
    const c = cotizacion;
    const error = mensaje ? null : (c && !c.ok ? c.error || "No se pudo cotizar." : null);
    box.classList.toggle("error", !!error || (!!mensaje && mensaje !== "Cotizando…"));
    if (mensaje || error || !c) { box.textContent = mensaje || error || ""; return; }
    const tercera = totalCotizacion() !== c.total;
    const fmt = Utils.formatMonto;
    box.innerHTML = `
      <strong>${Utils.escapeHtml(c.paquete)}</strong>
      <ul>${c.detalle.map(n => `<li>${Utils.escapeHtml(n.dia)} ${Utils.escapeHtml(n.fecha.split("-").reverse().join("/"))}: desayuno ${Utils.escapeHtml(n.desayuno)}</li>`).join("")}</ul>
      Alojamiento ${fmt(c.alojamiento)}${c.descuento_pct ? ` − ${c.descuento_pct}% = ${fmt(c.alojamiento_final)}` : ""}<br>
      ${c.menus ? `Menús: ${c.menus} × ${fmt(c.precio_menu)}${c.comidas && c.comidas.length ? ` (${Utils.escapeHtml(c.comidas.join(" o "))})` : ""}<br>` : ""}
      <strong>Total ${fmt(totalCotizacion())}</strong>${tercera ? " (con 3ra persona)" : c.total_3ra_persona ? ` · con 3ra persona ${fmt(c.total_3ra_persona)}` : ""}`;
  }

  async function handleBuscar() {
    const input = document.getElementById("reserva-buscar-nombre");
    const cont = document.getElementById("reserva-buscar-resultados");
    if (!input || !cont) return;
    const nombre = input.value.trim();
    // Sin texto: listado de reservas activas con salida desde hoy
    if (nombre.length === 1) {
      cont.innerHTML = `<p class="reserva-buscar-msg">Ingresá al menos 2 caracteres.</p>`;
      return;
    }
    cont.innerHTML = `<p class="reserva-buscar-msg">Buscando…</p>`;
    try {
      const res = await Api.buscarReservas(nombre);
      if (!res.ok) throw new Error(res.error || "No se pudo buscar.");
      resultadosBusqueda = res.reservas || [];
      listadoVigentes = !nombre;
      renderResultados();
    } catch (err) {
      cont.innerHTML = `<p class="reserva-buscar-msg error">${Utils.escapeHtml(err.message)}</p>`;
    }
  }

  function hoyARG() {
    return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }

  // "Sin pagar" sigue el criterio de las tarjetas de Ingresos: una cancelada no cuenta como sin pagar
  function pasaFiltroEstadoPago(r) {
    const estadoSel = document.getElementById("reserva-buscar-estado");
    const pagoSel = document.getElementById("reserva-buscar-pago");
    const estado = estadoSel ? estadoSel.value : "todos";
    const pago = pagoSel ? pagoSel.value : "todos";
    if (estado !== "todos" && r.estado !== estado) return false;
    if (pago === "pagado" && !r.pagado) return false;
    if (pago === "sin_pagar" && (r.pagado || r.estado === "Cancelada")) return false;
    return true;
  }

  // Suma al selector de estado los que traigan los datos y no estén en la lista fija (estados nuevos de Airtable)
  function completarOpcionesEstado() {
    const sel = document.getElementById("reserva-buscar-estado");
    if (!sel) return;
    const existentes = new Set(Array.from(sel.options).map(o => o.value));
    for (const r of resultadosBusqueda) {
      if (r.estado && !existentes.has(r.estado)) {
        existentes.add(r.estado);
        sel.insertAdjacentHTML("beforeend", `<option value="${Utils.escapeHtml(r.estado)}">${Utils.escapeHtml(r.estado)}</option>`);
      }
    }
  }

  function etiquetaPago(r) {
    if (r.estado === "Cancelada") return "";
    return ` <span class="badge ${r.pagado ? "badge-ok" : "badge-neutral"}">${r.pagado ? "Pagado" : "Sin pagar"}</span>`;
  }

  // Filtros por salida, estado y pago sobre lo ya buscado (el backend ordena por ingreso descendente, las vigentes vienen primero)
  function renderResultados() {
    const cont = document.getElementById("reserva-buscar-resultados");
    const filtroSel = document.getElementById("reserva-buscar-salida");
    if (!cont) return;
    completarOpcionesEstado();
    if (!resultadosBusqueda.length) {
      cont.innerHTML = `<p class="reserva-buscar-msg">${listadoVigentes ? "No hay reservas activas desde hoy." : "Sin resultados."}</p>`;
      return;
    }
    const soloVigentes = !filtroSel || filtroSel.value === "hoy";
    const hoy = hoyARG();
    const porSalida = soloVigentes ? resultadosBusqueda.filter(r => r.checkout && r.checkout >= hoy) : resultadosBusqueda;
    if (!porSalida.length) {
      const ocultas = resultadosBusqueda.length;
      cont.innerHTML = `<p class="reserva-buscar-msg">Sin reservas con salida desde hoy (${ocultas} anterior${ocultas === 1 ? "" : "es"}: elegí "Todas" para verlas).</p>`;
      return;
    }
    const visibles = porSalida.filter(pasaFiltroEstadoPago);
    if (!visibles.length) {
      const extra = listadoVigentes ? " El listado inicial no trae canceladas: buscá por nombre para verlas." : "";
      cont.innerHTML = `<p class="reserva-buscar-msg">Ninguna de las ${porSalida.length} reservas coincide con esos filtros.${extra}</p>`;
      return;
    }
    const filtrando = visibles.length !== porSalida.length;
    const titulo = listadoVigentes
      ? `<p class="reserva-buscar-msg">Reservas activas desde hoy (${filtrando ? `${visibles.length} de ${porSalida.length}` : visibles.length}). Escribí un nombre para buscar.</p>`
      : (filtrando ? `<p class="reserva-buscar-msg">${visibles.length} de ${porSalida.length} reservas.</p>` : "");
    cont.innerHTML = titulo + visibles.map(r => `
      <button type="button" class="reserva-buscar-item" data-id="${Utils.escapeHtml(r.id)}">
        <strong>${Utils.escapeHtml(r.nombre)}</strong> — ${Utils.escapeHtml(unidadLabel(r))} ·
        ${Utils.rangoFechas(r.checkin, r.checkout)} · ${Utils.escapeHtml(r.estado)}${etiquetaPago(r)}
      </button>`).join("");
  }

  // Si la reserva tiene unidad asignada se muestra su nombre; si no, el tipo (Suite Premium / Estándar)
  function unidadLabel(r) {
    const u = r.unidad_id && unidadesDisponibles.find(x => x.id === r.unidad_id);
    return (u && u.nombre) || Utils.tipoUnidadLabel(r.tipo_unidad) || "—";
  }

  function cargarReservaParaEditar(id) {
    const reserva = resultadosBusqueda.find(r => r.id === id);
    const form = document.getElementById("reserva-crear-form");
    if (!reserva || !form) return;

    modoEdicion = true;
    reservaEditId = reserva.id;
    unidadIdAnterior = reserva.unidad_id || null;
    paqueteActual = reserva.paquete || null;

    const tipoNorm = reserva.tipo_unidad && reserva.tipo_unidad.trim().toLowerCase().includes("cuarto") ? "cuarto" : "suite";

    form.querySelector("#reserva-nombre").value = reserva.nombre || "";
    form.querySelector("#reserva-tipo-unidad").value = tipoNorm;
    form.querySelector("#reserva-checkin").value = reserva.checkin || "";
    form.querySelector("#reserva-checkout").value = reserva.checkout || "";
    form.querySelector("#reserva-adultos").value = reserva.adultos || 2;
    opcionesEstadoEdicion(true);
    form.querySelector("#reserva-estado").value = reserva.estado || "Pendiente";
    form.querySelector("#reserva-telefono").value = reserva.telefono || "";
    actualizarOpcionesCama(reserva.tipo_cama || "");
    form.querySelector("#reserva-costo").value = reserva.costo != null ? reserva.costo : "";
    form.querySelector("#reserva-sena").value = reserva.monto_sena != null ? reserva.monto_sena : "";
    form.querySelector("#reserva-observaciones").value = reserva.observaciones || "";

    actualizarOpcionesUnidad();
    cargarOcupacion();
    // Sin esto quedaba elegido el paquete que hubiera en el formulario en vez del de la reserva.
    form.querySelector("#reserva-paquete").value = "";
    actualizarOpcionesPaquete();
    form.querySelector("#reserva-menus").value = 0;
    actualizarMedida();

    document.getElementById("reserva-edicion-nombre").textContent = reserva.nombre;
    document.getElementById("reserva-edicion-banner").hidden = false;
    document.getElementById("reserva-form-titulo").textContent = "Editar reserva";
    form.querySelector(".btn-crear-reserva").textContent = "Guardar cambios";

    document.getElementById("reserva-buscar-resultados").innerHTML = "";
    document.getElementById("reserva-buscar-nombre").value = "";

    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Alojado y Finalizada solo al editar: al crear, la reserva arranca Pendiente o Confirmada (o Cancelada).
  // Se agregan y quitan (no hidden) porque Safari de iOS no oculta <option hidden>.
  function opcionesEstadoEdicion(editando) {
    const sel = document.getElementById("reserva-estado");
    if (!sel) return;
    sel.querySelectorAll("option[data-solo-edicion]").forEach(o => o.remove());
    if (!editando) return;
    const cancelada = sel.querySelector('option[value="Cancelada"]');
    for (const est of ["Alojado", "Finalizada"]) {
      const o = document.createElement("option");
      o.value = est;
      o.textContent = est;
      o.dataset.soloEdicion = "1";
      sel.insertBefore(o, cancelada);
    }
  }

  function salirModoEdicion() {
    modoEdicion = false;
    reservaEditId = null;
    unidadIdAnterior = null;
    paqueteActual = null;

    const banner = document.getElementById("reserva-edicion-banner");
    if (banner) banner.hidden = true;

    const form = document.getElementById("reserva-crear-form");
    if (form) {
      opcionesEstadoEdicion(false);
      form.reset();
      form.querySelector(".btn-crear-reserva").textContent = "Crear reserva";
      const titulo = document.getElementById("reserva-form-titulo");
      if (titulo) titulo.textContent = "Nueva reserva";
      actualizarOpcionesUnidad();
      actualizarOpcionesPaquete();
      actualizarOpcionesCama("");
      actualizarMedida();
    }

    const resultados = document.getElementById("reserva-buscar-resultados");
    if (resultados) resultados.innerHTML = "";
    const inputBuscar = document.getElementById("reserva-buscar-nombre");
    if (inputBuscar && !inputBuscar.value.trim()) handleBuscar();
  }

  async function handleSubmit(form) {
    const btn = form.querySelector(".btn-crear-reserva");
    const editando = modoEdicion;

    const nombre = form.querySelector("#reserva-nombre").value.trim();
    const tipo_unidad = form.querySelector("#reserva-tipo-unidad").value;
    const checkin = form.querySelector("#reserva-checkin").value;
    const checkout = form.querySelector("#reserva-checkout").value;
    const adultos = parseInt(form.querySelector("#reserva-adultos").value, 10);
    const estado = form.querySelector("#reserva-estado").value;
    const telefono = form.querySelector("#reserva-telefono").value.trim();
    const tipo_cama = form.querySelector("#reserva-tipo-cama").value.trim();
    const paquete = form.querySelector("#reserva-paquete").value.trim();
    const costoRaw = form.querySelector("#reserva-costo").value;
    const senaRaw = form.querySelector("#reserva-sena").value;
    const observaciones = form.querySelector("#reserva-observaciones").value.trim();
    const unidadSel = form.querySelector("#reserva-unidad");
    const unidad_id = unidadSel.value;

    if (!nombre || !checkin || !checkout || !adultos || adultos < 1 || !telefono) {
      alert("Completá nombre, ingreso, salida, adultos y teléfono.");
      return;
    }
    if (telefono.replace(/\D/g, "").length < 8) {
      alert("El teléfono no parece válido. Ingresalo con código de área, ej: 5493876123456.");
      return;
    }
    if (checkout <= checkin) {
      alert("La salida debe ser posterior al ingreso.");
      return;
    }
    // Toda reserva lleva paquete; solo se puede guardar sin paquete al cancelar o en un bloqueo sin huéspedes.
    const exentoPaquete = editando && (estado === "Cancelada" || /^\[sin huéspedes\]/i.test(observaciones));
    if (!paquete && !exentoPaquete) {
      alert("Elegí un paquete de la lista.");
      return;
    }
    // La estadía a medida se guarda solo con una cotización válida de los datos que están en el formulario.
    const medida = paquete === MEDIDA;
    const dMedida = medida ? datosMedida() : null;
    if (medida && !(cotizacion && cotizacion.ok && cotizacion.clave === claveMedida(dMedida))) {
      alert(cotizacion && !cotizacion.ok && cotizacion.clave === claveMedida(dMedida)
        ? cotizacion.error || "No se puede armar una estadía a medida con esos datos."
        : "Esperá a que termine la cotización de la estadía a medida.");
      return;
    }

    const unidadTexto = unidad_id ? unidadSel.options[unidadSel.selectedIndex].textContent : "sin asignar";
    const resumen = `Huésped: ${nombre}\n` +
      `Unidad: ${tipo_unidad === "suite" ? "Suite Premium" : "Suite Estándar"} (${unidadTexto})\n` +
      `Fechas: ${Utils.rangoFechas(checkin, checkout)}\n` +
      `Adultos: ${adultos}\n` +
      `Estado: ${estado}` +
      (medida ? `\nPaquete: ${cotizacion.paquete}` : "");
    const pregunta = editando ? "¿Confirmás guardar los cambios de esta reserva?" : "¿Confirmás crear esta reserva?";
    if (!confirm(`${pregunta}\n\n${resumen}`)) return;

    const datosBase = {
      nombre, tipo_unidad, checkin, checkout, adultos, estado,
      telefono: telefono || undefined,
      tipo_cama: tipo_cama || undefined,
      paquete: paquete || undefined,
      costo: costoRaw !== "" ? Number(costoRaw) : undefined,
      monto_sena: senaRaw !== "" ? Number(senaRaw) : undefined,
      observaciones: observaciones || undefined,
      unidad_id: unidad_id || undefined,
      ...(medida ? { menus: dMedida.menus, nota_medida: cotizacion.nota } : {})
    };

    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = editando ? "Guardando…" : "Creando…";
    try {
      const res = await conCupo((forzar) => editando
        ? Api.editarReserva({
          ...datosBase,
          ...forzar,
          reserva_id: reservaEditId,
          unidad_id_anterior: unidadIdAnterior || "",
          paquete_anterior: paqueteActual || ""
        })
        : Api.crearReserva({ ...datosBase, ...forzar }));
      if (!res.ok) throw new Error(res.error || (editando ? "No se pudo guardar la reserva." : "No se pudo crear la reserva."));

      let msg = editando ? "Reserva actualizada correctamente." : "Reserva creada correctamente.";
      if (editando) {
        if (res.unidad_actualizada === false) {
          msg += " " + (res.error || "No se pudo actualizar la unidad asignada, revisá el estado manualmente.");
        }
      } else {
        if (unidad_id && !res.unidad_asignada) {
          msg += " " + (res.error || "No se pudo marcar la unidad como ocupada, revisá el estado de la unidad manualmente.");
        }
        if (res.bienvenida === "enviada") msg += "\n\nSe le envió al huésped el mensaje de bienvenida por WhatsApp.";
        else if (res.bienvenida === "error") msg += "\n\nNo se pudo enviar el mensaje de bienvenida por WhatsApp.";
      }
      alert(msg);
      salirModoEdicion();
      form.reset();
      await render();
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = editando ? "Guardar cambios" : textoOriginal;
    }
  }

  // Cupos por fecha (Configuración → Cupos por fecha): si la reserva queda fuera de cupo, n8n avisa y solo un
  // Administrador puede guardarla igual (se reenvía con forzar). Al resto le llega el error como cualquier otro.
  async function conCupo(enviar) {
    const res = await enviar({});
    if (res && !res.ok && res.fuera_cupo && res.puede_forzar &&
        confirm(`${res.error}\n\nComo Administrador podés guardarla igual. ¿La guardás fuera de cupo?`)) {
      return enviar({ forzar: true });
    }
    return res;
  }

  // Varias unidades con las mismas fechas (reemplaza al /bloquear de WhatsApp): una reserva por unidad,
  // sin WhatsApp ni cambio de estado de la unidad. El backend omite las que ya tienen reserva en esas fechas.
  async function handleSubmitMultiple(form) {
    const btn = form.querySelector(".btn-crear-reserva");
    const seleccion = [...form.querySelectorAll(".multi-unidad:checked")];
    const unidad_ids = seleccion.map(cb => cb.value);
    const nombre = form.querySelector("#multi-nombre").value.trim();
    const checkin = form.querySelector("#multi-checkin").value;
    const checkout = form.querySelector("#multi-checkout").value;
    const adultos = parseInt(form.querySelector("#multi-adultos").value, 10) || 1;
    const estado = form.querySelector("#multi-estado").value;
    const telefono = form.querySelector("#multi-telefono").value.trim();
    const observaciones = form.querySelector("#multi-observaciones").value.trim();
    const sin_huespedes = form.querySelector("#multi-sin-huespedes").checked;
    const paquete = sin_huespedes ? "" : form.querySelector("#multi-paquete").value.trim();

    if (!unidad_ids.length) { alert("Elegí al menos una unidad."); return; }
    if (!nombre || !checkin || !checkout) { alert("Completá nombre o motivo, ingreso y salida."); return; }
    if (checkout <= checkin) { alert("La salida debe ser posterior al ingreso."); return; }
    if (!sin_huespedes && !paquete) { alert("Elegí un paquete (o tildá \"Sin huéspedes\" si es un bloqueo)."); return; }

    const nombresUnidades = seleccion.map(cb => cb.dataset.nombre).join(", ");
    const resumen = `Nombre: ${nombre}\nUnidades (${unidad_ids.length}): ${nombresUnidades}\n` +
      `Fechas: ${Utils.rangoFechas(checkin, checkout)}\nEstado: ${estado}` +
      (paquete ? `\nPaquete: ${form.querySelector("#multi-paquete").selectedOptions[0].textContent}` : "") +
      (sin_huespedes ? "\nSin huéspedes: el termo no se prende" : "");
    if (!confirm(`¿Confirmás crear ${unidad_ids.length === 1 ? "esta reserva" : `estas ${unidad_ids.length} reservas`}?\n\n${resumen}`)) return;

    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Creando…";
    try {
      const res = await conCupo((forzar) => Api.crearReservasMultiples({
        unidad_ids, nombre, checkin, checkout, adultos, estado,
        telefono: telefono || undefined,
        observaciones: observaciones || undefined,
        paquete: paquete || undefined,
        sin_huespedes,
        ...forzar
      }));
      const creadas = res.creadas || [];
      const omitidas = res.omitidas || [];
      let msg = res.ok
        ? `Se ${creadas.length === 1 ? "creó 1 reserva" : `crearon ${creadas.length} reservas`}: ${creadas.map(c => c.unidad).join(", ")}.`
        : (res.error || "No se pudieron crear las reservas.");
      if (omitidas.length) {
        msg += `\n\nNo se crearon (${omitidas.length}):\n` + omitidas.map(o => `• ${o.unidad}: ${o.motivo}`).join("\n");
      }
      alert(msg);
      if (res.ok) {
        form.reset();
        const campoPaquete = form.querySelector("#multi-paquete-campo");
        if (campoPaquete) campoPaquete.hidden = false;
        form.closest("details").open = false;
      }
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  }

  function multipleHtml() {
    const orden = { suite: 0, cuarto: 1 };
    const unidades = [...unidadesDisponibles].sort((a, b) =>
      (orden[a.tipo] ?? 2) - (orden[b.tipo] ?? 2) || String(a.nombre).localeCompare(String(b.nombre)));
    const checks = unidades.map(u => `
      <label class="checkbox-inline">
        <input type="checkbox" class="multi-unidad" value="${Utils.escapeHtml(u.id)}" data-nombre="${Utils.escapeHtml(u.nombre)}">
        ${Utils.escapeHtml(u.nombre)}
      </label>`).join("");
    return `
      <details class="reserva-multiple">
        <summary>Reservas múltiples / bloquear unidades</summary>
        <form id="reserva-multiple-form" class="reserva-form">
          <p class="reserva-buscar-msg">Crea una reserva por cada unidad elegida, con las mismas fechas. Sirve para grupos o para bloquear unidades (mantenimiento, uso propio): el agente no las ofrece en esas fechas. No se envía WhatsApp y las unidades que ya tienen reserva se saltean.</p>

          <div class="form-field">
            <label>Unidades *</label>
            <div class="checkbox-group">
              <label class="checkbox-inline"><input type="checkbox" id="multi-todas"> <strong>Todas</strong></label>
              ${checks}
            </div>
          </div>

          <div class="form-field">
            <label for="multi-nombre">Nombre o motivo *</label>
            <input type="text" id="multi-nombre" placeholder="Ej: BLOQUEADO - mantenimiento, o Grupo Pérez" required>
          </div>

          <div class="form-row">
            <div class="form-field">
              <label for="multi-checkin">Ingreso *</label>
              <input type="date" id="multi-checkin" required>
            </div>
            <div class="form-field">
              <label for="multi-checkout">Salida *</label>
              <input type="date" id="multi-checkout" required>
            </div>
          </div>

          <div class="form-row">
            <div class="form-field">
              <label for="multi-adultos">Adultos por unidad</label>
              <input type="number" id="multi-adultos" inputmode="numeric" min="1" value="1">
            </div>
            <div class="form-field">
              <label for="multi-estado">Estado</label>
              <select id="multi-estado">
                <option value="Confirmada" selected>Confirmada</option>
                <option value="Pendiente">Pendiente</option>
              </select>
            </div>
          </div>

          <div class="form-field">
            <label for="multi-telefono">Teléfono (opcional)</label>
            <input type="tel" id="multi-telefono" placeholder="Ej: 5493876123456">
          </div>

          <div class="form-field">
            <label for="multi-observaciones">Observaciones</label>
            <textarea id="multi-observaciones"></textarea>
          </div>

          <div class="form-field">
            <label class="checkbox-inline"><input type="checkbox" id="multi-sin-huespedes"> Sin huéspedes (mantenimiento / uso propio): no prender el termo</label>
          </div>

          <div class="form-field" id="multi-paquete-campo">
            <label for="multi-paquete">Paquete * (el mismo para cada unidad)</label>
            <select id="multi-paquete">${opcionesPaqueteMultiple()}</select>
          </div>

          <button type="submit" class="btn-crear-reserva">Crear reservas</button>
        </form>
      </details>`;
  }

  function formHtml() {
    return `
      <div class="reserva-buscar">
        <div class="reserva-buscar-fila">
          <div class="form-field">
            <label for="reserva-buscar-nombre">Buscar reserva existente (por nombre)</label>
            <input type="text" id="reserva-buscar-nombre" placeholder="Ej: Juan Pérez">
          </div>
          <div class="form-field reserva-buscar-salida">
            <label for="reserva-buscar-salida">Salida</label>
            <select id="reserva-buscar-salida">
              <option value="hoy" selected>Desde hoy</option>
              <option value="todas">Todas</option>
            </select>
          </div>
          <button type="button" id="reserva-buscar-btn" class="btn-secundario">Buscar</button>
        </div>
        <div class="reserva-buscar-fila reserva-buscar-filtros">
          <div class="form-field">
            <label for="reserva-buscar-estado">Estado</label>
            <select id="reserva-buscar-estado">
              <option value="todos" selected>Todos</option>
              <option value="Confirmada">Confirmada</option>
              <option value="Pendiente">Pendiente</option>
              <option value="Alojado">Alojado</option>
              <option value="Finalizada">Finalizada</option>
              <option value="Cancelada">Cancelada</option>
            </select>
          </div>
          <div class="form-field">
            <label for="reserva-buscar-pago">Pago</label>
            <select id="reserva-buscar-pago">
              <option value="todos" selected>Todos</option>
              <option value="pagado">Pagado</option>
              <option value="sin_pagar">Sin pagar</option>
            </select>
          </div>
        </div>
        <div id="reserva-buscar-resultados" class="reserva-buscar-resultados"></div>
      </div>

      <h2 id="reserva-form-titulo" class="reserva-form-titulo">Nueva reserva</h2>

      <div id="reserva-edicion-banner" class="reserva-edicion-banner" hidden>
        <span>Editando la reserva de <strong id="reserva-edicion-nombre"></strong></span>
        <button type="button" id="reserva-edicion-cancelar" class="btn-secundario">Cancelar edición / Nueva reserva</button>
      </div>

      <form id="reserva-crear-form" class="reserva-form">
        <div class="form-field">
          <label for="reserva-nombre">Nombre del huésped *</label>
          <input type="text" id="reserva-nombre" required>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reserva-tipo-unidad">Tipo de unidad *</label>
            <select id="reserva-tipo-unidad" required>
              <option value="suite">Suite Premium</option>
              <option value="cuarto">Suite Estándar</option>
            </select>
          </div>
          <div class="form-field">
            <label for="reserva-unidad">Unidad (opcional)</label>
            <select id="reserva-unidad">
              <option value="">Sin asignar (elegir después)</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reserva-checkin">Ingreso *</label>
            <input type="date" id="reserva-checkin" required>
          </div>
          <div class="form-field">
            <label for="reserva-checkout">Salida *</label>
            <input type="date" id="reserva-checkout" required>
          </div>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reserva-adultos">Adultos *</label>
            <input type="number" id="reserva-adultos" inputmode="numeric" min="1" value="2" required>
          </div>
          <div class="form-field">
            <label for="reserva-estado">Estado *</label>
            <select id="reserva-estado" required>
              <option value="Pendiente">Pendiente</option>
              <option value="Confirmada" selected>Confirmada</option>
              <option value="Cancelada">Cancelada</option>
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="reserva-telefono">Teléfono *</label>
          <input type="tel" id="reserva-telefono" placeholder="Ej: 5493876123456" required>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reserva-tipo-cama">Tipo de cama</label>
            <select id="reserva-tipo-cama">
              <option value="">Sin indicar</option>
              <option value="Matrimonial">Matrimonial</option>
              <option value="Individual">Individual</option>
              <option value="Matrimonial + Individual">Matrimonial + Individual</option>
              <option value="3 Individuales">3 Individuales</option>
            </select>
          </div>
          <div class="form-field">
            <label for="reserva-paquete">Paquete *</label>
            <select id="reserva-paquete">
              <option value="" disabled selected>Elegí un paquete…</option>
            </select>
          </div>
        </div>

        <div id="reserva-medida" class="reserva-medida form-field" hidden>
          <div class="form-row">
            <div class="form-field">
              <label for="reserva-menus">Menús para dos</label>
              <input type="number" id="reserva-menus" inputmode="numeric" min="0" max="20" value="0">
            </div>
          </div>
          <div id="reserva-cotizacion" class="reserva-cotizacion" aria-live="polite"></div>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reserva-costo">Costo</label>
            <input type="number" id="reserva-costo" inputmode="numeric" min="0" placeholder="$">
          </div>
          <div class="form-field">
            <label for="reserva-sena">Seña</label>
            <input type="number" id="reserva-sena" inputmode="numeric" min="0" placeholder="$">
          </div>
        </div>

        <div class="form-field">
          <label for="reserva-observaciones">Observaciones</label>
          <textarea id="reserva-observaciones"></textarea>
        </div>

        <button type="submit" class="btn-crear-reserva">Crear reserva</button>
      </form>

      ${multipleHtml()}`;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    modoEdicion = false;
    reservaEditId = null;
    unidadIdAnterior = null;
    paqueteActual = null;
    resultadosBusqueda = [];
    try {
      const [limpieza, paquetes] = await Promise.all([Api.limpieza(), Api.paquetes()]);
      unidadesDisponibles = limpieza.unidades || [];
      paquetesDisponibles = paquetes.paquetes || [];
      temporadasDisponibles = paquetes.temporadas || [];
      elEstado().textContent = "";
      elContent().innerHTML = formHtml();
      actualizarOpcionesUnidad();
      actualizarOpcionesPaquete();
      handleBuscar(); // listado inicial: reservas activas desde hoy
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
