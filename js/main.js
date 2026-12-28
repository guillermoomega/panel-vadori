(() => {
  const AREA_DEFAULT = {
    hoy: "hoy",
    suites: "checkins",
    resto: "reservas-mesa",
    administracion: "caja",
    mas: "mas"
  };

  const views = {
    hoy:                { area: "hoy",           section: document.getElementById("view-hoy"),              render: ViewHoy.render,             loaded: false },
    checkins:           { area: "suites",         section: document.getElementById("view-checkins"),         render: ViewCheckins.render,        loaded: false },
    calendario:         { area: "suites",         section: document.getElementById("view-calendario"),       render: ViewCalendario.render,      loaded: false },
    estado:             { area: "suites",         section: document.getElementById("view-limpieza"),         render: ViewLimpieza.render,        loaded: false },
    "nueva-reserva":    { area: "suites",         section: document.getElementById("view-nueva-reserva"),    render: ViewReservaCrear.render,    loaded: false },
    "reservas-mesa":    { area: "resto",          section: document.getElementById("view-reservas-mesa"),    render: ViewReservasMesa.render,    loaded: false },
    feriados:           { area: "resto",          section: document.getElementById("view-feriados"),         render: ViewConfigFeriados.render,  loaded: false },
    vouchers:           { area: "resto",          section: document.getElementById("view-vouchers"),         render: ViewConfigVouchers.render,  loaded: false },
    "cupos-resto":      { area: "resto",          section: document.getElementById("view-cupos-resto"),      render: ViewConfigCuposResto.render, loaded: false },
    cargar:             { area: "administracion", section: document.getElementById("view-cargar"),           render: ViewCargar.render,          loaded: false },
    caja:               { area: "administracion", section: document.getElementById("view-caja"),             render: ViewCaja.render,            loaded: false },
    horas:              { area: "administracion", section: document.getElementById("view-horas"),            render: ViewHoras.render,           loaded: false },
    resumen:            { area: "administracion", section: document.getElementById("view-resumen"),          render: ViewResumenSemanal.render,  loaded: false },
    "cuenta-corriente": { area: "administracion", section: document.getElementById("view-cuenta-corriente"), render: ViewCuentaCorriente.render, loaded: false },
    mpago:              { area: "administracion", section: document.getElementById("view-mpago"),            render: ViewMpago.render,           loaded: false },
    cobros:             { area: "administracion", section: document.getElementById("view-cobros"),            render: ViewCobros.render,          loaded: false },
    proveedores:        { area: "administracion", section: document.getElementById("view-proveedores"),      render: ViewProveedores.render,     loaded: false },
    equipo:             { area: "administracion", section: document.getElementById("view-equipo"),           render: ViewEquipo.render,          loaded: false },
    configuracion:      { area: "suites",         section: document.getElementById("view-configuracion"),   render: ViewConfigTarifas.render,   loaded: false },
    mas:                { area: "mas",            section: document.getElementById("view-mas"),              render: null,                       loaded: true }
  };

  // Rol del usuario (Equipo.Rol, lo resuelve el Worker en /api/whoami). El Worker es quien
  // bloquea de verdad; acá solo se ocultan las pestañas que el rol no puede usar.
  const NIVEL = { Personal: 0, Encargado: 1, Administrador: 2 };
  const NIVEL_SECCION = {
    caja: 1, horas: 1, resumen: 1, "cuenta-corriente": 1, mpago: 1,
    cobros: 2, proveedores: 2, equipo: 2, feriados: 2, vouchers: 2, "cupos-resto": 2, configuracion: 2
  };
  let nivel = NIVEL.Personal;
  const permitida = seccion => (NIVEL_SECCION[seccion] || 0) <= nivel;

  function aplicarRol() {
    document.querySelectorAll(".area-tab-btn").forEach(btn => {
      btn.hidden = !permitida(btn.dataset.seccion);
    });
  }

  let seccionActiva = null;
  const ultimaSeccion = {}; // area -> seccion, para volver a la última pestaña usada de cada área

  function cargarUltimaSeccion() {
    try {
      Object.assign(ultimaSeccion, JSON.parse(localStorage.getItem("panel-vadori-secciones") || "{}"));
    } catch (_) {
      // localStorage corrupto o vacío: se ignora y queda el objeto vacío
    }
  }

  function guardarUltimaSeccion() {
    localStorage.setItem("panel-vadori-secciones", JSON.stringify(ultimaSeccion));
  }

  function showArea(area) {
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.area === area);
    });
    document.querySelectorAll(".area-tabs").forEach(nav => {
      nav.hidden = nav.dataset.area !== area;
    });

    localStorage.setItem("panel-vadori-area", area);
    const candidatas = [ultimaSeccion[area], AREA_DEFAULT[area]]
      .concat(Object.keys(views).filter(s => views[s].area === area));
    showSeccion(candidatas.find(s => s && views[s] && permitida(s)));
  }

  function showSeccion(seccion) {
    const view = views[seccion];
    if (!view || !permitida(seccion)) return;

    seccionActiva = seccion;
    Object.entries(views).forEach(([key, v]) => {
      v.section.hidden = key !== seccion;
    });
    document.querySelectorAll(".area-tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.seccion === seccion);
    });

    if (view.render && !view.loaded) {
      view.render();
      view.loaded = true;
    }

    ultimaSeccion[view.area] = seccion;
    guardarUltimaSeccion();
  }

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => showArea(btn.dataset.area));
  });

  document.querySelectorAll(".area-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => showSeccion(btn.dataset.seccion));
  });

  document.getElementById("fecha-hoy").textContent = Utils.fechaLarga(Utils.todayISO());

  cargarUltimaSeccion();
  const areaGuardada = localStorage.getItem("panel-vadori-area");
  // Si no se puede saber el rol queda Personal (lo más restringido)
  Api.whoami()
    .then(yo => { if (yo && NIVEL[yo.rol] !== undefined) { nivel = NIVEL[yo.rol]; window.PANEL_ROL = yo.rol; } })
    .catch(() => {})
    .finally(() => {
      aplicarRol();
      showArea(AREA_DEFAULT.hasOwnProperty(areaGuardada) ? areaGuardada : "hoy");
      // Link directo a una sección (ej. panel.granvadori.com.ar/#cobros desde el aviso al equipo)
      const seccionHash = decodeURIComponent(window.location.hash.slice(1));
      if (views[seccionHash] && permitida(seccionHash)) {
        showArea(views[seccionHash].area);
        showSeccion(seccionHash);
      }
    });

  // Refresco automático liviano: al volver a foco la pestaña, recargar la sección activa.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const view = views[seccionActiva];
    if (view && view.render) view.render();
  });
})();
