// Juntar los catálogos de varias carpetas: el de la carpeta del enlace y los de sus carpetas hermanas que le tocan a la persona.
// Módulo sin DOM ni red, para poder probarlo aparte. Sólo decide qué tableros se ofrecen: el acceso real a cada archivo lo decide
// SharePoint con los permisos de la cuenta.

export const MAX_TABLEROS = 300;
const NOMBRE_CARPETA = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVADAS = ["acceso", "marca"]; // carpetas del propio sitio: no son de tableros

// El último tramo de la ruta de una carpeta (su nombre).
export const nombreDeCarpeta = ruta => String(ruta || "").split("/").filter(Boolean).pop() || "";

// Qué carpetas hermanas leer.
//   administrador: todas las que existen (`existentes`, enumeradas por la API de SharePoint);
//   si no: sólo las que la lista de su etiqueta nombra (`configuradas`).
// Se descartan los nombres no válidos, las reservadas, la propia carpeta del enlace y las repetidas.
export function carpetasALeer({ administrador, existentes = [], configuradas = [], propia = "" }) {
  const fuente = administrador ? existentes : configuradas;
  const salida = [];
  for (const n of Array.isArray(fuente) ? fuente : []) {
    if (typeof n !== "string" || !NOMBRE_CARPETA.test(n)) continue;
    const k = n.toLowerCase();
    if (RESERVADAS.includes(k) || k === String(propia).toLowerCase() || salida.some(x => x.toLowerCase() === k)) continue;
    salida.push(n);
  }
  return salida;
}

// La carpeta hermana de la que se abre un tablero embebido (el parámetro `o` de ver.html), o null si la persona no puede leerla.
// Mismas reglas que `carpetasALeer`: nombre válido, no reservada, no la propia; Administrador cualquier hermana, las demás etiquetas
// sólo las que su lista nombra. Devuelve el nombre ya validado (el de la lista, si no es administrador).
export function carpetaDeEmbebido({ origen, administrador = false, configuradas = [], propia = "" } = {}) {
  if (typeof origen !== "string") return null;
  const k = origen.toLowerCase();
  const permitidas = carpetasALeer({ administrador, existentes: administrador ? [origen] : [], configuradas, propia });
  return permitidas.find(n => n.toLowerCase() === k) || null;
}

const valido = t => t !== null && typeof t === "object" && typeof t.id === "string" && typeof t.archivo === "string" && typeof t.titulo === "string";

// Une los tableros de la carpeta del enlace (`principal`) con los de las hermanas (`hermanos`: [{ carpeta, tableros }]).
// Cada tablero de una hermana trae `origen` = el nombre de su carpeta, para leerlo de ahí (también los embebidos: ver.html los abre con `o`). Se descartan:
//   - los tableros mal formados,
//   - los ids repetidos (gana la carpeta del enlace y, después, la primera hermana),
//   - lo que pase de MAX_TABLEROS.
// Devuelve { tableros, descartados }: `descartados` cuenta los tableros válidos y no repetidos que se quedaron fuera por el tope
// (los mal formados y los ids repetidos no cuentan).
export function unirCatalogosConConteo(principal, hermanos) {
  const salida = [], ids = new Set();
  for (const t of Array.isArray(principal) ? principal : []) {
    if (!valido(t) || ids.has(t.id)) continue;
    // el origen sólo lo pone este módulo: un catálogo no puede mandar a leer sus archivos de otra carpeta
    const { origen: _ajeno, ...propio } = t;
    ids.add(t.id); salida.push(propio);
  }
  for (const h of Array.isArray(hermanos) ? hermanos : []) {
    if (!h || typeof h.carpeta !== "string" || !NOMBRE_CARPETA.test(h.carpeta) || !Array.isArray(h.tableros)) continue;
    for (const t of h.tableros) {
      if (!valido(t) || ids.has(t.id)) continue;
      ids.add(t.id); salida.push({ ...t, origen: h.carpeta });
    }
  }
  const tableros = salida.slice(0, MAX_TABLEROS);
  return { tableros, descartados: salida.length - tableros.length };
}

export const unirCatalogos = (principal, hermanos) => unirCatalogosConConteo(principal, hermanos).tableros;

// El texto del aviso del menú cuando hubo recorte; "" si no hay nada que avisar. Texto plano: quien lo pinta lo entrega como texto.
export function textoAvisoTope(mostrados, descartados) {
  const m = Number.isSafeInteger(mostrados) && mostrados >= 0 ? mostrados : 0;
  const d = Number.isSafeInteger(descartados) && descartados > 0 ? descartados : 0;
  return d ? "Se muestran " + m + " de " + (m + d) + " tableros; los demás no caben en el menú." : "";
}
