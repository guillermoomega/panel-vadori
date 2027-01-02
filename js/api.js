const Api = (() => {
  // Las llamadas van a /api del mismo dominio: el Worker de Cloudflare verifica el login,
  // aplica el rol de Equipo y reenvía a n8n con la clave (el navegador no la conoce).
  async function errorDeAcceso(res) {
    if (res.status === 401) return new Error("Tu sesión venció. Recargá la página para volver a entrar.");
    if (res.status !== 403) return null;
    try {
      const data = await res.json();
      if (data && data.error) return new Error(data.error);
    } catch (_) { /* sin cuerpo JSON */ }
    return new Error("Acceso rechazado (403).");
  }

  async function get(path, params = {}) {
    const url = new URL(window.PANEL_CONFIG.apiBase + path, window.location.origin);
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    });

    const res = await fetch(url.toString(), { method: "GET", credentials: "include" });

    const errAcceso = await errorDeAcceso(res);
    if (errAcceso) throw errAcceso;
    if (!res.ok) {
      throw new Error(`Error del servidor (${res.status})`);
    }
    return res.json();
  }

  async function write(method, path, body = {}) {
    const res = await fetch(window.PANEL_CONFIG.apiBase + path, {
      method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const errAcceso = await errorDeAcceso(res);
    if (errAcceso) throw errAcceso;
    if (!res.ok) {
      let mensaje = `Error del servidor (${res.status})`;
      try {
        const data = await res.json();
        if (data && data.error) mensaje = data.error;
      } catch (_) { /* respuesta sin cuerpo JSON */ }
      throw new Error(mensaje);
    }
    try {
      return await res.json();
    } catch (_) {
      throw new Error("El servidor no devolvió una respuesta válida. Verificá si el cambio se guardó antes de reintentar.");
    }
  }

  // Email con el que se entró al panel (Cloudflare Access), para registrar quién hizo un cambio.
  // Si no se puede saber devuelve null y el cambio se hace igual.
  let email = null;
  async function emailPanel() {
    if (email) return email;
    try {
      const res = await fetch("/cdn-cgi/access/get-identity", { credentials: "include" });
      const data = res.ok ? await res.json() : null;
      if (data && data.email) email = String(data.email).trim().toLowerCase();
    } catch (err) {
      // sin identidad: el workflow registra "sin usuario"
    }
    return email;
  }

  async function post(path, body = {}) { return write("POST", path, body); }
  async function patch(path, body = {}) { return write("PATCH", path, body); }
  async function del(path, body = {}) { return write("DELETE", path, body); }

  return {
    whoami: () => get("/whoami"),
    ocupacion: (desde, hasta) => get("/ocupacion", { desde, hasta }),
    hoy: () => get("/hoy"),
    limpieza: () => get("/limpieza"),
    asignar: (reserva_id, unidad_id) => post("/asignar", { reserva_id, unidad_id }),
    llegada: async (reserva_id, accion) => post("/llegada", { reserva_id, accion, email: await emailPanel() }),
    cambiarEstadoUnidad: async (unidad_id, estado) => post("/estado-suite", { unidad_id, estado, email: await emailPanel() }),
    pagar: (reserva_id) => post("/pagar", { reserva_id }),
    recibirMesa: (reserva_id) => post("/recibir", { reserva_id }),
    walkin: (turno, adultos, ninios) => post("/walkin", { turno, adultos, ninios }),
    // Alta (accion crear) y edición (accion editar: fecha, hora, adultos, niños) de reservas de mesa
    reservaMesa: (datos) => post("/mesa", datos),
    horas: (rango) => get("/horas", rango || {}),
    pagarHoras: (rango, excluidos, area) => post("/horas/pagar", { ...(rango || {}), excluidos: excluidos || [], ...(area ? { area } : {}) }),
    caja: (rango) => get("/caja", rango || {}),
    cajaNota: (id, nota) => post("/caja/nota", { id, nota }),
    cargarComprobante: (datos) => post("/comprobante/cargar", datos),
    comprobantesRecientes: () => get("/comprobante/recientes"),
    editarComprobante: (datos) => post("/comprobante/editar", datos),
    cuentaCorriente: (rango) => get("/cuenta-corriente", rango || {}),
    marcarPagadoCC: (id, origen_pago) => post("/cuenta-corriente/pagar", { id, origen_pago }),
    // Banco Credicoop (solo Administrador): transferencias "envío a la firma" a proveedores
    credicoopTransferir: (comprobantes) => post("/credicoop/transferir", { comprobantes }),
    credicoopSeguimiento: () => post("/credicoop/seguimiento", {}),
    credicoopValidarProveedor: (id) => post("/credicoop/proveedor/validar", { id }),
    credicoopConstancia: (id) => post("/credicoop/constancia", { id }),
    fichajes: (rango) => get("/fichajes", rango || {}),
    editarFichaje: (id, fecha, hora, tipo) => post("/fichajes/editar", { id, fecha, hora, tipo }),
    crearFichaje: ({ nombre, tipo, fecha, hora }) => post("/fichajes/crear", { nombre, tipo, fecha, hora }),
    cargarJornal: ({ nombre, categoria_id, horas, fecha }) => post("/horas/jornal", { nombre, categoria_id, horas, fecha }),
    borrarJornal: (id) => post("/horas/jornal/borrar", { id }),
    mpago: (rango) => get("/mpago", rango || {}),
    imputarMpago: ({ payment_id, fecha, hora, monto, descripcion, reportes_caja_id, turno_actual }) =>
      post("/mpago/imputar", { payment_id, fecha, hora, monto, descripcion, reportes_caja_id, turno_actual: !!turno_actual }),
    // Cobros por transferencia (solo Administrador): lista y validación manual
    cobros: () => get("/cobros"),
    validarCobro: async (datos) => post("/cobros/validar", { ...datos, email: await emailPanel() }),
    crearReserva: (datos) => post("/reserva/crear", datos),
    crearReservasMultiples: (datos) => post("/reserva/multiple", datos),
    paquetes: () => get("/paquetes"),
    cotizar: ({ tipo, checkin, checkout, menus }) => get("/cotizar", { tipo, checkin, checkout, menus }),
    buscarReservas: (q) => get("/reserva/buscar", { q }),
    editarReserva: (datos) => post("/reserva/editar", datos),
    configListar: (tabla) => get(`/config/${tabla}`),
    configCrear: (tabla, datos) => post(`/config/${tabla}`, datos),
    configEditar: (tabla, datos) => patch(`/config/${tabla}`, datos),
    configBorrar: (tabla, id) => del(`/config/${tabla}`, { id })
  };
})();
