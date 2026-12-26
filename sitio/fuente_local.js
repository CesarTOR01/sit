// Fuente de lectura del modo local: el catálogo y los tableros se piden al mismo servidor que sirve la página (localhost,
// 127.0.0.1 o [::1]), bajo la carpeta `datos/`. No usa token, cuenta, red de terceros ni almacenamiento del navegador.
// Sin DOM: la página y las pruebas le pasan `fetch`, el nombre de host y la dirección base.
//
// Lecturas con las mismas reglas que el modo normal:
//   - rutas relativas a la carpeta, sin `..`, `.`, contrabarras, esquemas ni caracteres de control;
//   - tope de bytes por lectura (lecturatope.js) y `cache: "no-store"`;
//   - sello sha256 del renglón del catálogo, si lo trae, y contrato visor/1.
import { leerConTope, ErrorTope } from "./lecturatope.js";
import { sha256 as sha256Hex, aTexto } from "./fuente.js";
import { validarCatalogo } from "./menu_carga.js";
import { cargarTablero } from "./carga_tablero.js";

export const CARPETA = "datos/";
export const CATALOGO = "sit-catalogo.json";
export const MAX_CATALOGO = 1048576;   // 1 MiB
export const MAX_TABLERO = 16777216;   // 16 MiB: tablero de datos
export const MAX_ARCHIVO = 67108864;   // 64 MiB: tope general de una lectura (embebidos)

export class ErrorLocal extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
}

const HOSTS_LOCALES = ["localhost", "127.0.0.1", "[::1]", "::1"];
// Sólo la propia laptop: el nombre de host exacto, sin subdominios.
export const esHostLocal = host => typeof host === "string" && HOSTS_LOCALES.includes(host.toLowerCase());

// Las partes de una ruta relativa de archivo, o ErrorLocal("ruta") si no vale.
// No vale: vacía, absoluta, con esquema o dos puntos, con contrabarra, porcentaje, consulta o fragmento, con caracteres de control,
// con un tramo vacío, `.`, `..` o hecho sólo de puntos y espacios, o con un tramo que termina en punto o en espacio.
export function partesSeguras(ruta) {
  const malo = () => new ErrorLocal("ruta", "La ruta de archivo no es válida.");
  if (typeof ruta !== "string" || !ruta || ruta.length > 256) throw malo();
  if (/[\\:%?#\u0000-\u001f\u007f]/.test(ruta) || ruta.startsWith("/")) throw malo();
  const partes = ruta.split("/");
  if (partes.some(p => !p || /^[. ]+$/.test(p) || /[. ]$/.test(p))) throw malo();
  return partes;
}

const TEXTOS = {
  "no-local": "Este modo sólo funciona en la laptop.",
  ruta: "La ruta de archivo no es válida.",
  "no-existe": "El archivo no está en la carpeta local.",
  red: "No se pudo leer la carpeta local. Revisa que el servidor local siga encendido.",
  http: "El servidor local no pudo entregar el archivo.",
  tope: "El archivo pasa del tamaño máximo permitido.",
  formato: "El archivo no tiene el formato esperado.",
  sello: "El archivo no cuadra con su sello (sha256).",
};
export const textoErrorLocal = e => e instanceof ErrorLocal ? (e.message || TEXTOS[e.codigo] || TEXTOS.http) : e && e.message ? e.message : String(e);

// `base`: dirección absoluta de la carpeta de datos (por ejemplo http://localhost:8000/datos/); `host`: location.hostname de la página.
// Si el host de la página o el de la base no son locales, no se crea la fuente y no se lee nada.
export class FuenteLocal {
  constructor({ base, host, fetch: pedir, max = MAX_ARCHIVO } = {}) {
    if (!esHostLocal(host)) throw new ErrorLocal("no-local", TEXTOS["no-local"]);
    let b;
    try { b = new URL(String(base)); } catch (_) { throw new ErrorLocal("no-local", TEXTOS["no-local"]); }
    if (b.protocol !== "http:" || !esHostLocal(b.hostname)) throw new ErrorLocal("no-local", TEXTOS["no-local"]);
    if (!b.pathname.endsWith("/")) b.pathname += "/";
    b.search = ""; b.hash = "";
    this.base = b; this.tipo = "local"; this.nombre = "Carpeta local"; this.max = max;
    this.pedir = typeof pedir === "function" ? pedir : (...a) => globalThis.fetch(...a);
  }
  // La dirección completa de un archivo de la carpeta; sale de ErrorLocal("ruta") si la ruta no vale o si cae fuera de la base.
  url(ruta) {
    const u = new URL(partesSeguras(ruta).map(encodeURIComponent).join("/"), this.base);
    if (u.origin !== this.base.origin || !u.pathname.startsWith(this.base.pathname)) throw new ErrorLocal("ruta", TEXTOS.ruta);
    return u;
  }
  // Baja el archivo con un tope de bytes (ErrorLocal "tope" si se pasa).
  async leerTope(ruta, max = this.max) {
    const u = this.url(ruta);
    let r;
    try { r = await this.pedir(u.href, { cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" }); }
    catch (_) { throw new ErrorLocal("red", TEXTOS.red); }
    if (r.status === 404) throw new ErrorLocal("no-existe", TEXTOS["no-existe"]);
    if (!r.ok) throw new ErrorLocal("http", TEXTOS.http);
    if (r.url) { let v = null; try { v = new URL(r.url); } catch (_) { /* sin dirección */ } if (!v || v.origin !== this.base.origin) throw new ErrorLocal("http", TEXTOS.http); }
    try { return await leerConTope(r, max); }
    catch (e) { throw e instanceof ErrorTope ? new ErrorLocal("tope", TEXTOS.tope) : e; }
  }
  // Misma forma que FuenteSP.leer(ruta, progreso, espera): el avance y la espera no se usan, la lectura es local.
  leer(ruta) { return this.leerTope(ruta); }
}

// Un JSON visor/1 de la carpeta, con su sello si se conoce: { datos, sello: "ok" | "sin" }.
export async function leerJSONLocal(fuente, ruta, { esperado, max = MAX_TABLERO, sha256 = sha256Hex } = {}) {
  const buf = await fuente.leerTope(ruta, max);
  let sello = "sin";
  if (esperado) {
    if (await sha256(buf) !== String(esperado).toLowerCase()) throw new ErrorLocal("sello", "El archivo " + ruta + " no cuadra con su sello (sha256).");
    sello = "ok";
  }
  let datos;
  try { datos = JSON.parse(aTexto(buf)); } catch (_) { throw new ErrorLocal("formato", ruta + " no es un JSON válido."); }
  if (!datos || datos.contrato !== "visor/1") throw new ErrorLocal("formato", ruta + ": contrato no soportado (el visor lee visor/1).");
  return { datos, sello };
}

// El catálogo local, validado. Los renglones con ruta de archivo no válida se omiten, y ninguno puede traer `origen`
// (en el modo local no hay carpetas hermanas). Catálogo ausente: ErrorLocal "no-existe"; dañado: "formato".
export async function leerCatalogoLocal(fuente, { sha256 = sha256Hex } = {}) {
  const { datos } = await leerJSONLocal(fuente, CATALOGO, { max: MAX_CATALOGO, sha256 });
  try { validarCatalogo(datos); } catch (e) { throw new ErrorLocal("formato", e.message); }
  const tableros = [];
  for (const t of datos.tableros) {
    try { partesSeguras(t.archivo); } catch (_) { continue; }
    const { origen: _ajeno, ...propio } = t;
    tableros.push(propio);
  }
  return { ...datos, tableros };
}

// Un tablero de datos del catálogo: { datos, sello }. El sello del renglón, si lo trae, tiene que cuadrar.
export const leerTableroLocal = (fuente, t, { sha256 = sha256Hex } = {}) => leerJSONLocal(fuente, t.archivo, { esperado: t.sha256, sha256 });

// La fecha (AAAA-MM-DD) del campo `generado` del catálogo, o null si no trae una fecha válida.
export function fechaDelCatalogo(catalogo) {
  const m = catalogo && typeof catalogo.generado === "string" ? /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(catalogo.generado) : null;
  return m ? m[1] + "-" + m[2] + "-" + m[3] : null;
}

// Un tablero embebido (HTML) con el mismo flujo del modo normal (carga_tablero.js): sello, compresión y relectura del catálogo.
// Aquí un sello que no cuadra no se reintenta: se avisa de inmediato. Resultado de cargarTablero ({ estado, ... }).
export function cargarEmbebidoLocal(fuente, id, { sha256 = sha256Hex } = {}) {
  return cargarTablero({
    id, o: null, base: null, fuente, rutaCatalogo: CATALOGO,
    perfil: async () => ({}),
    identidad: async () => ({ gerencia: null, etiquetas: null, accesoRoto: false, entrada: false, carpetas: [] }),
    fuenteHermana: () => null,
    visiblesParaGerencia: tableros => tableros,
    esAdministrador: () => false,
    catalogoNoDisponible: e => e instanceof ErrorLocal && e.codigo === "no-existe",
    sha256,
    esperar: async () => { throw new ErrorLocal("sello", TEXTOS.sello); },
  });
}
