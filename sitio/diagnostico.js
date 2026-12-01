// Diagnóstico del navegador para abrir SIT: comprueba, sin datos y sin iniciar sesión, lo que el sitio necesita del navegador
// (descompresión, SHA-256, almacenamiento, lectura de un archivo del propio sitio y los estilos que usa). Módulo sin DOM, para
// poder probarlo aparte: `medir` recibe el entorno (por omisión, el del navegador) y devuelve una lista de resultados;
// `veredicto` los resume en un sí o un no. Nada sale del navegador: la única petición es un archivo de este mismo sitio.

// "SIT-OK" comprimido con gzip: se descomprime con la API real del navegador y se compara el texto.
const MUESTRA_GZIP = "H4sIAAAAAAAACgv2DNH19wYAVmcujAYAAAA=";
const TEXTO_MUESTRA = "SIT-OK";
// SHA-256 de "abc"
const HASH_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

// Estilos que usa el sitio y desde qué versión de Safari: altura dinámica (15.4), :has (15.4), :focus-visible (15.4), accent-color (15.4) y color-mix (16.2).
export const ESTILOS = [
  ["altura dinámica de pantalla", ["height", "100dvh"]],
  ["selector :has", "selector(:has(a))"],
  ["selector :focus-visible", "selector(:focus-visible)"],
  ["accent-color", ["accent-color", "red"]],
  ["color-mix", ["color", "color-mix(in srgb, red, blue)"]],
];

const bytesDeBase64 = (g, b64) => Uint8Array.from(g.atob(b64), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");

async function descompresion(g) {
  if (typeof g.DecompressionStream !== "function") return { ok: false, detalle: "El navegador no sabe descomprimir archivos (hace falta Safari 16.4 o más reciente)." };
  const flujo = new g.Blob([bytesDeBase64(g, MUESTRA_GZIP)]).stream().pipeThrough(new g.DecompressionStream("gzip"));
  const texto = new g.TextDecoder().decode(await new g.Response(flujo).arrayBuffer());
  return texto === TEXTO_MUESTRA ? { ok: true } : { ok: false, detalle: "La descompresión dio un resultado distinto del esperado." };
}

async function sha256(g) {
  if (!g.crypto || !g.crypto.subtle || typeof g.crypto.subtle.digest !== "function") return { ok: false, detalle: "El navegador no ofrece la función de huella (SHA-256), o la página no se abrió de forma segura." };
  const h = hex(await g.crypto.subtle.digest("SHA-256", new g.TextEncoder().encode("abc")));
  return h === HASH_ABC ? { ok: true } : { ok: false, detalle: "La huella dio un resultado distinto del esperado." };
}

function almacenamiento(g) {
  const clave = "sit.diagnostico";
  try {
    for (const nombre of ["localStorage", "sessionStorage"]) {
      const a = g[nombre];
      if (!a) return { ok: false, detalle: "El navegador no tiene almacenamiento (¿navegación privada o bloqueo de datos del sitio?)." };
      a.setItem(clave, "1");
      const leido = a.getItem(clave);
      a.removeItem(clave);
      if (leido !== "1") return { ok: false, detalle: "El almacenamiento del navegador no guarda datos (¿navegación privada o bloqueo de datos del sitio?)." };
    }
    return { ok: true };
  } catch (_) {
    return { ok: false, detalle: "El navegador no deja guardar datos del sitio (¿navegación privada o bloqueo de datos del sitio?)." };
  }
}

async function lectura(g, url) {
  if (typeof g.fetch !== "function") return { ok: false, detalle: "El navegador no puede pedir archivos al sitio." };
  const r = await g.fetch(url, { cache: "no-store" });
  return r && r.ok ? { ok: true } : { ok: false, detalle: "No se pudo leer un archivo de este mismo sitio (¿sin conexión?)." };
}

function estilos(g) {
  const css = g.CSS;
  if (!css || typeof css.supports !== "function") return { ok: false, detalle: "El navegador es demasiado antiguo para los estilos del sitio." };
  const faltan = ESTILOS.filter(([, prueba]) => !(Array.isArray(prueba) ? css.supports(prueba[0], prueba[1]) : css.supports(prueba))).map(([n]) => n);
  return faltan.length ? { ok: false, detalle: "Faltan estilos que usa el sitio: " + faltan.join(", ") + "." } : { ok: true };
}

// La versión de Safari y del sistema, sólo para mostrarla en pantalla: "Safari 17.4 · iPadOS 17.4". null si no se puede leer.
export function versionDe(ua) {
  const t = typeof ua === "string" ? ua : "";
  const s = /Version\/(\d+(?:\.\d+)?)/.exec(t), o = /(?:CPU (?:iPhone )?OS|iPadOS) (\d+)[_.](\d+)/.exec(t);
  if (!s && !o) return null;
  return [s ? "Safari " + s[1] : null, o ? "iPadOS " + o[1] + "." + o[2] : null].filter(Boolean).join(" · ");
}

const PRUEBAS = [
  ["descompresion", "Descomprimir archivos", descompresion],
  ["sha256", "Huella de seguridad (SHA-256)", sha256],
  ["almacenamiento", "Guardar datos del sitio", almacenamiento],
  ["lectura", "Leer un archivo del sitio", lectura],
  ["estilos", "Estilos de la página", estilos],
];

// Corre todas las comprobaciones. Nunca lanza: una que falla por excepción queda como "no".
// `url` es el archivo propio que se lee para probar la red (por omisión, esta misma página).
export async function medir(g = globalThis, url = "diagnostico.html") {
  const salida = [];
  for (const [id, titulo, f] of PRUEBAS) {
    let r;
    try { r = await f(g, url); } catch (_) { r = { ok: false, detalle: "La comprobación no pudo completarse." }; }
    salida.push({ id, titulo, ok: r.ok === true, detalle: r.ok ? "Funciona." : (r.detalle || "No funciona.") });
  }
  return salida;
}

export const MENSAJE_SI = "SÍ. Este navegador puede abrir el SIT.";
export const MENSAJE_NO = "NO. Este navegador todavía no puede abrir el SIT.";
export const AYUDA_NO = "Actualiza el sistema del iPad (Ajustes › General › Actualización de software), abre esta página en Safari y vuelve a probar. Si sigue igual, avisa a quien te mandó el enlace.";

export function veredicto(resultados) {
  const lista = Array.isArray(resultados) ? resultados : [];
  const ok = lista.length === PRUEBAS.length && lista.every(r => r && r.ok === true);
  return { ok, titulo: ok ? MENSAJE_SI : MENSAJE_NO, fallan: lista.filter(r => !r || r.ok !== true).map(r => (r && r.titulo) || "Comprobación") };
}
