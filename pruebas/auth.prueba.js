// Pruebas del inicio de sesión (sitio/auth.js), sin navegador ni red: node pruebas/auth.prueba.js
// Todo es simulado e inventado: sessionStorage, location, history, fetch y crypto. La configuración de la prueba se
// deja en sessionStorage (clave sit.config, con location.hostname = localhost) antes de importar el módulo, de modo
// que la prueba no depende del contenido de config.js.
import { readFileSync } from "node:fs";
import { createHash, webcrypto } from "node:crypto";

const SHA_AUTH = "f2eb8ed36aacd2e4344d41ee8e118768c80192d89bc11e70238412a01676c196";
const SHA_CONFIG_EJEMPLO = "d0a8a830fe99342f36ecdebc402d60b9af706a6be4f2589a1af37a571a1e57b2";
const RFC_V = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const RFC_R = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

/* ---------- contadores ---------- */
let ctx = { ok: 0, mal: 0, log: [], silencio: false };
const G = ctx;
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(c => [c, x[c]])) : x);
const igual = (a, b, nombre) => {
  const A = canon(a), B = canon(b);
  if (A === B) { ctx.ok++; ctx.log.push("ok " + nombre); }
  else {
    ctx.mal++; ctx.log.push("MAL " + nombre);
    if (!ctx.silencio) console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B);
  }
};

/* ---------- simuladores ---------- */
const poner = (nombre, valor) => Object.defineProperty(globalThis, nombre, { value: valor, configurable: true, writable: true, enumerable: true });
const T0 = 1800000000000, H = 3600000;
let ahora = T0;
Date.now = () => ahora;

const ALM = new Map();
let bloqueada = false;
poner("sessionStorage", {
  getItem: k => { if (bloqueada) throw new Error("bloqueado"); return ALM.has(k) ? ALM.get(k) : null; },
  setItem: (k, v) => { if (bloqueada) throw new Error("bloqueado"); ALM.set(k, String(v)); },
  removeItem: k => { if (bloqueada) throw new Error("bloqueado"); ALM.delete(k); },
});
// el almacenamiento persistente lanza si se usa, y cuenta los intentos
const usosLocal = { n: 0 };
const uso = () => { usosLocal.n++; throw new Error("almacenamiento persistente no permitido"); };
const LOCAL = "local" + "Storage";
poner(LOCAL, { getItem: uso, setItem: uso, removeItem: uso, clear: uso, key: uso });

const HOST = "ejemplo.invalid";
const CFG = { cliente: "cliente-prueba", autoridad: "https://login.ejemplo.invalid/inquilino-prueba/oauth2/v2.0/", alcanceSharePoint: "Alcance.Prueba", redirect: null };
const ORIGEN = "https://sitio.ejemplo.invalid", RUTA = "/app/index.html", REDIR = ORIGEN + "/app/", DESTINO0 = ORIGEN + RUTA + "#inicio";
const loc = { hostname: "localhost", origin: ORIGEN, pathname: RUTA, search: "", href: DESTINO0, asignaciones: [], assign(u) { this.asignaciones.push(u); } };
const hist = { llamadas: [], replaceState(estado, titulo, url) { this.llamadas.push([estado, titulo, url]); loc.search = ""; loc.href = ORIGEN + url; } };
poner("location", loc);
poner("history", hist);

let contadorAzar = 0;
poner("crypto", {
  getRandomValues: arr => { for (let i = 0; i < arr.length; i++) arr[i] = (contadorAzar++ * 37 + 11) % 256; return arr; },
  subtle: webcrypto.subtle,
});

// fetch simulado: cada llamada toma la siguiente respuesta de la cola
const llamadas = [], cola = [];
poner("fetch", async (url, opts = {}) => {
  llamadas.push({ url, metodo: opts.method, tipo: opts.headers && opts.headers["Content-Type"], cuerpo: Object.fromEntries(new URLSearchParams(String(opts.body || ""))) });
  const r = cola.shift();
  if (!r) throw new Error("sin respuesta configurada");
  if (r.espera) await r.espera;
  if (r.red) throw new TypeError("fallo de red simulado");
  return { status: r.status || 200, json: async () => { if (r.jsonInvalido) throw new SyntaxError("JSON inválido simulado"); return r.cuerpo; } };
});

ALM.set("sit.config", JSON.stringify(CFG));
const A = await import("../sitio/auth.js");
const { CONFIG, urlRedirect } = await import("../sitio/config.js");
ALM.clear();

/* ---------- ayudas ---------- */
const reiniciar = () => {
  ALM.clear(); bloqueada = false; ahora = T0; contadorAzar = 0; usosLocal.n = 0;
  llamadas.length = 0; cola.length = 0; loc.asignaciones.length = 0; hist.llamadas.length = 0;
  loc.pathname = RUTA; loc.search = ""; loc.href = DESTINO0;
};
const caso = async (nombre, f) => {
  reiniciar();
  try { await f(); }
  catch (e) { ctx.mal++; ctx.log.push("MAL excepción " + nombre); if (!ctx.silencio) console.log("FALLA (excepción):", nombre, "\n ", e && e.message); }
};
const correr = async (M, silencio) => {
  const previo = ctx;
  ctx = { ok: 0, mal: 0, log: [], silencio };
  try { await bateria(M); } finally { const r = ctx; ctx = previo; return r; }
};
const leerS = k => JSON.parse(ALM.get(k) || "null");
const ponerS = (k, v) => { ALM.set(k, JSON.stringify(v)); };
const irA = q => { loc.search = q; loc.href = ORIGEN + loc.pathname + q; };
const params = u => new URL(u).searchParams;
const puerta = () => { let abrir; const promesa = new Promise(r => { abrir = r; }); return { promesa, abrir }; };
const sesionDe = (o = {}) => ({ refresh_token: "refresh-1", tokens: { graph: { t: "token-g1", vence: T0 + H } }, sp: false, host: null, basico: false, alcance: "User.Read", ...o });
const sesionSP = (o = {}) => sesionDe({ tokens: { graph: { t: "token-g1", vence: T0 + H }, sp: { t: "token-sp1", vence: T0 + H } }, sp: true, host: HOST, alcance: "User.Read https://ejemplo.invalid/Alcance.Prueba", ...o });
const conVence = ms => sesionDe({ tokens: { graph: { t: "token-g1", vence: T0 + ms } } });
const tokenOk = (t, extra = {}) => ({ cuerpo: { access_token: t, refresh_token: "refresh-1", expires_in: 3600, scope: "User.Read", ...extra } });
const PK = { verificador: "verif-1", estado: "estado-1", basico: false, host: HOST };
const VOLVER = ORIGEN + "/app/index.html#c=1";
const SCOPE_BASICO = ["openid", "profile", "offline_access", "User.Read"];
const SCOPE_SP = ["openid", "profile", "offline_access", "https://ejemplo.invalid/Alcance.Prueba"];
const MENSAJE_RED = "No se pudo contactar el servicio de inicio de sesión.";
const MENSAJE_VENCIDA = "La sesión venció. Inicia sesión de nuevo.";

/* ---------- la batería: se corre sobre el módulo real y sobre cada variante dañada ---------- */
async function bateria(M) {
  const rechaza = async f => {
    try { await f(); return null; }
    catch (e) { return { codigo: e && e.codigo, auth: !!(e && e instanceof M.ErrorAuth), mensaje: e && e.message }; }
  };
  const retorno = async (q, o = {}) => {
    if (o.pk) ponerS("sit.pkce", o.pk);
    if (o.volver) ponerS("sit.volver", o.volver);
    if (o.previa) ponerS("sit.sesion", o.previa);
    cola.push(...(o.resp || []));
    irA(q);
    return await M.procesarRetorno();
  };

  /* 1. retoPKCE */
  await caso("retoPKCE", async () => {
    igual(await M.retoPKCE(RFC_V), RFC_R, "retoPKCE: vector de la RFC 7636, apéndice B");
    const vs = Array.from({ length: 50 }, (_, i) => "verificador-de-prueba-" + i);
    const rs = await Promise.all(vs.map(v => M.retoPKCE(v)));
    igual(rs.every(r => /^[A-Za-z0-9_-]+$/.test(r)), true, "retoPKCE: sólo caracteres base64url");
    igual(rs.some(r => /[+/=]/.test(r)), false, "retoPKCE: sin +, / ni =");
    igual(rs.every(r => r.length === 43), true, "retoPKCE: 43 caracteres (32 bytes sin relleno)");
    igual(rs.every((r, i) => r === createHash("sha256").update(vs[i]).digest("base64url")), true, "retoPKCE: igual al SHA-256 calculado aparte");
    igual(vs.some(v => /[+/]/.test(createHash("sha256").update(v).digest("base64"))), true, "retoPKCE: entre los verificadores hay retos que en base64 común llevarían + o /");
    igual((await M.retoPKCE("verificador-a")) === (await M.retoPKCE("verificador-a")), true, "retoPKCE: mismo verificador, mismo reto");
    igual((await M.retoPKCE("verificador-a")) === (await M.retoPKCE("verificador-b")), false, "retoPKCE: verificadores distintos, retos distintos");
    igual(new Set(rs).size, 50, "retoPKCE: 50 verificadores, 50 retos distintos");
  });

  /* 2. esConsentimiento */
  await caso("esConsentimiento", async () => {
    const si = ["AADSTS65001", "AADSTS90094", "AADSTS650057", "admin consent required", "consent_required",
      "aadsts65001", "aadsts90094", "aadsts650057", "ADMIN CONSENT REQUIRED", "CONSENT_REQUIRED", "Consent_Required",
      "AADSTS65001: el usuario o el administrador no ha dado su consentimiento", "Need ADMIN approval: Consent needed"];
    for (const t of si) igual(M.esConsentimiento(t), true, "esConsentimiento: reconoce " + t);
    const no = ["", null, undefined, 0, "invalid_grant", "access_denied", "AADSTS70000", "consent", "admin", "consentimiento"];
    for (const t of no) igual(M.esConsentimiento(t), false, "esConsentimiento: falso para " + String(t));
  });

  /* 3. alcanceSP */
  await caso("alcanceSP", async () => {
    igual(M.alcanceSP(HOST), "https://ejemplo.invalid/Alcance.Prueba", "alcanceSP: arma https://<host>/<alcance>");
    igual(M.alcanceSP("otro.invalid"), "https://otro.invalid/Alcance.Prueba", "alcanceSP: otro dominio");
    igual(M.alcanceSP("a.invalid").endsWith("/" + CFG.alcanceSharePoint), true, "alcanceSP: usa el alcance de la configuración");
  });

  /* 4. iniciarSesion */
  await caso("iniciarSesion con host", async () => {
    await M.iniciarSesion({ host: HOST, volver: VOLVER });
    igual(loc.asignaciones.length, 1, "iniciarSesion: redirige una sola vez");
    const u = loc.asignaciones[0], p = params(u), pk = leerS("sit.pkce");
    igual(u.startsWith(CFG.autoridad + "authorize?"), true, "iniciarSesion: va a la autoridad");
    igual(p.get("client_id"), CFG.cliente, "iniciarSesion: client_id");
    igual(p.get("response_type"), "code", "iniciarSesion: response_type=code");
    igual(p.get("redirect_uri"), REDIR, "iniciarSesion: redirect_uri de la carpeta de la página");
    igual(p.get("response_mode"), "query", "iniciarSesion: response_mode=query");
    igual(p.get("code_challenge_method"), "S256", "iniciarSesion: code_challenge_method=S256");
    igual(/^[A-Za-z0-9_-]{64}$/.test(pk.verificador), true, "iniciarSesion: verificador guardado de 64 caracteres base64url");
    igual(/^[A-Za-z0-9_-]{22}$/.test(pk.estado), true, "iniciarSesion: estado guardado de 22 caracteres base64url");
    igual(p.get("state"), pk.estado, "iniciarSesion: state de la dirección = estado guardado");
    igual(p.get("code_challenge"), await M.retoPKCE(pk.verificador), "iniciarSesion: code_challenge = reto del verificador guardado");
    igual(p.get("code_challenge"), createHash("sha256").update(pk.verificador).digest("base64url"), "iniciarSesion: code_challenge igual al SHA-256 calculado aparte");
    igual(p.get("scope").split(" "), [...SCOPE_SP, "User.Read"], "iniciarSesion: con host pide el alcance de SharePoint y User.Read");
    igual([pk.basico, pk.host], [false, HOST], "iniciarSesion: guarda modo y host");
    igual(leerS("sit.volver"), VOLVER, "iniciarSesion: recuerda el destino");
    igual(u.includes(pk.verificador), false, "iniciarSesion: el verificador no viaja en la dirección");
    igual(pk.estado === pk.verificador, false, "iniciarSesion: estado y verificador distintos");
    igual([...ALM.keys()].sort(), ["sit.pkce", "sit.volver"], "iniciarSesion: sólo guarda pkce y destino (sin sesión)");
  });
  await caso("iniciarSesion modo básico", async () => {
    await M.iniciarSesion({ basico: true, host: HOST });
    const p = params(loc.asignaciones[0]), pk = leerS("sit.pkce");
    igual(p.get("scope").split(" "), SCOPE_BASICO, "iniciarSesion: modo básico sólo pide el perfil");
    igual(p.get("scope").includes("Alcance.Prueba"), false, "iniciarSesion: modo básico no pide SharePoint");
    igual([pk.basico, pk.host], [true, null], "iniciarSesion: modo básico guarda host nulo");
  });
  await caso("iniciarSesion sin host", async () => {
    await M.iniciarSesion({});
    const p = params(loc.asignaciones[0]), pk = leerS("sit.pkce");
    igual(p.get("scope").split(" "), SCOPE_BASICO, "iniciarSesion: sin host sólo pide el perfil");
    igual([pk.basico, pk.host], [false, null], "iniciarSesion: sin host guarda host nulo");
    igual(p.get("code_challenge_method"), "S256", "iniciarSesion: sin host también usa S256");
  });
  await caso("iniciarSesion sin argumentos", async () => {
    await M.iniciarSesion();
    igual(loc.asignaciones.length, 1, "iniciarSesion: sin argumentos redirige");
    igual(params(loc.asignaciones[0]).get("scope").split(" "), SCOPE_BASICO, "iniciarSesion: sin argumentos sólo pide el perfil");
    igual(leerS("sit.volver"), DESTINO0, "iniciarSesion: sin destino indicado recuerda la dirección actual");
  });
  await caso("iniciarSesion destino previo", async () => {
    ponerS("sit.volver", ORIGEN + "/app/index.html#previo");
    await M.iniciarSesion({ host: HOST });
    igual(leerS("sit.volver"), ORIGEN + "/app/index.html#previo", "iniciarSesion: sin destino indicado conserva el recordado");
    await M.iniciarSesion({ host: HOST, volver: VOLVER });
    igual(leerS("sit.volver"), VOLVER, "iniciarSesion: el destino indicado reemplaza al recordado");
  });
  await caso("iniciarSesion dos veces", async () => {
    await M.iniciarSesion({ host: HOST });
    const a = leerS("sit.pkce");
    await M.iniciarSesion({ host: HOST });
    const b = leerS("sit.pkce");
    igual([a.verificador === b.verificador, a.estado === b.estado], [false, false], "iniciarSesion: cada intento trae verificador y estado nuevos");
    igual(params(loc.asignaciones[1]).get("state"), b.estado, "iniciarSesion: el segundo intento usa el último estado guardado");
  });

  /* 5. procesarRetorno */
  await caso("retorno sin code ni error", async () => {
    ponerS("sit.pkce", PK); ponerS("sit.volver", VOLVER); ponerS("sit.sesion", sesionDe());
    const antes = canon([...ALM.entries()].sort());
    igual(await retorno("?otro=1"), null, "procesarRetorno: sin code ni error devuelve null");
    igual(canon([...ALM.entries()].sort()), antes, "procesarRetorno: sin code ni error no toca el almacenamiento");
    igual([hist.llamadas.length, llamadas.length, loc.search], [0, 0, "?otro=1"], "procesarRetorno: sin code ni error no limpia la dirección ni llama a la red");
    igual(await retorno(""), null, "procesarRetorno: sin parámetros devuelve null");
  });
  await caso("retorno estado distinto", async () => {
    const r = await retorno("?code=codigo-1&state=estado-otro", { pk: PK, volver: VOLVER });
    igual([r.error.codigo, r.error instanceof M.ErrorAuth, "volver" in r], ["estado", true, false], "procesarRetorno: state distinto da error estado");
    igual(ALM.has("sit.sesion"), false, "procesarRetorno: state distinto no guarda sesión");
    igual([llamadas.length, ALM.has("sit.pkce")], [0, false], "procesarRetorno: state distinto no pide token y borra el PKCE");
    igual(hist.llamadas, [[null, "", RUTA]], "procesarRetorno: state distinto limpia la dirección");
    igual(leerS("sit.volver"), VOLVER, "procesarRetorno: state distinto conserva el destino");
  });
  await caso("retorno estado ausente", async () => {
    const r = await retorno("?code=codigo-1", { pk: PK });
    igual(r.error.codigo, "estado", "procesarRetorno: state ausente da error estado");
    igual([ALM.has("sit.sesion"), llamadas.length], [false, 0], "procesarRetorno: state ausente no guarda sesión ni pide token");
  });
  await caso("retorno sin PKCE", async () => {
    const r = await retorno("?code=codigo-1&state=estado-1");
    igual(r.error.codigo, "estado", "procesarRetorno: sin PKCE guardado da error estado");
    igual([ALM.has("sit.sesion"), llamadas.length], [false, 0], "procesarRetorno: sin PKCE no guarda sesión ni pide token");
  });
  const errores = [
    ["?error=access_denied&error_description=AADSTS65001%3A%20falta%20consentimiento%0D%0ATrace%20ID%3A%20x", "consentimiento", "AADSTS65001: falta consentimiento"],
    ["?error=consent_required", "consentimiento", "consent_required"],
    ["?error=consent_required&error_description=otra%20cosa", "consentimiento", "otra cosa"],
    ["?error=access_denied&error_description=admin%20consent%20required", "consentimiento", "admin consent required"],
    ["?error=access_denied&error_description=AADSTS90094%3A%20requiere%20administrador", "consentimiento", "AADSTS90094: requiere administrador"],
    ["?error=access_denied&error_description=El%20usuario%20cancelo", "cancelado", "No se completó el inicio de sesión."],
    ["?error=access_denied", "cancelado", "No se completó el inicio de sesión."],
    ["?error=access_denied&error_description=Texto%20armado%20en%20la%20direccion", "cancelado", "No se completó el inicio de sesión."],
    ["?error=consent_required&error_description=" + "x".repeat(500), "consentimiento", "x".repeat(200)],
  ];
  for (const [q, cod, msg] of errores) {
    await caso("retorno con error " + q, async () => {
      const r = await retorno(q, { pk: PK, volver: VOLVER });
      igual([r.error.codigo, r.error.message], [cod, msg], "procesarRetorno: " + q + " da " + cod);
      igual([ALM.has("sit.sesion"), ALM.has("sit.pkce"), llamadas.length], [false, false, 0], "procesarRetorno: " + q + " no guarda sesión, borra el PKCE y no llama a la red");
      igual(hist.llamadas.length, 1, "procesarRetorno: " + q + " limpia la dirección");
    });
  }
  await caso("retorno con error y sesión previa", async () => {
    const previa = sesionDe();
    await retorno("?error=access_denied", { pk: PK, previa });
    igual(leerS("sit.sesion"), previa, "procesarRetorno: un error del retorno no toca la sesión anterior");
  });
  await caso("retorno basicoIntentado", async () => {
    const q = "?error=access_denied";
    igual((await retorno(q, { pk: { ...PK, basico: true, host: null } })).basicoIntentado, true, "procesarRetorno: error con PKCE básico, basicoIntentado verdadero");
    reiniciar();
    igual((await retorno(q, { pk: PK })).basicoIntentado, false, "procesarRetorno: error con PKCE de SharePoint, basicoIntentado falso");
    reiniciar();
    igual((await retorno(q, { pk: { ...PK, host: null } })).basicoIntentado, true, "procesarRetorno: error con PKCE sin host, basicoIntentado verdadero");
    reiniciar();
    igual((await retorno(q)).basicoIntentado, false, "procesarRetorno: error sin PKCE, basicoIntentado falso");
  });
  await caso("retorno correcto con SharePoint", async () => {
    const r = await retorno("?code=codigo-1&state=estado-1&session_state=x", { pk: PK, volver: VOLVER, resp: [tokenOk("token-sp1", { scope: "https://ejemplo.invalid/Alcance.Prueba User.Read" })] });
    igual(r, { volver: VOLVER }, "procesarRetorno: devuelve el destino guardado");
    igual(llamadas.length, 1, "procesarRetorno: una sola petición de token");
    const q = llamadas[0];
    igual([q.url, q.metodo, q.tipo], [CFG.autoridad + "token", "POST", "application/x-www-form-urlencoded"], "procesarRetorno: petición POST al punto de token");
    igual(q.cuerpo, { client_id: CFG.cliente, grant_type: "authorization_code", code: "codigo-1", redirect_uri: REDIR, code_verifier: "verif-1", scope: SCOPE_SP.join(" ") }, "procesarRetorno: canje con authorization_code y code_verifier");
    igual(leerS("sit.sesion"), { refresh_token: "refresh-1", tokens: { sp: { t: "token-sp1", vence: T0 + H } }, sp: true, host: HOST, basico: false, alcance: "https://ejemplo.invalid/Alcance.Prueba User.Read" }, "procesarRetorno: guarda la sesión con SharePoint");
    igual([ALM.has("sit.pkce"), ALM.has("sit.volver")], [false, false], "procesarRetorno: borra el PKCE y el destino");
    igual([hist.llamadas, loc.search], [[[null, "", RUTA]], ""], "procesarRetorno: limpia la dirección con replaceState");
    igual([M.haySesion(), M.puedeLeerArchivos(), M.hostDeSesion(), M.sesionBasica()], [true, true, HOST, false], "procesarRetorno: la sesión queda lista para leer archivos");
    igual(usosLocal.n, 0, "procesarRetorno: no usa almacenamiento persistente");
  });
  await caso("retorno correcto con perfil", async () => {
    const r = await retorno("?code=codigo-2&state=estado-1", { pk: { ...PK, host: null }, volver: VOLVER, resp: [tokenOk("token-g1")] });
    igual(r, { volver: VOLVER }, "procesarRetorno: perfil devuelve el destino");
    igual(llamadas[0].cuerpo.scope, SCOPE_BASICO.join(" "), "procesarRetorno: perfil canjea con el alcance básico");
    igual(llamadas[0].cuerpo.code_verifier, "verif-1", "procesarRetorno: perfil envía el verificador guardado");
    igual(leerS("sit.sesion"), { refresh_token: "refresh-1", tokens: { graph: { t: "token-g1", vence: T0 + H } }, sp: false, host: null, basico: false, alcance: "User.Read" }, "procesarRetorno: guarda la sesión de perfil");
    igual([M.puedeLeerArchivos(), M.hostDeSesion()], [false, null], "procesarRetorno: perfil no puede leer archivos");
  });
  await caso("retorno correcto en modo básico", async () => {
    await retorno("?code=codigo-3&state=estado-1", { pk: { ...PK, basico: true, host: null }, resp: [tokenOk("token-g1")] });
    igual([M.sesionBasica(), M.haySesion()], [true, true], "procesarRetorno: modo básico marca la sesión como básica");
    igual(leerS("sit.sesion").tokens.graph.t, "token-g1", "procesarRetorno: modo básico guarda el token de perfil");
  });
  await caso("retorno sin destino guardado", async () => {
    const r = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("token-sp1")] });
    igual(r, { volver: null }, "procesarRetorno: sin destino guardado devuelve volver nulo");
  });
  await caso("retorno vigencia por omisión", async () => {
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("token-sp1", { expires_in: undefined })] });
    igual(leerS("sit.sesion").tokens.sp.vence, T0 + H, "procesarRetorno: sin expires_in dura 3600 s");
    reiniciar();
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("token-sp1", { expires_in: "abc" })] });
    igual(leerS("sit.sesion").tokens.sp.vence, T0 + H, "procesarRetorno: expires_in no numérico dura 3600 s");
    reiniciar();
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("token-sp1", { expires_in: 1800 })] });
    igual(leerS("sit.sesion").tokens.sp.vence, T0 + 1800000, "procesarRetorno: expires_in 1800 dura 1800 s");
    reiniciar();
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("token-sp1", { refresh_token: undefined })] });
    igual(leerS("sit.sesion").refresh_token, null, "procesarRetorno: sin refresh_token ni sesión previa queda nulo");
  });
  await caso("retorno sin access_token", async () => {
    const r = await retorno("?code=codigo-1&state=estado-1", { pk: PK, volver: VOLVER, resp: [{ cuerpo: { error: "invalid_grant", error_description: "codigo vencido\r\nTrace ID: x" } }] });
    igual([r.error.codigo, r.error.message, r.basicoIntentado, r.error instanceof M.ErrorAuth], ["token", "codigo vencido", false, true], "procesarRetorno: respuesta sin access_token da error token");
    igual(ALM.has("sit.sesion"), false, "procesarRetorno: respuesta sin access_token no guarda sesión");
    igual([ALM.has("sit.pkce"), leerS("sit.volver")], [false, VOLVER], "procesarRetorno: tras el error borra el PKCE y conserva el destino");
    reiniciar();
    const r2 = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [{ cuerpo: {} }] });
    igual([r2.error.codigo, r2.error.message], ["token", "HTTP 200"], "procesarRetorno: cuerpo vacío da error token con el estado HTTP");
    reiniciar();
    const r3 = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [{ status: 500, cuerpo: {} }] });
    igual(r3.error.message, "HTTP 500", "procesarRetorno: usa el estado HTTP del servidor");
    reiniciar();
    const r4 = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [tokenOk("", {})] });
    igual([r4.error.codigo, ALM.has("sit.sesion")], ["token", false], "procesarRetorno: access_token vacío es error y no guarda sesión");
    reiniciar();
    const r5 = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [{ cuerpo: { error: "invalid_grant", error_description: "AADSTS65001: sin consentimiento" } }] });
    igual(r5.error.codigo, "consentimiento", "procesarRetorno: el servidor pide consentimiento");
    reiniciar();
    const r6 = await retorno("?code=codigo-1&state=estado-1", { pk: { ...PK, basico: true, host: null }, resp: [{ cuerpo: {} }] });
    igual(r6.basicoIntentado, true, "procesarRetorno: error de token en modo básico, basicoIntentado verdadero");
  });
  await caso("retorno con error de red", async () => {
    const r = await retorno("?code=codigo-1&state=estado-1", { pk: PK, volver: VOLVER, resp: [{ red: true }] });
    igual([r.error.codigo, r.error.message, r.basicoIntentado], ["red", MENSAJE_RED, false], "procesarRetorno: error de red da error red");
    igual([ALM.has("sit.sesion"), ALM.has("sit.pkce")], [false, false], "procesarRetorno: error de red no guarda sesión y borra el PKCE");
    reiniciar();
    const r2 = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [{ jsonInvalido: true }] });
    igual(r2.error.codigo, "red", "procesarRetorno: JSON inválido se trata como error de red");
    reiniciar();
    const r3 = await retorno("?code=codigo-1&state=estado-1", { pk: PK });
    igual(r3.error.codigo, "red", "procesarRetorno: sin respuesta del servidor se trata como error de red");
    for (const [nombre, cuerpo] of [["null", null], ["lista", []], ["texto", "x"], ["número", 7]]) {
      reiniciar();
      const rn = await retorno("?code=codigo-1&state=estado-1", { pk: PK, resp: [{ cuerpo }] });
      igual([rn.error.codigo, rn.error.message, ALM.has("sit.sesion")], ["red", MENSAJE_RED, false], "procesarRetorno: cuerpo " + nombre + " se trata como error de red, sin TypeError ni sesión");
    }
  });
  await caso("retorno reemplaza la sesión anterior", async () => {
    const previa = sesionSP({ refresh_token: "refresh-viejo", alcance: "viejo", tokens: { graph: { t: "token-viejo", vence: T0 + H }, sp: { t: "token-sp-viejo", vence: T0 + H } } });
    await retorno("?code=codigo-1&state=estado-1", { pk: { ...PK, host: null }, previa, resp: [tokenOk("token-g2", { expires_in: 1800, refresh_token: undefined })] });
    igual(leerS("sit.sesion"), { refresh_token: null, tokens: { graph: { t: "token-g2", vence: T0 + 1800000 } }, sp: false, host: null, basico: false, alcance: "User.Read" }, "procesarRetorno: una sesión nueva reemplaza a la anterior");
    reiniciar();
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, previa: sesionDe({ refresh_token: "refresh-viejo" }), resp: [tokenOk("token-sp2", { refresh_token: undefined })] });
    igual(leerS("sit.sesion").refresh_token, null, "procesarRetorno: el refresh token anterior no pasa a la sesión nueva");
    reiniciar();
    await retorno("?code=codigo-1&state=estado-1", { pk: PK, previa: sesionDe(), resp: [{ cuerpo: {} }] });
    igual(ALM.has("sit.sesion"), false, "procesarRetorno: un canje fallido deja sin sesión (la anterior ya se descartó)");
  });

  /* 6. token */
  await caso("token sin sesión", async () => {
    const e = await rechaza(() => M.token());
    igual([e.codigo, e.auth], ["sin-sesion", true], "token: sin sesión lanza sin-sesion");
    igual((await rechaza(() => M.token("sp"))).codigo, "sin-sesion", "token: sin sesión pidiendo sp lanza sin-sesion");
    igual(llamadas.length, 0, "token: sin sesión no llama a la red");
  });
  await caso("token sp sin permiso", async () => {
    ponerS("sit.sesion", sesionDe());
    const e = await rechaza(() => M.token("sp"));
    igual([e.codigo, e.auth], ["consentimiento", true], "token: sp sin permiso lanza consentimiento");
    igual([llamadas.length, ALM.has("sit.sesion")], [0, true], "token: sp sin permiso no llama a la red ni cierra la sesión");
    ponerS("sit.sesion", sesionDe({ refresh_token: null }));
    igual((await rechaza(() => M.token("sp"))).codigo, "consentimiento", "token: sp sin permiso y sin refresh token lanza consentimiento");
    igual(ALM.has("sit.sesion"), true, "token: sp sin permiso no cierra la sesión sin refresh token");
  });
  await caso("token vigente", async () => {
    ponerS("sit.sesion", sesionSP());
    igual(await M.token(), "token-g1", "token: vigente, por omisión graph");
    igual(await M.token("graph"), "token-g1", "token: vigente, graph");
    igual(await M.token("sp"), "token-sp1", "token: vigente, sp");
    igual([llamadas.length, usosLocal.n], [0, 0], "token: vigente no llama a la red");
  });
  await caso("token margen de renovación", async () => {
    ponerS("sit.sesion", conVence(120001));
    igual([await M.token(), llamadas.length], ["token-g1", 0], "token: faltan 120001 ms, se devuelve sin renovar");
    reiniciar(); ponerS("sit.sesion", conVence(120000)); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: faltan 120000 ms, se renueva");
    reiniciar(); ponerS("sit.sesion", conVence(119999)); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: faltan 119999 ms, se renueva");
    reiniciar(); ponerS("sit.sesion", conVence(60000)); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: faltan 60 s, se renueva");
    reiniciar(); ponerS("sit.sesion", conVence(-1000)); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: vencido, se renueva");
    reiniciar(); ponerS("sit.sesion", sesionDe({ tokens: { graph: { vence: T0 + H } } })); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: registro sin texto de token, se renueva");
    reiniciar(); ponerS("sit.sesion", sesionDe({ tokens: {} })); cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: sin token del recurso, se renueva");
    reiniciar(); ponerS("sit.sesion", conVence(60000)); cola.push(tokenOk("token-g2"));
    ahora = T0 - 100000;
    igual([await M.token(), llamadas.length], ["token-g1", 0], "token: el margen se mide con la hora actual");
  });
  await caso("token renovación de perfil", async () => {
    ponerS("sit.sesion", conVence(-1000));
    cola.push(tokenOk("token-g2", { refresh_token: undefined }));
    igual(await M.token("graph"), "token-g2", "token: devuelve el token renovado");
    const q = llamadas[0];
    igual([q.url, q.metodo, q.tipo], [CFG.autoridad + "token", "POST", "application/x-www-form-urlencoded"], "token: renovación POST al punto de token");
    igual(q.cuerpo, { client_id: CFG.cliente, grant_type: "refresh_token", refresh_token: "refresh-1", scope: SCOPE_BASICO.join(" ") }, "token: renueva con refresh_token y alcance básico");
    const s = leerS("sit.sesion");
    igual([s.tokens.graph, s.refresh_token], [{ t: "token-g2", vence: T0 + H }, "refresh-1"], "token: guarda el token nuevo y conserva el refresh token");
    reiniciar(); ponerS("sit.sesion", conVence(-1000)); cola.push(tokenOk("token-g2", { refresh_token: "refresh-2" }));
    await M.token();
    igual(leerS("sit.sesion").refresh_token, "refresh-2", "token: el refresh token nuevo reemplaza al anterior");
    igual(await M.token(), "token-g2", "token: la segunda llamada usa el token guardado");
    igual(llamadas.length, 1, "token: la segunda llamada no usa la red");
  });
  await caso("token renovación con SharePoint", async () => {
    ponerS("sit.sesion", sesionSP({ tokens: { graph: { t: "token-g1", vence: T0 + H }, sp: { t: "token-sp1", vence: T0 - 1 } } }));
    cola.push(tokenOk("token-sp2"));
    igual(await M.token("sp"), "token-sp2", "token: renueva el token de SharePoint");
    igual(llamadas[0].cuerpo.scope, SCOPE_SP.join(" "), "token: la renovación de sp pide el alcance de SharePoint del dominio de la sesión");
    const s = leerS("sit.sesion");
    igual([s.sp, s.host, s.tokens.graph.t, s.tokens.sp.t], [true, HOST, "token-g1", "token-sp2"], "token: la renovación de sp conserva el dominio y el otro token");
    reiniciar(); ponerS("sit.sesion", sesionSP({ tokens: { sp: { t: "token-sp1", vence: T0 + H } } })); cola.push(tokenOk("token-g2"));
    igual(await M.token("graph"), "token-g2", "token: renueva graph en una sesión con SharePoint");
    const s2 = leerS("sit.sesion");
    igual([s2.sp, s2.host, s2.tokens.sp.t, s2.tokens.graph.t], [true, HOST, "token-sp1", "token-g2"], "token: la renovación de graph conserva sp, el dominio y el token de sp");
  });
  await caso("token sin refresh token", async () => {
    ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: { graph: { t: "token-g1", vence: T0 - 1 } } })); ponerS("sit.pkce", PK);
    const e = await rechaza(() => M.token());
    igual([e.codigo, e.auth, e.mensaje], ["vencida", true, MENSAJE_VENCIDA], "token: vencido y sin refresh token lanza vencida");
    igual([ALM.has("sit.sesion"), ALM.has("sit.pkce"), llamadas.length], [false, false, 0], "token: sin refresh token cierra la sesión sin llamar a la red");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null }));
    igual([await M.token(), ALM.has("sit.sesion")], ["token-g1", true], "token: sin refresh token pero vigente se devuelve y no se cierra");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: {} }));
    igual((await rechaza(() => M.token())).codigo, "vencida", "token: sin tokens ni refresh token lanza vencida");
  });
  await caso("token renovación fallida", async () => {
    ponerS("sit.sesion", conVence(-1000)); ponerS("sit.pkce", PK); ponerS("sit.volver", VOLVER);
    cola.push({ cuerpo: { error: "invalid_grant", error_description: "refresh vencido" } });
    const e = await rechaza(() => M.token());
    igual([e.codigo, e.auth, e.mensaje], ["vencida", true, MENSAJE_VENCIDA], "token: renovación rechazada lanza vencida");
    igual([ALM.has("sit.sesion"), ALM.has("sit.pkce")], [false, false], "token: renovación rechazada cierra la sesión");
    igual(leerS("sit.volver"), VOLVER, "token: cerrar la sesión no borra el destino");
    reiniciar(); ponerS("sit.sesion", conVence(-1000)); cola.push({ cuerpo: { error: "invalid_grant", error_description: "AADSTS65001: sin consentimiento" } });
    igual([(await rechaza(() => M.token())).codigo, ALM.has("sit.sesion")], ["vencida", false], "token: consentimiento en la renovación lanza vencida y cierra la sesión");
    reiniciar(); ponerS("sit.sesion", conVence(-1000)); cola.push({ cuerpo: {} });
    igual([(await rechaza(() => M.token())).codigo, ALM.has("sit.sesion")], ["vencida", false], "token: respuesta sin access_token en la renovación lanza vencida y cierra la sesión");
    reiniciar(); ponerS("sit.sesion", sesionSP({ tokens: { sp: { t: "token-sp1", vence: T0 - 1 } } })); cola.push({ cuerpo: { error: "invalid_grant" } });
    igual([(await rechaza(() => M.token("sp"))).codigo, ALM.has("sit.sesion")], ["vencida", false], "token: renovación fallida de sp lanza vencida y cierra la sesión");
  });
  await caso("token error de red al renovar", async () => {
    const previa = conVence(-1000);
    ponerS("sit.sesion", previa); cola.push({ red: true });
    const e = await rechaza(() => M.token());
    igual([e.codigo, e.auth, e.mensaje], ["red", true, MENSAJE_RED], "token: error de red lanza red");
    igual(leerS("sit.sesion"), previa, "token: error de red no cierra la sesión ni la cambia");
    reiniciar(); ponerS("sit.sesion", previa); cola.push({ jsonInvalido: true });
    igual([(await rechaza(() => M.token())).codigo, ALM.has("sit.sesion")], ["red", true], "token: JSON inválido se trata como red y no cierra la sesión");
    for (const [nombre, cuerpo] of [["null", null], ["lista", []], ["texto", "x"]]) {
      reiniciar(); ponerS("sit.sesion", previa); cola.push({ cuerpo });
      const en = await rechaza(() => M.token());
      igual([en.codigo, en.auth, ALM.has("sit.sesion")], ["red", true, true], "token: cuerpo " + nombre + " lanza red, no TypeError, y no cierra la sesión");
    }
    reiniciar(); ponerS("sit.sesion", previa); cola.push({ red: true });
    await rechaza(() => M.token());
    cola.push(tokenOk("token-g2"));
    igual([await M.token(), llamadas.length], ["token-g2", 2], "token: tras un error de red se puede renovar de nuevo");
  });
  await caso("token forzar", async () => {
    ponerS("sit.sesion", sesionDe()); cola.push(tokenOk("token-g2"));
    igual([await M.token("graph", true), llamadas.length], ["token-g2", 1], "token: forzar renueva aunque esté vigente");
    reiniciar(); ponerS("sit.sesion", sesionDe()); cola.push(tokenOk("token-g2"));
    igual([await M.token("graph", false), llamadas.length], ["token-g1", 0], "token: sin forzar no renueva");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null }));
    igual([(await rechaza(() => M.token("graph", true))).codigo, ALM.has("sit.sesion")], ["vencida", false], "token: forzar sin refresh token lanza vencida y cierra la sesión");
    reiniciar(); ponerS("sit.sesion", sesionSP()); cola.push(tokenOk("token-sp2"));
    igual([await M.token("sp", true), llamadas[0].cuerpo.scope], ["token-sp2", SCOPE_SP.join(" ")], "token: forzar sp pide el alcance de SharePoint");
  });
  await caso("token renovación compartida", async () => {
    ponerS("sit.sesion", conVence(-1000));
    const g = puerta();
    cola.push({ espera: g.promesa, ...tokenOk("token-g2") });
    const p1 = M.token("graph"), p2 = M.token("graph");
    igual(llamadas.length, 1, "token: dos llamadas simultáneas hacen una sola llamada a la red");
    g.abrir();
    const r = await Promise.allSettled([p1, p2]);
    igual(r.map(x => x.status === "fulfilled" ? x.value : "rechazada"), ["token-g2", "token-g2"], "token: las dos llamadas reciben el mismo token");
    igual(llamadas.length, 1, "token: sigue siendo una sola llamada al terminar");
    igual([await M.token(), llamadas.length], ["token-g2", 1], "token: después de renovar, el token vigente no usa la red");
    cola.push(tokenOk("token-g3"));
    igual([await M.token("graph", true), llamadas.length], ["token-g3", 2], "token: terminada la renovación, una nueva es otra llamada");
  });
  await caso("token renovación compartida fallida", async () => {
    ponerS("sit.sesion", conVence(-1000));
    const g = puerta();
    cola.push({ espera: g.promesa, cuerpo: { error: "invalid_grant" } });
    const p1 = rechaza(() => M.token("graph")), p2 = rechaza(() => M.token("graph"));
    igual(llamadas.length, 1, "token: dos llamadas que van a fallar hacen una sola llamada a la red");
    g.abrir();
    const [e1, e2] = await Promise.all([p1, p2]);
    igual([e1.codigo, e2.codigo, ALM.has("sit.sesion")], ["vencida", "vencida", false], "token: las dos llamadas reciben vencida y la sesión se cierra");
  });
  await caso("token recursos distintos a la vez", async () => {
    ponerS("sit.sesion", sesionSP({ tokens: { graph: { t: "token-g1", vence: T0 - 1 }, sp: { t: "token-sp1", vence: T0 - 1 } } }));
    cola.push(tokenOk("token-sp2"), tokenOk("token-g2"));
    const p1 = M.token("sp"), p2 = M.token("graph");
    igual(llamadas.length, 2, "token: recursos distintos renuevan por separado");
    igual(await Promise.all([p1, p2]), ["token-sp2", "token-g2"], "token: cada recurso recibe su token");
    const s = leerS("sit.sesion");
    igual([s.tokens.sp.t, s.tokens.graph.t, s.sp, s.host], ["token-sp2", "token-g2", true, HOST], "token: la sesión guarda los dos tokens nuevos");
  });
  await caso("token renovación fallida se puede repetir", async () => {
    ponerS("sit.sesion", conVence(-1000)); cola.push({ red: true });
    await rechaza(() => M.token());
    cola.push(tokenOk("token-g2"));
    igual(await M.token(), "token-g2", "token: un fallo no deja una renovación pendiente guardada");
  });

  /* 7. sesión y consultas */
  await caso("sin sesión", async () => {
    igual([M.sesion(), M.haySesion(), M.alcanceConcedido(), M.puedeLeerArchivos(), M.hostDeSesion(), M.sesionBasica()], [null, false, "", false, null, false], "consultas: sin sesión");
    M.cerrarSesion();
    igual(M.haySesion(), false, "cerrarSesion: sin sesión no falla");
  });
  await caso("sesión de perfil", async () => {
    const s = sesionDe();
    ponerS("sit.sesion", s);
    igual(M.sesion(), s, "sesion: devuelve la sesión guardada");
    igual([M.haySesion(), M.alcanceConcedido(), M.puedeLeerArchivos(), M.hostDeSesion(), M.sesionBasica()], [true, "User.Read", false, null, false], "consultas: sesión de perfil");
  });
  await caso("sesión con SharePoint", async () => {
    ponerS("sit.sesion", sesionSP());
    igual([M.haySesion(), M.alcanceConcedido(), M.puedeLeerArchivos(), M.hostDeSesion(), M.sesionBasica()], [true, "User.Read https://ejemplo.invalid/Alcance.Prueba", true, HOST, false], "consultas: sesión con SharePoint");
  });
  await caso("sesión básica", async () => {
    ponerS("sit.sesion", sesionDe({ basico: true }));
    igual([M.haySesion(), M.sesionBasica(), M.puedeLeerArchivos(), M.hostDeSesion()], [true, true, false, null], "consultas: sesión básica");
    reiniciar(); ponerS("sit.sesion", sesionDe({ sp: false, host: "residuo.invalid" }));
    igual(M.hostDeSesion(), null, "hostDeSesion: sin permiso de SharePoint no devuelve dominio");
    reiniciar(); ponerS("sit.sesion", sesionDe({ alcance: undefined }));
    igual(M.alcanceConcedido(), "", "alcanceConcedido: sin alcance guardado devuelve vacío");
  });
  await caso("haySesion", async () => {
    ponerS("sit.sesion", sesionDe({ tokens: { graph: { t: "token-g1", vence: T0 - 1 } } }));
    igual(M.haySesion(), true, "haySesion: con refresh token y tokens vencidos es verdadero");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null }));
    igual(M.haySesion(), true, "haySesion: sin refresh token pero con token vigente es verdadero");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: { graph: { t: "token-g1", vence: T0 - 1 } } }));
    igual(M.haySesion(), false, "haySesion: sin refresh token y con token vencido es falso");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: { graph: { t: "token-g1", vence: T0 } } }));
    igual(M.haySesion(), false, "haySesion: el token que vence ahora ya no cuenta");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: { graph: { t: "token-g1", vence: T0 + 1 } } }));
    igual(M.haySesion(), true, "haySesion: el token que vence en 1 ms cuenta");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: {} }));
    igual(M.haySesion(), false, "haySesion: sin tokens ni refresh token es falso");
    reiniciar(); ponerS("sit.sesion", sesionDe({ refresh_token: null, tokens: { graph: null } }));
    igual(M.haySesion(), false, "haySesion: token nulo es falso");
    reiniciar(); ponerS("sit.sesion", sesionDe({ tokens: undefined }));
    igual(M.haySesion(), true, "haySesion: con refresh token y sin tokens es verdadero");
    reiniciar(); ponerS("sit.sesion", {});
    igual(M.haySesion(), false, "haySesion: sesión vacía es falso");
  });
  await caso("sesión ilegible", async () => {
    ALM.set("sit.sesion", "{no es json");
    igual([M.sesion(), M.haySesion(), M.alcanceConcedido()], [null, false, ""], "sesion: texto que no es JSON se ignora");
    ALM.set("sit.sesion", "null");
    igual([M.sesion(), M.haySesion()], [null, false], "sesion: valor nulo se ignora");
    ALM.set("sit.volver", "{roto");
    igual(M.destinoGuardado(), null, "destinoGuardado: texto que no es JSON se ignora");
  });
  await caso("cerrarSesion", async () => {
    ponerS("sit.sesion", sesionSP()); ponerS("sit.pkce", PK); ponerS("sit.volver", VOLVER);
    M.cerrarSesion();
    igual([ALM.has("sit.sesion"), ALM.has("sit.pkce")], [false, false], "cerrarSesion: borra la sesión y el PKCE");
    igual(leerS("sit.volver"), VOLVER, "cerrarSesion: conserva el destino recordado");
    igual([M.haySesion(), M.puedeLeerArchivos(), M.hostDeSesion(), M.alcanceConcedido()], [false, false, null, ""], "cerrarSesion: las consultas quedan vacías");
    igual((await rechaza(() => M.token())).codigo, "sin-sesion", "cerrarSesion: después no hay token");
  });

  /* 8. destino */
  await caso("destino", async () => {
    igual(M.destinoGuardado(), null, "destinoGuardado: sin destino devuelve nulo");
    M.recordarDestino(VOLVER);
    igual([M.destinoGuardado(), leerS("sit.volver")], [VOLVER, VOLVER], "recordarDestino: lo guarda y destinoGuardado lo devuelve");
    M.recordarDestino(ORIGEN + "/app/index.html#c=2");
    igual(M.destinoGuardado(), ORIGEN + "/app/index.html#c=2", "recordarDestino: el nuevo reemplaza al anterior");
    igual([...ALM.keys()], ["sit.volver"], "recordarDestino: sólo escribe la clave del destino");
    M.recordarDestino(null);
    igual([M.destinoGuardado(), ALM.has("sit.volver")], [null, false], "recordarDestino: nulo borra el destino");
    M.recordarDestino(VOLVER); M.recordarDestino(undefined);
    igual(M.destinoGuardado(), null, "recordarDestino: indefinido borra el destino");
  });

  /* 9. almacenamiento */
  await caso("flujo completo sin almacenamiento persistente", async () => {
    await M.iniciarSesion({ host: HOST, volver: VOLVER });
    const pk = leerS("sit.pkce");
    cola.push(tokenOk("token-sp1", { scope: "https://ejemplo.invalid/Alcance.Prueba User.Read" }));
    await retorno("?code=codigo-1&state=" + pk.estado);
    ahora = T0 + 2 * H;
    cola.push(tokenOk("token-sp2"));
    igual(await M.token("sp"), "token-sp2", "flujo: iniciar, volver y renovar funciona de punta a punta");
    igual([M.haySesion(), M.puedeLeerArchivos()], [true, true], "flujo: la sesión sigue activa");
    M.recordarDestino(VOLVER);
    M.cerrarSesion();
    igual(usosLocal.n, 0, "almacenamiento: en todo el flujo no se usa el almacenamiento persistente");
    igual([...ALM.keys()].every(k => ["sit.sesion", "sit.pkce", "sit.volver"].includes(k)), true, "almacenamiento: sólo las claves sit.sesion, sit.pkce y sit.volver");
    igual(loc.asignaciones.every(u => !/token-|refresh-|codigo-1/.test(u)) && hist.llamadas.every(l => !/token-|refresh-|codigo-1/.test(String(l[2]))), true, "almacenamiento: ningún token ni código viaja en las direcciones");
  });
  await caso("sessionStorage bloqueado", async () => {
    bloqueada = true;
    igual([M.sesion(), M.haySesion(), M.alcanceConcedido(), M.puedeLeerArchivos(), M.hostDeSesion(), M.sesionBasica(), M.destinoGuardado()], [null, false, "", false, null, false, null], "bloqueado: las consultas devuelven vacío o falso");
    let lanzo = false;
    try { M.cerrarSesion(); M.recordarDestino(VOLVER); } catch (e) { lanzo = true; }
    igual(lanzo, false, "bloqueado: cerrarSesion y recordarDestino no lanzan");
    lanzo = false;
    try { await M.iniciarSesion({ host: HOST, volver: VOLVER }); } catch (e) { lanzo = true; }
    igual([lanzo, loc.asignaciones.length], [false, 1], "bloqueado: iniciarSesion no lanza y redirige");
    igual(typeof params(loc.asignaciones[0]).get("state"), "string", "bloqueado: la dirección de inicio lleva state");
    igual((await rechaza(() => M.token())).codigo, "sin-sesion", "bloqueado: token lanza sin-sesion");
    irA("?code=codigo-1&state=estado-1");
    let r = null;
    try { r = await M.procesarRetorno(); } catch (e) { r = "lanzó"; }
    igual(r && r.error && r.error.codigo, "estado", "bloqueado: procesarRetorno devuelve error estado sin lanzar");
    irA("");
    igual(await M.procesarRetorno(), null, "bloqueado: procesarRetorno sin parámetros devuelve null");
    igual(usosLocal.n, 0, "bloqueado: tampoco se recurre al almacenamiento persistente");
  });

  /* 10. ErrorAuth y exportaciones */
  await caso("ErrorAuth y exportaciones", async () => {
    const e = new M.ErrorAuth("codigo-x", "mensaje-x");
    igual([e.codigo, e.message, e instanceof Error, e instanceof M.ErrorAuth], ["codigo-x", "mensaje-x", true, true], "ErrorAuth: conserva codigo y mensaje");
    igual(Object.keys(M).sort(), ["ErrorAuth", "alcanceConcedido", "alcanceSP", "cerrarSesion", "destinoGuardado", "esConsentimiento", "haySesion", "hostDeSesion", "iniciarSesion", "procesarRetorno", "puedeLeerArchivos", "recordarDestino", "retoPKCE", "sesion", "sesionBasica", "token"], "exportaciones: las 16 funciones y la clase");
  });
}

/* ---------- la batería sobre el módulo real ---------- */
const inicio = G.log.length;
await bateria(A);
const logReal = G.log.slice(inicio);
const dos = await correr(A, true);
igual([dos.mal, dos.log], [0, logReal], "dos corridas dan la misma salida");

/* ---------- configuración de la prueba y huella ---------- */
reiniciar();
igual([CONFIG.cliente, CONFIG.autoridad, CONFIG.alcanceSharePoint], [CFG.cliente, CFG.autoridad, CFG.alcanceSharePoint], "configuración: sale de la clave sit.config, no de config.js");
igual(Object.isFrozen(CONFIG), true, "configuración: CONFIG es de sólo lectura");
igual(urlRedirect(), REDIR, "configuración: urlRedirect usa la carpeta de la página");

const rutaAuth = new URL("../sitio/auth.js", import.meta.url);
const bytesAuth = readFileSync(rutaAuth);
const texto = bytesAuth.toString("utf8");
igual(createHash("sha256").update(bytesAuth).digest("hex"), SHA_AUTH, "huella: auth.js es el de SHA256.txt");
const prohibidas = [LOCAL, "ev" + "al(", "new " + "Function", "inner" + "HTML"];
for (const p of prohibidas) igual(texto.includes(p), false, "cableado: auth.js no contiene " + p);
igual(texto.match(/^import .*$/gm), ['import { CONFIG, urlRedirect } from "./config.js";'], "cableado: auth.js sólo importa config.js");
igual(/\bsessionStorage\b/.test(texto), true, "cableado: auth.js usa el almacenamiento de la pestaña");

/* ---------- variantes dañadas a propósito ---------- */
// Cada variante se aplica sobre una copia en memoria del texto de auth.js y se importa desde una dirección data:;
// la batería completa debe fallar en cada una.
const urlConfig = new URL("../sitio/config.js", import.meta.url).href;
const SESSION = "session" + "Storage";
const variantes = [
  ["sin comprobar el state", t => t.replace('!pk || q.get("state") !== pk.estado', () => "!pk")],
  ["sin limpiar el PKCE al volver", t => t.replace(/(history\.replaceState\(null, "", location\.pathname\);\s*)guardar\(PKCE, null\);/, (_, a) => a)],
  ["guardar en almacenamiento persistente", t => t.replace(SESSION + ".setItem(k", () => LOCAL + ".setItem(k")],
  ["no cerrar la sesión cuando la renovación falla", t => t.replace('if (e.codigo !== "red") cerrarSesion(); ', () => "")],
  ["cerrar la sesión también con error de red", t => t.replace('if (e.codigo !== "red") cerrarSesion();', () => "cerrarSesion();")],
  ["margen de renovación en cero", t => t.replace("const MARGEN_MS = 120000;", () => "const MARGEN_MS = 0;")],
  ["una renovación por llamada", t => t.replace("renovando[tipo] || pedirToken(", () => "pedirToken(")],
  ["code_challenge_method plain", t => t.replace('code_challenge_method: "S256"', () => 'code_challenge_method: "plain"')],
  ["no reemplazar la sesión anterior", t => t.replace(/guardar\(CLAVE, null\); \/\/ una sesi.n nueva reemplaza a la anterior/, () => "")],
  ["aceptar un token sin access_token", t => t.replace("if (!j.access_token) {", () => "if (false) {")],
  ["pedir SharePoint en modo básico", t => t.replace("const conSP = !basico && !!host;", () => "const conSP = !!host;")],
  ["aceptar un cuerpo que no es un objeto", t => t.replace('if (!j || typeof j !== "object" || Array.isArray(j)) throw new TypeError("respuesta inesperada");', () => "")],
  ["mostrar el texto armado en la dirección", t => t.replace('consentimiento ? d.split("\\r\\n")[0].slice(0, 200) : "No se completó el inicio de sesión."', () => 'd.split("\\r\\n")[0]')],
];
for (const [nombre, aplicar] of variantes) {
  const mut = aplicar(texto);
  igual(mut !== texto, true, "variante " + nombre + ": se aplica sobre el texto");
  let M2 = null, fallo = "";
  try { M2 = await import("data:text/javascript;base64," + Buffer.from(mut.replace('"./config.js"', () => JSON.stringify(urlConfig)), "utf8").toString("base64")); }
  catch (e) { fallo = String(e && e.message); }
  if (!M2) { igual("no se pudo importar: " + fallo, "importada", "variante " + nombre + ": se importa"); continue; }
  const r = await correr(M2, true);
  igual(r.mal > 0, true, "variante " + nombre + ": la prueba la detecta");
  console.log("  variante '" + nombre + "': " + r.mal + " casos fallan");
}

/* ---------- resultado ---------- */
reiniciar();
const sha = createHash("sha256").update(readFileSync(new URL("../sitio/config.js", import.meta.url))).digest("hex");
console.log("nota: config.js " + (sha === SHA_CONFIG_EJEMPLO ? "es el de ejemplo" : "es distinto del de ejemplo (la prueba no depende de él)"));
console.log("auth: " + G.ok + " de " + (G.ok + G.mal) + " pruebas bien");
process.exit(G.mal ? 1 : 0);
