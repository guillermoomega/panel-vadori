const ViewHoras = (() => {
  const elEstado = () => document.getElementById("horas-estado");
  const elContent = () => document.getElementById("horas-content");

  let rangoOverride = null; // { desde, hasta } en YYYY-MM-DD, o null = rango por defecto del backend
  let listenersAttached = false;
  let ultimoData = null;
  let pagando = false;

  let fichajesData = null;
  let fichajesVisibles = false;
  let editandoId = null;
  let nuevoFichajeVisible = false;
  let guardandoFichaje = false;

  let jornalVisible = false;
  let guardandoJornal = false;
  let borrandoJornal = false;

  let ultimoPago = null; // respuesta del último pago (para imprimir los recibos); se borra al cambiar de rango

  let excluidos = new Set(); // nombres excluidos del pago; se reinicia en cada carga de datos
  let filtroArea = ""; // "" = todas; se reinicia en cada carga de datos
  let detalleAbierto = new Set(); // nombres con el detalle de tramos desplegado

  function formatFechaHora(iso) {
    const d = new Date(iso);
    const fecha = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
    const hora = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
    return `${fecha} ${hora}`;
  }

  function isoAFechaInput(iso) {
    return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  }

  function isoAHoraInput(iso) {
    return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
  }

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    elContent().addEventListener("click", (ev) => {
      const btnToggle = ev.target.closest("#horas-btn-rango");
      if (btnToggle) {
        const form = document.getElementById("horas-rango-form");
        form.hidden = !form.hidden;
        return;
      }
      const btnAplicar = ev.target.closest("#horas-btn-aplicar");
      if (btnAplicar) {
        const desde = document.getElementById("horas-input-desde").value;
        const hasta = document.getElementById("horas-input-hasta").value;
        if (!desde || !hasta) return;
        rangoOverride = { desde, hasta };
        resetEstadoFichajes();
        render();
        return;
      }
      const btnReset = ev.target.closest("#horas-btn-reset");
      if (btnReset) {
        rangoOverride = null;
        resetEstadoFichajes();
        render();
        return;
      }
      const btnPagar = ev.target.closest("#horas-btn-pagar");
      if (btnPagar) {
        pagar();
        return;
      }
      const btnRecibos = ev.target.closest("#horas-btn-recibos");
      if (btnRecibos) {
        imprimirRecibos();
        return;
      }
      const btnFichajes = ev.target.closest("#horas-btn-fichajes");
      if (btnFichajes) {
        toggleFichajes();
        return;
      }
      const btnNuevoToggle = ev.target.closest("#horas-btn-nuevo-fichaje");
      if (btnNuevoToggle) {
        nuevoFichajeVisible = !nuevoFichajeVisible;
        editandoId = null;
        rerenderContent();
        return;
      }
      const btnJornalToggle = ev.target.closest("#horas-btn-jornal");
      if (btnJornalToggle) {
        jornalVisible = !jornalVisible;
        rerenderContent();
        return;
      }
      const btnGuardarJornal = ev.target.closest("#horas-btn-guardar-jornal");
      if (btnGuardarJornal) {
        guardarJornal();
        return;
      }
      const btnGuardarNuevo = ev.target.closest("#horas-btn-guardar-nuevo");
      if (btnGuardarNuevo) {
        guardarNuevoFichaje();
        return;
      }
      const btnBorrarJornal = ev.target.closest(".btn-borrar-jornal");
      if (btnBorrarJornal) {
        borrarJornal(btnBorrarJornal.dataset.id);
        return;
      }
      const btnEditar = ev.target.closest(".btn-editar-fichaje");
      if (btnEditar) {
        editandoId = btnEditar.dataset.id;
        nuevoFichajeVisible = false;
        rerenderContent();
        return;
      }
      const btnCancelarEdit = ev.target.closest(".btn-cancelar-fichaje");
      if (btnCancelarEdit) {
        editandoId = null;
        rerenderContent();
        return;
      }
      const cabecera = ev.target.closest(".persona-toggle");
      if (cabecera) {
        const nombre = cabecera.dataset.nombre;
        if (detalleAbierto.has(nombre)) detalleAbierto.delete(nombre); else detalleAbierto.add(nombre);
        rerenderContent();
        return;
      }
      const btnGuardarEdit = ev.target.closest(".btn-guardar-fichaje");
      if (btnGuardarEdit) {
        guardarEdicionFichaje(btnGuardarEdit.dataset.id);
      }
    });
    elContent().addEventListener("change", (ev) => {
      const areaSelect = ev.target.closest("#horas-filtro-area");
      if (areaSelect) {
        filtroArea = areaSelect.value;
        rerenderContent();
        return;
      }
      const chk = ev.target.closest(".chk-incluir-persona");
      if (!chk) return;
      const nombre = chk.dataset.nombre;
      if (chk.checked) excluidos.delete(nombre);
      else excluidos.add(nombre);
      rerenderContent();
    });
  }

  function rerenderContent() {
    if (ultimoData) renderContent(ultimoData);
  }

  function resetEstadoFichajes() {
    ultimoPago = null;
    fichajesData = null;
    fichajesVisibles = false;
    editandoId = null;
    nuevoFichajeVisible = false;
  }

  async function toggleFichajes() {
    if (fichajesVisibles) {
      fichajesVisibles = false;
      rerenderContent();
      return;
    }
    fichajesVisibles = true;
    if (fichajesData) {
      rerenderContent();
      return;
    }
    elEstado().textContent = "Cargando fichajes…";
    try {
      fichajesData = await Api.fichajes(rangoOverride);
      elEstado().textContent = "";
      rerenderContent();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  async function guardarNuevoFichaje() {
    if (guardandoFichaje) return;
    const nombre = document.getElementById("fichaje-nuevo-nombre").value.trim();
    const tipo = document.getElementById("fichaje-nuevo-tipo").value;
    const fecha = document.getElementById("fichaje-nuevo-fecha").value;
    const hora = document.getElementById("fichaje-nuevo-hora").value;
    if (!nombre || !fecha || !hora) return;

    guardandoFichaje = true;
    const btn = document.getElementById("horas-btn-guardar-nuevo");
    if (btn) { btn.disabled = true; btn.textContent = "Guardando…"; }
    elEstado().textContent = "";
    elEstado().classList.remove("error");
    try {
      await Api.crearFichaje({ nombre, tipo, fecha, hora });
      nuevoFichajeVisible = false;
      if (fichajesVisibles) fichajesData = await Api.fichajes(rangoOverride);
      await render();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
      const btnAfter = document.getElementById("horas-btn-guardar-nuevo");
      if (btnAfter) { btnAfter.disabled = false; btnAfter.textContent = "Agregar"; }
    } finally {
      guardandoFichaje = false;
    }
  }

  async function guardarJornal() {
    if (guardandoJornal) return;
    const nombre = document.getElementById("jornal-nombre").value.trim();
    const categoria_id = document.getElementById("jornal-categoria").value;
    const horasTxt = document.getElementById("jornal-horas").value.replace(",", ".");
    const fecha = document.getElementById("jornal-fecha").value;
    const horas = Number(horasTxt);
    if (!nombre || !categoria_id || !fecha || !horasTxt) {
      elEstado().textContent = "Completá nombre, categoría, horas y fecha.";
      elEstado().classList.add("error");
      return;
    }
    if (!(horas > 0 && horas <= 15)) {
      elEstado().textContent = "Las horas tienen que ser un número mayor a 0 y hasta 15.";
      elEstado().classList.add("error");
      return;
    }

    guardandoJornal = true;
    const btn = document.getElementById("horas-btn-guardar-jornal");
    if (btn) { btn.disabled = true; btn.textContent = "Guardando…"; }
    elEstado().textContent = "";
    elEstado().classList.remove("error");
    try {
      const res = await Api.cargarJornal({ nombre, categoria_id, horas, fecha });
      jornalVisible = false;
      if (fichajesVisibles) fichajesData = await Api.fichajes(rangoOverride);
      await render();
      elEstado().textContent = `Jornal cargado: ${nombre}, ${horas} h de ${res.categoria} (${Utils.formatMonto(res.monto)}).`;
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
      const btnAfter = document.getElementById("horas-btn-guardar-jornal");
      if (btnAfter) { btnAfter.disabled = false; btnAfter.textContent = "Guardar jornal"; }
    } finally {
      guardandoJornal = false;
    }
  }

  // Borra un jornal cargado desde el panel: el backend elimina sus dos registros (Entrada y Salida)
  async function borrarJornal(id) {
    if (borrandoJornal || !fichajesData) return;
    const f = fichajesData.fichajes.find(x => x.id === id);
    if (!f) return;
    const ok = window.confirm(`¿Borrar el jornal de ${f.nombre || "?"} del ${formatFechaHora(f.timestamp)}?

Se eliminan su Entrada y su Salida.`);
    if (!ok) return;

    borrandoJornal = true;
    elEstado().textContent = "Borrando jornal…";
    elEstado().classList.remove("error");
    try {
      await Api.borrarJornal(id);
      fichajesData = await Api.fichajes(rangoOverride);
      await render();
      elEstado().textContent = `Jornal de ${f.nombre || "?"} borrado.`;
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    } finally {
      borrandoJornal = false;
    }
  }

  function jornalSectionHtml(data) {
    const categorias = data.categorias || [];
    const opcionesCat = categorias.map(c =>
      `<option value="${Utils.escapeHtml(c.id)}">${Utils.escapeHtml(c.nombre)}${c.jornal ? ` — ${Utils.formatMonto(c.jornal)}/h` : ""}</option>`).join("");
    return `
      <div class="horas-periodo">
        <button type="button" id="horas-btn-jornal" class="btn-link">${jornalVisible ? "Cancelar" : "+ Cargar jornal"}</button>
      </div>
      <div class="card-walkin-form jornal-form" ${jornalVisible ? "" : "hidden"}>
        <!-- Nombre eventual: queda solo en Fichajes, no se vincula con Equipo -->
        <input type="text" id="jornal-nombre" class="input-fecha" placeholder="Nombre" autocomplete="off">
        <select id="jornal-categoria" class="input-fecha">
          <option value="">Categoría…</option>
          ${opcionesCat}
        </select>
        <input type="number" id="jornal-horas" class="input-fecha" placeholder="Horas trabajadas" min="0.25" max="15" step="0.25" inputmode="decimal">
        <input type="date" id="jornal-fecha" class="input-fecha" value="${isoAFechaInput(new Date())}" title="Día trabajado">
        <button type="button" id="horas-btn-guardar-jornal" class="btn-walkin-confirmar">Guardar jornal</button>
      </div>`;
  }

  async function guardarEdicionFichaje(id) {
    if (guardandoFichaje) return;
    const fila = document.querySelector(`.mesa-row[data-id="${id}"]`);
    const fecha = fila.querySelector(".fichaje-input-fecha").value;
    const hora = fila.querySelector(".fichaje-input-hora").value;
    const tipo = fila.querySelector(".fichaje-input-tipo").value;
    if (!fecha || !hora) return;

    guardandoFichaje = true;
    elEstado().textContent = "";
    elEstado().classList.remove("error");
    try {
      await Api.editarFichaje(id, fecha, hora, tipo);
      editandoId = null;
      fichajesData = await Api.fichajes(rangoOverride);
      await render();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    } finally {
      guardandoFichaje = false;
    }
  }

  function personasVisibles(data) {
    return filtroArea ? data.personas.filter(p => p.area === filtroArea) : data.personas;
  }

  function listaAreas(data) {
    return [...new Set(data.personas.map(p => p.area).filter(Boolean))].sort();
  }

  function filtroAreaHtml(data) {
    const areas = listaAreas(data);
    if (!areas.length) return "";
    const opciones = areas.map(a => `<option value="${Utils.escapeHtml(a)}" ${filtroArea === a ? "selected" : ""}>${Utils.escapeHtml(a)}</option>`).join("");
    return `
      <div class="horas-periodo">
        <label for="horas-filtro-area">Área:</label>
        <select id="horas-filtro-area" class="input-fecha">
          <option value="" ${filtroArea === "" ? "selected" : ""}>Todas</option>
          ${opciones}
        </select>
      </div>`;
  }

  function totalAjustado(data) {
    return personasVisibles(data).reduce((acc, p) => excluidos.has(p.nombre) ? acc : acc + (p.monto || 0), 0);
  }

  // Personas que quedan fuera del filtro de área también quedan fuera del pago:
  // el backend no conoce el filtro, así que se suman a la lista de excluidos que se le envía.
  function exclusionesEfectivas(data) {
    if (!filtroArea) return [...excluidos];
    const fueraDeArea = data.personas.filter(p => p.area !== filtroArea).map(p => p.nombre);
    return [...new Set([...excluidos, ...fueraDeArea])];
  }

  async function pagar() {
    if (pagando || !ultimoData) return;
    const monto = Utils.formatMonto(totalAjustado(ultimoData));
    const desdeTxt = formatFechaHora(ultimoData.desde);
    const hastaTxt = formatFechaHora(ultimoData.hasta);
    const excluidosTxt = excluidos.size ? `\n\nNo incluye a: ${[...excluidos].join(", ")}.` : "";
    const areaTxt = filtroArea ? `\nÁrea: ${filtroArea}.` : "";
    const proveedorTxt = filtroArea ? `Sueldos (${filtroArea})` : "sueldos";
    const ok = window.confirm(`¿Confirmar el pago de ${monto} por el período ${desdeTxt} → ${hastaTxt}?${areaTxt}${excluidosTxt}\n\nSe va a generar un comprobante de gasto (${proveedorTxt}, Caja GV) que después se cruza con lo egresado en el turno.

Las horas pagadas dejan de aparecer en el panel.`);
    if (!ok) return;

    pagando = true;
    const btn = document.getElementById("horas-btn-pagar");
    if (btn) { btn.disabled = true; btn.textContent = "Pagando…"; }
    elEstado().textContent = "";
    elEstado().classList.remove("error");

    try {
      const res = await Api.pagarHoras(rangoOverride, exclusionesEfectivas(ultimoData), filtroArea || null);
      if (!res.ok) throw new Error(res.error || "No se pudo registrar el pago.");
      // Las horas pagadas ya no vienen del backend: se recarga para que desaparezcan
      fichajesData = null;
      fichajesVisibles = false;
      ultimoPago = { ...res, area: filtroArea, fecha: new Date().toISOString() };
      await render();
      elEstado().textContent = `Pago de ${Utils.formatMonto(res.monto)} registrado (comprobante ${res.comprobante_id}).`
        + (res.marcar_error ? ` ${res.marcar_error}` : "");
      if (res.marcar_error) elEstado().classList.add("error");
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
      if (btn) { btn.disabled = false; btn.textContent = "Pagar"; }
    } finally {
      pagando = false;
    }
  }

  function horasRecibo(h) {
    let hs = Math.floor(h);
    let min = Math.round((h - hs) * 60);
    if (min === 60) { hs += 1; min = 0; }
    return min ? `${hs} h ${min} min` : `${hs} h`;
  }

  // Planilla de recibos del último pago: uno por persona pagada, 6 por hoja A4, para imprimir, cortar y firmar
  function imprimirRecibos() {
    if (!ultimoPago) return;
    const pagadas = (ultimoPago.personas || []).filter(p => !p.excluido && p.monto);
    if (!pagadas.length) return;
    const tz = "America/Argentina/Buenos_Aires";
    const fechaCorta = (iso) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: tz });
    const fechaPago = fechaCorta(ultimoPago.fecha);
    // Desde 2026-12-07 el período termina a las 23:00 del día "hasta" (antes, 08:00 del día siguiente al último trabajado)
    const hastaD = new Date(ultimoPago.hasta);
    const finUltimoDia = hastaD.toLocaleTimeString("en-GB", { hour: "2-digit", timeZone: tz }) === "08" ? new Date(hastaD.getTime() - 864e5) : hastaD;
    const periodo = `${fechaCorta(ultimoPago.desde)} al ${fechaCorta(finUltimoDia.toISOString())}`;
    const area = ultimoPago.area === "Salon" ? "Salón" : (ultimoPago.area || ""); // solo en la barra de pantalla
    const e = Utils.escapeHtml;
    const recibo = (p, i) => {
      // Si la persona tuvo tramos con tarifas distintas, horas × tarifa no da el total: no se muestra un valor hora engañoso
      const tarifaUnica = p.tarifa && Math.abs(p.horas * p.tarifa - p.monto) < 1;
      return `
      <div class="recibo">
        <div class="r-grid">
          <div><span>Nombre</span><b>${e(p.nombre)}</b></div>
          <div><span>Horas</span><b>${horasRecibo(p.horas)}</b></div>
          <div><span>Valor hora</span><b>${tarifaUnica ? Utils.formatMonto(p.tarifa) : "según categoría"}</b></div>
          <div><span>Período</span><b>${periodo}</b></div>
          <div><span>Fecha de pago</span><b>${fechaPago}</b></div>
          <div class="r-comp"><span>Comprobante</span><b>${e(ultimoPago.comprobante_id || "")}</b></div>
        </div>
        <div class="r-firma">
          <div class="r-linea">Firma</div>
          <div class="r-linea">Aclaración</div>
          <div class="r-total"><span>TOTAL</span><b>${Utils.formatMonto(p.monto)}</b></div>
        </div>
      </div>`;
    };
    const total = pagadas.reduce((s, p) => s + p.monto, 0);
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Recibos de sueldo ${fechaPago}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; margin: 0; font-size: 12px; }
  .barra { padding: 10px; display: flex; gap: 12px; align-items: center; border-bottom: 1px solid #ccc; }
  .barra button { font-size: 14px; padding: 6px 14px; }
  .recibo { border: 1.5px solid #000; padding: 4mm 6mm 3mm; height: 42mm; margin: 0 0 3.5mm; page-break-inside: avoid; break-inside: avoid; display: flex; flex-direction: column; }
  .r-grid { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 2.5mm 6mm; }
  .r-grid div { display: flex; justify-content: space-between; gap: 3mm; border-bottom: 1px dotted #999; padding-bottom: 1mm; white-space: nowrap; }
  .r-grid span { color: #444; }
  .r-comp b { font-weight: normal; font-size: 9px; color: #666; }
  .r-firma { margin-top: auto; display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 6mm; align-items: end; }
  .r-linea { border-top: 1px solid #000; padding-top: 1mm; text-align: center; font-size: 10px; color: #444; }
  .r-total { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #000; padding-bottom: 1mm; }
  .r-total span { color: #444; }
  .r-total b { font-size: 16px; }
  @media print { .barra { display: none; } }
</style></head><body>
<div class="barra"><button onclick="window.print()">Imprimir</button><span>${pagadas.length} recibo(s) · Total ${Utils.formatMonto(total)}${area ? " · " + e(area) : ""}</span></div>
<div>${pagadas.map(recibo).join("")}</div>
</body></html>`;
    const w = window.open("", "_blank");
    if (!w) { alert("El navegador bloqueó la ventana de recibos. Permití las ventanas emergentes para el panel."); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  // Un tramo de más de 16 h casi siempre es una Salida u Entrada que falta: se marca para revisar antes de pagar
  const TRAMO_LARGO_H = 16;

  function filaTramo(t, tarifaDistinta) {
    const tz = "America/Argentina/Buenos_Aires";
    const dia = new Date(t.entrada).toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: tz });
    const mismoDia = isoAFechaInput(t.entrada) === isoAFechaInput(t.salida);
    const salidaTxt = mismoDia ? isoAHoraInput(t.salida) : `${new Date(t.salida).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: tz })} ${isoAHoraInput(t.salida)}`;
    const extras = [
      t.jornal ? `<span class="badge badge-neutral">${Utils.escapeHtml(t.jornal)}</span>` : "",
      tarifaDistinta && t.tarifa ? `<span class="tramo-tarifa">${Utils.formatMonto(t.tarifa)}/h</span>` : "",
      t.horas > TRAMO_LARGO_H ? `<span class="badge badge-warn">Revisar: falta un fichaje</span>` : ""
    ].filter(Boolean).join(" ");
    return `
      <div class="tramo-row">
        <span class="tramo-dia">${Utils.escapeHtml(dia)}</span>
        <span class="tramo-horario">${isoAHoraInput(t.entrada)} → ${salidaTxt}</span>
        <span class="tramo-horas">${t.horas_texto}</span>
        ${extras ? `<div class="tramo-extras">${extras}</div>` : ""}
      </div>`;
  }

  function cardPersona(p) {
    const incluido = !excluidos.has(p.nombre);
    const abierto = detalleAbierto.has(p.nombre);
    const tramos = p.tramos || [];
    const tarifaDistinta = new Set(tramos.map(t => t.tarifa)).size > 1;
    const hayLargo = tramos.some(t => t.horas > TRAMO_LARGO_H);
    const montoTxt = p.sin_tarifa
      ? `<span class="badge badge-warn">Sin tarifa</span>`
      : `<span class="card-hora">${Utils.formatMonto(p.monto)}</span>`;
    const detalle = abierto && tramos.length
      ? `<div class="card-detail tramos-lista">${tramos.map(t => filaTramo(t, tarifaDistinta)).join("")}</div>`
      : "";
    return `
      <div class="card${incluido ? "" : " card-persona-excluida"}">
        <div class="card-row">
          <label class="chk-pagar-label" title="Sumar al pago">
            <input type="checkbox" class="chk-incluir-persona" data-nombre="${Utils.escapeHtml(p.nombre)}" ${incluido ? "checked" : ""}>
          </label>
          <div class="card-main persona-toggle card-clickable" data-nombre="${Utils.escapeHtml(p.nombre)}" title="Ver detalle de horas">
            <div class="card-title">${Utils.escapeHtml(p.nombre)} <span class="card-info-icon">${abierto ? "▾" : "▸"}</span></div>
            <div class="card-sub">${p.horas_texto}${p.area ? ` · ${Utils.escapeHtml(p.area)}` : ""}${hayLargo ? ` <span class="badge badge-warn">Revisar</span>` : ""}</div>
          </div>
          <div class="card-meta">${montoTxt}</div>
        </div>
        ${detalle}
      </div>`;
  }

  function filaSinResolver(w) {
    const tipoTxt = w.tipo === "Entrada" ? "entrada sin salida" : "salida sin entrada";
    return `
      <div class="mesa-row">
        <div class="mesa-row-info">
          <div>${Utils.escapeHtml(w.nombre)} — ${tipoTxt}</div>
          <div class="mesa-row-sub">${formatFechaHora(w.timestamp)}</div>
        </div>
      </div>`;
  }

  function filaFichaje(f) {
    if (editandoId === f.id) {
      return `
        <div class="mesa-row" data-id="${f.id}">
          <div class="mesa-row-info">
            <div>${Utils.escapeHtml(f.nombre || "?")}</div>
            <div class="mesa-row-sub">
              <select class="input-fecha fichaje-input-tipo">
                <option value="Entrada"${f.tipo === "Entrada" ? " selected" : ""}>Entrada</option>
                <option value="Salida"${f.tipo === "Salida" ? " selected" : ""}>Salida</option>
              </select>
              <input type="date" class="input-fecha fichaje-input-fecha" value="${isoAFechaInput(f.timestamp)}">
              <input type="time" class="input-fecha fichaje-input-hora" value="${isoAHoraInput(f.timestamp)}">
            </div>
          </div>
          <div class="card-right">
            <button type="button" class="btn-link btn-guardar-fichaje" data-id="${f.id}">Guardar</button>
            <button type="button" class="btn-link btn-cancelar-fichaje">Cancelar</button>
          </div>
        </div>`;
    }
    const notaHtml = (f.tiene_timpstamp ? "" : ` <span class="badge badge-warn">Hora aproximada</span>`)
      + (f.categoria ? ` <span class="badge badge-neutral">Jornal</span>` : "");
    const borrarHtml = f.categoria
      ? `<button type="button" class="btn-link btn-borrar-jornal" data-id="${f.id}">Borrar</button>`
      : "";
    return `
      <div class="mesa-row" data-id="${f.id}">
        <div class="mesa-row-info">
          <div>${Utils.escapeHtml(f.nombre || "?")} — ${Utils.escapeHtml(f.tipo || "?")}</div>
          <div class="mesa-row-sub">${formatFechaHora(f.timestamp)}${notaHtml}</div>
        </div>
        <div class="card-right">
          <button type="button" class="btn-link btn-editar-fichaje" data-id="${f.id}">Editar</button>
          ${borrarHtml}
        </div>
      </div>`;
  }

  function fichajesSectionHtml() {
    const ahora = new Date();
    const nuevoFormHtml = `
      <div id="fichaje-nuevo-form" class="card-walkin-form" ${nuevoFichajeVisible ? "" : "hidden"}>
        <input type="text" id="fichaje-nuevo-nombre" class="input-fecha" placeholder="Nombre">
        <select id="fichaje-nuevo-tipo" class="input-fecha">
          <option value="Entrada">Entrada</option>
          <option value="Salida">Salida</option>
        </select>
        <input type="date" id="fichaje-nuevo-fecha" class="input-fecha" value="${isoAFechaInput(ahora)}">
        <input type="time" id="fichaje-nuevo-hora" class="input-fecha" value="${isoAHoraInput(ahora)}">
        <button type="button" id="horas-btn-guardar-nuevo" class="btn-walkin-confirmar">Agregar</button>
      </div>`;

    let listaFichajesHtml = "";
    if (fichajesVisibles) {
      if (!fichajesData) {
        listaFichajesHtml = `<div class="empty-msg">Cargando…</div>`;
      } else if (fichajesData.fichajes.length) {
        listaFichajesHtml = `<div class="card">${fichajesData.fichajes.map(filaFichaje).join("")}</div>`;
      } else {
        listaFichajesHtml = `<div class="empty-msg">Sin fichajes registrados en este período.</div>`;
      }
    }

    return `
      <div class="section-title">Fichajes</div>
      <div class="horas-periodo">
        <button type="button" id="horas-btn-fichajes" class="btn-link">${fichajesVisibles ? "Ocultar detalle" : "Ver detalle"}</button>
        <button type="button" id="horas-btn-nuevo-fichaje" class="btn-link">${nuevoFichajeVisible ? "Cancelar" : "+ Agregar fichaje"}</button>
      </div>
      ${nuevoFormHtml}
      ${listaFichajesHtml}
    `;
  }

  function renderContent(data) {
    ultimoData = data;
    const desdeStr = data.desde.slice(0, 10);
    const hastaStr = data.hasta.slice(0, 10);

    const visibles = personasVisibles(data);
    const personasHtml = visibles.length
      ? visibles.map(cardPersona).join("")
      : `<div class="empty-msg">${filtroArea ? "Sin personas en esta área para el período." : "Sin fichajes registrados en este período."}</div>`;

    const totalMontoAjustado = totalAjustado(data);
    const totalTxt = visibles.length ? Utils.formatMonto(totalMontoAjustado) : "—";
    const hayMontoAPagar = visibles.length > 0 && totalMontoAjustado > 0;
    const puedePagar = hayMontoAPagar && filtroArea !== "";
    const necesitaElegirArea = hayMontoAPagar && filtroArea === "";

    const sinResolverHtml = data.sin_resolver.length
      ? `
        <div class="section-title">Sin resolver</div>
        <div class="card">
          ${data.sin_resolver.map(filaSinResolver).join("")}
        </div>`
      : "";

    elContent().innerHTML = `
      <div class="horas-periodo">
        Período: <strong>${formatFechaHora(data.desde)}</strong> → <strong>${formatFechaHora(data.hasta)}</strong>
        <button type="button" id="horas-btn-rango" class="btn-link">Cambiar rango</button>
      </div>
      <div id="horas-rango-form" class="card-walkin-form" hidden>
        <input type="date" id="horas-input-desde" class="input-fecha" value="${desdeStr}">
        <span>a</span>
        <input type="date" id="horas-input-hasta" class="input-fecha" value="${hastaStr}">
        <button type="button" id="horas-btn-aplicar" class="btn-walkin-confirmar">Aplicar</button>
        ${rangoOverride ? `<button type="button" id="horas-btn-reset" class="btn-link">Por defecto</button>` : ""}
      </div>

      ${ultimoPago ? `
      <div class="card card-row">
        <div class="card-main">
          <div class="card-title">Pago registrado: ${Utils.formatMonto(ultimoPago.monto)}</div>
          <div class="card-sub">${(ultimoPago.personas || []).filter(p => !p.excluido && p.monto).length} persona(s)${ultimoPago.area ? ` · ${Utils.escapeHtml(ultimoPago.area === "Salon" ? "Salón" : ultimoPago.area)}` : ""}</div>
        </div>
        <div class="card-right">
          <button type="button" id="horas-btn-recibos" class="btn-sumar">Imprimir recibos</button>
        </div>
      </div>` : ""}
      ${filtroAreaHtml(data)}
      <div class="section-title">Horas por persona</div>
      ${jornalSectionHtml(data)}
      ${personasHtml}
      <div class="card card-row">
        <div class="card-main">
          <div class="card-title">Total</div>
        </div>
        <div class="card-right">
          <span class="card-hora">${totalTxt}</span>
          ${puedePagar ? `<button type="button" id="horas-btn-pagar" class="btn-sumar">Pagar</button>` : ""}
          ${necesitaElegirArea ? `<span class="badge badge-warn">Elegí un área para pagar</span>` : ""}
        </div>
      </div>

      ${sinResolverHtml}
      ${fichajesSectionHtml()}
    `;
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    try {
      const data = await Api.horas(rangoOverride);
      elEstado().textContent = "";
      excluidos = new Set();
      filtroArea = "";
      detalleAbierto = new Set();
      renderContent(data);
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
