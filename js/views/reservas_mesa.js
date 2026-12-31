// Resto → Reservas: próximas reservas de mesa (30 días), alta y edición (panel/mesa).
// Al crear: sin link de seña, el equipo elige el estado y carga la seña si ya la cobró (Pendiente va sin seña: con seña el sistema
// la cancela a los 30 minutos y le escribe al cliente). Al editar solo cambian fecha, hora, adultos y niños.
// Fuera de cupo u horario que no es un turno: n8n avisa y se puede guardar igual (se reenvía con forzar).
const ViewReservasMesa = (() => {
  const elEstado = () => document.getElementById("reservas-mesa-estado");
  const elContent = () => document.getElementById("reservas-mesa-content");

  let listenersAttached = false;
  let mesas = [];
  let formAbierto = false;
  let editId = null;

  const esc = v => Utils.escapeHtml(v === undefined || v === null ? "" : String(v));

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    elContent().addEventListener("submit", async (ev) => {
      const form = ev.target.closest(".mesa-form");
      if (!form) return;
      ev.preventDefault();
      await handleSubmit(form);
    });

    elContent().addEventListener("change", (ev) => {
      if (ev.target.name !== "estado") return;
      const form = ev.target.closest(".mesa-form");
      const sena = form && form.querySelector('[name="monto_sena"]');
      if (sena && ev.target.value === "Pendiente") sena.value = "0";
    });

    elContent().addEventListener("click", (ev) => {
      if (ev.target.closest(".btn-nueva-mesa")) {
        formAbierto = true;
        editId = null;
        renderTodo();
        enfocarForm();
        return;
      }
      if (ev.target.closest(".mesa-btn-cancelar")) {
        formAbierto = false;
        editId = null;
        renderTodo();
        return;
      }
      const btnEditar = ev.target.closest(".mesa-btn-editar");
      if (btnEditar) {
        editId = btnEditar.dataset.id;
        formAbierto = true;
        renderTodo();
        enfocarForm();
        return;
      }
      const card = ev.target.closest(".card-clickable");
      if (!card) return;
      const detalle = card.querySelector(".card-detail");
      if (!detalle) return;
      detalle.hidden = !detalle.hidden;
    });
  }

  function enfocarForm() {
    const form = elContent().querySelector(".mesa-form");
    if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function agruparPorDia(lista) {
    const porFecha = new Map();
    for (const m of lista) {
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

  function totalPersonasDias(dias) {
    return dias.reduce((acc, d) => ({
      personas: acc.personas + d.personas,
      ninios: acc.ninios + d.ninios,
      mesas: acc.mesas + d.mesas.length
    }), { personas: 0, ninios: 0, mesas: 0 });
  }

  // Cantidad de reservas (mesas): "1 mesa" / "N mesas"
  const txtMesas = n => `${n} ${n === 1 ? "mesa" : "mesas"}`;

  function tituloReservas(base, dias) {
    if (!dias.length) return base;
    const { personas, ninios, mesas } = totalPersonasDias(dias);
    return `${base} · ${personas} pers.${ninios ? ` · ${ninios} niños` : ""} · ${txtMesas(mesas)}`;
  }

  function filaReservaDetalle(m) {
    const partes = [`${m.personas ?? "?"} ad.`];
    if (m.ninios) partes.push(`${m.ninios} niños`);
    partes.push(`Tel: ${m.telefono || "—"}`);
    partes.push(`Seña: ${Utils.formatMonto(m.monto_sena || 0)}`);
    if (m.estado) partes.push(m.estado);
    const sub = partes.map(Utils.escapeHtml).join(" · ");

    return `
      <div class="mesa-row">
        <div class="mesa-row-info">
          <div>${esc(m.hora || "—")} — ${esc(m.nombre || "Sin nombre")}</div>
          <div class="mesa-row-sub">${sub}</div>
        </div>
        <button type="button" class="btn-secundario mesa-btn-editar" data-id="${esc(m.id)}">Editar</button>
      </div>`;
  }

  function cardDia(d) {
    const reservas = [...d.mesas].sort((a, b) => (a.hora || "").localeCompare(b.hora || ""));
    const abierto = editId && reservas.some(m => m.id === editId);
    const detalle = `<div class="card-detail"${abierto ? "" : " hidden"}>${reservas.map(filaReservaDetalle).join("")}</div>`;

    return `
      <div class="card card-clickable">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${esc(Utils.fechaAbrev(d.fecha))} <span class="card-info-icon">ⓘ</span></div>
          </div>
          <div class="card-meta">
            <div class="card-hora">${d.personas} pers.${d.ninios ? ` · ${d.ninios} niños` : ""} · ${txtMesas(d.mesas.length)}</div>
          </div>
        </div>
        ${detalle}
      </div>`;
  }

  function campo(id, label, inputHtml) {
    return `
      <div class="form-field">
        <label for="${id}">${label}</label>
        ${inputHtml}
      </div>`;
  }

  function formHtml(m) {
    const editando = !!m;
    const hoy = Utils.todayISO();
    const datosMesa = `
        <div class="form-row">
          ${campo("mesa-fecha", "Fecha *", `<input type="date" id="mesa-fecha" name="fecha" required min="${hoy}" value="${esc(m ? m.fecha : hoy)}">`)}
          ${campo("mesa-hora", "Hora del turno *", `<input type="time" id="mesa-hora" name="hora" required step="300" value="${esc(m && m.hora)}">`)}
        </div>
        <div class="form-row">
          ${campo("mesa-adultos", "Adultos *", `<input type="number" id="mesa-adultos" name="adultos" required min="1" max="500" step="1" value="${esc(m ? m.personas : 2)}">`)}
          ${campo("mesa-ninios", "Niños", `<input type="number" id="mesa-ninios" name="ninios" min="0" max="500" step="1" value="${esc(m ? (m.ninios || 0) : 0)}">`)}
        </div>`;
    const datosCliente = editando
      ? `<p class="reserva-buscar-msg">${esc(m.nombre || "Sin nombre")} · Tel: ${esc(m.telefono || "—")} · ${esc(m.estado || "")} · Seña: ${esc(Utils.formatMonto(m.monto_sena || 0))}. Desde acá se cambian solo fecha, hora, adultos y niños; la seña y el estado no se tocan.</p>`
      : `
        <div class="form-row">
          ${campo("mesa-nombre", "Nombre *", `<input type="text" id="mesa-nombre" name="nombre" required maxlength="100" autocomplete="off">`)}
          ${campo("mesa-telefono", "Teléfono (WhatsApp)", `<input type="tel" id="mesa-telefono" name="telefono" maxlength="20" placeholder="351 1234567" autocomplete="off">`)}
        </div>
        <div class="form-row">
          ${campo("mesa-estado", "Estado *", `<select id="mesa-estado" name="estado"><option value="Confirmada">Confirmada</option><option value="Pendiente">Pendiente</option></select>`)}
          ${campo("mesa-sena", "Seña cobrada ($)", `<input type="number" id="mesa-sena" name="monto_sena" min="0" step="1" value="0">`)}
          <div class="form-aviso">No se le manda nada al cliente ni se genera link de pago. Pendiente va sin seña; si la seña ya está cobrada, cargala como Confirmada.</div>
        </div>
        ${campo("mesa-notas", "Notas", `<textarea id="mesa-notas" name="notas" rows="2" maxlength="1000"></textarea>`)}`;
    return `
      <form class="reserva-form mesa-form">
        ${datosMesa}
        ${datosCliente}
        <div class="reserva-buscar-fila">
          <button type="submit" class="btn-crear-reserva">${editando ? "Guardar cambios" : "Crear reserva"}</button>
          <button type="button" class="btn-secundario mesa-btn-cancelar">Cancelar</button>
        </div>
      </form>`;
  }

  function renderTodo() {
    const editando = editId ? mesas.find(m => m.id === editId) : null;
    if (!editando) editId = null;
    const dias = agruparPorDia(mesas);
    const form = formAbierto
      ? `<div class="config-section">
          <div class="section-title">${editando ? "Editar reserva de mesa" : "Nueva reserva de mesa"}</div>
          ${formHtml(editando)}
        </div>`
      : `<div class="reserva-buscar-fila"><button type="button" class="btn-crear-reserva btn-nueva-mesa">+ Nueva reserva de mesa</button></div>`;
    const lista = dias.length
      ? `<div class="section-title">${tituloReservas("Próximas reservas de mesa", dias)}</div>${dias.map(cardDia).join("")}`
      : `<div class="section-title">Próximas reservas de mesa</div><div class="empty-msg">Sin reservas de mesa próximas.</div>`;
    elContent().innerHTML = form + lista;
  }

  async function handleSubmit(form) {
    const val = name => { const el = form.querySelector(`[name="${name}"]`); return el ? el.value.trim() : ""; };
    const datos = {
      fecha: val("fecha"),
      hora: val("hora").slice(0, 5),
      adultos: Number(val("adultos")),
      ninios: Number(val("ninios") || 0)
    };
    const ninios = datos.ninios ? ` y ${datos.ninios} ${datos.ninios === 1 ? "niño" : "niños"}` : "";
    const cuando = `${Utils.fechaAbrev(datos.fecha)} a las ${datos.hora}, ${datos.adultos} ${datos.adultos === 1 ? "adulto" : "adultos"}${ninios}`;
    let pregunta;
    if (editId) {
      Object.assign(datos, { accion: "editar", id: editId });
      pregunta = `¿Guardás los cambios?\n\n${cuando}`;
    } else {
      Object.assign(datos, {
        accion: "crear",
        nombre: val("nombre"),
        telefono: val("telefono"),
        estado: val("estado"),
        monto_sena: Number(val("monto_sena") || 0),
        notas: val("notas")
      });
      if (datos.estado === "Pendiente" && datos.monto_sena > 0) {
        alert("Una reserva Pendiente va sin seña. Si la seña ya está cobrada, cargala como Confirmada.");
        return;
      }
      pregunta = `¿Creás la reserva?\n\n${datos.nombre} · ${cuando}\n${datos.estado}${datos.monto_sena ? ` · seña ${Utils.formatMonto(datos.monto_sena)}` : ""}`;
    }
    if (!confirm(pregunta)) return;

    const btn = form.querySelector(".btn-crear-reserva");
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      let res = await Api.reservaMesa(datos);
      // Fuera de cupo u horario que no es un turno: se avisa y se puede guardar igual
      if (res && !res.ok && res.fuera_cupo && res.puede_forzar) {
        if (!confirm(`${res.error}\n\n¿La guardás igual?`)) {
          btn.disabled = false;
          btn.textContent = textoOriginal;
          return;
        }
        res = await Api.reservaMesa({ ...datos, forzar: true });
      }
      if (!res || !res.ok) throw new Error((res && res.error) || "No se pudo guardar la reserva.");
      formAbierto = false;
      editId = null;
      await cargar();
      renderTodo();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  }

  async function cargar() {
    const hoy = Utils.todayISO();
    const horizonte = Utils.addDays(hoy, 29); // ventana de 30 días desde hoy
    const rango = await Api.ocupacion(hoy, horizonte);
    mesas = (rango.mesas || []).filter(m => m.fecha >= hoy);
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    elContent().innerHTML = "";
    formAbierto = false;
    editId = null;
    try {
      await cargar();
      elEstado().textContent = "";
      renderTodo();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
