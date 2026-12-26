// Bajada del Parquet de un tablero de tipo 'consulta' con la cuenta de la persona. Sin DOM, red ni almacenamiento propios:
// todo llega por parámetros (la fuente con leerTope, el renglón del catálogo, la función de sello y el tope de bytes).
// Los errores que salen de aquí traen texto de la página (nunca el mensaje crudo de SharePoint ni de la sesión) y un código
// estable; consulta_flujo.js decide con ese código qué aviso se muestra y si ofrece reintentar.
import { DEMASIADO_GRANDE } from "./lecturatope.js";

// Tope de bytes del archivo: el mismo que el motor de consulta usa por omisión.
export const TOPE_BYTES = 64 * 1024 * 1024;

export const AVISOS = Object.freeze({
  "sin-sesion": "Tu sesión venció. Inicia sesión de nuevo.",
  "sin-permiso": "No tienes permiso para consultar este archivo.",
  "no-existe": "El archivo no existe o fue movido.",
  "demasiado-grande": "El archivo es demasiado grande para consultarlo en el navegador.",
  "sello": "El archivo no cuadra con su sello. Puede estar a medio sincronizar: vuelve a intentarlo en unos minutos.",
  "red": "No hay conexión con el servicio de archivos.",
  "ruta": "La ruta del archivo no es válida.",
  "sin-ubicacion": "Este equipo todavía no tiene un catálogo. Abre SIT con el enlace que te dieron.",
  "consentimiento": "Tu cuenta todavía no tiene autorizada la lectura de archivos para SIT, así que no se puede abrir este tablero.",
  "otro": "No se pudo leer el archivo.",
});

// Con estos códigos tiene sentido ofrecer 'Reintentar': el problema puede pasar solo.
export const REINTENTABLES = Object.freeze(["red", "sello", "otro"]);

export class ErrorBajada extends Error {
  constructor(codigo) {
    const c = Object.prototype.hasOwnProperty.call(AVISOS, codigo) ? codigo : "otro";
    super(AVISOS[c]);
    this.codigo = c;
    this.propio = true;
  }
}

// El código de página de cualquier error de lectura: de la bajada, del tope, de SharePoint (codigo o estado HTTP) o de la sesión.
export function codigoDe(e) {
  if (e instanceof ErrorBajada) return e.codigo;
  if (!e || typeof e !== "object") return "otro";
  if (e.codigo === DEMASIADO_GRANDE) return "demasiado-grande";
  if (e.codigo === "sin-permiso" || e.estado === 403) return "sin-permiso";
  if (e.codigo === "no-existe" || e.estado === 404) return "no-existe";
  if (e.codigo === "sin-sesion" || e.codigo === "vencida" || e.estado === 401) return "sin-sesion";
  if (e.codigo === "red") return "red";
  if (e.codigo === "ruta") return "ruta";
  if (e.codigo === "sin-ubicacion") return "sin-ubicacion";
  if (e.codigo === "consentimiento") return "consentimiento";
  return "otro";
}

const minusculas = s => String(s).toLowerCase();

// origen: la fuente (con leerTope(ruta, max)); t: el renglón de consulta del catálogo; sha256(buf): función de sello;
// tope: bytes máximos. Devuelve async ruta => ArrayBuffer; nunca devuelve un archivo parcial ni uno que no cuadra con su sello.
export function crearBajar({ origen, t, sha256, tope } = {}) {
  if (!origen || typeof origen.leerTope !== "function") throw new ErrorBajada("otro");
  if (!t || typeof t.archivo !== "string" || !t.archivo) throw new ErrorBajada("ruta");
  if (typeof sha256 !== "function") throw new ErrorBajada("otro");
  if (!Number.isInteger(tope) || tope < 1) throw new ErrorBajada("otro");
  return async ruta => {
    if (ruta !== t.archivo) throw new ErrorBajada("ruta");
    // el tamaño que declara el renglón se mira antes de pedir nada
    if (typeof t.bytes === "number" && Number.isFinite(t.bytes) && t.bytes > tope) throw new ErrorBajada("demasiado-grande");
    let buf;
    try { buf = await origen.leerTope(ruta, tope); } catch (e) { throw new ErrorBajada(codigoDe(e)); }
    if (!buf || typeof buf.byteLength !== "number" || buf.byteLength > tope) throw new ErrorBajada("demasiado-grande");
    if (t.sha256) {
      let sello;
      try { sello = await sha256(buf); } catch (e) { throw new ErrorBajada("otro"); }
      if (minusculas(sello) !== minusculas(t.sha256)) throw new ErrorBajada("sello");
    }
    return buf;
  };
}
