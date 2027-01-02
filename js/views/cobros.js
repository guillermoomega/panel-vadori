const ViewCobros = (() => {
  // Cobros por transferencia que el verificador automático no pudo resolver (Revisar) arriba; los tardíos (devolver o
  // contactar, sin validar) y los demás abiertos (Vencido, Esperando) plegados. No se muestran los que ya tienen la reserva
  // o el voucher confirmado/pagado. Administración los valida a mano: con una transferencia de Mercado Pago o sin
  // ella (con motivo). n8n controla monto, que no esté imputada y, si la reserva se canceló, que haya lugar.
  const elEstado = () => document.getElementById("cobros-estado");
  const elContent = () => document.getElementById("cobros-content");

  const ESTADO_BADGE = { Revisar: "badge-bad", "Tardío": "badge-warn", Vencido: "badge-neutral", Esperando: "badge-neutral" };
  const TIPO = { voucher: "Voucher", suite: "Seña suites", rest: "Seña restaurante", saldo: "Saldo estadía" };

  let ultimaData = null;
  let abierto = null; // { id, modo: "mp" | "sin" }
  let otrosAbierto = false; // "Otros cobros abiertos" sigue desplegado al re-renderizar
  let listenersAttached = false;

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    elContent().addEventListener("click", async (ev) => {
      const btnModo = ev.target.closest(".btn-cobro-modo");
      if (btnModo) {
        const { id, modo } = btnModo.dataset;
        abierto = abierto && abierto.id === id && abierto.modo === modo ? null : { id, modo };
        renderContent(ultimaData);
        return;
      }
      const btnCand = ev.target.closest(".btn-cobro-candidata");
      if (btnCand) {
        await validar(btnCand, { cobro_id: btnCand.dataset.id, payment_id: btnCand.dataset.pago });
        return;
      }
      const btnMp = ev.target.closest(".btn-cobro-validar-mp");
      if (btnMp) {
        const input = btnMp.closest(".card-cobro-form").querySelector(".input-cobro-pago");
        const payment_id = input.value.replace(/\D/g, "");
        if (payment_id.length < 6) { alert("Escribí el número de operación de Mercado Pago."); return; }
        await validar(btnMp, { cobro_id: btnMp.dataset.id, payment_id });
        return;
      }
      const btnSin = ev.target.closest(".btn-cobro-validar-sin");
      if (btnSin) {
        const motivo = btnSin.closest(".card-cobro-form").querySelector(".input-cobro-motivo").value.trim();
        if (motivo.length < 10) { alert("Escribí el motivo (al menos 10 caracteres)."); return; }
        await validar(btnSin, { cobro_id: btnSin.dataset.id, sin_mp: true, motivo });
      }
    });
  }

  async function validar(btn, datos) {
    const c = (ultimaData.cobros || []).find(x => x.id === datos.cobro_id);
    if (!c) return;
    const como = datos.sin_mp ? "SIN transferencia de Mercado Pago (queda registrado tu usuario y el motivo)" : `con la transferencia ${datos.payment_id}`;
    const efecto = c.tipo === "saldo" ? "Se marca el saldo como pagado y se le avisa al cliente."
      : c.tipo === "voucher" ? "Se emite el voucher y se le envía al cliente."
      : "Se confirma la reserva y el cliente recibe la confirmación por WhatsApp. Si estaba cancelada, solo se reactiva si todavía hay lugar.";
    if (!confirm(`¿Validar ${c.cobro || "el cobro"} (${Utils.formatMonto(c.monto)}) ${como}?\n\n${efecto}`)) return;
    const form = btn.closest(".card");
    form.querySelectorAll("button, input, textarea").forEach(el => { el.disabled = true; });
    const textoOriginal = btn.textContent;
    btn.textContent = "Validando…";
    try {
      const res = await Api.validarCobro(datos);
      if (!res.ok) throw new Error(res.error || "No se pudo validar el cobro.");
      abierto = null;
      alert(res.mensaje || "Listo.");
      await render();
    } catch (err) {
      form.querySelectorAll("button, input, textarea").forEach(el => { el.disabled = false; });
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  function comprobanteHtml(comp) {
    if (!comp) return `<div class="card-sub">Sin comprobante.</div>`;
    const partes = [];
    if (comp.monto) partes.push(Utils.formatMonto(comp.monto));
    if (comp.fecha_hora) partes.push(comp.fecha_hora);
    if (comp.pagador_nombre) partes.push(comp.pagador_nombre);
    if (comp.pagador_cuit) partes.push("CUIT/DNI " + comp.pagador_cuit);
    if (comp.codigos && comp.codigos.length) partes.push("Códigos: " + comp.codigos.join(", "));
    return `<div class="card-sub">${Utils.escapeHtml(partes.join(" · ") || "Comprobante sin datos legibles.")}</div>`;
  }

  function formHtml(c) {
    if (!abierto || abierto.id !== c.id) return "";
    const id = Utils.escapeHtml(c.id);
    if (abierto.modo === "mp") {
      const cands = c.candidatas.length
        ? c.candidatas.map(t => `
          <div class="card-row">
            <div class="card-sub">MP ${Utils.escapeHtml(t.id)} · ${Utils.formatMonto(t.monto)} · ${Utils.escapeHtml(Utils.fechaCortaConDia(t.fecha))} ${Utils.escapeHtml(t.hora)}${t.mismo_cuit ? ` <span class="badge badge-ok">Mismo CUIT</span>` : ""}</div>
            <button type="button" class="btn-asignar btn-cobro-candidata" data-id="${id}" data-pago="${Utils.escapeHtml(t.id)}">Validar con esta</button>
          </div>`).join("")
        : `<div class="card-sub">No hay transferencias de ${Utils.formatMonto(c.monto)} sin imputar desde que se creó el cobro.</div>`;
      return `
        <div class="card-detail card-cobro-form">
          <div class="card-detail-label">Transferencias posibles (mismo monto, sin imputar)</div>
          ${cands}
          <div class="card-detail-label">Otra operación</div>
          <div class="card-asignar">
            <input type="text" inputmode="numeric" class="input-fecha input-cobro-pago" placeholder="N° de operación de Mercado Pago">
            <button type="button" class="btn-asignar btn-cobro-validar-mp" data-id="${id}">Validar</button>
          </div>
        </div>`;
    }
    return `
      <div class="card-detail card-cobro-form">
        <div class="card-detail-label">Validar sin transferencia de Mercado Pago</div>
        <div class="card-nota">
          <textarea class="input-nota input-cobro-motivo" placeholder="Motivo (ej.: pagó en efectivo en recepción, transferencia a otra cuenta…)"></textarea>
          <button type="button" class="btn-guardar-nota btn-cobro-validar-sin" data-id="${id}">Validar sin transferencia</button>
        </div>
      </div>`;
  }

  function cardCobro(c, { sinValidar = false } = {}) {
    const reg = c.registro;
    const sub = [TIPO[c.tipo] || c.tipo, c.creado ? "creado " + c.creado.slice(8, 10) + "/" + c.creado.slice(5, 7) + " " + c.creado.slice(11) : "", c.telefono]
      .filter(Boolean).map(Utils.escapeHtml).join(" · ");
    const regTxt = reg ? [reg.estado, reg.fecha, reg.nombre].filter(Boolean).join(" · ") : "No se encontró la reserva o el voucher";
    const id = Utils.escapeHtml(c.id);
    const modo = abierto && abierto.id === c.id ? abierto.modo : null;
    return `
      <div class="card">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${Utils.escapeHtml(c.cobro || "Cobro")}</div>
            <div class="card-sub">${sub}</div>
          </div>
          <div class="card-meta">
            <span class="card-hora">${Utils.formatMonto(c.monto)}</span>
            <span class="badge ${ESTADO_BADGE[c.estado] || "badge-neutral"}">${Utils.escapeHtml(c.estado)}</span>
          </div>
        </div>
        <div class="card-detail">
          <div class="card-detail-label">Reserva / voucher</div>
          <div class="card-sub">${Utils.escapeHtml(regTxt)}</div>
          <div class="card-detail-label">Comprobante</div>
          ${comprobanteHtml(c.comprobante)}
          ${c.notas ? `<div class="card-detail-label">Notas</div><div class="card-sub">${Utils.escapeHtml(c.notas)}</div>` : ""}
        </div>
        ${sinValidar ? "" : `
        <div class="card-asignar">
          <button type="button" class="${modo === "mp" ? "btn-asignar" : "btn-secundario"} btn-cobro-modo" data-id="${id}" data-modo="mp">Validar con MP${c.candidatas.length ? ` (${c.candidatas.length})` : ""}</button>
          <button type="button" class="${modo === "sin" ? "btn-asignar" : "btn-secundario"} btn-cobro-modo" data-id="${id}" data-modo="sin">Validar sin transferencia</button>
        </div>
        ${formHtml(c)}`}
      </div>`;
  }

  // La reserva/voucher ya quedó confirmado o pagado por otro medio: el cobro no requiere nada.
  function resuelto(c) {
    const est = (c.registro && c.registro.estado) || "";
    if (c.tipo === "saldo") return est.includes("saldo pagado");
    if (c.tipo === "voucher") return est === "Pagado";
    return ["Confirmada", "Alojado", "Finalizada", "Recibida"].includes(est);
  }

  function renderContent(data) {
    ultimaData = data;
    const cobros = data.cobros || [];
    // Tardío: la plata entró después de vencer. No se valida acá: se devuelve o se contacta al cliente.
    const tardios = cobros.filter(c => c.estado === "Tardío");
    const abiertos = cobros.filter(c => c.estado !== "Tardío" && !resuelto(c));
    const revisar = abiertos.filter(c => c.estado === "Revisar");
    const otros = abiertos.filter(c => c.estado !== "Revisar");
    const ocultos = cobros.length - tardios.length - abiertos.length;
    elContent().innerHTML = `
      <div class="section-title">Para revisar${revisar.length ? ` · ${revisar.length}` : ""}</div>
      <div class="estado-msg" style="padding-top: 0;">Comprobantes que el verificador no pudo asignar a una transferencia de Mercado Pago.</div>
      ${(data.avisos || []).map(a => `<div class="estado-msg error">${Utils.escapeHtml(a)}</div>`).join("")}
      ${revisar.length ? revisar.map(c => cardCobro(c)).join("") : `<div class="empty-msg">No hay cobros para revisar.</div>`}
      ${tardios.length ? `
        <div class="section-title">Transferencias tardías · ${tardios.length}</div>
        <div class="estado-msg" style="padding-top: 0;">Llegaron después de que venció el cobro: devolver la plata o contactar al cliente.</div>
        ${tardios.map(c => cardCobro(c, { sinValidar: true })).join("")}` : ""}
      ${otros.length ? `
        <details class="reserva-multiple cobros-otros"${otrosAbierto ? " open" : ""}>
          <summary>Otros cobros abiertos · ${otros.length}</summary>
          <div class="estado-msg" style="padding-top: 0;">Esperando el comprobante o vencidos sin pago, de los últimos 7 días.</div>
          ${otros.map(c => cardCobro(c)).join("")}
        </details>` : ""}
      ${ocultos ? `<div class="estado-msg">${ocultos} ${ocultos === 1 ? "cobro abierto no se muestra porque su reserva o voucher" : "cobros abiertos no se muestran porque su reserva o voucher"} ya está confirmado o pagado.</div>` : ""}
    `;
    const det = elContent().querySelector(".cobros-otros");
    if (det) det.addEventListener("toggle", () => { otrosAbierto = det.open; });
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    try {
      const data = await Api.cobros();
      if (data.ok === false) throw new Error(data.error || "No se pudieron leer los cobros.");
      elEstado().textContent = "";
      renderContent(data);
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
