const ViewCheckins = (() => {
  const elEstado = () => document.getElementById("checkins-estado");
  const elContent = () => document.getElementById("checkins-content");

  let rangoModo = "semana"; // 'semana' | 'mes' | 'personalizado'
  let diasPersonalizado = 14;
  let listenersAttached = false;
  // Filtros de la lista (se aplican sobre lo ya cargado, sin volver a pedir datos)
  let filtroEstado = "todos"; // 'todos' | un estado de Reservas_Suites
  let filtroPago = "todos";   // 'todos' | 'pagado' | 'sin_pagar'
  let ultimo = null;          // { checkins, unidades, reservas } de la última carga
  const ESTADOS_FIJOS = ["Confirmada", "Pendiente", "Cancelada"];

  function calcularRango(modo, dias) {
    const desde = Utils.todayISO();
    const n = modo === "semana" ? 7 : modo === "mes" ? 30 : dias;
    const hasta = Utils.addDays(desde, n - 1);
    return { desde, hasta };
  }

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    elContent().addEventListener("change", (ev) => {
      const sel = ev.target.closest(".filtro-reserva");
      if (!sel) return;
      if (sel.name === "estado") filtroEstado = sel.value;
      if (sel.name === "pago") filtroPago = sel.value;
      pintar();
    });
    elContent().addEventListener("click", async (ev) => {
      const btnRango = ev.target.closest(".rango-tab");
      if (btnRango) {
        const modo = btnRango.dataset.modo;
        if (modo === "personalizado") {
          const form = document.getElementById("checkins-personalizado-form");
          form.hidden = !form.hidden;
          if (!form.hidden) form.querySelector(".input-adultos").focus();
          return;
        }
        rangoModo = modo;
        render();
        return;
      }
      const btnAplicar = ev.target.closest("#checkins-btn-aplicar");
      if (btnAplicar) {
        const input = document.getElementById("checkins-input-dias");
        const dias = parseInt(input.value) || 0;
        if (dias <= 0) {
          input.focus();
          return;
        }
        diasPersonalizado = dias;
        rangoModo = "personalizado";
        render();
        return;
      }
      const btnAsignar = ev.target.closest(".btn-asignar");
      if (btnAsignar) {
        await handleAsignar(btnAsignar);
        return;
      }
      const btnPagar = ev.target.closest(".btn-pagar");
      if (btnPagar) {
        await handlePagar(btnPagar);
        return;
      }
      const btnCambiar = ev.target.closest(".btn-cambiar-unidad");
      if (btnCambiar) {
        const bloque = btnCambiar.closest(".card-cambiar");
        bloque.hidden = true;
        const sel = bloque.nextElementSibling;
        sel.hidden = false;
        sel.querySelector(".select-unidad").focus();
        return;
      }
      if (ev.target.closest(".card-walkin-form") || ev.target.closest(".card-asignar") || ev.target.closest(".card-cambiar") || ev.target.closest(".card-pagar")) return;
      const card = ev.target.closest(".card-clickable");
      if (!card) return;
      const detalle = card.querySelector(".card-detail");
      if (!detalle) return;
      detalle.hidden = !detalle.hidden;
    });
  }

  async function handleAsignar(btn) {
    const reservaId = btn.dataset.reservaId;
    const wrapper = btn.closest(".card-asignar");
    const select = wrapper.querySelector(".select-unidad");
    const unidadId = select.value;
    if (!unidadId) {
      select.focus();
      return;
    }
    if (!Utils.confirmarCambioUnidad(btn, select)) return;
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    select.disabled = true;
    btn.textContent = btn.dataset.unidadActual !== undefined ? "Cambiando…" : "Asignando…";
    try {
      const res = await Api.asignar(reservaId, unidadId);
      if (!res.ok) throw new Error(res.error || "No se pudo asignar la unidad.");
      await render();
    } catch (err) {
      btn.disabled = false;
      select.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  async function handlePagar(btn) {
    const reservaId = btn.dataset.reservaId;
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Marcando…";
    try {
      const res = await Api.pagar(reservaId);
      if (!res.ok) throw new Error(res.error || "No se pudo marcar el pago.");
      await render();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  function cardCheckin(r, unidades = [], reservas = []) {
    const estado = Utils.estadoReservaSuite(r);
    const unidad = r.sin_asignar ? "sin asignar" : (r.unidad || "—");
    const subPartes = [unidad];
    if (r.tipo_unidad) subPartes.push(Utils.tipoUnidadLabel(r.tipo_unidad));
    if (r.adultos) subPartes.push(`${r.adultos} ad.`);
    const cama = Utils.camaLabel(r);
    if (cama) subPartes.push(cama);
    if (r.paquete) subPartes.push(r.paquete);
    const sub = subPartes.map(Utils.escapeHtml).join(" · ");

    const filas = [];
    if (r.tipo_unidad) filas.push(["Tipo de unidad", Utils.escapeHtml(Utils.tipoUnidadLabel(r.tipo_unidad))]);
    if (r.paquete) filas.push(["Paquete", Utils.escapeHtml(r.paquete)]);
    if (r.costo !== null && r.costo !== undefined) filas.push(["Costo", Utils.escapeHtml(Utils.formatMonto(r.costo))]);
    if (r.monto_sena) filas.push(["Seña", Utils.escapeHtml(Utils.formatMonto(r.monto_sena))]);
    filas.push(...Utils.filasCobro(r));
    if (r.tipo_cama) filas.push(["Tipo de cama", Utils.escapeHtml(r.tipo_cama)]);
    if (r.observaciones && r.observaciones.trim()) filas.push(["Observaciones", Utils.escapeHtml(r.observaciones)]);

    const tieneDetalle = filas.length > 0;
    const detalle = tieneDetalle
      ? `<div class="card-detail" hidden>${filas.map(([label, val]) => `<div class="card-detail-label">${label}</div><div>${val}</div>`).join("")}</div>`
      : "";

    const asignar = Utils.bloqueAsignar(r, unidades, reservas);
    // Horario que avisó el huésped por WhatsApp (aviso_horario_llegada); solo para ingresos de hoy en adelante
    const llegada = (r.hora_llegada && r.checkin >= Utils.todayISO())
      ? `<div class="card-sub card-llegada">🕒 Llegada: ${Utils.escapeHtml(r.hora_llegada)}</div>`
      : "";

    return `
      <div class="card${tieneDetalle ? " card-clickable" : ""}">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${Utils.escapeHtml(r.huesped || "Sin nombre")}${tieneDetalle ? ' <span class="card-info-icon">ⓘ</span>' : ""}</div>
            <div class="card-sub">${Utils.escapeHtml(Utils.rangoFechas(r.checkin, r.checkout))}</div>
            <div class="card-sub">${sub}</div>
            ${llegada}
            ${Utils.lineaConsumos(r)}
          </div>
          <div class="card-meta">
            <span class="badge ${Utils.badgeClaseReserva(estado)}">${Utils.escapeHtml(estado || "—")}</span>
            ${estado !== "Cancelada" ? `<div class="badge-pagado"><span class="badge ${r.pagado ? "badge-ok" : "badge-neutral"}">${r.pagado ? "Pagado" : "Sin pagar"}</span></div>` : ""}
          </div>
        </div>
        ${detalle}
        ${asignar}
        ${(!r.pagado && estado !== "Cancelada") ? `<div class="card-pagar"><button type="button" class="btn-pagar" data-reserva-id="${Utils.escapeHtml(r.id)}">Marcar como pagado</button></div>` : ""}
      </div>`;
  }

  function agruparPorDia(reservas) {
    const porDia = new Map();
    for (const r of reservas) {
      if (!porDia.has(r.checkin)) porDia.set(r.checkin, []);
      porDia.get(r.checkin).push(r);
    }
    return Array.from(porDia.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }

  function toolbarRango() {
    return `
      <div class="rango-tabs">
        <button type="button" class="rango-tab${rangoModo === "semana" ? " active" : ""}" data-modo="semana">Semana</button>
        <button type="button" class="rango-tab${rangoModo === "mes" ? " active" : ""}" data-modo="mes">Mes</button>
        <button type="button" class="rango-tab${rangoModo === "personalizado" ? " active" : ""}" data-modo="personalizado">Personalizado</button>
      </div>
      <div id="checkins-personalizado-form" class="card-walkin-form" hidden>
        <input type="number" class="input-adultos" id="checkins-input-dias" inputmode="numeric" min="1" value="${diasPersonalizado}" placeholder="Días">
        <button type="button" id="checkins-btn-aplicar" class="btn-walkin-confirmar">Aplicar</button>
      </div>`;
  }

  function toolbarFiltros(checkins) {
    // Estados fijos + cualquier otro que traigan los datos (por si se agregan estados nuevos en Airtable)
    const estados = [...ESTADOS_FIJOS];
    for (const r of checkins) {
      const e = Utils.estadoReservaSuite(r);
      if (e && !estados.includes(e)) estados.push(e);
    }
    const opt = (valor, texto, actual) => `<option value="${Utils.escapeHtml(valor)}"${valor === actual ? " selected" : ""}>${Utils.escapeHtml(texto)}</option>`;
    return `
      <div class="filtros-reserva">
        <label>Estado
          <select class="filtro-reserva" name="estado">
            ${opt("todos", "Todos", filtroEstado)}${estados.map(e => opt(e, e, filtroEstado)).join("")}
          </select>
        </label>
        <label>Pago
          <select class="filtro-reserva" name="pago">
            ${opt("todos", "Todos", filtroPago)}${opt("pagado", "Pagado", filtroPago)}${opt("sin_pagar", "Sin pagar", filtroPago)}
          </select>
        </label>
      </div>`;
  }

  function pasaFiltros(r) {
    const estado = Utils.estadoReservaSuite(r);
    if (filtroEstado !== "todos" && estado !== filtroEstado) return false;
    // "Sin pagar" sigue el mismo criterio que la etiqueta de la tarjeta: las canceladas no cuentan
    if (filtroPago === "pagado" && !r.pagado) return false;
    if (filtroPago === "sin_pagar" && (r.pagado || estado === "Cancelada")) return false;
    return true;
  }

  function pintar() {
    if (!ultimo) return;
    const { checkins, unidades, reservas } = ultimo;
    const visibles = checkins.filter(pasaFiltros);
    const grupos = agruparPorDia(visibles);
    const filtrando = filtroEstado !== "todos" || filtroPago !== "todos";
    const resumen = filtrando ? `<div class="filtros-resumen">${visibles.length} de ${checkins.length} reservas</div>` : "";
    const contenido = grupos.length
      ? grupos.map(([fecha, items]) =>
          `<div class="section-title">${Utils.escapeHtml(Utils.fechaLarga(fecha))}</div>${items.map(r => cardCheckin(r, unidades, reservas)).join("")}`
        ).join("")
      : `<div class="empty-msg">${filtrando ? "Ninguna reserva con esos filtros en este período." : "Sin ingresos en este período."}</div>`;
    elContent().innerHTML = toolbarRango() + toolbarFiltros(checkins) + resumen + contenido;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    try {
      const { desde, hasta } = calcularRango(rangoModo, diasPersonalizado);
      const [data, limpieza] = await Promise.all([Api.ocupacion(desde, hasta), Api.limpieza()]);
      const unidades = limpieza.unidades || [];
      const checkins = (data.suites || [])
        .filter(r => r.checkout >= desde && r.checkin <= hasta)
        .sort((a, b) => a.checkin.localeCompare(b.checkin) || (a.huesped || "").localeCompare(b.huesped || ""));

      // Para ofrecer solo unidades libres hacen falta todas las reservas que tocan la estadía de cada reserva
      // con selector (sin asignar o para cambiar de unidad), que puede salirse del rango mostrado.
      const conSelector = checkins.filter(r => r.estado !== "Cancelada");
      let reservas = data.suites || [];
      if (conSelector.length) {
        const ini = conSelector.reduce((m, r) => (r.checkin < m ? r.checkin : m), desde);
        const fin = conSelector.reduce((m, r) => (r.checkout && r.checkout > m ? r.checkout : m), hasta);
        if (ini < desde || fin > hasta) reservas = (await Api.ocupacion(ini, fin)).suites || [];
      }

      ultimo = { checkins, unidades, reservas };
      elEstado().textContent = "";
      pintar();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
