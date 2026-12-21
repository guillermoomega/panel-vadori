const ViewCuentaCorriente = (() => {
  const elEstado = () => document.getElementById("cuenta-corriente-estado");
  const elContent = () => document.getElementById("cuenta-corriente-content");

  let rangoOverride = null; // { desde, hasta } en YYYY-MM-DD, o null = rango por defecto del backend
  let proveedorFiltro = null; // nombre exacto del proveedor, o null = todos
  let estadoFiltro = "vencidas"; // "vencidas" | "no_vencidas" | "pagadas" | null = todas las pendientes — arranca en "vencidas" por defecto
  let busqueda = ""; // texto libre: proveedor, descripción, categoría, negocio o monto
  let selectedIds = new Set();
  let ultimaData = null;
  let listenersAttached = false;
  // Transferencias Credicoop (solo Administrador): id de comprobante → última transferencia que lo incluye
  let transPorComp = new Map();
  let enviando = false;

  const TRANS_ACTIVAS = new Set(["Preparando", "Verificar", "Enviada a la firma"]);
  const esAdmin = () => window.PANEL_ROL === "Administrador";

  // Consulta el estado en el banco y trae las transferencias recientes. Si falla (rol sin permiso,
  // banco caído) la vista sigue igual: el backend igual bloquea pagar dos veces el mismo comprobante.
  async function cargarTransferencias() {
    if (!esAdmin()) return;
    try {
      const res = await Api.credicoopSeguimiento();
      const mapa = new Map();
      // vienen de la más nueva a la más vieja: queda la última de cada comprobante
      for (const t of (res && res.transferencias) || []) {
        for (const id of t.comprobantes || []) if (!mapa.has(id)) mapa.set(id, t);
      }
      transPorComp = mapa;
      for (const [id, t] of mapa) if (TRANS_ACTIVAS.has(t.estado)) selectedIds.delete(id);
      rerenderLocal();
    } catch (_) {
      // sin datos del banco: se muestra la lista sin estado de transferencias
    }
  }

  const transActiva = c => { const t = transPorComp.get(c.id); return t && TRANS_ACTIVAS.has(t.estado) ? t : null; };

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    attachInput();
    elContent().addEventListener("click", async (ev) => {
      const btnToggle = ev.target.closest("#cc-btn-rango");
      if (btnToggle) {
        const form = document.getElementById("cc-rango-form");
        form.hidden = !form.hidden;
        return;
      }
      const btnAplicar = ev.target.closest("#cc-btn-aplicar");
      if (btnAplicar) {
        const desde = document.getElementById("cc-input-desde").value;
        const hasta = document.getElementById("cc-input-hasta").value;
        if (!desde || !hasta) return;
        rangoOverride = { desde, hasta };
        render();
        return;
      }
      const btnReset = ev.target.closest("#cc-btn-reset");
      if (btnReset) {
        rangoOverride = null;
        render();
        return;
      }
      const btnProveedor = ev.target.closest("#cc-btn-proveedor");
      if (btnProveedor) {
        const form = document.getElementById("cc-proveedor-form");
        form.hidden = !form.hidden;
        return;
      }
      const btnProveedorReset = ev.target.closest("#cc-btn-proveedor-reset");
      if (btnProveedorReset) {
        proveedorFiltro = null;
        rerenderLocal();
        return;
      }
      const btnEstado = ev.target.closest("#cc-btn-estado");
      if (btnEstado) {
        const form = document.getElementById("cc-estado-form");
        form.hidden = !form.hidden;
        return;
      }
      const btnEstadoReset = ev.target.closest("#cc-btn-estado-reset");
      if (btnEstadoReset) {
        const eraPagadas = estadoFiltro === "pagadas";
        estadoFiltro = null;
        if (eraPagadas) render(); else rerenderLocal();
        return;
      }
      const btnPagarSel = ev.target.closest("#cc-btn-pagar-seleccionados");
      if (btnPagarSel) {
        await handleMarcarPagadoBulk();
        return;
      }
      const btnTransferir = ev.target.closest("#cc-btn-transferir");
      if (btnTransferir) {
        await handleTransferir(btnTransferir);
        return;
      }
      const btnMarcar = ev.target.closest(".btn-marcar-pagado");
      if (btnMarcar) {
        await handleMarcarPagado(btnMarcar);
        return;
      }
      const btnConstancia = ev.target.closest(".cc-btn-constancia");
      if (btnConstancia) {
        await handleReenviarConstancia(btnConstancia);
        return;
      }
      if (ev.target.closest(".card-detail a")) return;
      const card = ev.target.closest(".card-clickable");
      if (card && !ev.target.closest(".card-marcar-pagado") && !ev.target.closest(".card-check")) {
        const detalle = card.querySelector(".card-detail");
        if (detalle) detalle.hidden = !detalle.hidden;
      }
    });

    elContent().addEventListener("change", (ev) => {
      const selProveedor = ev.target.closest("#cc-select-proveedor");
      if (selProveedor) {
        proveedorFiltro = selProveedor.value || null;
        rerenderLocal();
        return;
      }
      const selEstado = ev.target.closest("#cc-select-estado");
      if (selEstado) {
        const antes = estadoFiltro === "pagadas";
        estadoFiltro = selEstado.value || null;
        // Pendientes y pagadas vienen de consultas distintas del backend.
        if (antes !== (estadoFiltro === "pagadas")) {
          proveedorFiltro = null;
          selectedIds.clear();
          render();
        } else {
          rerenderLocal();
        }
        return;
      }
      const chk = ev.target.closest(".cc-check");
      if (chk) {
        const id = chk.dataset.id;
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        rerenderLocal();
      }
    });
  }

  function attachInput() {
    elContent().addEventListener("input", (ev) => {
      const inp = ev.target.closest("#cc-input-buscar");
      if (!inp) return;
      busqueda = inp.value;
      const pos = inp.selectionStart;
      rerenderLocal();
      const nuevo = document.getElementById("cc-input-buscar");
      nuevo.focus();
      nuevo.setSelectionRange(pos, pos);
    });
  }

  function normalizar(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // Busca en proveedor/alias, descripción, categoría, negocio, caja y monto (con o sin puntos de miles).
  function coincideBusqueda(c) {
    const q = normalizar(busqueda).trim();
    if (!q) return true;
    const montoTxt = c.monto === null || c.monto === undefined ? "" : String(Math.round(c.monto)) + " " + Utils.formatMonto(c.monto);
    const texto = normalizar([c.proveedor, c.proveedor_alias, c.descripcion, c.categoria, c.negocio, c.origen_pago, montoTxt].join(" "));
    const textoSinPuntos = texto.replace(/\./g, "");
    return q.split(/\s+/).every(p => texto.includes(p) || textoSinPuntos.includes(p.replace(/\./g, "")));
  }

  function rerenderLocal() {
    if (!ultimaData) return;
    renderContent(ultimaData);
  }

  // Vuelve a generar la constancia de pago y se la manda al proveedor por WhatsApp
  async function handleReenviarConstancia(btn) {
    if (!confirm("¿Volver a generar la constancia de pago y mandársela al proveedor por WhatsApp?")) return;
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Enviando…";
    try {
      const res = await Api.credicoopConstancia(btn.dataset.id);
      if (!res.ok) throw new Error(res.error || "No se pudo generar la constancia.");
      const r = (res.constancias || [])[0];
      alert(r ? `Constancia: ${r.constancia}\n${r.detalle || ""}` : "Listo.");
      await render();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  async function handleMarcarPagado(btn) {
    const id = btn.dataset.id;
    const wrapper = btn.closest(".card-marcar-pagado");
    const select = wrapper.querySelector(".select-origen-pago");
    const origen_pago = select.value;
    if (!origen_pago) {
      select.focus();
      return;
    }
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    select.disabled = true;
    btn.textContent = "Marcando…";
    try {
      const res = await Api.marcarPagadoCC(id, origen_pago);
      if (!res.ok) throw new Error(res.error || "No se pudo marcar el comprobante como pagado.");
      await render();
    } catch (err) {
      btn.disabled = false;
      select.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  async function handleMarcarPagadoBulk() {
    const select = document.getElementById("cc-bulk-origen");
    const origen_pago = select.value;
    if (!origen_pago) {
      select.focus();
      return;
    }
    const btn = document.getElementById("cc-btn-pagar-seleccionados");
    btn.disabled = true;
    select.disabled = true;
    btn.textContent = "Marcando…";
    let error = null;
    for (const id of Array.from(selectedIds)) {
      if (transActiva({ id })) { selectedIds.delete(id); continue; } // ya está en una transferencia del banco
      try {
        const res = await Api.marcarPagadoCC(id, origen_pago);
        if (!res.ok) throw new Error(res.error || "No se pudo marcar el comprobante como pagado.");
        selectedIds.delete(id);
      } catch (err) {
        error = err;
        break;
      }
    }
    await render();
    if (error) alert(error.message);
  }

  // Una transferencia por proveedor, "envío a la firma": queda pendiente de firma en Banca Internet
  // y los comprobantes se marcan pagados solos cuando el banco la acredita.
  async function handleTransferir(btn) {
    if (enviando) return;
    const sel = (ultimaData && ultimaData.comprobantes || []).filter(c => selectedIds.has(c.id) && !transActiva(c));
    if (!sel.length) return;
    const provs = new Set(sel.map(c => c.proveedor || ""));
    if (provs.size !== 1) {
      alert("Elegí comprobantes de un solo proveedor: se arma una transferencia por proveedor.");
      return;
    }
    const total = Math.round(sel.reduce((s, c) => s + (c.monto || 0), 0) * 100) / 100;
    const ok = confirm(
      `Preparar transferencia por Banco Credicoop\n\n` +
      `Proveedor: ${sel[0].proveedor || "Sin proveedor"}\n` +
      `Comprobantes: ${sel.length}\nTotal: ${Utils.formatMonto(total)}\n\n` +
      `Queda "Enviada a la firma": hay que firmarla en Banca Internet. ` +
      `Los comprobantes se marcan pagados cuando el banco la acredita.`
    );
    if (!ok) return;
    enviando = true;
    btn.disabled = true;
    btn.textContent = "Enviando al banco…";
    try {
      const res = await Api.credicoopTransferir(sel.map(c => c.id));
      if (res.ok && res.estado === "Enviada a la firma") {
        alert(`Transferencia ${res.codigo} enviada a la firma.\nOperación ${res.idOperacion || "-"} · ${Utils.formatMonto(res.monto)} a ${res.beneficiario}.`);
      } else if (res.ok) {
        alert(`Transferencia ${res.codigo}: ${res.estado}.\n${res.motivo || ""}`);
      } else {
        alert(res.error || res.motivo || "No se pudo preparar la transferencia.");
      }
      sel.forEach(c => selectedIds.delete(c.id));
    } catch (err) {
      alert(err.message);
    } finally {
      enviando = false;
    }
    await render();
  }

  function badgeTransferencia(c) {
    const t = transPorComp.get(c.id);
    if (!t) return "";
    if (TRANS_ACTIVAS.has(t.estado)) {
      const txt = t.estado === "Enviada a la firma" ? "En firma (banco)" : "Verificando (banco)";
      return `<span class="badge badge-warn">${txt}</span>`;
    }
    if (t.estado === "Rechazada" || t.estado === "Error") return `<span class="badge badge-bad">Transferencia ${t.estado === "Error" ? "con error" : "rechazada"}</span>`;
    return "";
  }

  const ESTADOS = { vencidas: "Vencidas", no_vencidas: "No vencidas", pagadas: "Pagadas" };

  function badgeDias(dias) {
    if (dias === null || dias === undefined) return "";
    let clase = "badge-neutral";
    if (dias >= 30) clase = "badge-bad";
    else if (dias >= 14) clase = "badge-warn";
    return `<span class="badge ${clase}">${dias} día${dias === 1 ? "" : "s"}</span>`;
  }

  // Vencida = tiene fecha_vencimiento cargada y es hoy o ya pasó, O no tiene fecha_vencimiento cargada
  // (sin plazo pactado con el proveedor no hay garantía de que esté al día, así que cuenta
  // como vencida para no perderla de vista en el filtro "Vencidas").
  function esVencido(c) {
    return !c.fecha_vencimiento || c.fecha_vencimiento <= Utils.todayISO();
  }

  function badgeVencido(c) {
    if (!c.fecha_vencimiento) return "";
    if (c.fecha_vencimiento === Utils.todayISO()) return `<span class="badge badge-bad">Vence hoy</span>`;
    return esVencido(c)
      ? `<span class="badge badge-bad">Vencida</span>`
      : `<span class="badge badge-ok">No vencida</span>`;
  }

  function nombreProveedor(c) {
    const nombre = c.proveedor || "Sin proveedor";
    return c.proveedor_alias ? `${nombre} (${c.proveedor_alias})` : nombre;
  }

  function cardComprobante(c) {
    const pagada = estadoFiltro === "pagadas";
    const subPartes = [];
    subPartes.push(Utils.fechaLarga(c.fecha));
    if (c.descripcion) subPartes.push(c.descripcion);
    if (c.categoria) subPartes.push(c.categoria);
    if (c.negocio) subPartes.push(c.negocio);
    const sub = subPartes.map(Utils.escapeHtml).join(" · ");

    const filas = [];
    if (c.registrado_por) filas.push(["Registrado por", Utils.escapeHtml(c.registrado_por)]);
    if (c.fecha_vencimiento) filas.push(["Vencimiento", Utils.escapeHtml(Utils.fechaLarga(c.fecha_vencimiento))]);
    if (pagada && c.fecha_pago) filas.push(["Pagado el", Utils.escapeHtml(Utils.fechaLarga(c.fecha_pago))]);
    if (pagada && c.origen_pago) filas.push(["Pagado con", Utils.escapeHtml(c.origen_pago)]);

    const trans = pagada ? null : transPorComp.get(c.id);
    const activa = pagada ? null : transActiva(c);
    // Pagada por Credicoop: constancia que se le mandó al proveedor por WhatsApp
    const transPagada = pagada ? transPorComp.get(c.id) : null;
    if (transPagada && transPagada.estado === "Pagada") {
      filas.push(["Transferencia", Utils.escapeHtml([transPagada.codigo, transPagada.idOperacion ? "op " + transPagada.idOperacion : ""].filter(Boolean).join(" · "))]);
      const pdf = transPagada.constancia_pdf ? ` · <a href="${Utils.escapeHtml(transPagada.constancia_pdf)}" target="_blank" rel="noopener">Ver PDF</a>` : "";
      filas.push(["Constancia", Utils.escapeHtml(transPagada.constancia ? [transPagada.constancia, transPagada.constancia_detalle].filter(Boolean).join(" · ") : "Pendiente") + pdf
        + ` <button type="button" class="btn-secundario cc-btn-constancia" data-id="${Utils.escapeHtml(transPagada.id)}">Reenviar constancia</button>`]);
    }
    if (trans) {
      filas.push(["Transferencia", Utils.escapeHtml([trans.codigo, trans.estado, trans.estado_banco, trans.idOperacion ? "op " + trans.idOperacion : ""].filter(Boolean).join(" · "))]);
      if (trans.creada) filas.push(["Preparada", Utils.escapeHtml(Utils.fechaLarga(trans.creada.slice(0, 10)))]);
    }

    const tieneDetalle = filas.length > 0;
    const detalle = tieneDetalle
      ? `<div class="card-detail" hidden>${filas.map(([label, val]) => `<div class="card-detail-label">${label}</div><div>${val}</div>`).join("")}</div>`
      : "";

    const checked = selectedIds.has(c.id) ? " checked" : "";

    if (pagada) {
      // Los pagados antes del 07/12/2026 no tienen fecha de pago guardada.
      const pagoTxt = ["Pagado", c.fecha_pago ? Utils.fechaCorta(c.fecha_pago) : "", c.origen_pago || ""].filter(Boolean).join(" · ");
      return `
      <div class="card${tieneDetalle ? " card-clickable" : ""}">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${Utils.escapeHtml(nombreProveedor(c))}</div>
            <div class="card-sub">${sub}${tieneDetalle ? ' <span class="card-info-icon">ⓘ</span>' : ""}</div>
          </div>
          <div class="card-meta">
            <span class="card-hora">${Utils.formatMonto(c.monto)}</span>
            <span class="badge badge-ok">${Utils.escapeHtml(pagoTxt)}</span>
          </div>
        </div>
        ${detalle}
      </div>`;
    }

    return `
      <div class="card${tieneDetalle ? " card-clickable" : ""}">
        <div class="card-row">
          <label class="card-check">
            <input type="checkbox" class="cc-check" data-id="${Utils.escapeHtml(c.id)}"${activa ? " disabled" : checked}>
          </label>
          <div class="card-main">
            <div class="card-title">${Utils.escapeHtml(nombreProveedor(c))}</div>
            <div class="card-sub">${sub}${tieneDetalle ? ' <span class="card-info-icon">ⓘ</span>' : ""}</div>
          </div>
          <div class="card-meta">
            <span class="card-hora">${Utils.formatMonto(c.monto)}</span>
            ${badgeDias(c.dias_desde)}
            ${badgeVencido(c)}
            ${badgeTransferencia(c)}
          </div>
        </div>
        ${trans && !activa && trans.motivo && (trans.estado === "Rechazada" || trans.estado === "Error") ? `<div class="card-sub">${Utils.escapeHtml(trans.motivo)}</div>` : ""}
        ${detalle}
        ${activa ? "" : `<div class="card-asignar card-marcar-pagado">
          <select class="select-unidad select-origen-pago">
            <option value="">Elegir caja…</option>
            <option value="Caja GV">Caja GV</option>
            <option value="Caja GO">Caja GO</option>
            <option value="Caja MP">Caja MP</option>
          </select>
          <button type="button" class="btn-asignar btn-marcar-pagado" data-id="${Utils.escapeHtml(c.id)}">Marcar como pagado</button>
        </div>`}
      </div>`;
  }

  function renderContent(data) {
    ultimaData = data;
    const itemsTodos = data.comprobantes || [];
    const proveedores = Array.from(new Set(itemsTodos.map(c => c.proveedor).filter(Boolean))).sort((a, b) => a.localeCompare(b, "es"));
    const pagadas = estadoFiltro === "pagadas";
    let items = proveedorFiltro ? itemsTodos.filter(c => c.proveedor === proveedorFiltro) : itemsTodos;
    if (estadoFiltro === "vencidas") items = items.filter(esVencido);
    else if (estadoFiltro === "no_vencidas") items = items.filter(c => !esVencido(c));
    items = items.filter(coincideBusqueda);
    const totalFiltrado = Math.round(items.reduce((sum, c) => sum + (c.monto || 0), 0) * 100) / 100;
    const hayFiltroLocal = !!(proveedorFiltro || busqueda.trim() || estadoFiltro === "vencidas" || estadoFiltro === "no_vencidas");

    const sinResultadosMsg = [
      proveedorFiltro ? "para este proveedor" : "",
      estadoFiltro === "vencidas" ? "vencidas" : estadoFiltro === "no_vencidas" ? "no vencidas" : "",
      busqueda.trim() ? `que coincidan con "${Utils.escapeHtml(busqueda.trim())}"` : ""
    ].filter(Boolean).join(" ");
    const contenido = items.length
      ? items.map(cardComprobante).join("")
      : `<div class="empty-msg">${pagadas ? "Sin comprobantes de cuenta corriente pagados" : "Sin pagos pendientes en cuenta corriente"} en este período${sinResultadosMsg ? " " + sinResultadosMsg : ""}.</div>`;

    const seleccionActiva = itemsTodos.filter(c => selectedIds.has(c.id));
    const totalSeleccionado = seleccionActiva.reduce((sum, c) => sum + (c.monto || 0), 0);
    const bulkBar = !pagadas && seleccionActiva.length
      ? `
      <div class="card">
        <div class="card-title">${seleccionActiva.length} comprobante${seleccionActiva.length === 1 ? "" : "s"} seleccionado${seleccionActiva.length === 1 ? "" : "s"} · ${Utils.formatMonto(totalSeleccionado)}</div>
        <div class="card-asignar card-marcar-pagado">
          <select class="select-unidad select-origen-pago" id="cc-bulk-origen">
            <option value="">Elegir caja…</option>
            <option value="Caja GV">Caja GV</option>
            <option value="Caja GO">Caja GO</option>
            <option value="Caja MP">Caja MP</option>
          </select>
          <button type="button" class="btn-asignar" id="cc-btn-pagar-seleccionados">Pagar seleccionados</button>
        </div>
        ${esAdmin() ? `
        <div class="card-asignar">
          <button type="button" class="btn-asignar" id="cc-btn-transferir"${enviando ? " disabled" : ""}>Preparar transferencia (Credicoop)</button>
        </div>` : ""}
      </div>`
      : "";

    elContent().innerHTML = `
      <div class="horas-periodo">
        ${pagadas ? "Pagados entre" : "Período:"} <strong>${Utils.fechaLarga(data.desde)}</strong> → <strong>${Utils.fechaLarga(data.hasta)}</strong>
        <button type="button" id="cc-btn-rango" class="btn-link">Cambiar rango</button>
        <button type="button" id="cc-btn-proveedor" class="btn-link">Proveedor${proveedorFiltro ? `: ${Utils.escapeHtml(proveedorFiltro)}` : ""}</button>
        <button type="button" id="cc-btn-estado" class="btn-link">Estado${estadoFiltro ? `: ${ESTADOS[estadoFiltro]}` : ""}</button>
      </div>
      <div id="cc-rango-form" class="card-walkin-form" hidden>
        <input type="date" id="cc-input-desde" class="input-fecha" value="${data.desde}">
        <span>a</span>
        <input type="date" id="cc-input-hasta" class="input-fecha" value="${data.hasta}">
        <button type="button" id="cc-btn-aplicar" class="btn-walkin-confirmar">Aplicar</button>
        ${rangoOverride ? `<button type="button" id="cc-btn-reset" class="btn-link">Por defecto</button>` : ""}
      </div>
      <div id="cc-proveedor-form" class="card-walkin-form" hidden>
        <select id="cc-select-proveedor" class="select-unidad">
          <option value="">Todos los proveedores</option>
          ${proveedores.map(p => `<option value="${Utils.escapeHtml(p)}"${p === proveedorFiltro ? " selected" : ""}>${Utils.escapeHtml(p)}</option>`).join("")}
        </select>
        ${proveedorFiltro ? `<button type="button" id="cc-btn-proveedor-reset" class="btn-link">Quitar filtro</button>` : ""}
      </div>
      <div id="cc-estado-form" class="card-walkin-form" hidden>
        <select id="cc-select-estado" class="select-unidad">
          <option value="">Todas las pendientes</option>
          <option value="vencidas"${estadoFiltro === "vencidas" ? " selected" : ""}>Vencidas</option>
          <option value="no_vencidas"${estadoFiltro === "no_vencidas" ? " selected" : ""}>No vencidas</option>
          <option value="pagadas"${pagadas ? " selected" : ""}>Pagadas</option>
        </select>
        ${estadoFiltro ? `<button type="button" id="cc-btn-estado-reset" class="btn-link">Quitar filtro</button>` : ""}
      </div>

      <div class="cc-buscar">
        <input type="search" id="cc-input-buscar" class="input-fecha" placeholder="Buscar proveedor, descripción, categoría o monto" value="${Utils.escapeHtml(busqueda)}" autocomplete="off">
      </div>

      <div class="section-title">${pagadas ? "Total pagado" : "Total pendiente"}: ${Utils.formatMonto(pagadas ? data.total_pagado : data.total_pendiente)}${hayFiltroLocal ? ` · filtrado: ${Utils.formatMonto(totalFiltrado)} (${items.length})` : ""}</div>
      ${bulkBar}
      ${contenido}
    `;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    try {
      const params = Object.assign({}, rangoOverride || {}, estadoFiltro === "pagadas" ? { estado: "pagados" } : {});
      // en pagadas también: muestra la constancia de las pagadas por Credicoop
      const seguimiento = cargarTransferencias();
      const data = await Api.cuentaCorriente(params);
      elEstado().textContent = "";
      renderContent(data);
      await seguimiento;
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
