// Pruebas de la lista única de "Ver como" (varias carpetas hermanas), sin navegador ni red: node pruebas/r47c.prueba.js
// Usa llaves inventadas y un servidor simulado de SharePoint en un dominio reservado.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { carpetasVerComo, interpretarAcceso, MAX_BYTES, MAX_VERCOMO } from "../sitio/acceso.js";
import { opcionesVerComo, identidadPorLlave, avisoCarpetaIlegible, MAX_ORIGENES } from "../sitio/vercomo.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const llave = s => createHash("sha256").update("persona-" + s).digest("hex");
const acceso = (campos) => JSON.stringify({ contrato: "acceso/1", personas: {}, ...campos });

/* ---- el campo `vercomo_en` ---- */
igual(MAX_VERCOMO, 5, "tope del campo: 5 carpetas");
igual(carpetasVerComo(acceso({})), [], "sin el campo: lista vacía");
igual(carpetasVerComo(acceso({ vercomo_en: ["ventas_fv"] })), ["ventas_fv"], "una carpeta declarada");
igual(carpetasVerComo(acceso({ vercomo_en: ["ventas_fv", "otra-carpeta", "Carpeta3"] })), ["ventas_fv", "otra-carpeta", "Carpeta3"], "tres carpetas, en el orden del archivo");
igual(carpetasVerComo(acceso({ vercomo_en: ["a b", "x/y", "..", ".", "", "a\\b", "á", "x".repeat(65)] })), [], "nombres no válidos se ignoran");
igual(carpetasVerComo(acceso({ vercomo_en: ["acceso", "marca", "ACCESO", "Marca", "buena"] })), ["buena"], "las carpetas reservadas se ignoran, sin distinguir mayúsculas");
igual(carpetasVerComo(acceso({ vercomo_en: ["a", "a", "A", "b"] })), ["a", "b"], "sin repetidos (tampoco por mayúsculas)");
igual(carpetasVerComo(acceso({ vercomo_en: ["a", "b", "c", "d", "e", "f", "g"] })), ["a", "b", "c", "d", "e"], "más de 5: sólo las 5 primeras");
igual(carpetasVerComo(acceso({ vercomo_en: [1, null, {}, [], true, "ok"] })), ["ok"], "elementos que no son texto se ignoran");
igual(carpetasVerComo(acceso({ vercomo_en: "ventas_fv" })), [], "un texto en lugar de una lista: se ignora");
igual(carpetasVerComo(acceso({ vercomo_en: { a: 1 } })), [], "un objeto en lugar de una lista: se ignora");
igual(carpetasVerComo(JSON.stringify({ contrato: "acceso/2", personas: {}, vercomo_en: ["a"] })), [], "contrato distinto: lista vacía");
igual(carpetasVerComo("{no es json"), [], "archivo ilegible: lista vacía");
igual(carpetasVerComo(null), [], "sin texto: lista vacía");
igual(carpetasVerComo(" ".repeat(MAX_BYTES + 1)), [], "archivo mayor que el tope: lista vacía");
igual(carpetasVerComo(JSON.stringify([1, 2])), [], "el archivo es una lista: lista vacía");

// el campo no cambia el acceso de nadie
{
  const L = llave("x");
  const base = { contrato: "acceso/1", personas: { [L]: ["Comercial"] }, carpetas: { Comercial: ["facturacion"] }, inicio: { [L]: "facturacion" } };
  igual(interpretarAcceso(JSON.stringify({ ...base, vercomo_en: ["ventas_fv", "otra"] }), L), interpretarAcceso(JSON.stringify(base), L), "`vercomo_en` no cambia la entrada de nadie (etiquetas, carpetas, inicio)");
  igual(interpretarAcceso(JSON.stringify({ ...base, vercomo_en: "mal" }), L), interpretarAcceso(JSON.stringify(base), L), "un `vercomo_en` mal formado tampoco la cambia");
}

/* ---- la lista combinada ---- */
const personas = (n, etiqueta, prefijo, rot) => Object.fromEntries(Array.from({ length: n }, (_, i) => [llave(prefijo + i), [etiqueta]]));
const rotulos = (n, prefijo, nombre) => Object.fromEntries(Array.from({ length: n }, (_, i) => [llave(prefijo + i), nombre + " " + (i + 1)]));
const propio = JSON.stringify({ contrato: "acceso/1", personas: { [llave("adm")]: ["Administrador", "Dirección"], [llave("dir")]: ["Dirección"], [llave("fin")]: ["Finanzas"] }, rotulos: { [llave("dir")]: "Director", [llave("fin")]: "Contadora" } });
const fv = JSON.stringify({ contrato: "acceso/1", personas: personas(27, "Fuerza de ventas", "fv"), rotulos: rotulos(27, "fv", "Rama") });

igual(opcionesVerComo(propio), [
  { llave: llave("fin"), texto: "Contadora (Finanzas)" }, { llave: llave("dir"), texto: "Director (Dirección)" },
], "sin adicionales: la lista de siempre, sin campo `origen`");
igual(opcionesVerComo(propio, []), opcionesVerComo(propio), "adicionales vacío: igual que sin ellos");
igual(opcionesVerComo(propio, undefined), opcionesVerComo(propio), "adicionales indefinido: igual que sin ellos");
igual(opcionesVerComo(propio, "no es lista"), opcionesVerComo(propio), "adicionales que no es lista: se ignora");
{
  const l = opcionesVerComo(propio, [{ carpeta: "ventas_fv", texto: fv }]);
  igual(l.length, 29, "una carpeta con 27 personas: 2 propias + 27");
  igual(l.slice(0, 2).map(o => o.origen), [undefined, undefined], "las propias van primero y sin origen");
  igual(l.slice(2).every(o => o.origen === "ventas_fv" && /\[ventas_fv\]$/.test(o.texto)), true, "cada persona de la otra carpeta lleva su origen, en el campo y entre corchetes");
  igual(l[2].texto, "Rama 1 (Fuerza de ventas) [ventas_fv]", "el rótulo de una persona de la otra carpeta");
  igual(new Set(l.map(o => o.llave)).size, 29, "sin llaves repetidas");
}
{
  const dos = opcionesVerComo(propio, [{ carpeta: "uno", texto: fv }, { carpeta: "dos", texto: JSON.stringify({ contrato: "acceso/1", personas: { [llave("z")]: ["Calidad"] } }) }]);
  igual([dos.length, dos[29].origen, dos[29].texto], [30, "dos", "Sin rótulo (Calidad) [dos]"], "dos carpetas: la segunda va después de la primera; sin rótulo se lee 'Sin rótulo'");
}
igual(opcionesVerComo(propio, [{ carpeta: "x", texto: JSON.stringify({ contrato: "acceso/1", personas: { [llave("dir")]: ["Comercial"] } }) }]).length, 2, "una persona que ya está en la lista propia no se repite");
igual(opcionesVerComo(propio, [{ carpeta: "x", texto: JSON.stringify({ contrato: "acceso/1", personas: { [llave("otro-adm")]: ["Administrador"], [llave("ok")]: ["Calidad"] } }) }]).map(o => o.llave), [llave("fin"), llave("dir"), llave("ok")], "un Administrador de otro catálogo se omite");
igual(opcionesVerComo(propio, [{ carpeta: "x", texto: "{roto" }]).length, 2, "un catálogo ilegible aporta 0 personas y no rompe la lista");
igual(opcionesVerComo(propio, [{ carpeta: "x", texto: " ".repeat(MAX_BYTES + 1) }]).length, 2, "un catálogo mayor que el tope aporta 0 personas");
igual(opcionesVerComo(propio, [null, {}, { carpeta: 1, texto: fv }, { carpeta: "x" }, { texto: fv }, 5]).length, 2, "entradas mal formadas de `adicionales` se saltan");
igual(opcionesVerComo(propio, Array.from({ length: 9 }, (_, i) => ({ carpeta: "c" + i, texto: JSON.stringify({ contrato: "acceso/1", personas: { [llave("c" + i)]: ["Calidad"] } }) }))).length, 2 + MAX_ORIGENES, "tope de carpetas adicionales");
igual(opcionesVerComo("{roto", [{ carpeta: "x", texto: fv }]).length, 27, "sin catálogo propio legible, las adicionales siguen sumando");
igual(avisoCarpetaIlegible("ventas_fv"), "No se pudo leer el catálogo de acceso de ventas_fv.", "texto del aviso de una carpeta ilegible");

/* ---- una persona de la otra carpeta abre su vista, no la de quien administra ---- */
const memoria = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, volcado: () => JSON.stringify([...m]) }; };
globalThis.sessionStorage = memoria();
globalThis.localStorage = memoria();
globalThis.location = { hostname: "pruebas.invalid", href: "https://pruebas.invalid/", origin: "https://pruebas.invalid", pathname: "/", search: "", hash: "" };
sessionStorage.setItem("sit.sesion", JSON.stringify({ refresh_token: "r", sp: true, host: "h.invalid", tokens: { graph: { t: "tg", vence: Date.now() + 3.6e6 }, sp: { t: "ts", vence: Date.now() + 3.6e6 } } }));
const antes = sessionStorage.volcado() + localStorage.volcado();
const { leerTextoAcceso, FuenteSP, fuenteHermana, fuenteInicioDe } = await import("../sitio/graph.js");
let peticiones = [], servidor = () => ({ estado: 404 });
globalThis.fetch = async (url, init) => {
  peticiones.push(String(url));
  const r = servidor(String(url), init);
  return { ok: r.estado >= 200 && r.estado < 300, status: r.estado, headers: { get: n => (r.cabeceras && r.cabeceras[n]) ?? null }, json: async () => r.json, arrayBuffer: async () => new TextEncoder().encode(r.texto ?? "").buffer };
};
const RAIZ = "/personal/u/Documents/Raiz";
const enlace = new FuenteSP("h.invalid", RAIZ + "/facturacion");
const propioV = JSON.stringify({ contrato: "acceso/1", vercomo_en: ["ventas_fv", "otra_fv", "ausente_fv"], personas: { [llave("adm")]: ["Administrador"], [llave("dir")]: ["Dirección"] }, rotulos: { [llave("dir")]: "Director" } });
const fvRamas = JSON.stringify({ contrato: "acceso/1", personas: { [llave("r1")]: ["Fuerza de ventas"], [llave("r2")]: ["Fuerza de ventas"] }, rotulos: { [llave("r1")]: "Rama r01", [llave("r2")]: "Rama r02" }, inicio: { [llave("r1")]: "r01", [llave("r2")]: "r02" }, carpetas: { "Fuerza de ventas": ["r01", "r02"] } });
const otraFv = JSON.stringify({ contrato: "acceso/1", personas: { [llave("o1")]: ["Calidad"] } });
const catalogo = u => u.includes(RAIZ + "/acceso/sit-acceso.json") ? propioV : u.includes(RAIZ + "/ventas_fv/acceso/sit-acceso.json") ? fvRamas : u.includes(RAIZ + "/otra_fv/acceso/sit-acceso.json") ? otraFv : null;
servidor = u => { const t = catalogo(decodeURIComponent(u)); return t === null ? { estado: 404 } : { estado: 200, texto: t }; };

// el mismo recorrido de controlVerComo en app.js
async function armarLista(f) {
  const texto = await leerTextoAcceso(f), adicionales = [], fallidas = [];
  for (const c of texto === null ? [] : carpetasVerComo(texto)) {
    const fi = fuenteInicioDe(f, c), t = fi ? await leerTextoAcceso(fi) : null;
    if (t === null) fallidas.push(c); else adicionales.push({ carpeta: c, texto: t, fuente: fi });
  }
  return { lista: opcionesVerComo(texto, adicionales).map(o => o.origen ? { ...o, fuente: adicionales.find(a => a.carpeta === o.origen).fuente } : o), fallidas };
}
peticiones = [];
const { lista, fallidas } = await armarLista(enlace);
igual(lista.map(o => o.texto), ["Director (Dirección)", "Rama r01 (Fuerza de ventas) [ventas_fv]", "Rama r02 (Fuerza de ventas) [ventas_fv]", "Sin rótulo (Calidad) [otra_fv]"], "la lista junta la carpeta propia y las declaradas, cada una con su origen");
igual(fallidas, ["ausente_fv"], "una carpeta declarada sin catálogo se avisa y no rompe las demás");
igual(peticiones.length, 4, "una lectura por carpeta (la propia y tres declaradas), sin pedir metadatos");
igual(peticiones.every(u => u.startsWith("https://h.invalid/personal/u/_api/")), true, "todas las lecturas van al mismo dominio y sitio");
igual(peticiones.filter(u => /ventas_fv%2Facceso|ventas_fv\/acceso/.test(decodeURIComponent(u))).length, 1, "el acceso de una carpeta declarada es la carpeta `acceso` junto a su `inicio`");
{
  const elegida = lista.find(o => o.texto.startsWith("Rama r02"));
  const origen = elegida.origen && elegida.fuente ? elegida.fuente : null;
  const texto = await leerTextoAcceso(origen || enlace);
  const idn = identidadPorLlave(texto, elegida.llave);
  const principal = idn.inicio ? fuenteHermana(origen || enlace, idn.inicio) : origen;
  igual([idn.etiquetas, idn.carpetas, idn.inicio], [["Fuerza de ventas"], ["r01", "r02"], "r02"], "la identidad sale del catálogo de la carpeta de esa persona");
  igual(principal.carpeta, RAIZ + "/ventas_fv/r02", "la carpeta principal es la rama de esa persona, no la de quien administra");
  igual(principal.carpeta.includes("/facturacion"), false, "no se abre la carpeta del enlace del administrador");
}
{
  const propia = lista[0];
  const texto = await leerTextoAcceso(propia.origen ? propia.fuente : enlace);
  igual(identidadPorLlave(texto, propia.llave).etiquetas, ["Dirección"], "una persona de la carpeta propia se resuelve como hoy");
}
igual(identidadPorLlave(fvRamas, llave("adm")), null, "una llave que no está en el catálogo de esa carpeta no tiene identidad");
igual(fuenteInicioDe(enlace, "ventas_fv").carpeta, RAIZ + "/ventas_fv/inicio", "fuenteInicioDe: la carpeta `inicio` de la hermana");
igual(fuenteInicioDe(enlace, "ventas_fv").host, "h.invalid", "fuenteInicioDe: el mismo dominio");
igual([fuenteInicioDe(enlace, ".."), fuenteInicioDe(enlace, "a/b"), fuenteInicioDe(enlace, ""), fuenteInicioDe(null, "x"), fuenteInicioDe({ tipo: "carpeta" }, "x"), fuenteInicioDe(new FuenteSP("h.invalid", "/personal/u/Documents/Sola"), "x")], [null, null, null, null, null, null], "fuenteInicioDe: nombre no válido, fuente local o carpeta sin padre, null");
igual(sessionStorage.volcado() + localStorage.volcado(), antes, "no se guarda nada en el navegador");

// catálogos ilegibles, sin permiso o demasiado grandes en una carpeta declarada
for (const [nombre, resp] of [["sin permiso (403)", { estado: 403 }], ["error del servidor (500)", { estado: 500 }], ["demasiado grande", { estado: 200, texto: " ".repeat(MAX_BYTES + 1) }]]) {
  servidor = u => decodeURIComponent(u).includes("/ventas_fv/acceso/") ? resp : { estado: 200, texto: decodeURIComponent(u).includes(RAIZ + "/acceso/") ? propioV : otraFv };
  const r = await armarLista(enlace);
  igual([r.fallidas.includes("ventas_fv"), r.lista.some(o => o.origen === "otra_fv")], [true, true], "carpeta declarada " + nombre + ": aviso y las demás siguen");
}
servidor = () => ({ estado: 404 });
igual((await armarLista(enlace)).lista, [], "sin catálogo propio: lista vacía, sin intentar las declaradas");
igual(peticiones.length > 0, true, "(control de las peticiones)");

/* ---- estático ---- */
const app = leer("../sitio/app.js"), ac = leer("../sitio/acceso.js"), vc = leer("../sitio/vercomo.js"), gr = leer("../sitio/graph.js");
igual(/for \(const c of texto === null \? \[\] : carpetasVerComo\(texto\)\)/.test(app) && /fuenteInicioDe\(f, c\)/.test(app), true, "app.js: lee el acceso de cada carpeta declarada, sólo desde el catálogo propio");
igual(/const origen = elegida\.origen && elegida\.fuente \? elegida\.fuente : null;/.test(app), true, "app.js: una persona de otra carpeta se resuelve con su propio catálogo");
igual(/avisosVC = fallidas\.map\(avisoCarpetaIlegible\)/.test(app), true, "app.js: las carpetas que no se pudieron leer se avisan");
igual(/fuenteReal = f; inicioSim = principal \? idn\.inicio : null;/.test(app), true, "app.js: la identidad real sigue siendo la del enlace");
igual((vc.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), ["./acceso.js", "./gerencias.js"], "vercomo.js: sigue dependiendo sólo de acceso.js y gerencias.js");
igual(/\bdocument\b|\bwindow\b|fetch\(|localStorage|sessionStorage|console\./.test(ac + vc), false, "acceso.js y vercomo.js: sin DOM, red, almacenamiento ni consola");
igual(/\/inicio"/.test(gr) && (gr.match(/export function fuenteInicioDe/g) || []).length === 1, true, "graph.js: una sola función nueva, con la carpeta `inicio` fija del esquema por carpeta");
igual(/ejemplo\.(com|org)|sharepoint\.com\/(personal|sites)/i.test(ac + vc + gr), false, "ningún dominio ni ruta de la empresa en el código");

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "r47c: " + ok + " de " + ok + " pruebas bien");
process.exit(mal ? 1 : 0);
