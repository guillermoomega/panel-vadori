// Worker panel-vadori-api: panel.granvadori.com.ar/api/*  →  n8n /webhook/panel/*
//
// 1. Verifica el login de Cloudflare Access (JWT firmado en Cf-Access-Jwt-Assertion). Sin login válido → 401.
// 2. Busca el rol de ese email en Equipo.Rol (vía /config/equipo, cacheado 60 s). Sin rol o sin fila = Personal.
// 3. Aplica la matriz de permisos por endpoint. Sin permiso → 403.
// 4. Reenvía a n8n con la clave secreta (PANEL_KEY) y el email verificado (pisa body.email).
//
// La clave de n8n vive solo acá (wrangler secret) y en la credencial de n8n; el navegador nunca la ve.

const NIVEL = { Personal: 0, Encargado: 1, Administrador: 2 };

// Todos los roles: operación diaria (Hoy, Ingresos, Estado, Calendario, Reservas de suites y de mesa, Cargar)
const TODOS = new Set([
  "GET /ocupacion", "GET /hoy", "GET /limpieza", "GET /paquetes", "GET /cotizar", "GET /reserva/buscar",
  "POST /asignar", "POST /llegada", "POST /estado-suite", "POST /pagar", "POST /recibir", "POST /walkin", "POST /mesa",
  "POST /reserva/crear", "POST /reserva/multiple", "POST /reserva/editar",
  "POST /comprobante/cargar", "GET /comprobante/recientes", "POST /comprobante/editar",
  "GET /config/feriados", "GET /config/proveedores"
]);

// Encargado y Administrador: Caja, Resumen, Horas, Cuenta corriente, Mercado Pago
const ENCARGADO = new Set([
  "GET /caja", "POST /caja/nota",
  "GET /horas", "POST /horas/pagar", "GET /fichajes", "POST /fichajes/editar", "POST /fichajes/crear",
  "POST /horas/jornal", "POST /horas/jornal/borrar",
  "GET /cuenta-corriente", "POST /cuenta-corriente/pagar",
  "GET /mpago", "POST /mpago/imputar"
]);

// Lo que no está en ninguna lista (ABM de config, endpoints nuevos) es solo de Administrador
function nivelRequerido(method, path) {
  const k = method + " " + path;
  if (TODOS.has(k)) return NIVEL.Personal;
  if (ENCARGADO.has(k)) return NIVEL.Encargado;
  return NIVEL.Administrador;
}

function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// ---------- Cloudflare Access ----------

let jwks = null, jwksHasta = 0;
async function clavesAccess(env, forzar) {
  if (!forzar && jwks && Date.now() < jwksHasta) return jwks;
  const r = await fetch(env.ACCESS_TEAM + "/cdn-cgi/access/certs");
  if (!r.ok) throw new Error("certs " + r.status);
  jwks = (await r.json()).keys || [];
  jwksHasta = Date.now() + 3600 * 1000;
  return jwks;
}

function b64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

function cookie(req, nombre) {
  const m = (req.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + nombre + "=([^;]+)"));
  return m ? m[1] : null;
}

// Devuelve el email verificado o null
async function emailAccess(req, env) {
  const token = req.headers.get("Cf-Access-Jwt-Assertion") || cookie(req, "CF_Authorization");
  if (!token) return null;
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64url(partes[0])));
    payload = JSON.parse(new TextDecoder().decode(b64url(partes[1])));
  } catch (_) { return null; }
  if (header.alg !== "RS256") return null;

  let clave = (await clavesAccess(env, false)).find(k => k.kid === header.kid);
  if (!clave) clave = (await clavesAccess(env, true)).find(k => k.kid === header.kid); // rotación de claves
  if (!clave) return null;

  const key = await crypto.subtle.importKey("jwk", clave, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(partes[2]),
    new TextEncoder().encode(partes[0] + "." + partes[1]));
  if (!ok) return null;

  const ahora = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.iss !== env.ACCESS_TEAM) return null;
  if (!payload.exp || payload.exp < ahora) return null;
  if (!payload.email) return null;
  return String(payload.email).trim().toLowerCase();
}

// ---------- Roles (Equipo.Rol) ----------

let roles = null, rolesHasta = 0;
async function rolDe(email, env) {
  if (!roles || Date.now() >= rolesHasta) {
    const r = await fetch(env.N8N_BASE + "/config/equipo", { headers: { "X-Panel-Key": env.PANEL_KEY } });
    if (!r.ok) {
      if (roles) return roles.get(email) || { rol: "Personal", nombre: null }; // n8n caído: sigue con la última lista
      throw new Error("equipo " + r.status);
    }
    const items = (await r.json()).items || [];
    roles = new Map();
    for (const p of items) {
      const em = String(p.Email || "").trim().toLowerCase();
      if (!em) continue;
      const rol = Array.isArray(p.Rol) ? p.Rol[0] : p.Rol;
      roles.set(em, { rol: NIVEL[rol] !== undefined ? rol : "Personal", nombre: p.Nombre || null });
    }
    rolesHasta = Date.now() + 60 * 1000;
  }
  return roles.get(email) || { rol: "Personal", nombre: null };
}

// ---------- Handler ----------

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "") || "/";

    const email = await emailAccess(req, env);
    if (!email) return json(401, { error: "No hay sesión válida. Volvé a entrar al panel." });

    let persona;
    try { persona = await rolDe(email, env); }
    catch (_) { return json(502, { error: "No se pudo verificar tu rol. Probá de nuevo en un momento." }); }

    if (path === "/whoami") return json(200, { email, rol: persona.rol, nombre: persona.nombre });

    if (NIVEL[persona.rol] < nivelRequerido(req.method, path)) {
      return json(403, { error: "Tu usuario (" + persona.rol + ") no tiene permiso para esta acción." });
    }

    const headers = new Headers({
      "X-Panel-Key": env.PANEL_KEY,
      "X-Panel-Email": email,
      "X-Panel-Rol": persona.rol
    });
    let body;
    if (req.method !== "GET" && req.method !== "HEAD") {
      headers.set("Content-Type", "application/json");
      const texto = await req.text();
      let datos = {};
      if (texto) {
        try { datos = JSON.parse(texto); } catch (_) { return json(400, { error: "Cuerpo inválido" }); }
      }
      // Quién hizo el cambio sale del login verificado, no de lo que mande el navegador
      if (datos && typeof datos === "object" && !Array.isArray(datos)) datos.email = email;
      body = JSON.stringify(datos);
    }

    const r = await fetch(env.N8N_BASE + path + url.search, { method: req.method, headers, body });
    const out = new Response(r.body, r);
    out.headers.set("Cache-Control", "no-store");
    return out;
  }
};
