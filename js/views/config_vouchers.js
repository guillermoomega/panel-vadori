const ViewConfigVouchers = (() => {
  const elEstado = () => document.getElementById("vouchers-estado");
  const elContent = () => document.getElementById("vouchers-content");

  let listenersAttached = false;
  let items = [];
  let origenes = ["Golden Pack"];
  let editId = null;

  const hoyARG = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const esc = v => Utils.escapeHtml(v === undefined || v === null ? "" : String(v));

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    elContent().addEventListener("submit", async (ev) => {
      const form = ev.target.closest(".config-form");
      if (!form) return;
      ev.preventDefault();
      await handleSubmit(form);
    });

    elContent().addEventListener("click", async (ev) => {
      const btnEditar = ev.target.closest(".config-btn-editar");
      if (btnEditar) {
        editId = btnEditar.dataset.id;
        renderTodo();
        const form = elContent().querySelector(".config-form");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (ev.target.closest(".config-btn-cancelar")) {
        editId = null;
        renderTodo();
        return;
      }
      const btnAnular = ev.target.closest(".config-btn-borrar");
      if (btnAnular) await handleAnular(btnAnular.dataset.id);
    });
  }

  function fechaConAnio(iso) {
    if (!iso) return "sin vencimiento";
    return `${Utils.fechaAbrev(iso)} ${iso.slice(0, 4)}`;
  }

  function tarjetaHtml(v) {
    const usados = Number(v.menus_usados) || 0;
    const incluidos = Number(v.menus_incluidos) || 0;
    const partes = [
      v.externo ? v.origen : "Propio",
      `${usados}/${incluidos} menús usados`,
      `vence ${fechaConAnio(v.vencimiento)}`
    ];
    if (v.telefono) partes.push(v.telefono);
    const detalle = v.externo ? v.descripcion : v.pack;
    const puedeAnular = v.externo && usados === 0;
    return `
      <div class="card">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${esc(v.numero || "(sin número)")} · ${esc(v.nombre)}</div>
            <div class="card-sub">${esc(partes.join(" · "))}</div>
            ${detalle ? `<div class="card-sub">${esc(detalle)}</div>` : ""}
          </div>
        </div>
        ${v.externo ? `
        <div class="card-asignar">
          <button type="button" class="btn-secundario config-btn-editar" data-id="${esc(v.id)}">Editar</button>
          ${puedeAnular ? `<button type="button" class="btn-peligro config-btn-borrar" data-id="${esc(v.id)}">Anular</button>` : ""}
        </div>` : ""}
      </div>`;
  }

  function campo(id, label, inputHtml, wide) {
    return `
      <div class="form-field${wide ? " form-field-wide" : ""}">
        <label for="${id}">${label}</label>
        ${inputHtml}
      </div>`;
  }

  function formHtml(v) {
    const editando = !!v;
    const origenActual = v ? v.origen : origenes[0];
    const opts = origenes.includes(origenActual) ? origenes : origenes.concat(origenActual);
    const minMenus = v ? Math.max(1, Number(v.menus_usados) || 0) : 1;
    return `
      <form class="reserva-form config-form">
        <div class="form-row">
          ${campo("vouchers-origen", "Origen *", `
            <select id="vouchers-origen" name="origen" required>
              ${opts.map(o => `<option value="${esc(o)}"${o === origenActual ? " selected" : ""}>${esc(o)}</option>`).join("")}
            </select>`)}
          ${campo("vouchers-numero", "Número de voucher *", `<input type="text" id="vouchers-numero" name="numero" required maxlength="40" placeholder="Ej: GP-123456" value="${esc(v && v.numero)}">`)}
          ${campo("vouchers-nombre", "Nombre del cliente *", `<input type="text" id="vouchers-nombre" name="nombre" required value="${esc(v && v.nombre)}">`)}
          ${campo("vouchers-menus", "Menús incluidos *", `<input type="number" id="vouchers-menus" name="menus_incluidos" required min="${minMenus}" max="50" step="1" value="${esc(v ? v.menus_incluidos : 2)}">`)}
          ${campo("vouchers-vencimiento", "Vencimiento *", `<input type="date" id="vouchers-vencimiento" name="vencimiento" required min="${hoyARG()}" value="${esc(v && v.vencimiento)}">`)}
          ${campo("vouchers-telefono", "Teléfono (opcional)", `<input type="tel" id="vouchers-telefono" name="telefono" value="${esc(v && v.telefono)}">`)}
          ${campo("vouchers-descripcion", "Qué incluye (lo ve Timoniere)", `<textarea id="vouchers-descripcion" name="descripcion" placeholder="Ej: Menú para dos con entrada, principal, postre y una botella de vino">${esc(v && v.descripcion)}</textarea>`, true)}
        </div>
        <div class="reserva-buscar-fila">
          <button type="submit" class="btn-crear-reserva">${editando ? "Guardar cambios" : "Cargar voucher"}</button>
          ${editando ? `<button type="button" class="btn-secundario config-btn-cancelar">Cancelar edición</button>` : ""}
        </div>
      </form>`;
  }

  function renderTodo() {
    const editando = editId ? items.find(i => i.id === editId) : null;
    if (!editando) editId = null;
    const externos = items.filter(i => i.externo);
    const propios = items.filter(i => !i.externo);
    elContent().innerHTML = `
      <div class="config-section">
        <div class="section-title">${editando ? "Editar voucher de tercero" : "Cargar voucher de tercero"}</div>
        <p class="reserva-buscar-msg">Para vouchers que no vende Gran Vadori (Golden Pack, etc.). Se cargan cuando el cliente se presenta y quedan vigentes desde hoy hasta el vencimiento; Timoniere los ve como los propios y descuenta los menús al usarlos.</p>
        ${formHtml(editando)}
      </div>
      <div class="config-section">
        <div class="section-title">Vouchers de terceros vigentes</div>
        <div class="config-lista">${externos.length ? externos.map(tarjetaHtml).join("") : `<div class="empty-msg">No hay vouchers de terceros vigentes.</div>`}</div>
      </div>
      <div class="config-section">
        <div class="section-title">Vouchers propios vigentes</div>
        <p class="reserva-buscar-msg">Los vende el agente por WhatsApp; acá solo se consultan.</p>
        <div class="config-lista">${propios.length ? propios.map(tarjetaHtml).join("") : `<div class="empty-msg">No hay vouchers propios vigentes.</div>`}</div>
      </div>`;
  }

  function leerFormulario(form) {
    const val = name => form.querySelector(`[name="${name}"]`).value.trim();
    return {
      origen: val("origen"),
      numero: val("numero").toUpperCase(),
      nombre: val("nombre"),
      menus_incluidos: Number(val("menus_incluidos")),
      vencimiento: val("vencimiento"),
      telefono: val("telefono"),
      descripcion: val("descripcion")
    };
  }

  async function handleSubmit(form) {
    const datos = leerFormulario(form);
    const btn = form.querySelector(".btn-crear-reserva");
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = editId ? "Guardando…" : "Cargando…";
    try {
      const res = editId
        ? await Api.configEditar("vouchers", { ...datos, id: editId })
        : await Api.configCrear("vouchers", datos);
      if (!res.ok) throw new Error(res.error || "No se pudo guardar el voucher.");
      editId = null;
      await cargar();
      renderTodo();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  }

  async function handleAnular(id) {
    const v = items.find(i => i.id === id);
    const nombre = v ? `${v.numero} · ${v.nombre}` : "este voucher";
    if (!confirm(`¿Confirmás anular "${nombre}"? Timoniere deja de verlo.`)) return;
    try {
      const res = await Api.configBorrar("vouchers", id);
      if (!res.ok) throw new Error(res.error || "No se pudo anular el voucher.");
      if (editId === id) editId = null;
      await cargar();
      renderTodo();
    } catch (err) {
      alert(err.message);
    }
  }

  async function cargar() {
    const res = await Api.configListar("vouchers");
    if (!res.ok) throw new Error(res.error || "No se pudieron cargar los vouchers.");
    items = res.items || [];
    if (Array.isArray(res.origenes) && res.origenes.length) origenes = res.origenes;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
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
