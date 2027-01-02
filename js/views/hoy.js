const ViewHoy = (() => {
  const elEstado = () => document.getElementById("hoy-estado");
  const elContent = () => document.getElementById("hoy-content");

  const turnosHoyAbiertos = new Set();
  const turnosWalkinAbiertos = new Set();

  let listenersAttached = false;
  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    elContent().addEventListener("click", async (ev) => {
      const btnLlegada = ev.target.closest(".btn-llegada");
      if (btnLlegada) {
        await Utils.manejarLlegada(btnLlegada, render);
        return;
      }
      const btnAsignar = ev.target.closest(".btn-asignar");
      if (btnAsignar) {
        await handleAsignar(btnAsignar);
        return;
      }
      const btnRecibir = ev.target.closest(".btn-recibir");
      if (btnRecibir) {
        await handleRecibir(btnRecibir);
        return;
      }
      const btnSumar = ev.target.closest(".btn-sumar");
      if (btnSumar) {
        const hora = btnSumar.dataset.hora;
        const card = btnSumar.closest(".card");
        const form = card.querySelector(".card-walkin-form");
        form.hidden = !form.hidden;
        if (form.hidden) turnosWalkinAbiertos.delete(hora);
        else {
          turnosWalkinAbiertos.add(hora);
          form.querySelector(".input-adultos").focus();
        }
        return;
      }
      const btnWalkinConfirmar = ev.target.closest(".btn-walkin-confirmar");
      if (btnWalkinConfirmar) {
        await handleWalkin(btnWalkinConfirmar);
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
      if (ev.target.closest(".card-asignar") || ev.target.closest(".card-cambiar") || ev.target.closest(".card-walkin-form") || ev.target.closest(".card-pagar")) return;
      const card = ev.target.closest(".card-clickable");
      if (!card) return;
      const detalle = card.querySelector(".card-detail");
      if (!detalle) return;
      detalle.hidden = !detalle.hidden;
      const hora = card.dataset.hora;
      if (hora) {
        if (detalle.hidden) turnosHoyAbiertos.delete(hora);
        else turnosHoyAbiertos.add(hora);
      }
    });
  }

  async function handleRecibir(btn) {
    const reservaId = btn.dataset.reservaId;
    btn.disabled = true;
    const textoOriginal = btn.textContent;
    btn.textContent = "…";
    try {
      const res = await Api.recibirMesa(reservaId);
      if (!res.ok) throw new Error(res.error || "No se pudo marcar la reserva como recibida.");
      await render();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  async function handleWalkin(btn) {
    const hora = btn.dataset.hora;
    const form = btn.closest(".card-walkin-form");
    const inputAdultos = form.querySelector(".input-adultos");
    const inputNinios = form.querySelector(".input-ninios");
    const adultos = parseInt(inputAdultos.value) || 0;
    const ninios = parseInt(inputNinios.value) || 0;
    if (adultos + ninios <= 0) {
      inputAdultos.focus();
      return;
    }
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    inputAdultos.disabled = true;
    inputNinios.disabled = true;
    btn.textContent = "Agregando…";
    try {
      const res = await Api.walkin(hora, adultos, ninios);
      if (!res.ok) throw new Error(res.error || "No se pudo registrar el walk-in.");
      turnosWalkinAbiertos.delete(hora);
      await render();
    } catch (err) {
      btn.disabled = false;
      inputAdultos.disabled = false;
      inputNinios.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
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

  function cardReserva(r, unidades = [], reservas = []) {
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
            <div class="card-sub">${sub}</div>
            ${llegada}
            ${Utils.lineaConsumos(r)}
          </div>
          <div class="card-meta">
            <span class="badge ${Utils.badgeClaseReserva(estado)}">${Utils.escapeHtml(estado || "—")}</span>
          </div>
        </div>
        ${detalle}
        ${asignar}
        ${Utils.bloqueLlegada(r)}
      </div>`;
  }

  function filaMesaHoy(m) {
    const partes = [`${m.personas ?? "?"} ad.`];
    if (m.ninios) partes.push(`${m.ninios} niños`);
    if (m.notas && m.notas.trim()) partes.push(m.notas);
    const sub = partes.map(Utils.escapeHtml).join(" · ");

    return `
      <div class="mesa-row">
        <div class="mesa-row-info">
          <div>${Utils.escapeHtml(m.nombre || "Sin nombre")}</div>
          <div class="mesa-row-sub">${sub}</div>
        </div>
        <button type="button" class="btn-recibir" data-reserva-id="${Utils.escapeHtml(m.id)}" title="Marcar como recibida">✓</button>
      </div>`;
  }

  function agruparPorTurno(mesas) {
    const porHora = new Map();
    for (const m of mesas) {
      if (m.estado === "Cancelada") continue;
      const hora = m.hora || "Sin hora";
      if (!porHora.has(hora)) porHora.set(hora, { hora, personas: 0, ninios: 0, reservas: [] });
      const t = porHora.get(hora);
      t.personas += Number(m.personas) || 0;
      t.ninios += Number(m.ninios) || 0;
      t.reservas.push(m);
    }
    return Array.from(porHora.values()).sort((a, b) => a.hora.localeCompare(b.hora));
  }

  function agruparPorDia(mesas) {
    const porFecha = new Map();
    for (const m of mesas) {
      if (m.estado === "Cancelada") continue;
      const fecha = m.fecha;
      if (!porFecha.has(fecha)) porFecha.set(fecha, { fecha, personas: 0, ninios: 0, mesas: [] });
      const d = porFecha.get(fecha);
      d.personas += Number(m.personas) || 0;
      d.ninios += Number(m.ninios) || 0;
      d.mesas.push(m);
    }
    return Array.from(porFecha.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }

  function cardDia(d) {
    const turnos = agruparPorTurno(d.mesas);
    const detalle = `<div class="card-detail" hidden>${turnos.map(t =>
      `<div>${Utils.escapeHtml(t.hora)} — ${t.personas} pers.${t.ninios ? ` · ${t.ninios} niños` : ""}</div>`
    ).join("")}</div>`;

    return `
      <div class="card card-clickable">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${Utils.escapeHtml(Utils.fechaAbrev(d.fecha))} <span class="card-info-icon">ⓘ</span></div>
          </div>
          <div class="card-meta">
            <div class="card-hora">${d.personas} pers.${d.ninios ? ` · ${d.ninios} niños` : ""}</div>
          </div>
        </div>
        ${detalle}
      </div>`;
  }

  function cardTurnoHoy(t) {
    const hora = Utils.escapeHtml(t.hora);
    const pendientes = t.reservas.filter(r => r.estado !== "Recibida");
    const filas = t.reservas.length
      ? (pendientes.length ? pendientes.map(filaMesaHoy).join("") : `<div class="empty-msg">Todas recibidas.</div>`)
      : `<div class="empty-msg">Sin reservas a esta hora.</div>`;
    const detalleAbierto = turnosHoyAbiertos.has(t.hora);
    const walkinAbierto = turnosWalkinAbiertos.has(t.hora);

    return `
      <div class="card card-clickable" data-hora="${hora}">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${hora} <span class="card-info-icon">ⓘ</span></div>
          </div>
          <div class="card-right">
            <div class="card-meta">
              <div class="card-hora">${t.personas} pers.${t.ninios ? ` · ${t.ninios} niños` : ""}</div>
            </div>
            <button type="button" class="btn-sumar" data-hora="${hora}">Sumar</button>
          </div>
        </div>
        <div class="card-detail"${detalleAbierto ? "" : " hidden"}>${filas}</div>
        <div class="card-walkin-form"${walkinAbierto ? "" : " hidden"}>
          <input type="number" class="input-adultos" inputmode="numeric" min="0" value="1" placeholder="Adultos">
          <input type="number" class="input-ninios" inputmode="numeric" min="0" value="0" placeholder="Niños">
          <button type="button" class="btn-walkin-confirmar" data-hora="${hora}">Agregar</button>
        </div>
      </div>`;
  }

  function mergeTurnosFijos(turnosHoy, turnosFijos) {
    const porHora = new Map(turnosHoy.map(t => [t.hora, t]));
    for (const f of (turnosFijos || [])) {
      if (!porHora.has(f.hora)) {
        porHora.set(f.hora, { hora: f.hora, personas: 0, ninios: 0, reservas: [] });
      }
    }
    return Array.from(porHora.values()).sort((a, b) => a.hora.localeCompare(b.hora));
  }

  function totalPersonasTurnos(turnos) {
    return turnos.reduce((acc, t) => ({
      personas: acc.personas + t.personas,
      ninios: acc.ninios + t.ninios
    }), { personas: 0, ninios: 0 });
  }

  function tituloMesas(base, turnos) {
    if (!turnos.length) return base;
    const { personas, ninios } = totalPersonasTurnos(turnos);
    return `${base} · ${personas} pers.${ninios ? ` · ${ninios} niños` : ""}`;
  }

  function seccion(titulo, items, renderCard, vacioMsg) {
    if (!items.length) {
      return `<div class="section-title">${titulo}</div><div class="empty-msg">${vacioMsg}</div>`;
    }
    return `<div class="section-title">${titulo}</div>${items.map(renderCard).join("")}`;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    elContent().innerHTML = "";
    try {
      const manana = Utils.addDays(Utils.todayISO(), 1);
      const horizonte = Utils.addDays(manana, 29); // ventana de 30 días desde mañana
      const [data, limpieza, rango] = await Promise.all([Api.hoy(), Api.limpieza(), Api.ocupacion(manana, horizonte)]);
      const unidades = limpieza.unidades || [];
      // Reservas desde mañana más los ingresos de hoy: alcanzan para saber qué unidad está libre para un ingreso
      // de hoy o para cambiar de unidad (las que salen hoy no se superponen).
      const desdeManana = rango.suites || [];
      const reservas = desdeManana.concat((data.checkins || []).filter(r => !desdeManana.some(o => o.id === r.id)));
      const mesasFuturas = (rango.mesas || []).filter(m => m.fecha >= manana);
      const checkinsActivos = (data.checkins || []).filter(r => r.estado !== "Cancelada");
      const checkoutsActivos = (data.checkouts || []).filter(r => r.estado !== "Cancelada");
      const turnosHoy = mergeTurnosFijos(agruparPorTurno(data.mesas_hoy), data.turnos_fijos);
      const diasFuturos = agruparPorDia(mesasFuturas);

      elEstado().textContent = "";
      elContent().innerHTML =
        seccion("Ingresos de hoy", checkinsActivos, r => cardReserva(r, unidades, reservas), "Sin ingresos hoy.") +
        seccion("Salidas de hoy", checkoutsActivos, r => cardReserva(r, unidades, reservas), "Sin salidas hoy.") +
        seccion(tituloMesas("Reservas de hoy", turnosHoy), turnosHoy, cardTurnoHoy, "Sin reservas de mesa hoy.") +
        seccion(tituloMesas("Próximas reservas de mesa", diasFuturos), diasFuturos, cardDia, "Sin reservas de mesa próximas.");
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
