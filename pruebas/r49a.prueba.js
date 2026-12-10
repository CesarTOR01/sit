// Pruebas de r49a, sin red ni navegador: node pruebas/r49a.prueba.js
// El menú avisa cuando el catálogo pasa del tope de tableros: el conteo de lo descartado (catalogos.js), el que lleva armarMenu
// (menu_carga.js) y el texto y la forma del aviso (app.js, estilo.css). Fuentes simuladas; datos inventados. Sólo biblioteca estándar.
import { readFileSync } from "node:fs";
import { unirCatalogos, unirCatalogosConConteo, textoAvisoTope, MAX_TABLEROS } from "../sitio/catalogos.js";
import { cargarMenu, armarMenu, alAbrir } from "../sitio/menu_carga.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");

/* ---- datos inventados ---- */
const T = (id, extra = {}) => ({ id, titulo: "T " + id, archivo: id + ".json", ...extra });
const muchos = (n, pref = "m") => Array.from({ length: n }, (_, i) => T(pref + i));
const H = (carpeta, tableros) => ({ carpeta, tableros });
const ids = l => l.map(x => x.id);
const conteo = (p, h) => { const r = unirCatalogosConConteo(p, h); return [r.tableros.length, r.descartados]; };

// la unión tal como era antes de r49a, para comparar resultados
function unirAnterior(principal, hermanos) {
  const salida = [], idsVistos = new Set();
  const valido = t => t !== null && typeof t === "object" && typeof t.id === "string" && typeof t.archivo === "string" && typeof t.titulo === "string";
  for (const t of Array.isArray(principal) ? principal : []) {
    if (!valido(t) || idsVistos.has(t.id)) continue;
    const { origen: _ajeno, ...propio } = t;
    idsVistos.add(t.id); salida.push(propio);
  }
  for (const h of Array.isArray(hermanos) ? hermanos : []) {
    if (!h || typeof h.carpeta !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(h.carpeta) || !Array.isArray(h.tableros)) continue;
    for (const t of h.tableros) {
      if (salida.length >= MAX_TABLEROS) return salida;
      if (!valido(t) || idsVistos.has(t.id)) continue;
      idsVistos.add(t.id); salida.push({ ...t, origen: h.carpeta });
    }
  }
  return salida.slice(0, MAX_TABLEROS);
}

/* ---- 1. el conteo de lo descartado ---- */
igual(MAX_TABLEROS, 300, "el tope sigue en 300");
igual(conteo(muchos(5), [H("x", muchos(5, "a"))]), [10, 0], "sin recorte: 0 descartados");
igual(conteo(muchos(100), [H("x", muchos(100, "a")), H("y", muchos(100, "b"))]), [300, 0], "exactamente 300 con tres carpetas: sin descartados");
igual(conteo(muchos(300), []), [300, 0], "exactamente 300 en la carpeta del enlace sola: sin descartados");
igual(conteo(muchos(301), []), [300, 1], "301 en una carpeta: 1 descartado");
{
  const r = unirCatalogosConConteo(muchos(350), []);
  igual([r.tableros.length, r.descartados, ids(r.tableros).join() === ids(muchos(300)).join()], [300, 50, true], "350 en una carpeta: 300 en el mismo orden y 50 descartados");
}
{
  const r = unirCatalogosConConteo(muchos(100, "p"), [H("x", muchos(100, "a")), H("y", muchos(101, "b"))]);
  igual([r.tableros.length, r.descartados, ids(r.tableros).includes("b99"), ids(r.tableros).includes("b100")], [300, 1, true, false], "301 con varias carpetas: queda fuera el último y se cuenta 1");
}
{
  const r = unirCatalogosConConteo(muchos(100, "p"), [H("x", muchos(150, "a")), H("y", muchos(100, "b"))]);
  igual([r.tableros.length, r.descartados, r.tableros[299].id, r.tableros[299].origen], [300, 50, "b49", "y"], "350 con varias carpetas: 50 descartados, el menú termina en la mitad de la última carpeta");
}
{
  const r = unirCatalogosConConteo(muchos(310), [H("x", [T("x1"), T("x2"), T("x3")])]);
  igual([r.tableros.length, r.descartados, r.tableros.some(t => t.origen !== undefined)], [300, 13, false], "el tope en la carpeta del enlace con hermanas que traen tableros: 300 propios y 13 descartados");
}
igual(conteo(muchos(300), [H("x", muchos(10))]), [300, 0], "ids repetidos de una hermana no se cuentan como descartados");
igual(conteo(muchos(300), [H("x", muchos(5).concat([T("n0"), T("n1"), T("n2"), T("n3")]))]), [300, 4], "repetidos junto a válidos nuevos: sólo cuentan los nuevos");
igual(conteo(muchos(300), [H("x", [null, 5, { id: "a" }, { id: 1, titulo: "x", archivo: "y" }, T("n0"), T("n1")])]), [300, 2], "tableros mal formados de una hermana no se cuentan");
igual(conteo([{ id: 1 }, null].concat(muchos(300)), [H("x", [T("n0")])]), [300, 1], "tableros mal formados de la carpeta del enlace no se cuentan");
igual(conteo(muchos(300), [H("x", []), H("../x", muchos(50, "q")), H("ok", "no es lista"), null, { tableros: [T("z")] }]), [300, 0], "hermanas vacías o mal formadas no suman");
igual(conteo(muchos(298), [H("x", muchos(5, "a")), H("y", muchos(5, "a"))]), [300, 3], "ids repetidos entre hermanas: gana la primera y el repetido no cuenta");
igual(conteo(undefined, undefined), [0, 0], "sin nada: 0 y 0");
{
  const P = [T("a"), T("b")], X = [H("x", [T("c")])];
  unirCatalogosConConteo(P, X);
  igual([P[0].origen, X[0].tableros[0].origen, P.length, X[0].tableros.length], [undefined, undefined, 2, 1], "el conteo no modifica lo recibido");
}

/* ---- 2. no regresión de unirCatalogos ---- */
const P0 = [T("a"), T("b")], H0 = [H("indicadores", [T("c"), T("d")]), H("facturacion", [T("e")])];
const FIJAS = [
  [P0, H0], [P0, []], [P0, undefined], [undefined, H0], [P0, [H("x", [T("a"), T("z")])]], [[], [H("x", [T("a")]), H("y", [T("a"), T("b")])]],
  [P0, [H("x", [T("e1", { tipo: "embebido" }), T("e2", { tipo: "datos" })])]], [[T("a", { origen: "otra" })], [H("x", [T("b", { origen: "otra" })])]],
  [[{ id: 1 }, null, T("ok")], [H("x", [null, 5, { id: "a" }, T("b")])]], [muchos(100), [H("x", muchos(100, "a")), H("y", muchos(100, "b"))]],
  [muchos(5), [H("x", muchos(350, "h"))]], [muchos(300), []], [muchos(350), []]
];
igual(FIJAS.map(([p, h]) => JSON.stringify(unirCatalogos(p, h)) === JSON.stringify(unirAnterior(p, h))), FIJAS.map(() => true), "no regresión: sin recorte y con recorte por hermanas, unirCatalogos da lo mismo que antes (mismos objetos y orden)");
igual(FIJAS.map(([p, h]) => JSON.stringify(unirCatalogos(p, h)) === JSON.stringify(unirCatalogosConConteo(p, h).tableros)), FIJAS.map(() => true), "unirCatalogos es el arreglo de tableros de la unión con conteo");
igual([Array.isArray(unirCatalogos(P0, H0)), unirCatalogos.length, unirCatalogosConConteo.length], [true, 2, 2], "unirCatalogos conserva su firma y devuelve un arreglo");
igual([unirAnterior(muchos(310), [H("x", [T("x1")])]).length, unirCatalogos(muchos(310), [H("x", [T("x1")])]).length], [310, 300], "única diferencia: con la carpeta del enlace por encima del tope y una hermana con tableros, antes salían 310 y ahora 300");

/* ---- 3. el texto del aviso ---- */
igual(textoAvisoTope(300, 50), "Se muestran 300 de 350 tableros; los demás no caben en el menú.", "texto con 50 descartados");
igual(textoAvisoTope(300, 1), "Se muestran 300 de 301 tableros; los demás no caben en el menú.", "texto con 1 descartado");
igual([textoAvisoTope(300, 0), textoAvisoTope(5, 0), textoAvisoTope(0, 0)], ["", "", ""], "sin descartados no hay texto");
igual([NaN, -1, "3", undefined, null, 2.5, Infinity].map(d => textoAvisoTope(300, d)), ["", "", "", "", "", "", ""], "un descartado que no es un entero positivo no produce aviso");
igual([textoAvisoTope(undefined, 5), textoAvisoTope(-1, 5), textoAvisoTope("x", 5)], ["Se muestran 0 de 5 tableros; los demás no caben en el menú.", "Se muestran 0 de 5 tableros; los demás no caben en el menú.", "Se muestran 0 de 5 tableros; los demás no caben en el menú."], "unos mostrados que no son un entero valen 0");
igual(textoAvisoTope(120, 30), "Se muestran 120 de 150 tableros; los demás no caben en el menú.", "N es lo mostrado más lo descartado");
igual(/[<>&"]/.test(textoAvisoTope(300, 50)), false, "el texto no lleva marcado");

/* ---- 4. armarMenu con fuentes simuladas ---- */
const cat = (...ts) => ({ contrato: "visor/1", titulo: "Catálogo de prueba", tableros: ts });
const err = codigo => Object.assign(new Error("fallo " + codigo), { codigo, estado: null });
const envolver = e => Object.assign(new Error("texto " + e.codigo), { origen: e });
const carp = (pref, n, extra = {}) => { const ts = muchos(n, pref).map(t => ({ ...t, ...extra })); return { catalogo: cat(...ts), lista: ts.map(t => t.archivo) }; };
function mundo(carpetas, ajustar) {
  const fuentes = new Map();
  const fuenteDe = nombre => {
    if (!fuentes.has(nombre)) fuentes.set(nombre, { tipo: "graph", nombre, carpeta: "/sites/ejemplo/Documents/" + nombre,
      archivosDeCarpeta: async () => { const c = carpetas[nombre]; if (!c) throw err("no-existe"); return c.lista.map(x => ({ nombre: x, bytes: 100, modificado: "2026-01-01T00:00:00Z" })); },
      metadatos: async () => { throw err("no-existe"); } });
    return fuentes.get(nombre);
  };
  const P = { f: fuenteDe("indicadores"), archivo: "sit-catalogo.json", catalogo: "sit-catalogo.json",
    leerCatalogo: async (archivo, esperado, f) => { const c = carpetas[f.nombre]; if (!c) throw envolver(err("no-existe")); if (c.catalogo instanceof Error) throw envolver(c.catalogo); return { datos: JSON.parse(JSON.stringify(c.catalogo)) }; },
    textoError: e => "ERR:" + e.codigo, extras: { admin: true, carpetas: [] }, hermanas: new Map(), fuenteHermana: (f, n) => fuenteDe(n),
    listarHermanas: async () => Object.keys(carpetas).filter(k => k !== "indicadores").concat(["acceso", "marca"]), ajustar };
  return { carpetas, P };
}
{
  const w = mundo({ indicadores: carp("p", 350) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados, m.tableros[299].id, m.titulo], [300, 50, "p299", "Catálogo de prueba"], "el menú con 350 en la carpeta del enlace: 300 tableros, 50 descartados y el resto del catálogo igual");
}
{
  const w = mundo({ indicadores: carp("p", 3), facturacion: carp("f", 2), ventas: carp("v", 1) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([ids(m.tableros), m.descartados, Object.keys(m)], [["p0", "p1", "p2", "f0", "f1", "v0"], 0, ["contrato", "titulo", "tableros", "descartados"]], "sin recorte: los mismos tableros de siempre y la única llave nueva es descartados con 0");
}
{
  const w = mundo({ indicadores: carp("p", 3), facturacion: carp("f", 297) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados], [300, 0], "exactamente 300 entre dos carpetas: sin descartados");
}
{
  const w = mundo({ indicadores: carp("p", 3), facturacion: carp("f", 298) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados], [300, 1], "301 entre dos carpetas: 1 descartado");
}
{
  const w = mundo({ indicadores: carp("p", 100), facturacion: carp("f", 150), ventas: carp("v", 100) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados, m.tableros[299].id, m.tableros[299].origen], [300, 50, "v49", "ventas"], "350 entre tres carpetas: 300 tableros, 50 descartados y el menú termina en la última carpeta");
}
{
  const c = { indicadores: carp("p", 280), facturacion: { catalogo: err("sin-permiso"), lista: [] }, ventas: carp("v", 20) };
  const w = mundo(c), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados], [300, 0], "una hermana que no se puede leer se omite y no suma a los descartados");
}
{
  const c = { indicadores: carp("p", 100), facturacion: carp("f", 100), ventas: carp("v", 150) };
  c.facturacion.catalogo.tableros[0].id = "p0"; c.facturacion.catalogo.tableros[1].id = "p1";
  const w = mundo(c), m = armarMenu(await cargarMenu(w.P), w.P.f);
  igual([m.tableros.length, m.descartados], [300, 48], "ids repetidos entre carpetas: no se cuentan como descartados (348 distintos)");
}
{
  const w = mundo({ indicadores: carp("p", 350) }, (ts, fx) => ts.filter(t => !t.id.endsWith("7")));
  const m = armarMenu(await cargarMenu(w.P), w.P.f, w.P.ajustar);
  igual([m.tableros.length, m.descartados, textoAvisoTope(m.tableros.length, m.descartados)], [270, 50, "Se muestran 270 de 320 tableros; los demás no caben en el menú."], "con la vista de otra persona: el conteo es el de la unión, antes del ajuste (el ajuste quita 30 de los 300)");
}
{
  const t = muchos(350), m = armarMenu({ datos: { titulo: "x" }, propia: t, hermanos: [] }, { tipo: "carpeta" });
  igual([m.tableros === t, m.tableros.length, m.descartados], [true, 350, 0], "una fuente que no es de Graph no pasa por la unión: no se recorta y vale 0");
}
{
  const w = mundo({ indicadores: carp("p", 350) });
  const e1 = await cargarMenu(w.P), m1 = armarMenu(e1, w.P.f);
  w.carpetas.indicadores = carp("p", 10);
  const e2 = await alAbrir({ ...w.P, estado: e1, id: "p0" }), m2 = armarMenu(e2, w.P.f);
  igual([m1.descartados, textoAvisoTope(m1.tableros.length, m1.descartados) !== "", m2.tableros.length, m2.descartados, textoAvisoTope(m2.tableros.length, m2.descartados)], [50, true, 10, 0, ""], "al abrir un tablero la carpeta ya no pasa del tope: el conteo vuelve a 0 y el aviso desaparece");
}
{
  const w = mundo({ indicadores: carp("p", 100), facturacion: carp("f", 150), ventas: carp("v", 100) });
  const e1 = await cargarMenu(w.P);
  const e2 = await alAbrir({ ...w.P, estado: e1, id: "f0" });
  igual([armarMenu(e1, w.P.f).descartados, armarMenu(e2, w.P.f).descartados], [50, 50], "al abrir un tablero de una hermana sin cambios el conteo se mantiene");
  w.carpetas.facturacion = carp("f", 10);
  const e3 = await alAbrir({ ...w.P, estado: e2, id: "f0" }), m3 = armarMenu(e3, w.P.f);
  igual([m3.tableros.length, m3.descartados], [210, 0], "al abrir un tablero de una hermana que se redujo: 210 tableros y 0 descartados");
}
{
  const w = mundo({ indicadores: carp("p", 350, { titulo: "<b>Tablero</b> & \"x\"" }) }), m = armarMenu(await cargarMenu(w.P), w.P.f);
  const texto = textoAvisoTope(m.tableros.length, m.descartados);
  igual([texto, texto.includes("<"), texto.includes("Tablero")], ["Se muestran 300 de 350 tableros; los demás no caben en el menú.", false, false], "los títulos de los tableros (con marcado) no entran al aviso");
}

/* ---- 5. el aviso en pantalla (DOM falso con la misma ayuda h del sitio) ---- */
class Texto { constructor(t) { this.nodeType = 3; this.textContent = t; } }
class Nodo {
  constructor(tag) { this.nodeType = 1; this.tagName = tag; this.hijos = []; this.atr = {}; }
  append(...xs) { for (const x of xs) this.hijos.push(typeof x === "string" ? new Texto(x) : x); }
  setAttribute(k, v) { this.atr[k] = String(v); }
  addEventListener() {}
  get children() { return this.hijos.filter(x => x.nodeType === 1); }
  get textContent() { return this.hijos.map(x => x.textContent).join(""); }
}
globalThis.document = { createElement: t => new Nodo(t.toUpperCase()), createTextNode: s => new Texto(String(s)) };
const { h } = await import("../sitio/comun.js");
{
  const raro = "<b>Se muestran</b> & \"x\"";
  const aviso = h("p", { class: "aviso warn aviso-tope", role: "status" }, textoAvisoTope(300, 50));
  igual([aviso.tagName, aviso.atr.class, aviso.atr.role, aviso.children.length, aviso.textContent], ["P", "aviso warn aviso-tope", "status", 0, "Se muestran 300 de 350 tableros; los demás no caben en el menú."], "el aviso es un párrafo con role status, sólo texto y sin elementos dentro");
  const otro = h("p", { class: "aviso warn aviso-tope", role: "status" }, raro);
  igual([otro.children.length, otro.textContent], [0, raro], "la ayuda del sitio entrega cualquier texto como texto, nunca como HTML");
}

/* ---- 6. estáticas ---- */
const app = leer("../sitio/app.js"), menu = leer("../sitio/menu_carga.js"), cats = leer("../sitio/catalogos.js"), css = leer("../sitio/estilo.css");
igual([/import \{ nombreDeCarpeta, textoAvisoTope \} from "\.\/catalogos\.js";/.test(app), /textoAvisoTope\(tableros\.length, portal\.descartados\)/.test(app), /h\("p", \{ class: "aviso warn aviso-tope", role: "status" \}, texto\)/.test(app)], [true, true, true], "app.js: pintarMenu pide el texto y agrega el aviso al final del menú");
igual([/\.\.\.\(texto \? \[h\("p"/.test(app), /import \{ cargarMenu, armarMenu, alAbrir \} from "\.\/menu_carga\.js";/.test(app)], [true, true], "app.js: sin texto no se agrega nada y sigue usando menu_carga.js");
igual(/innerHTML|insertAdjacentHTML|\beval\(|new Function|localStorage|sessionStorage/.test(app.slice(app.indexOf("function pintarMenu"), app.indexOf("// silencioso"))), false, "app.js: pintarMenu no usa HTML crudo, eval ni almacenamiento");
igual([/export const MAX_TABLEROS = 300;/.test(cats), /export function unirCatalogosConConteo\(principal, hermanos\)/.test(cats), /export const unirCatalogos = /.test(cats)], [true, true, true], "catalogos.js: el tope sigue en 300 y se exporta la función nueva y la de siempre");
igual([(menu.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), /\bdocument\b|\bwindow\b|fetch\(|localStorage|sessionStorage|innerHTML|\beval\(|new Function/.test(menu)], [["./catalogos.js"], false], "menu_carga.js: sigue importando sólo catalogos.js y sin DOM, red ni almacenamiento");
igual(/fetch\(|localStorage|sessionStorage|innerHTML|document\./.test(cats), false, "catalogos.js: sin red, almacenamiento ni DOM");
{
  const m = /^nav\.lateral \.aviso-tope \{([^}]*)\}/m.exec(css);
  igual([!!m, m ? /(?:^|[;\s])(?:width|min-width|max-width|height|min-height|max-height|color|background(?:-color)?)\s*:|#[0-9a-fA-F]{3,8}\b|rgb\(/.test(m[1]) : null, /\.aviso\.warn \{ background: var\(--warn-bg\); color: var\(--warn\); \}/.test(css)], [true, false, true], "estilo.css: la regla del aviso no fija color ni tamaño y el aviso usa los tokens warn del tema");
}
igual(/[\u00ab\u00bb]/.test(app + menu + cats + css), false, "sin comillas angulares de cita en los archivos tocados");

console.log("r49a: " + ok + " de " + (ok + mal) + " casos correctos");
process.exit(mal ? 1 : 0);
