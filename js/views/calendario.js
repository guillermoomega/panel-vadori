const ViewCalendario = (() => {
  let calendar = null;
  const elEstado = () => document.getElementById("calendario-estado");

  function toISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function claseEstadoReserva(estado) {
    const map = {
      "Confirmada": "estado-confirmada",
      "Alojado": "estado-confirmada",
      "Finalizada": "estado-confirmada",
      "Recibida": "estado-confirmada",
      "Pendiente": "estado-pendiente",
      "Cancelada": "estado-cancelada"
    };
    return map[estado] || "estado-pendiente";
  }

  // Tipo de la reserva: por tipo_unidad; si no viene, por la unidad asignada (Cuarto N = Estándar, el resto Premium).
  function claseTipo(r) {
    const t = Utils.tipoUnidadLabel(r.tipo_unidad);
    if (t === "Suite Premium") return "tipo-premium";
    if (t === "Suite Estándar") return "tipo-estandar";
    if (!r.unidad) return "";
    return /^cuarto/i.test(String(r.unidad).trim()) ? "tipo-estandar" : "tipo-premium";
  }

  function eventosDeSuites(suites) {
    return suites.map(r => {
      const estado = Utils.estadoReservaSuite(r);
      const unidad = r.sin_asignar
        ? (Utils.tipoUnidadLabel(r.tipo_unidad) || "Sin asignar")
        : (r.unidad || "?");
      // 🍽 = consumos del restaurante cargados a la estadía sin cobrar; el detalle va en el tooltip
      const consumos = Utils.tieneConsumos(r);
      return {
        id: "suite-" + r.id,
        title: `${consumos ? "🍽 " : ""}${r.huesped || "Sin nombre"} · ${unidad}`,
        start: r.checkin,
        end: r.checkout,
        allDay: true,
        classNames: [claseEstadoReserva(estado), claseTipo(r)].filter(Boolean),
        extendedProps: consumos
          ? { tooltip: `Consumos pendientes: ${Utils.formatMonto(r.consumos_resto)} · Total a cobrar ${Utils.formatMonto(r.total_a_cobrar)}` +
              (r.consumos_detalle ? "\n" + r.consumos_detalle : "") }
          : {}
      };
    });
  }

  // Feriados de la tabla Feriados (Tipo "Feriado"): día pintado de fondo con la descripción
  let feriados = null;
  async function cargarFeriados() {
    if (feriados) return feriados;
    const res = await Api.configListar("feriados");
    if (!res.ok) throw new Error(res.error || "No se pudieron cargar los feriados.");
    feriados = (res.items || []).filter(f => f.Tipo === "Feriado" && f.Fecha);
    return feriados;
  }

  function eventosDeFeriados(lista, desde, hasta) {
    return lista
      .filter(f => f.Fecha >= desde && f.Fecha <= hasta)
      .map(f => ({
        id: "feriado-" + f.id,
        title: f.Descripcion || "Feriado",
        start: f.Fecha,
        allDay: true,
        display: "background",
        classNames: ["dia-feriado"]
      }));
  }

  async function cargarRango(info, successCallback, failureCallback) {
    const hoy = Utils.todayISO();
    const desdeSolicitado = toISO(info.start);
    const desde = desdeSolicitado < hoy ? hoy : desdeSolicitado;
    // FullCalendar's range end is exclusive; pedimos un día antes para no pasarnos.
    const hastaDate = new Date(info.end);
    hastaDate.setDate(hastaDate.getDate() - 1);
    const hasta = toISO(hastaDate);

    if (desde > hasta) {
      successCallback([]);
      return;
    }

    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    try {
      const [data, listaFeriados] = await Promise.all([
        Api.ocupacion(desde, hasta),
        cargarFeriados().catch(() => []) // si falla, el calendario se muestra igual sin feriados
      ]);
      elEstado().textContent = "";
      successCallback([...eventosDeFeriados(listaFeriados, desde, hasta), ...eventosDeSuites(data.suites)]);
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
      failureCallback(err);
    }
  }

  function init() {
    if (calendar) return;
    const el = document.getElementById("calendar");
    calendar = new FullCalendar.Calendar(el, {
      initialView: "dayGridMonth",
      height: "auto",
      headerToolbar: { left: "prev,next today", center: "title", right: "" },
      locale: "es",
      firstDay: 1,
      validRange: { start: Utils.todayISO() },
      events: cargarRango,
      eventDisplay: "block",
      eventDidMount: (info) => { if (info.event.extendedProps.tooltip) info.el.title = info.event.extendedProps.tooltip; }
    });
    calendar.render();
  }

  function render() {
    feriados = null; // releer por si se cargaron feriados nuevos
    init();
    calendar.refetchEvents();
  }

  return { render };
})();
