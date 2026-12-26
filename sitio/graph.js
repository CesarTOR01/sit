// Lectura de archivos con el token de la persona: sólo ve lo que su cuenta ya puede ver.
// El perfil sale de Microsoft Graph; los archivos, de la API REST de SharePoint de la organización.
import { CONFIG } from "./config.js";
import { token, ErrorAuth } from "./auth.js";
import { hashCorreo, rutaAcceso, rutaRelativa, interpretarAcceso, MAX_BYTES } from "./acceso.js";
import { nombreEmblema, aImagen, MAX_SVG } from "./emblemas.js";
import { gerenciaDe, gerenciaDeEtiquetas, GENERAL } from "./gerencias.js";
import { leerConTope } from "./lecturatope.js";
import { leerEmblemasEn } from "./emblemas_carga.js";
import { leerRevalidando, crearCopias, crearContador } from "./revalidar.js";

export class ErrorGraph extends Error {
  constructor(codigo, mensaje, estado) { super(mensaje); this.codigo = codigo; this.estado = estado || null; }
}

const esperar = ms => new Promise(r => setTimeout(r, ms));

// Copias en memoria de esta pestaña de los archivos con `cache: "revalidar"` (mueren con la pestaña) y su contador de bytes.
const COPIAS = crearCopias(), CONTADOR = crearContador();
export const contadorRevalidar = () => ({ ...CONTADOR });
export const olvidarCopias = () => COPIAS.vaciar();

// Lista de archivos de una carpeta: elementos por página, tope de elementos y tope de páginas.
const LISTA_PAGINA = 1000, LISTA_MAX_ARCHIVOS = 5000, LISTA_MAX_PAGINAS = 10;

// Una petición con el token del recurso `tipo` ("graph" o "sp"). cache:"no-store": ni se lee ni se escribe la caché HTTP. La única excepción
// es `init.cache === "no-cache"` (sólo la pide la lectura de los renglones con `cache: "revalidar"`): el navegador revalida con el servidor,
// con este mismo token, antes de usar su copia; cualquier otro valor de `init.cache` se ignora.
async function pedir(url, tipo, nombre, init = {}, intento = 0, renovado = false) {
  const t = await token(tipo, renovado);
  let r;
  try { r = await fetch(url, { ...init, cache: init.cache === "no-cache" ? "no-cache" : "no-store", headers: { Authorization: "Bearer " + t, ...(init.headers || {}) } }); }
  catch (e) { if (e && e.name === "AbortError") throw e; throw new ErrorGraph("red", "No hay conexión con el servicio de archivos."); }
  if (r.status === 401 && !renovado) return pedir(url, tipo, nombre, init, intento, true);
  if ((r.status === 429 || r.status === 503) && intento < 2) {
    await esperar(Math.min(10, Number(r.headers.get("Retry-After")) || 2) * 1000); return pedir(url, tipo, nombre, init, intento + 1, renovado);
  }
  if (r.ok || (r.status === 304 && init.headers && init.headers["If-None-Match"])) return r; // un 304 sólo vale si se mandó If-None-Match
  const estado = r.status;
  throw new ErrorGraph(estado === 401 ? "sin-sesion" : estado === 403 ? "sin-permiso" : estado === 404 ? "no-existe" : "graph", nombre + " respondió " + estado + ".", estado);
}
const api = (ruta, init) => pedir(CONFIG.graph + ruta, "graph", "Graph", init);

// `llave` es el hash del correo de la cuenta (para buscarla en el catálogo de acceso): el correo se usa aquí y no sale de esta función.
export async function perfil() {
  const j = await (await api("me?$select=displayName,department,userPrincipalName")).json();
  return { nombre: j.displayName || "", departamento: j.department || "", llave: await hashCorreo(j.userPrincipalName) };
}
export async function yo() { return (await perfil()).nombre; }

// ---- Ubicación del catálogo (interruptor general) ----
// Se guarda en este navegador sólo el dominio de SharePoint y la ruta de la carpeta del catálogo. No hay búsqueda por
// nombre: si el catálogo ya no está en esa carpeta, el sitio no lo busca en otro lugar. Mover el catálogo corta el acceso.
const UBICACION = "sit.ubicacion", PENDIENTE = "sit.pendiente";

export function leerUbicacion() {
  try { const u = JSON.parse(localStorage.getItem(UBICACION) || "null"); return u && u.host && u.carpeta ? u : null; } catch (_) { return null; }
}
// Dos ubicaciones son la misma carpeta si coinciden dominio y ruta (sin distinguir mayúsculas).
export const mismaUbicacion = (a, b) => !!a && !!b && String(a.host).toLowerCase() === String(b.host).toLowerCase() && String(a.carpeta).toLowerCase() === String(b.carpeta).toLowerCase();
function guardarUbicacion(u) { try { localStorage.setItem(UBICACION, JSON.stringify({ host: u.host, carpeta: u.carpeta })); } catch (_) { /* sin almacenamiento */ } }

// Borra todo lo que SIT guardó en este navegador.
export function olvidarEquipo() {
  try { localStorage.removeItem(UBICACION); } catch (_) { /* sin almacenamiento */ }
  try { Object.keys(sessionStorage).filter(k => k.startsWith("sit.")).forEach(k => sessionStorage.removeItem(k)); } catch (_) { /* sin almacenamiento */ }
}

const deBase64Url = b => {
  try {
    const s = b.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s + "=".repeat((4 - s.length % 4) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  } catch (_) { return null; }
};

// El valor del fragmento (#c=...) es la dirección de la carpeta del catálogo en SharePoint, tal cual o en base64url
// (con o sin el prefijo "u!"). Devuelve {host, carpeta} (la ruta de la carpeta en el servidor) o null si no tiene esa forma.
// Nunca devuelve ni registra el valor original.
export function aUbicacion(valor) {
  let v;
  try { v = decodeURIComponent(String(valor || "").trim()); } catch (_) { return null; }
  if (!/^https:\/\//i.test(v)) {
    const b = v.replace(/^u!/, "");
    if (!/^[A-Za-z0-9_-]{16,}$/.test(b)) return null;
    v = deBase64Url(b);
  }
  let u;
  try { u = new URL(String(v || "")); } catch (_) { return null; }
  if (u.protocol !== "https:" || !/^[a-z0-9-]+(-my)?\.sharepoint\.com$/i.test(u.hostname)) return null;
  // la carpeta puede venir como parámetro "id" (vista de biblioteca) o en la ruta de la dirección
  let carpeta = u.searchParams.get("id") || safeDecode(u.pathname);
  // "Copiar vínculo" a veces da /:f:/r/<ruta>: esa forma lleva la ruta de la carpeta; /:f:/g/ y /:f:/s/ llevan un código de uso compartido
  const r = /^\/:[a-z]:\/r\/(.+)$/i.exec(carpeta);
  if (r) carpeta = r[1];
  carpeta = "/" + carpeta.split("/").filter(Boolean).join("/");
  const partes = carpeta.split("/").filter(Boolean);
  if (partes.length && partes[partes.length - 1].toLowerCase() === CONFIG.catalogo.toLowerCase()) partes.pop();
  if (partes.length < (/^(sites|teams|personal)$/i.test(partes[0] || "") ? 3 : 2) || partes[0].startsWith(":") || partes.some(p => p === ".." || p === ".")) return null;
  return { host: u.hostname.toLowerCase(), carpeta: "/" + partes.join("/") };
}
function safeDecode(t) { try { return decodeURIComponent(t); } catch (_) { return t; } }

// Saca la dirección del fragmento y la borra de la barra en el mismo instante, antes de cualquier otra cosa.
// Devuelve undefined si la dirección no trae fragmento de catálogo, null si lo trae pero no tiene forma de carpeta, o {host, carpeta}.
export function tomarEnlaceDelFragmento() {
  const m = /^#c=(.*)$/.exec(location.hash);
  if (!m) return undefined;
  history.replaceState(null, "", location.pathname + location.search);
  return aUbicacion(m[1]);
}
export function dejarPendiente(u) { try { sessionStorage.setItem(PENDIENTE, JSON.stringify(u)); } catch (_) { /* sin almacenamiento */ } }
function leerPendiente() { try { const u = JSON.parse(sessionStorage.getItem(PENDIENTE) || "null"); return u && u.host && u.carpeta ? u : null; } catch (_) { return null; } }
export function hayPendiente() { return !!leerPendiente(); }
export function tomarPendiente() {
  const u = leerPendiente();
  try { sessionStorage.removeItem(PENDIENTE); } catch (_) { /* sin almacenamiento */ }
  return u;
}
// El dominio de SharePoint del catálogo (el del enlace pendiente o el de la carpeta guardada), para pedir su permiso al entrar.
export function hostConocido() { const p = leerPendiente(), u = leerUbicacion(); return p ? p.host : u ? u.host : null; }

// Comprueba con la cuenta de la persona que el catálogo está en esa carpeta y guarda sólo dominio y ruta.
export async function configurarDesdeEnlace(ubicacion) {
  const f = new FuenteSP(ubicacion.host, ubicacion.carpeta);
  try { await f.metadatos(CONFIG.catalogo); }
  catch (e) {
    if (e instanceof ErrorAuth || (e instanceof ErrorGraph && ["red", "sin-sesion"].includes(e.codigo))) throw e;
    // la dirección no se repite en ningún mensaje; sólo se muestra el código de estado de SharePoint
    throw new ErrorGraph("enlace", "No se pudo abrir la carpeta del catálogo" + (e instanceof ErrorGraph && e.estado ? " (SharePoint " + e.estado + ")" : "") + ". Pide un enlace nuevo.", e instanceof ErrorGraph ? e.estado : null);
  }
  guardarUbicacion(ubicacion);
}

// Una carpeta de archivos de la organización en SharePoint. `leer` baja el archivo de una ruta relativa a ella.
export class FuenteSP {
  constructor(host, carpeta, nombre = "Archivos de la organización") { this.host = host; this.carpeta = carpeta; this.tipo = "graph"; this.nombre = nombre; }
  // la API REST vive en el sitio que contiene la carpeta: /sites/<x>, /teams/<x>, /personal/<x> o la raíz
  base() { const m = /^\/(?:sites|teams|personal)\/[^/]+/i.exec(this.carpeta); return "https://" + this.host + (m ? m[0] : ""); }
  archivo(rel) {
    // la ruta del catálogo se queda dentro de la carpeta: sin `..`, sin `.` y sin contrabarras
    const partes = String(rel).split("/").filter(x => x && x !== ".");
    if (!partes.length || partes.some(x => x === ".." || x.includes("\\"))) throw new ErrorGraph("ruta", "El catálogo trae una ruta de archivo que no es válida.");
    const p = this.carpeta + "/" + partes.join("/");
    return this.base() + "/_api/web/GetFileByServerRelativePath(decodedurl='" + p.split("/").map(s => encodeURIComponent(s.replace(/'/g, "''"))).join("/") + "')";
  }
  pedir(url, init) { return pedir(url, "sp", "SharePoint", init); }
  // Los nombres de las carpetas que hay dentro de esta carpeta (sólo nombres). Si no se puede leer, devuelve [].
  async subcarpetas() {
    try {
      const ruta = this.carpeta.split("/").map(s => encodeURIComponent(s.replace(/'/g, "''"))).join("/");
      const url = this.base() + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + ruta + "')/Folders?$select=Name";
      const j = await (await this.pedir(url, { headers: { Accept: "application/json;odata=nometadata" } })).json();
      return (Array.isArray(j.value) ? j.value : []).map(x => x && x.Name).filter(n => typeof n === "string");
    } catch (_) { return []; }
  }
  async metadatos(rel) {
    const j = await (await this.pedir(this.archivo(rel) + "?$select=Name,Length,TimeLastModified", { headers: { Accept: "application/json;odata=nometadata" } })).json();
    return { id: j.Name, nombre: j.Name, bytes: Number(j.Length) || 0, modificado: j.TimeLastModified };
  }
  // Los archivos de esta carpeta (sólo los de primer nivel) en una petición por página: [{ nombre, bytes, modificado }].
  // Sigue la paginación del servicio sin salir del dominio de la carpeta y falla (ErrorGraph "graph") si la lista pasa de
  // LISTA_MAX_ARCHIVOS o de LISTA_MAX_PAGINAS. Los errores de red y de sesión son los mismos que los de `metadatos`.
  async archivosDeCarpeta() {
    const ruta = this.carpeta.split("/").map(s => encodeURIComponent(s.replace(/'/g, "''"))).join("/");
    let url = this.base() + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + ruta + "')/Files?$select=Name,Length,TimeLastModified&$top=" + LISTA_PAGINA;
    const salida = [];
    for (let pagina = 0; url; pagina++) {
      if (pagina >= LISTA_MAX_PAGINAS) throw new ErrorGraph("graph", "La lista de archivos de la carpeta es demasiado larga.");
      const j = await (await this.pedir(url, { headers: { Accept: "application/json;odata=nometadata" } })).json();
      for (const x of Array.isArray(j && j.value) ? j.value : []) {
        if (x && typeof x.Name === "string") salida.push({ nombre: x.Name, bytes: Number(x.Length) || 0, modificado: x.TimeLastModified });
      }
      if (salida.length > LISTA_MAX_ARCHIVOS) throw new ErrorGraph("graph", "La lista de archivos de la carpeta es demasiado larga.");
      const sig = j && (j["odata.nextLink"] || j["@odata.nextLink"] || j.__next);
      url = sig ? this.paginaSiguiente(sig) : null;
    }
    return salida;
  }
  // La dirección de la página siguiente de una lista; sólo se acepta si es https, del mismo dominio y de la API REST (el token no sale de ahí).
  paginaSiguiente(sig) {
    let u;
    try { u = new URL(String(sig), this.base() + "/"); } catch (_) { u = null; }
    if (!u || u.protocol !== "https:" || u.hostname.toLowerCase() !== String(this.host).toLowerCase() || !u.pathname.includes("/_api/")) throw new ErrorGraph("graph", "La lista de archivos de la carpeta trae una página que no es válida.");
    return u.href;
  }
  // progreso(bytesLeidos, total) se llama mientras baja; espera(segundos) se llama cada segundo hasta que llega la respuesta.
  async leer(rel, progreso, espera) {
    const t0 = Date.now();
    let reloj = null;
    if (espera) { espera(0); reloj = setInterval(() => espera(Math.floor((Date.now() - t0) / 1000)), 1000); }
    let r;
    try { r = await this.pedir(this.archivo(rel) + "/$value"); } finally { clearInterval(reloj); }
    const total = Number(r.headers.get("Content-Length")) || 0;
    if (!progreso || !r.body) return r.arrayBuffer();
    const lector = r.body.getReader(), partes = []; let n = 0;
    for (;;) { const { done, value } = await lector.read(); if (done) break; partes.push(value); n += value.length; progreso(n, total); }
    const salida = new Uint8Array(n); let o = 0;
    for (const p of partes) { salida.set(p, o); o += p.length; }
    return salida.buffer;
  }
  // Como `leer`, pero con un tope de bytes y sin pedir antes los metadatos: no baja más de `max` (ErrorTope si se pasa).
  async leerTope(rel, max) { return leerConTope(await this.pedir(this.archivo(rel) + "/$value"), max); }
  // Lectura condicional (sólo para los renglones con `cache: "revalidar"`): con la copia en memoria de esta pestaña manda If-None-Match y,
  // si el servidor contesta 304, devuelve la copia después de comprobar su sha256 contra `esperado`; ver revalidar.js. Devuelve un ArrayBuffer.
  // Un error de la petición (401, 403, 404…) se lanza y no devuelve la copia. `copias` y `contador` pueden cambiarse para probar.
  async leerRevalidando(rel, { esperado, sha256, copias = COPIAS, contador = CONTADOR } = {}) {
    const url = this.archivo(rel) + "/$value";
    const clave = String(this.host).toLowerCase() + "|" + this.carpeta + "|" + String(rel);
    // con copia en memoria: condicional explícita (sin la caché HTTP, para ver el 304); sin copia: el navegador revalida su copia en disco
    // (cache: "no-cache"), salvo que la última descarga no haya cuadrado con el sello (`directa`: como siempre, sin la caché HTTP)
    const pedirCon = (etag, directa) => this.pedir(url, etag ? { headers: { "If-None-Match": etag } } : directa ? {} : { cache: "no-cache" });
    const { buf } = await leerRevalidando({ pedir: pedirCon, clave, copias, esperado, sha256, contador });
    return buf;
  }
}

export async function abrirCatalogo() {
  const u = leerUbicacion();
  if (!u) throw new ErrorGraph("sin-ubicacion", "No hay un catálogo configurado en este equipo.");
  return new FuenteSP(u.host, u.carpeta);
}

// Una carpeta hermana de la del enlace (dentro de la misma biblioteca y el mismo dominio), o null si el nombre no vale o no hay carpeta padre.
export function fuenteHermana(f, nombre) {
  const r = f && f.tipo === "graph" ? rutaAcceso({ host: f.host, carpeta: f.carpeta }, nombre) : null;
  return r && r.host === f.host ? new FuenteSP(r.host, r.carpeta, nombre) : null;
}

// La carpeta principal de una vista simulada ("Ver como"), dada como ruta `v` desde la carpeta padre de la del enlace (ver `rutaRelativa`).
// null si la ruta no vale o cae en otro dominio.
export function fuenteRelativa(f, v) {
  const r = f && f.tipo === "graph" ? rutaRelativa({ host: f.host, carpeta: f.carpeta }, v) : null;
  return r && r.host === f.host ? new FuenteSP(r.host, r.carpeta, v) : null;
}

// La carpeta `inicio` de una carpeta hermana declarada para "Ver como" (el enlace de sus personas): su catálogo de acceso es la
// carpeta `acceso` que está junto a ella. null si el nombre no vale o no hay carpeta padre. Mismo dominio y biblioteca.
export function fuenteInicioDe(f, carpeta) {
  const h = fuenteHermana(f, carpeta);
  return h ? new FuenteSP(h.host, h.carpeta + "/inicio", carpeta) : null;
}

// Los nombres de las carpetas hermanas de la del enlace (las que hay junto a ella en su carpeta padre). Nunca lanza: [] si no se pudo leer.
export async function listarHermanas(f) {
  const r = f && f.tipo === "graph" ? rutaAcceso({ host: f.host, carpeta: f.carpeta }, "x") : null;
  if (!r || r.host !== f.host) return [];
  return new FuenteSP(r.host, r.carpeta.slice(0, -2)).subcarpetas();
}

// El acceso de la persona, leído en línea con su propia cuenta (nunca de una copia). No lanza error nunca:
//   "entrada" + etiquetas   la persona está en el catálogo de acceso
//   "sin-entrada"           el catálogo es válido y no la trae
//   "sin-catalogo"          no hay catálogo de acceso para esta carpeta (no existe, o la carpeta del enlace no tiene padre)
//   "roto"                  existe pero no se puede leer o no sirve: se trata como la vista general
// La ruta sale de la carpeta del enlace (su carpeta hermana), no de ningún archivo ni del sitio.
export async function leerAcceso(f, llave) {
  const r = f && f.tipo === "graph" ? rutaAcceso({ host: f.host, carpeta: f.carpeta }, CONFIG.carpetaAcceso) : null;
  if (!r || r.host !== f.host) return { estado: "sin-catalogo" };
  const a = new FuenteSP(r.host, r.carpeta);
  try {
    return interpretarAcceso(new TextDecoder("utf-8").decode(await a.leerTope(CONFIG.acceso, MAX_BYTES)), llave);
  } catch (e) {
    return e instanceof ErrorGraph && e.codigo === "no-existe" ? { estado: "sin-catalogo" } : { estado: "roto" };
  }
}

// El texto del catálogo de acceso, para el "Ver como" de Administrador (vercomo.js). Se lee en línea con la cuenta de quien
// administra cada vez que se pide (nunca de una copia) y no se guarda. null si no hay catálogo, es demasiado grande o no se
// pudo leer. No lanza error nunca.
export async function leerTextoAcceso(f) {
  const r = f && f.tipo === "graph" ? rutaAcceso({ host: f.host, carpeta: f.carpeta }, CONFIG.carpetaAcceso) : null;
  if (!r || r.host !== f.host) return null;
  const a = new FuenteSP(r.host, r.carpeta);
  try {
    return new TextDecoder("utf-8").decode(await a.leerTope(CONFIG.acceso, MAX_BYTES));
  } catch (_) {
    return null;
  }
}

// Quién es la persona para decidir qué se le muestra, igual en el menú (index) y en los embebidos (ver): su entrada del catálogo de
// acceso si la tiene; si no, el Departamento de su perfil `p`; si el catálogo existe y no sirve, sólo lo general. Nunca lanza error.
//   { gerencia, etiquetas (null = por Departamento), accesoRoto, entrada (¿hay entrada en el catálogo?), carpetas }
export async function identidad(f, p) {
  const acceso = await leerAcceso(f, p && p.llave);
  if (acceso.estado === "entrada") return { gerencia: gerenciaDeEtiquetas(acceso.etiquetas), etiquetas: acceso.etiquetas, accesoRoto: false, entrada: true, carpetas: acceso.carpetas || [] };
  if (acceso.estado === "roto") return { gerencia: GENERAL, etiquetas: ["General"], accesoRoto: true, entrada: false, carpetas: [] };
  return { gerencia: gerenciaDe(p && p.departamento), etiquetas: null, accesoRoto: false, entrada: false, carpetas: [] };
}

// Los emblemas de la gerencia (positivo y, si existe, negativo), leídos con la cuenta de la persona desde la carpeta hermana `marca`.
// Devuelve { claro, oscuro } con direcciones data: (oscuro puede ser null: se usa el positivo en un recuadro claro) o null si no hay emblema
// o la persona no tiene permiso: nunca lanza error y no guarda nada en el navegador.
// Una lista de los archivos de `marca` y una lectura con tope (MAX_SVG) por cada emblema que está en la lista: ver emblemas_carga.js.
export async function leerEmblemas(f, id) {
  const m = await leerEmblemasDe(f, [id]);
  return Object.prototype.hasOwnProperty.call(m, id) ? m[id] : null;
}

// Los emblemas de varias gerencias a la vez ({ id: {claro, oscuro} | null }), con una sola lista de archivos de `marca` para todas.
// Nunca lanza error: la gerencia cuyo emblema no se pueda leer queda en null.
export async function leerEmblemasDe(f, ids) {
  let a = null;
  try {
    const r = f && f.tipo === "graph" ? rutaAcceso({ host: f.host, carpeta: f.carpeta }, CONFIG.carpetaMarca) : null;
    a = r && r.host === f.host ? new FuenteSP(r.host, r.carpeta) : null;
  } catch (_) { a = null; }
  return leerEmblemasEn({ ids, listaDe: a ? () => a.archivosDeCarpeta() : null, leerArchivo: a ? nombre => a.leerTope(nombre, MAX_SVG) : null, aImagen, nombreEmblema, max: MAX_SVG });
}

// El catálogo ya no está donde se guardó (movido, borrado o sin permiso): se avisa sin detalles y no se busca en otro lugar.
export const AVISO_CATALOGO = "El catálogo no está disponible; pide un enlace nuevo.";
export const catalogoNoDisponible = e => e instanceof ErrorGraph && ["no-existe", "sin-permiso", "enlace"].includes(e.codigo);

// Mensajes para la persona, sin jerga.
export function textoError(e) {
  if (e instanceof ErrorAuth) {
    return ({
      consentimiento: "Tu cuenta todavía no tiene autorizada la lectura de archivos para SIT. Puedes entrar sólo con tu perfil, pero no verás tableros hasta que esté autorizada.",
      cancelado: "No se completó el inicio de sesión.", estado: e.message, red: e.message,
      vencida: "Tu sesión venció. Inicia sesión de nuevo.", "sin-sesion": "Inicia sesión para continuar.",
    })[e.codigo] || "No se pudo iniciar sesión: " + e.message;
  }
  if (e instanceof ErrorGraph) {
    return ({
      red: e.message, "sin-sesion": "Tu sesión venció. Inicia sesión de nuevo.",
      "sin-permiso": "Tu cuenta no tiene permiso para leer este archivo o SIT no tiene autorizada la lectura de archivos.",
      "no-existe": "El archivo no existe o fue movido.", enlace: e.message,
      "sin-ubicacion": "Este equipo todavía no tiene un catálogo. Abre SIT con el enlace que te dieron.",
    })[e.codigo] || e.message;
  }
  return e && e.message ? e.message : String(e);
}
