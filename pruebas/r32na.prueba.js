// Pruebas del tipo de tablero "consulta" en el catálogo y los enlaces, sin navegador ni red: node pruebas/r32na.prueba.js
// Importa tipos_tablero.js e iconos.js de ../sitio/; catalogos.js, gerencias.js y el texto de los demás archivos los toma de
// ../sitio/ y, si no están ahí, de ../../insumos/sitio/. Sólo biblioteca estándar; datos inventados.
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const url = n => { const a = new URL("../sitio/" + n, import.meta.url); return existsSync(a) ? a : new URL("../../insumos/sitio/" + n, import.meta.url); };
const texto = n => readFileSync(url(n), "utf8");
const { TIPOS, paginaDe, abreEnPagina } = await import(url("tipos_tablero.js").href);
const { claveIcono } = await import(url("iconos.js").href);
const { unirCatalogos } = await import(url("catalogos.js").href);
const { visiblesParaGerencia, gerenciaDe, GENERAL, ADMIN } = await import(url("gerencias.js").href);
const ids = ts => ts.map(t => t.id);

/* ---- tipos_tablero.js ---- */
igual(TIPOS, ["datos", "embebido", "consulta"], "los tres tipos, en ese orden");
igual([paginaDe("embebido"), paginaDe("consulta")], ["ver.html", "consulta.html"], "paginaDe: embebido y consulta");
igual([paginaDe("datos"), paginaDe(undefined)], [null, null], "paginaDe: datos y sin tipo no abren página");
igual([abreEnPagina("embebido"), abreEnPagina("consulta")], [true, true], "abreEnPagina: embebido y consulta");
igual([abreEnPagina("datos"), abreEnPagina(undefined)], [false, false], "abreEnPagina: datos y sin tipo");
const RAROS = [undefined, null, "", "Consulta", "CONSULTA", "Embebido", " consulta", "consulta ", "datos", "otro", 0, 5, true, {}, [], ["consulta"],
  { toString: () => "consulta" }, new String("consulta"), "constructor", "__proto__", "toString", "hasOwnProperty"];
igual(RAROS.map(paginaDe), Array(RAROS.length).fill(null), "paginaDe: un tipo desconocido, de otro tipo de dato o heredado no abre página");
igual(RAROS.map(abreEnPagina), Array(RAROS.length).fill(false), "abreEnPagina: lo mismo con los tipos desconocidos");
igual([paginaDe("Consulta"), abreEnPagina("Consulta"), paginaDe(""), abreEnPagina("")], [null, false, null, false], "Consulta con mayúscula y el texto vacío son tipos desconocidos");
igual([paginaDe(5), abreEnPagina(5), paginaDe({}), abreEnPagina({})], [null, false, null, false], "un número y un objeto no son tipos");
igual([paginaDe(null), abreEnPagina(null)], [null, false], "null no es un tipo");
igual(TIPOS.map(t => abreEnPagina(t) === (paginaDe(t) !== null)), [true, true, true], "abreEnPagina y paginaDe coinciden en cada tipo");
igual(TIPOS.map(paginaDe), [null, "ver.html", "consulta.html"], "cada tipo resuelve su página");
igual(paginaDe("consulta") !== paginaDe("embebido"), true, "consulta y embebido no comparten página");

/* ---- claveIcono ---- */
igual(["facturacion_consulta", "ventas_consulta", "x", "", "indicadores"].map(id => claveIcono({ id, tipo: "consulta" })), Array(5).fill("tendencia"),
  "consulta: el ícono de los embebidos con ids de facturación, ventas y neutros");
igual([claveIcono({ id: "x", tipo: "consulta" }), claveIcono({ id: "x", tipo: "embebido" })], ["tendencia", "tendencia"], "consulta igual que embebido");
igual([claveIcono({ tipo: "consulta" }), claveIcono({ id: 5, tipo: "consulta" })], ["tendencia", "tendencia"], "consulta sin id o con id que no es texto");
igual([claveIcono({ id: "indicadores_empresa" }), claveIcono({ id: "facturacion_2026" }), claveIcono({ id: "cobranza" }), claveIcono({ id: "venta_por_mercado" }),
  claveIcono({ id: "ventas_2027" }), claveIcono({ id: "produccion_planta" }), claveIcono({ id: "costo_utilidad" }), claveIcono({ id: "unidad_calidad" }), claveIcono({ id: "avisos" }),
  claveIcono({ id: "otra_cosa" })], ["panel", "recibo", "recibo", "pastel", "tendencia", "planta", "banco", "calidad", "doc", "panel"], "los demás resultados no cambian");
igual([claveIcono({ id: "facturacion_2026", tipo: "datos" }), claveIcono({ id: "facturacion_2026", tipo: "Consulta" }), claveIcono({ id: "facturacion_2026", tipo: "" })],
  ["recibo", "recibo", "recibo"], "datos, Consulta con mayúscula y tipo vacío siguen el id");
igual([claveIcono({ id: "x" }), claveIcono({}), claveIcono(null), claveIcono(undefined)], ["panel", "panel", "panel", "panel"], "sin tipo o sin tablero: panel");

/* ---- unirCatalogos ---- */
const t = (id, extra = {}) => ({ id, titulo: id, archivo: id + ".x", ...extra });
const C = (id, extra = {}) => t(id, { tipo: "consulta", forma: "completa", archivo: "datos/" + id + ".parquet", ...extra });
{
  const r = unirCatalogos([C("c1")], []);
  igual([r.length, r[0]], [1, C("c1")], "un renglón consulta de la carpeta del enlace se conserva entero");
  igual([r[0].tipo, r[0].forma, r[0].archivo, "origen" in r[0]], ["consulta", "completa", "datos/c1.parquet", false], "consulta: tipo, forma y archivo; sin origen");
}
{
  const r = unirCatalogos([], [{ carpeta: "hermana", tableros: [C("c2", { forma: "agregada", sha256: "a".repeat(64), bytes: 10 })] }]);
  igual([r[0].tipo, r[0].forma, r[0].archivo, r[0].origen, r[0].sha256, r[0].bytes], ["consulta", "agregada", "datos/c2.parquet", "hermana", "a".repeat(64), 10],
    "consulta de una hermana: conserva tipo, forma y archivo y lleva su origen");
}
igual(unirCatalogos([C("c1", { origen: "otra" })], [])[0].origen, undefined, "un renglón consulta de la carpeta principal no puede traer su origen");
igual(unirCatalogos([], [{ carpeta: "hermana", tableros: [C("c3", { origen: "otra" })] }])[0].origen, "hermana", "un renglón consulta de una hermana no fija su origen");
igual(unirCatalogos([C("rep")], [{ carpeta: "hermana", tableros: [t("rep", { tipo: "embebido" })] }]).map(x => [x.tipo, x.origen]), [["consulta", undefined]], "id repetido: gana el de la carpeta principal, sea del tipo que sea");
igual(unirCatalogos([C("sin", { archivo: undefined })], []).length, 0, "una consulta sin archivo se descarta como cualquier renglón mal formado");
{
  const r = unirCatalogos([t("d1"), t("e1", { tipo: "embebido" }), C("c1")], [{ carpeta: "x", tableros: [t("d2", { tipo: "datos" }), t("e2", { tipo: "embebido" }), C("c2")] }]);
  igual(r.map(y => [y.id, y.tipo || null, y.origen || null]), [["d1", null, null], ["e1", "embebido", null], ["c1", "consulta", null], ["d2", "datos", "x"], ["e2", "embebido", "x"], ["c2", "consulta", "x"]],
    "los tres tipos mezclados se conservan con su origen");
  igual(r.map(y => [y.id, paginaDe(y.tipo), abreEnPagina(y.tipo), claveIcono(y)]),
    [["d1", null, false, "panel"], ["e1", "ver.html", true, "tendencia"], ["c1", "consulta.html", true, "tendencia"], ["d2", null, false, "panel"], ["e2", "ver.html", true, "tendencia"], ["c2", "consulta.html", true, "tendencia"]],
    "catálogo con los tres tipos: cada uno resuelve su página y su ícono, ninguno se confunde");
}

/* ---- visiblesParaGerencia ---- */
const F = tipo => [
  { id: tipo + "_fv", grupo: "Facturación", audiencias: ["Fuerza de ventas"], tipo },
  { id: tipo + "_dir", grupo: "Facturación", audiencias: ["Dirección"], tipo },
  { id: tipo + "_sin", grupo: "Facturación", tipo },
  { id: tipo + "_com", grupo: "Comercial", tipo },
  { id: tipo + "_gen", tipo },
];
const visto = (tipo, g, et) => ids(visiblesParaGerencia(F(tipo), g, et)).map(i => i.slice(tipo.length + 1));
const COM = gerenciaDe("Ventas");
for (const [nombre, et] of [["Fuerza de ventas", ["Fuerza de ventas"]], ["Dirección", ["Dirección"]], ["Facturación", ["Facturación"]], ["Comercial", ["Comercial"]], ["General", ["General"]], ["lista vacía", []]]) {
  igual(visto("consulta", COM, et), visto("embebido", COM, et), "etiqueta " + nombre + ": consulta se ve igual que embebido");
}
igual(visto("consulta", COM, ["Fuerza de ventas"]), ["fv"], "por audiencia: sólo el renglón consulta que la nombra");
igual(visto("consulta", COM, ["Dirección"]), ["fv", "dir", "sin", "com", "gen"], "etiqueta Dirección: todos los renglones consulta");
igual(visto("consulta", COM, ["Facturación"]), ["fv", "dir", "sin"], "por grupo: los renglones consulta de ese grupo");
igual(visto("consulta", COM, ["Comercial"]), ["com"], "por gerencia: los renglones consulta del grupo Comercial");
igual(visto("consulta", COM, ["General"]), ["gen"], "etiqueta General: los renglones consulta sin grupo");
igual([visto("consulta", COM, null), visto("embebido", COM, null)], [["com"], ["com"]], "sin etiquetas, con la gerencia por departamento: igual que embebido");
igual([visto("consulta", GENERAL, null), visto("embebido", GENERAL, null)], [["gen"], ["gen"]], "sin etiquetas y sin gerencia: sólo los generales, igual que embebido");
igual([visto("consulta", ADMIN, null).length, visto("embebido", ADMIN, null).length], [5, 5], "Administrador sin etiquetas ve todos, igual que con embebido");
igual(ids(visiblesParaGerencia([...F("consulta"), ...F("embebido")], COM, ["Facturación"])).map(i => i.split("_")[0]), ["consulta", "consulta", "consulta", "embebido", "embebido", "embebido"],
  "mezclados: cada tipo se filtra por su cuenta, sin confundirse");

/* ---- los enlaces: hrefDe de app.js, ejecutado con lo que usa ---- */
const app = texto("app.js");
const ini = app.indexOf("const hrefDe = t => {"), fin = app.indexOf("\n};", ini) + 3;
igual(ini > 0 && fin > ini, true, "app.js define hrefDe");
const hrefDe = (r, ctx = {}) => vm.runInNewContext(app.slice(ini, fin) + "\nhrefDe", {
  paginaDe, fuenteReal: null, principalSim: null, inicioSim: null, rutaSimulada: () => null,
  origenDeEnlace: x => (x && typeof x.origen === "string" ? x.origen : null), nombreDeCarpeta: x => x, ...ctx,
})(r);
igual(hrefDe({ id: "c1", tipo: "consulta" }), "consulta.html?t=c1", "enlace de una consulta: consulta.html?t=<id>");
igual(hrefDe({ id: "c1", tipo: "consulta", origen: "hermana" }), "consulta.html?t=c1&o=hermana", "consulta de una hermana: &o=<carpeta>");
igual(hrefDe({ id: "e1", tipo: "embebido" }), "ver.html?t=e1", "enlace de un embebido: ver.html?t=<id>");
igual(hrefDe({ id: "e1", tipo: "embebido", origen: "hermana" }), "ver.html?t=e1&o=hermana", "embebido de una hermana: &o=<carpeta>");
igual([hrefDe({ id: "d1", tipo: "datos" }), hrefDe({ id: "d1" }), hrefDe({ id: "d1", tipo: "Consulta" }), hrefDe({ id: "d1", tipo: 5 })], ["#/d1", "#/d1", "#/d1", "#/d1"],
  "datos, sin tipo y tipos desconocidos: la ruta de la portada, nunca ver.html ni consulta.html");
igual(hrefDe({ id: "a b/c", tipo: "consulta", origen: "a b" }), "consulta.html?t=a%20b%2Fc&o=a%20b", "los parámetros van codificados");
{
  const vista = { fuenteReal: { carpeta: "/p/a" }, principalSim: {}, rutaSimulada: () => "r/s t" };
  igual(hrefDe({ id: "c1", tipo: "consulta" }, vista), "consulta.html?t=c1&v=r/s%20t", "vista como otra persona: &v=<ruta> en una consulta");
  igual(hrefDe({ id: "c1", tipo: "consulta", origen: "hermana" }, vista), "consulta.html?t=c1&o=hermana&v=r/s%20t", "vista como otra persona: &o= y &v= juntos");
  igual(hrefDe({ id: "e1", tipo: "embebido" }, vista), "ver.html?t=e1&v=r/s%20t", "vista como otra persona: el embebido sigue igual");
}
igual(hrefDe({ id: "c1", tipo: "consulta" }, { inicioSim: "otra", fuenteReal: { carpeta: "/p/a" }, origenDeEnlace: () => "otra" }), "consulta.html?t=c1&o=otra",
  "vista como otra persona sin ruta: el origen de la carpeta de inicio se usa igual que en un embebido");

/* ---- estático: app.js, iconos.js y el resto del sitio ---- */
const lineasDe = (src, re) => src.split("\n").map((l, i) => re.test(l) ? i + 1 : 0).filter(Boolean);
const DIRECTA = /\btipo\s*(===|!==|==|!=)\s*["']embebido["']/;
igual(lineasDe(app, DIRECTA), [], "app.js: ya no quedan comparaciones directas con tipo embebido (líneas de cada hallazgo)");
igual(/import \{ paginaDe, abreEnPagina \} from "\.\/tipos_tablero\.js";/.test(app), true, "app.js importa paginaDe y abreEnPagina");
igual([/const pagina = paginaDe\(t\.tipo\);/.test(app), /if \(pagina === null\) return "#\/" \+ encodeURIComponent\(t\.id\);/.test(app), /return pagina \+ "\?t=" \+ encodeURIComponent\(t\.id\)/.test(app)],
  [true, true, true], "hrefDe usa paginaDe");
igual(/if \(abreEnPagina\(t\.tipo\)\) \{ location\.replace\(hrefDe\(t\)\); return; \}/.test(app), true, "mostrarTablero usa abreEnPagina");
igual(/fuente\.tipo !== "graph" \|\| abreEnPagina\(t\.tipo\)\) return true;/.test(app), true, "revisarTablero usa abreEnPagina");
igual(/"ver\.html/.test(app), false, "app.js ya no escribe la página de un embebido a mano");
igual([/tipo\?:"datos"\|"embebido"\|"consulta"/.test(app), /forma\?:"completa"\|"agregada"\|"vendedor"/.test(app)], [true, true], "la cabecera de app.js dice los tres tipos y el campo forma");
igual([(app.match(/localStorage|sessionStorage/g) || []).length, (app.match(/innerHTML|insertAdjacentHTML/g) || []).length, (app.match(/\bhistory\./g) || []).length], [0, 0, 3],
  "app.js: sin almacenamiento ni HTML crudo y el historial como antes");
{
  const resto = {};
  for (const n of ["app.js", "iconos.js", "carga_tablero.js", "vistas.js", "vercomo.js", "catalogos.js", "menu_carga.js", "gerencias.js", "relectura.js", "acceso.js", "ver.js", "fuente.js", "graph.js", "mini.js", "enlaces.js", "compresion.js"]) {
    const l = lineasDe(texto(n), DIRECTA);
    if (l.length) resto[n] = l;
  }
  igual(resto, { "iconos.js": [27], "carga_tablero.js": [44] }, "comparaciones directas con embebido que quedan en el sitio: el ícono (consulta igual que embebido) y la ubicación del archivo en carga_tablero.js (sin tocar)");
}
igual(lineasDe(texto("iconos.js"), /t\.tipo === "embebido" \|\| t\.tipo === "consulta"/), [27], "iconos.js: claveIcono trata consulta como embebido");
{
  const tt = texto("tipos_tablero.js");
  igual([/document|window|fetch|localStorage|sessionStorage|indexedDB|XMLHttpRequest|innerHTML|eval\(|new Function|WebSocket/.test(tt), /^\s*import\b/m.test(tt)], [false, false],
    "tipos_tablero.js: sin DOM, red, almacenamiento, eval ni dependencias");
  igual([...tt.matchAll(/^export /gm)].length, 3, "tipos_tablero.js exporta TIPOS, paginaDe y abreEnPagina");
  igual(new RegExp("[" + String.fromCharCode(171, 187) + "]").test(tt + texto("iconos.js")), false, "sin comillas angulares en el código entregado");
}

console.log(ok + " de " + (ok + mal) + " casos correctos");
if (mal) process.exitCode = 1;
