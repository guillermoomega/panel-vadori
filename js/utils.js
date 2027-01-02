const Utils = (() => {
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
                 "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const MESES_ABREV = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const DIAS_ABREV = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function fechaLarga(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return `${DIAS[date.getDay()]} ${d} de ${MESES[m - 1]}`;
  }

  function fechaCorta(iso) {
    const [, m, d] = iso.split("-");
    return `${d}/${m}`;
  }

  function fechaAbrev(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const dia = DIAS[date.getDay()];
    return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${d} de ${MESES_ABREV[m - 1]}`;
  }

  function fechaCortaConDia(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const dd = String(d).padStart(2, "0");
    const mm = String(m).padStart(2, "0");
    return `${DIAS_ABREV[date.getDay()]} ${dd}/${mm}`;
  }

  function rangoFechas(checkin, checkout) {
    if (!checkout || checkout === checkin) return fechaAbrev(checkin);
    return `${fechaAbrev(checkin)} - ${fechaAbrev(checkout)}`;
  }

  function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d + n);
    const y2 = date.getFullYear();
    const m2 = String(date.getMonth() + 1).padStart(2, "0");
    const d2 = String(date.getDate()).padStart(2, "0");
    return `${y2}-${m2}-${d2}`;
  }

  // Estado real de la reserva de suite: Pendiente (espera pago de seña), Confirmada (seña pagada
  // o salteada con vvs272), Alojado (el equipo marcó "Llegó"), Finalizada (18:00 del día de salida)
  // o Cancelada. Se muestra tal cual viene de Airtable, sin estados derivados.
  function estadoReservaSuite(reserva) {
    return reserva.estado;
  }

  const BADGE_RESERVA = {
    "Confirmada": "badge-ok",
    "Alojado": "badge-ok",
    "Finalizada": "badge-neutral",
    "Recibida": "badge-ok",
    "Pendiente": "badge-warn",
    "Cancelada": "badge-neutral"
  };

  function badgeClaseReserva(estado) {
    return BADGE_RESERVA[estado] || "badge-neutral";
  }

  const BADGE_LIMPIEZA = {
    "Lista": "badge-ok",
    "ocupada": "badge-neutral",
    "desocupada": "badge-warn",
    "fuera de servicio": "badge-bad"
  };

  function badgeClaseLimpieza(estado) {
    return BADGE_LIMPIEZA[estado] || "badge-neutral";
  }

  const CLASE_LIMPIEZA_CARD = {
    "Lista": "estado-lista",
    "ocupada": "estado-ocupada",
    "desocupada": "estado-desocupada",
    "fuera de servicio": "estado-fuera"
  };

  function claseCardLimpieza(estado) {
    return CLASE_LIMPIEZA_CARD[estado] || "";
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str ?? "";
    return div.innerHTML;
  }

  function formatMonto(n) {
    return `$${Number(n).toLocaleString("es-AR")}`;
  }

  // Normaliza Tipo_unidad de Airtable ("cuarto ", "Suites", etc.) a una etiqueta prolija.
  function tipoUnidadLabel(tipo) {
    if (!tipo) return null;
    const t = tipo.trim().toLowerCase();
    if (t === "cuarto") return "Suite Estándar";
    if (t === "suite" || t === "suites") return "Suite Premium";
    return tipo.trim();
  }

  // Cama de la reserva para la tarjeta: "Cama matrimonial", "Cama matrimonial + individual", "Cama 3 individuales"
  function camaLabel(r) {
    const t = (r.tipo_cama || "").trim();
    if (!t) return null;
    return /^cama/i.test(t) ? t : "Cama " + t.toLowerCase();
  }

  // Unidades que se le pueden asignar a una reserva: las de su tipo sin otra reserva no cancelada que se
  // superponga en fechas (mismo criterio que panel_asignar: el ingreso de una puede coincidir con la salida
  // de otra). Si es un cuarto y no queda ninguno libre, se ofrecen las suites libres como upgrade.
  // `reservas` tiene que cubrir toda la estadía de `r` (lista de /ocupacion).
  function unidadesAsignables(r, unidades, reservas) {
    const checkout = r.checkout && r.checkout > r.checkin ? r.checkout : addDays(r.checkin, 1);
    const ocupadas = new Set(reservas
      .filter(o => o.id !== r.id && o.unidad_id && o.estado !== "Cancelada" && o.checkin < checkout && o.checkout > r.checkin)
      .map(o => o.unidad_id));
    const libres = unidades.filter(u => !ocupadas.has(u.id));
    const tipo = r.tipo_unidad ? (r.tipo_unidad.trim().toLowerCase().includes("cuarto") ? "cuarto" : "suite") : null;
    const opciones = libres.filter(u => !tipo || u.tipo === tipo).map(u => ({ unidad: u, upgrade: false }));
    if (!opciones.length && tipo === "cuarto") {
      opciones.push(...libres.filter(u => u.tipo === "suite").map(u => ({ unidad: u, upgrade: true })));
    }
    return opciones;
  }

  // <option> del selector de unidad. Para un ingreso de hoy se aclara si la unidad todavía no está lista.
  function opcionesUnidad(r, unidades, reservas) {
    const opciones = unidadesAsignables(r, unidades, reservas);
    if (!opciones.length) return `<option value="" disabled>Sin unidades libres en esas fechas</option>`;
    const hoy = todayISO();
    return opciones.map(({ unidad: u, upgrade }) => {
      let texto = u.nombre;
      if (upgrade) texto += " (upgrade)";
      if (r.checkin === hoy && u.estado && u.estado !== "Lista") texto += ` — ${u.estado.toLowerCase()}`;
      return `<option value="${escapeHtml(u.id)}">${escapeHtml(texto)}</option>`;
    }).join("");
  }

  // Selector de unidad de una tarjeta de reserva: "Asignar" si está sin unidad; si ya tiene una y todavía no salió,
  // botón "Cambiar unidad" que abre el selector con las otras unidades libres en esas fechas (n8n panel_asignar:
  // si el huésped ya está alojado, la unidad que deja queda Lista).
  function bloqueAsignar(r, unidades, reservas) {
    const id = escapeHtml(r.id);
    if (r.sin_asignar) {
      return `<div class="card-asignar">
          <select class="select-unidad">
            <option value="">Elegir unidad…</option>
            ${opcionesUnidad(r, unidades, reservas)}
          </select>
          <button type="button" class="btn-asignar" data-reserva-id="${id}">Asignar</button>
        </div>`;
    }
    if (r.estado === "Cancelada" || !r.unidad_id || !r.checkout || r.checkout <= todayISO()) return "";
    const otras = unidades.filter(u => u.id !== r.unidad_id);
    return `<div class="card-cambiar"><button type="button" class="btn-cambiar-unidad">Cambiar unidad</button></div>
        <div class="card-asignar" hidden>
          <select class="select-unidad">
            <option value="">Nueva unidad…</option>
            ${opcionesUnidad(r, otras, reservas)}
          </select>
          <button type="button" class="btn-asignar" data-reserva-id="${id}" data-unidad-actual="${escapeHtml(r.unidad || "la actual")}">Cambiar</button>
        </div>`;
  }

  // Consumos del restaurante cargados a la estadía (Timoniere → Reservas_Suites.Consumos_resto) que todavía no se cobraron.
  function tieneConsumos(r) {
    return Number(r.consumos_resto) > 0 && r.estado !== "Cancelada";
  }

  // Filas de cobro para el detalle de la tarjeta: saldo de la estadía, consumos pendientes (con el detalle por mesa) y total.
  function filasCobro(r) {
    if (r.estado === "Cancelada") return [];
    const filas = [];
    if (r.saldo_estadia !== null && r.saldo_estadia !== undefined) filas.push(["Estadía (saldo)", escapeHtml(formatMonto(r.saldo_estadia))]);
    if (tieneConsumos(r)) {
      const lineas = String(r.consumos_detalle || "").split("\n").map((l) => l.trim()).filter((l) => l && !/\(cobrado\)$/.test(l));
      filas.push(["Consumos resto", `<strong class="txt-consumos">${escapeHtml(formatMonto(r.consumos_resto))}</strong>` +
        (lineas.length ? `<div class="consumos-lineas">${lineas.map(escapeHtml).join("<br>")}</div>` : "")]);
      filas.push(["Total a cobrar", `<strong>${escapeHtml(formatMonto(r.total_a_cobrar))}</strong>`]);
    }
    return filas;
  }

  // Línea resaltada en la tarjeta (visible sin abrir el detalle) cuando hay consumos pendientes.
  function lineaConsumos(r) {
    if (!tieneConsumos(r)) return "";
    return `<div class="card-sub card-consumos">🍽 Consumos pendientes: ${escapeHtml(formatMonto(r.consumos_resto))} · Total a cobrar ${escapeHtml(formatMonto(r.total_a_cobrar))}</div>`;
  }

  // Botón "Llegó" (Confirmada con unidad, de su ingreso a su salida) o "Deshacer llegada" (Alojado).
  // n8n panel_llegada: Llegó pasa la reserva a Alojado y la unidad a ocupada; Deshacer la vuelve a Confirmada.
  function bloqueLlegada(r) {
    const hoy = todayISO();
    const id = escapeHtml(r.id);
    if (r.estado === "Alojado") {
      return `<div class="card-pagar"><button type="button" class="btn-secundario btn-llegada" data-reserva-id="${id}" data-accion="deshacer">Deshacer llegada</button></div>`;
    }
    if (r.estado !== "Confirmada" || !r.checkin || r.checkin > hoy || (r.checkout && r.checkout < hoy)) return "";
    if (r.sin_asignar) return "";
    return `<div class="card-pagar"><button type="button" class="btn-pagar btn-llegada" data-reserva-id="${id}" data-accion="llego">Llegó</button></div>`;
  }

  async function manejarLlegada(btn, alTerminar) {
    const deshacer = btn.dataset.accion === "deshacer";
    if (deshacer && !confirm("¿Deshacer la llegada? La reserva vuelve a Confirmada (la unidad queda como está).")) return;
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = deshacer ? "Deshaciendo…" : "Marcando…";
    try {
      const res = await Api.llegada(btn.dataset.reservaId, btn.dataset.accion);
      if (!res.ok) throw new Error(res.error || "No se pudo marcar la llegada.");
      await alTerminar();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = textoOriginal;
      alert(err.message);
    }
  }

  // Al cambiar la unidad de una reserva ya asignada se pide confirmación; devuelve false si se canceló.
  function confirmarCambioUnidad(btn, select) {
    const actual = btn.dataset.unidadActual;
    if (actual === undefined) return true;
    const nueva = select.options[select.selectedIndex].textContent.replace(/ — .*$/, "").trim();
    return confirm(`¿Cambiar la unidad de esta reserva de ${actual} a ${nueva}?\n\nSi el huésped ya está alojado, ${actual} queda Lista.`);
  }

  return {
    todayISO, addDays, fechaLarga, fechaCorta, fechaAbrev, fechaCortaConDia, rangoFechas, camaLabel,
    unidadesAsignables, opcionesUnidad, bloqueAsignar, confirmarCambioUnidad, bloqueLlegada, manejarLlegada,
    estadoReservaSuite, badgeClaseReserva,
    badgeClaseLimpieza, claseCardLimpieza,
    escapeHtml, formatMonto, tipoUnidadLabel,
    tieneConsumos, filasCobro, lineaConsumos
  };
})();
