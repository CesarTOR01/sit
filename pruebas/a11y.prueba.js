// Suite de accesibilidad y de 375 px del visor, sin navegador ni red:
//   node pruebas/a11y.prueba.js [--sitio=<carpeta del sitio>] [--salida=<carpeta del informe>]
// Recorre las vistas del visor (tableroView, avisos, menu, portada, landing, ilustraciones y las paginas .html) sobre un DOM
// de juguete con datos inventados y comprueba las reglas A01 a A09. Un hallazgo de CSS (A08, A09) no cambia el codigo de salida.
// Salida 0: sin fallas. Salida 1: alguna falla de la suite o del sitio (cada una trae su regla en el informe).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { instalar, analizarHtml } from "./dom_juguete.js";
import * as J from "./juguete_visor.js";

/* ---------- ubicacion de entradas y salidas ---------- */
const argumentos = process.argv.slice(2);
const argDe = nombre => { const a = argumentos.find(x => x.startsWith("--" + nombre + "=")); return a ? a.slice(nombre.length + 3) : null; };
const AQUI = fileURLToPath(new URL("./", import.meta.url));
const SITIO = [argDe("sitio"), join(AQUI, "..", "sitio"), join(AQUI, "..", "..", "..", "insumos", "sitio")]
  .filter(Boolean).map(x => resolve(x))
  .find(d => existsSync(join(d, "estilo.css")) && existsSync(join(d, "vistas.js")));
if (!SITIO) { console.log("No se encontro la carpeta del sitio (con estilo.css y vistas.js). Usa --sitio=<carpeta>."); process.exit(2); }
const SALIDA = resolve(argDe("salida") || join(tmpdir(), "a11y_salida"));
const leerTexto = nombre => readFileSync(join(SITIO, nombre), "utf8");
const sha = b => createHash("sha256").update(b).digest("hex");

/* ---------- sin red: cualquier llamada a fetch queda anotada y falla ---------- */
const llamadasRed = [];
globalThis.fetch = (...a) => { llamadasRed.push(a.length); throw new Error("sin red"); };

/* ---------- DOM de juguete y modulos del sitio ---------- */
const doc = instalar();
const cargar = n => import(pathToFileURL(join(SITIO, n)).href);
const vistas = await cargar("vistas.js");
const gerencias = await cargar("gerencias.js");
const landingMod = await cargar("landing.js");
const comun = await cargar("comun.js");
const { h, s } = comun;

/* ---------- reglas ---------- */
// Roles ARIA que la suite da por validos (A04). Se copia al informe.
const ROLES_VALIDOS = ["alert", "alertdialog", "article", "banner", "button", "cell", "checkbox", "columnheader", "combobox", "complementary", "contentinfo", "dialog", "form", "grid", "gridcell", "group", "heading", "img", "link", "list", "listbox", "listitem", "log", "main", "menu", "menubar", "menuitem", "navigation", "none", "option", "presentation", "progressbar", "radio", "region", "row", "rowheader", "search", "searchbox", "separator", "slider", "spinbutton", "status", "switch", "tab", "table", "tablist", "tabpanel", "textbox", "tooltip", "tree", "treeitem"];
const ROLES_ABSTRACTOS = ["command", "composite", "input", "landmark", "range", "roletype", "section", "sectionhead", "select", "structure", "widget", "window"];
const ROLES_INTERACTIVOS = ["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "combobox", "listbox", "option", "searchbox", "textbox", "slider", "spinbutton", "treeitem"];
const NATIVOS = ["button", "select", "textarea", "summary"];
const ENCABEZADOS = ["h1", "h2", "h3", "h4", "h5", "h6"];
const BOTONES_INPUT = ["button", "submit", "reset", "image"];
const REGLAS = ["A01", "A02", "A03", "A04", "A05", "A06"];

const oculto = e => e.getAttribute("aria-hidden") === "true";
const vacio = t => String(t).replace(/\s+/g, "").length === 0;
const tipoInput = e => (e.getAttribute("type") || "text").toLowerCase();
const rolesDe = e => (e.getAttribute("role") || "").trim().split(/\s+/).filter(Boolean);
const tabindexDe = e => {
  const v = e.getAttribute("tabindex");
  if (v === null || v.trim() === "") return null;
  const n = Number(v.trim());
  return Number.isInteger(n) ? n : null;
};

// Texto accesible de los hijos: el texto visible, el alt de las imagenes y nada de lo marcado aria-hidden.
function textoDe(e) {
  let t = "";
  for (const n of e.childNodes) {
    if (n.nodeType === 3) t += n.data;
    else if (n.nodeType === 1 && !oculto(n)) t += n.localName === "img" ? (n.getAttribute("alt") || "") : textoDe(n);
  }
  return t;
}
// Nombre por aria-labelledby o aria-label (en ese orden); "" si no hay.
function etiquetaDe(e, ids) {
  const lb = e.getAttribute("aria-labelledby");
  if (lb !== null) {
    const t = lb.split(/\s+/).filter(Boolean).map(i => ids.has(i) ? textoDe(ids.get(i)) : "").join(" ");
    if (!vacio(t)) return t;
  }
  const al = e.getAttribute("aria-label");
  return al !== null && !vacio(al) ? al : "";
}
function nombreDe(e, ids) {
  const et = etiquetaDe(e, ids);
  if (et !== "") return et;
  if (e.localName === "input") {
    const v = e.getAttribute("value");
    return BOTONES_INPUT.includes(tipoInput(e)) && v !== null ? v : "";
  }
  return textoDe(e);
}
// Tipo de control interactivo, o null si el elemento no lo es.
function tipoControl(e) {
  const t = e.localName;
  if (NATIVOS.includes(t)) return t;
  if (t === "input") return tipoInput(e) === "hidden" ? null : "input:" + tipoInput(e);
  if (t === "a" && e.hasAttribute("href")) return "a";
  const r = rolesDe(e).find(x => ROLES_INTERACTIVOS.includes(x));
  if (r) return "rol:" + r;
  const ti = tabindexDe(e);
  return ti !== null && ti >= 0 ? "tabindex" : null;
}

// Recorrido 1: pre-orden por childNodes. Las opciones son para las variantes dañadas a proposito.
function recorrer(raiz, op = {}) {
  const lista = [];
  const bajar = e => {
    for (const n of e.childNodes) {
      if (n.nodeType !== 1) continue;
      lista.push(n);
      if (op.saltarReemplazados && n.reemplazado) continue;
      bajar(n);
      if (op.dobleAnidado && n.localName === "details") bajar(n);
    }
  };
  bajar(raiz);
  return lista;
}

function rutaDe(e, raiz) {
  const partes = [];
  for (let n = e; n && n !== raiz; n = n.parentNode) {
    const hermanos = n.parentNode ? n.parentNode.children.filter(x => x.localName === n.localName) : [n];
    const cl = (n.getAttribute("class") || "").split(/\s+/).filter(Boolean)[0];
    partes.unshift(n.localName + (cl ? "." + cl : "") + "[" + hermanos.indexOf(n) + "]");
  }
  return partes.join(" > ");
}

const porRegla = fallas => { const o = {}; for (const r of REGLAS) o[r] = fallas.filter(f => f.regla === r).length; return o; };
const cuenta = r => Object.entries(porRegla(r.fallas)).filter(([, n]) => n > 0).map(([k, n]) => k + ":" + n).join(",");
const porTipoTexto = r => Object.keys(r.porTipo).sort().map(k => k + ":" + r.porTipo[k]).join(",");

function revisar(raiz, op = {}) {
  const elementos = recorrer(raiz, op);
  const ids = new Map();
  for (const e of recorrer(raiz)) { const i = e.getAttribute("id"); if (i !== null && !ids.has(i)) ids.set(i, e); }
  const porTipo = {}, fallas = [];
  let controles = 0;
  const falla = (regla, e, detalle) => fallas.push({ regla, ruta: rutaDe(e, raiz), detalle });
  for (const e of elementos) {
    const t = e.localName, ti = tabindexDe(e), roles = rolesDe(e), tipo = tipoControl(e);
    if (tipo) {
      controles++;
      porTipo[tipo] = (porTipo[tipo] || 0) + 1;
      if (tipo !== "a" && vacio(nombreDe(e, ids))) falla("A01", e, "control sin nombre accesible (" + tipo + ")");
    }
    if (t === "img") {
      const alt = e.getAttribute("alt");
      if (alt === null) falla("A02", e, "img sin alt");
      else if (vacio(alt) && !oculto(e)) falla("A02", e, "alt vacio sin aria-hidden");
    } else if (roles.includes("img") && vacio(etiquetaDe(e, ids))) falla("A02", e, "rol img sin aria-label ni aria-labelledby");
    if (ti !== null && ti > 0) falla("A03", e, "tabindex " + ti);
    for (const r of roles) if (!ROLES_VALIDOS.includes(r)) falla("A04", e, "rol fuera de la lista: " + r);
    if (t === "a" && e.hasAttribute("href") && vacio(nombreDe(e, ids))) falla("A05", e, "enlace sin texto");
    if (ENCABEZADOS.includes(t) && vacio(nombreDe(e, ids))) falla("A06", e, "titulo vacio (" + t + ")");
  }
  return { elementos: elementos.length, porTipo, controles, fallas };
}

/* ---------- conteo independiente: serializa el arbol y lo lee como una lista de marcas ---------- */
const esc = t => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function serializar(e) {
  const a = Object.keys(e.attributes).sort().map(k => " " + k + '="' + esc(e.attributes[k]) + '"').join("");
  return "<" + e.localName + a + ">" + e.childNodes.map(n => n.nodeType === 3 ? esc(n.data) : serializar(n)).join("") + "</" + e.localName + ">";
}

function contarIndependiente(raiz) {
  const sx = raiz.childNodes.filter(n => n.nodeType === 1).map(serializar).join("");
  const marcas = sx.split(/(<[^>]*>)/).filter(x => x !== "").map(tk => {
    if (tk[0] !== "<") return { texto: tk.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&") };
    if (tk[1] === "/") return { cierra: true };
    const m = /^<([^\s>]+)([^>]*)>$/.exec(tk);
    const at = {};
    const re = /\s([^\s=>]+)="([^"]*)"/g;
    let x;
    while ((x = re.exec(m[2])) !== null) at[x[1]] = x[2];
    return { abre: m[1], at };
  });
  // texto accesible del elemento abierto en la marca i: sus textos y los alt, sin lo que cuelga de un aria-hidden
  const interior = i => {
    let prof = 1, ocultos = 0, t = "";
    for (let j = i + 1; prof > 0 && j < marcas.length; j++) {
      const k = marcas[j];
      if (k.cierra) { prof--; if (ocultos > 0) ocultos--; }
      else if (k.abre !== undefined) {
        prof++;
        if (ocultos > 0 || k.at["aria-hidden"] === "true") ocultos++;
        else if (k.abre === "img" && k.at.alt) t += k.at.alt;
      } else if (ocultos === 0) t += k.texto;
    }
    return t;
  };
  const idMarca = new Map();
  marcas.forEach((k, i) => { if (k.abre !== undefined && k.at.id !== undefined && !idMarca.has(k.at.id)) idMarca.set(k.at.id, i); });
  const etiqueta = k => {
    const lb = k.at["aria-labelledby"];
    if (lb !== undefined) {
      const t = lb.split(/\s+/).filter(Boolean).map(id => idMarca.has(id) ? interior(idMarca.get(id)) : "").join(" ");
      if (!vacio(t)) return t;
    }
    const al = k.at["aria-label"];
    return al !== undefined && !vacio(al) ? al : "";
  };
  const nombre = (k, i) => {
    const et = etiqueta(k);
    if (et !== "") return et;
    if (k.abre === "input") return BOTONES_INPUT.includes((k.at.type || "text").toLowerCase()) && k.at.value !== undefined ? k.at.value : "";
    return interior(i);
  };
  const f = { A01: 0, A02: 0, A03: 0, A04: 0, A05: 0, A06: 0 };
  let controles = 0;
  marcas.forEach((k, i) => {
    if (k.abre === undefined) return;
    const a = k.at, etq = k.abre;
    const roles = (a.role || "").trim().split(/\s+/).filter(Boolean);
    const ti = a.tabindex !== undefined && a.tabindex.trim() !== "" && Number.isInteger(Number(a.tabindex)) ? Number(a.tabindex) : null;
    let esControl, esEnlace = false;
    if (["button", "select", "textarea", "summary"].includes(etq)) esControl = true;
    else if (etq === "input") esControl = (a.type || "text").toLowerCase() !== "hidden";
    else if (etq === "a" && a.href !== undefined) { esControl = true; esEnlace = true; }
    else esControl = roles.some(r => ROLES_INTERACTIVOS.includes(r)) || (ti !== null && ti >= 0);
    if (esControl) { controles++; if (!esEnlace && vacio(nombre(k, i))) f.A01++; }
    if (etq === "img") { if (a.alt === undefined || (vacio(a.alt) && a["aria-hidden"] !== "true")) f.A02++; }
    else if (roles.includes("img") && vacio(etiqueta(k))) f.A02++;
    if (ti !== null && ti > 0) f.A03++;
    f.A04 += roles.filter(r => !ROLES_VALIDOS.includes(r)).length;
    if (etq === "a" && a.href !== undefined && vacio(nombre(k, i))) f.A05++;
    if (/^h[1-6]$/.test(etq) && vacio(nombre(k, i))) f.A06++;
  });
  return { controles, fallas: f };
}
const coincide = (r, ind) => ind.controles === r.controles && JSON.stringify(ind.fallas) === JSON.stringify(porRegla(r.fallas));

/* ---------- CSS: A07, A08 y A09 ---------- */
function declaraciones(cuerpo, lineaIni) {
  const res = [];
  let prof = 0, comilla = "", ini = 0, linea = lineaIni, lineaSeg = lineaIni;
  const cerrar = fin => {
    const m = /^(\s*)([a-zA-Z-]+)\s*:\s*([\s\S]*?)\s*$/.exec(cuerpo.slice(ini, fin));
    if (m) res.push({ prop: m[2].toLowerCase(), valor: m[3], linea: lineaSeg + (m[1].match(/\n/g) || []).length });
  };
  for (let i = 0; i < cuerpo.length; i++) {
    const c = cuerpo[i];
    if (comilla) { if (c === comilla) comilla = ""; }
    else if (c === '"' || c === "'") comilla = c;
    else if (c === "(") prof++;
    else if (c === ")") prof = Math.max(0, prof - 1);
    else if (c === ";" && prof === 0) { cerrar(i); ini = i + 1; lineaSeg = linea; }
    if (c === "\n") linea++;
  }
  cerrar(cuerpo.length);
  return res;
}

// Reglas planas: { selector, medios (los @ que las envuelven), decls [{prop, valor, linea}], linea }.
function leerCSS(texto) {
  const limpio = texto.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " "));
  const reglas = [], pila = [];
  let linea = 1, bufIni = 0, bufLinea = 1;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (c === "\n") linea++;
    if (c === "{") {
      const crudo = limpio.slice(bufIni, i);
      const prelude = crudo.trim();
      const saltos = (crudo.match(/^\s*/)[0].match(/\n/g) || []).length;
      pila.push({ at: prelude.startsWith("@"), prelude, linea: bufLinea + saltos, cuerpoIni: i + 1, cuerpoLinea: linea });
      bufIni = i + 1; bufLinea = linea;
    } else if (c === "}") {
      const b = pila.pop();
      if (b && !b.at) {
        reglas.push({ selector: b.prelude.replace(/\s+/g, " "), medios: pila.filter(x => x.at).map(x => x.prelude), decls: declaraciones(limpio.slice(b.cuerpoIni, i), b.cuerpoLinea), linea: b.linea });
      }
      bufIni = i + 1; bufLinea = linea;
    } else if (c === ";" && (pila.length === 0 || pila[pila.length - 1].at)) {
      bufIni = i + 1; bufLinea = linea;
    }
  }
  return reglas;
}

const esMedioMinAncho = p => /min-width\s*:/.test(p);
const esMedioReducir = p => /prefers-reduced-motion\s*:\s*reduce/.test(p);
const esMedioTactil = p => /pointer\s*:\s*coarse/.test(p);
const esKeyframes = p => /^@(-webkit-)?keyframes/.test(p);
const SELECTOR_INTERACTIVO = /(^|[\s>+~,])(button|a|input|select|summary|textarea)(?![\w-])|\.(boton|pastilla)(?![\w-])|\[role="?button/i;
const pxDe = v => { const m = /^(\d+(?:\.\d+)?)px(?![\w-])/.exec(v); return m ? Number(m[1]) : null; };

function analizarCSS(texto, op = {}) {
  const reglas = leerCSS(texto);
  const a07 = [], a08 = [], a09 = [];
  const hayReducir = reglas.some(r => r.medios.some(esMedioReducir) && r.decls.some(d => /^(animation|transition)/.test(d.prop)));
  const cubre = (sel) => reglas.some(r => r.medios.some(esMedioTactil) && r.selector === sel && r.decls.some(d => (d.prop === "height" || d.prop === "min-height") && pxDe(d.valor) !== null && pxDe(d.valor) >= 44));
  for (const r of reglas) {
    if (r.medios.some(esKeyframes)) continue;
    const enMin = !op.ignorarMedios && r.medios.some(esMedioMinAncho);
    const enReducir = r.medios.some(esMedioReducir);
    for (const d of r.decls) {
      const anima = (d.prop === "animation" || d.prop === "transition" || d.prop === "animation-name") && !/^none\b/.test(d.valor) && !/^0s?\b/.test(d.valor);
      if (anima && !enReducir && !hayReducir) a07.push({ linea: d.linea, selector: r.selector, prop: d.prop });
      const px = pxDe(d.valor);
      if ((d.prop === "width" || d.prop === "min-width") && px !== null && px > 375 && !enMin) a08.push({ linea: d.linea, selector: r.selector, prop: d.prop, valor: d.valor });
      if ((d.prop === "height" || d.prop === "min-height") && px !== null && px < 44 && SELECTOR_INTERACTIVO.test(r.selector)) a09.push({ linea: d.linea, selector: r.selector, prop: d.prop, valor: d.valor, cubierta: cubre(r.selector) });
    }
  }
  return { reglas: reglas.length, hayReducir, a07, a08, a09 };
}

/* ---------- pantallas ---------- */
const envolver = (...nodos) => { const r = h("div"); r.append(...nodos.flat()); return r; };

function pantallas() {
  const lista = [];
  const poner = (id, grupo, titulo, ...nodos) => lista.push({ id, grupo, titulo, raiz: envolver(...nodos) });
  const comercial = gerencias.gerenciaDe("Comercial");
  const calidad = gerencias.gerenciaDe("Calidad");
  const sesion = { graph: {}, usuario: "Usuario Inventado" };
  const emblema = { claro: "data:image/svg+xml,a", oscuro: "data:image/svg+xml,b" };
  poner("tablero", "buenos", "Tablero con todos los tipos de bloque", vistas.tableroView(J.tableroBueno()));
  poner("tablero-vacio", "buenos", "Tablero sin bloques y con fecha invalida", vistas.tableroView(J.tableroVacio()));
  poner("menu", "buenos", "Menu lateral con cuatro tableros", vistas.menuLateral({ tableros: J.catalogo(), actualId: "ventas-demo", hrefDe: J.hrefDe }));
  poner("menu-sin-coincidencias", "buenos", "Menu lateral sin tableros", vistas.menuLateral({ tableros: [], actualId: null, hrefDe: J.hrefDe }));
  poner("portada", "buenos", "Portada sin sesion", vistas.portadaView({ portal: J.portal(), tableros: J.catalogo(), hrefDe: J.hrefDe, graph: null }));
  poner("portada-sesion", "buenos", "Portada con sesion y aviso de acceso", vistas.portadaView({ portal: J.portal(), tableros: J.catalogo(), hrefDe: J.hrefDe, graph: sesion.graph, gerencia: comercial, usuario: sesion.usuario, accesoRoto: true }));
  poner("portada-admin", "buenos", "Portada de administrador sin emblemas", vistas.portadaView({ portal: J.portal(), tableros: J.catalogo(), hrefDe: J.hrefDe, graph: sesion.graph, gerencia: gerencias.ADMIN, usuario: sesion.usuario, emblemas: {} }));
  poner("tarjeta-kpi", "buenos", "Tarjeta de tablero con mini indicador", vistas.tarjetaTablero(J.catalogo()[3], J.hrefDe));
  poner("landing", "buenos", "Pantalla de entrada con aviso, boton basico y carpeta local", landingMod.landing({
    aviso: "Aviso de error inventado", info: "Indicacion inventada", ofrecerBasico: true, entrar() {}, entrarBasico() {},
    extras: [h("input", { type: "text", "aria-label": "Ruta inventada" })],
  }));
  poner("ilustraciones", "buenos", "Ilustracion de cada gerencia", gerencias.todasLasGerencias().map(g => gerencias.ilustracion(g.id)));
  poner("hero", "buenos", "Encabezado de gerencia sin emblema", gerencias.heroGerencia(calidad, sesion.usuario, null));
  // Pantallas del sitio con elementos que el visor arma tal cual: se informan; si incumplen, queda como falla del sitio.
  poner("hero-emblema", "sitio", "Encabezado de gerencia con emblema", gerencias.heroGerencia(comercial, sesion.usuario, emblema));
  poner("portada-admin-emblemas", "sitio", "Portada de administrador con emblemas", vistas.portadaView({ portal: J.portal(), tableros: J.catalogo(), hrefDe: J.hrefDe, graph: sesion.graph, gerencia: gerencias.ADMIN, usuario: sesion.usuario, emblemas: { comercial: emblema, calidad: { claro: "data:image/svg+xml,c" } } }));
  for (const nombre of ["index.html", "ver.html", "mapa.html", "diagnostico.html", "marco.html"]) {
    poner("html-" + nombre.replace(".html", ""), "sitio", "Pagina " + nombre, analizarHtml(leerTexto(nombre), doc).childNodes);
  }
  return lista;
}

function danado() {
  const raiz = envolver(vistas.tableroView(J.tableroConTituloVacio()), J.fragmentosDanados(h, s));
  const r = revisar(raiz);
  return { raiz, r, ind: contarIndependiente(raiz) };
}

// Variantes dañadas a proposito: cada una debe cambiar el resultado respecto de lo esperado.
function variantes() {
  const res = [];
  const reg = (nombre, detectada, detalle) => res.push({ nombre, detectada, detalle });
  const menu = () => envolver(vistas.menuLateral({ tableros: J.catalogo(), actualId: null, hrefDe: J.hrefDe }));
  const primero = (raiz, f) => recorrer(raiz).find(f);
  {
    const raiz = menu();
    primero(raiz, e => e.localName === "input").removeAttribute("aria-label");
    const c = cuenta(revisar(raiz));
    reg("quitar un aria-label", c === "A01:1", c);
  }
  {
    const raiz = envolver(vistas.tableroView(J.tableroBueno()));
    primero(raiz, e => e.localName === "button").setAttribute("tabindex", "2");
    const c = cuenta(revisar(raiz));
    reg("agregar un tabindex positivo", c === "A03:1", c);
  }
  {
    const raiz = envolver(landingMod.landing({ entrar() {} }));
    primero(raiz, e => e.localName === "img").removeAttribute("alt");
    const c = cuenta(revisar(raiz));
    reg("quitar un alt", c === "A02:1", c);
  }
  {
    const raiz = envolver(gerencias.ilustracion("comercial"));
    primero(raiz, e => e.getAttribute("role") === "img").setAttribute("role", "imagen-falsa");
    const c = cuenta(revisar(raiz));
    reg("renombrar un rol a uno inexistente", c === "A04:1", c);
  }
  {
    const raiz = menu();
    const base = revisar(raiz).controles, ind = contarIndependiente(raiz).controles, v = revisar(raiz, { saltarReemplazados: true }).controles;
    reg("ignorar un control dentro de un replaceChildren", base === ind && v !== ind, "base " + base + ", variante " + v + ", independiente " + ind);
  }
  {
    const raiz = menu();
    const base = revisar(raiz).controles, ind = contarIndependiente(raiz).controles, v = revisar(raiz, { dobleAnidado: true }).controles;
    reg("contar dos veces un control anidado", base === ind && v !== ind, "base " + base + ", variante " + v + ", independiente " + ind);
  }
  {
    const normal = analizarCSS(J.CSS_DANADO).a08.length, dentro = analizarCSS(J.CSS_DANADO, { ignorarMedios: true }).a08.length;
    reg("leer la regla A08 dentro de un @media", normal !== dentro, "hallazgos " + normal + " contra " + dentro);
  }
  return res;
}

/* ---------- recorrido completo y informe ---------- */
function recorrido() {
  const filas = [], fallas = [], tipos = {};
  const porId = {};
  let controles = 0, distintas = 0, fallasBuenos = 0, fallasSitio = 0;
  for (const p of pantallas()) {
    const r = revisar(p.raiz), ind = contarIndependiente(p.raiz), mismo = coincide(r, ind);
    if (!mismo) distintas++;
    filas.push({ id: p.id, grupo: p.grupo, titulo: p.titulo, elementos: r.elementos, controles: r.controles, fallas: r.fallas.length, igual: mismo });
    for (const [t, n] of Object.entries(r.porTipo)) tipos[t] = (tipos[t] || 0) + n;
    controles += r.controles;
    for (const f of r.fallas) fallas.push({ pantalla: p.id, ...f });
    if (p.grupo === "buenos") fallasBuenos += r.fallas.length; else fallasSitio += r.fallas.length;
    porId[p.id] = { r, ind };
  }
  const css = analizarCSS(leerTexto("estilo.css"));
  for (const f of css.a07) { fallas.push({ pantalla: "estilo.css", regla: "A07", ruta: "estilo.css:" + f.linea, detalle: f.selector + " declara " + f.prop + " sin prefers-reduced-motion" }); fallasSitio++; }
  const d = danado();
  const cssDanado = analizarCSS(J.CSS_DANADO), cssBueno = analizarCSS(J.CSS_BUENO);
  return { filas, fallas, tipos, controles, distintas, fallasBuenos, fallasSitio, css, porId, d, cssDanado, cssBueno, variantes: variantes() };
}

const lineasCSS = (hall, archivo) => hall.map(x => "- " + archivo + ":" + x.linea + " · regla `" + x.selector + "` · " + x.prop + ": " + x.valor.replace(/\s*!important/, "") + (x.cubierta === undefined ? "" : x.cubierta ? " · cubierta por una regla de (pointer: coarse) con 44 px o mas" : " · sin regla de (pointer: coarse) que la cubra"));

function informe(d) {
  const L = [];
  L.push("# Informe de accesibilidad y 375 px del visor", "");
  L.push("Recorrido sin navegador ni red, sobre un DOM de juguete y datos inventados. El sitio no se modifica.", "");
  L.push("## Roles ARIA que la suite da por validos (A04)", "", ROLES_VALIDOS.join(", "), "");
  L.push("Los roles abstractos (" + ROLES_ABSTRACTOS.join(", ") + ") y cualquier valor fuera de la lista se informan como A04.", "");
  L.push("## Pantallas recorridas", "", "| Pantalla | Grupo | Elementos | Controles | Fallas | Conteo independiente |", "|---|---|---|---|---|---|");
  for (const f of d.filas) L.push("| " + f.id + " | " + f.grupo + " | " + f.elementos + " | " + f.controles + " | " + f.fallas + " | " + (f.igual ? "igual" : "distinto") + " |");
  L.push("", "Grupo buenos: vistas armadas con datos inventados bien formados. Grupo sitio: paginas .html y pantallas con emblema, tal como el visor las arma.", "");
  L.push("## Controles revisados por tipo", "", "| Tipo | Controles |", "|---|---|");
  for (const t of Object.keys(d.tipos).sort()) L.push("| " + t + " | " + d.tipos[t] + " |");
  L.push("| total | " + d.controles + " |", "");
  L.push("## Fallas", "", "Fallas en pantallas buenos: " + d.fallasBuenos + ". Fallas del sitio: " + d.fallasSitio + ".", "");
  if (!d.fallas.length) L.push("Ninguna.", "");
  for (const f of d.fallas) L.push("- " + f.regla + " · " + f.pantalla + " · " + f.ruta + " · " + f.detalle);
  if (d.fallas.length) L.push("");
  L.push("## Hallazgos de CSS (no cambian el codigo de salida)", "");
  L.push("Reglas leidas de estilo.css: " + d.css.reglas + ". Declara prefers-reduced-motion con animation o transition: " + (d.css.hayReducir ? "si" : "no") + ".", "");
  L.push("### A08 ancho fijo mayor a 375 px fuera de @media (min-width)", "");
  L.push(...(d.css.a08.length ? lineasCSS(d.css.a08, "estilo.css") : ["Ninguno."]), "");
  L.push("### A09 alto menor a 44 px en controles", "");
  L.push(...(d.css.a09.length ? lineasCSS(d.css.a09, "estilo.css") : ["Ninguno."]), "");
  L.push("## Datos dañados a proposito", "");
  L.push("Fallas sembradas: " + J.SEMBRADAS + ". Encontradas: " + cuenta(d.d.r) + ".");
  L.push("CSS sembrado: A07 en las lineas 3 y 4, A08 en las lineas 2 y 7, A09 en las lineas 8 y 9. Encontrado: A07 " + d.cssDanado.a07.map(x => x.linea).join(",") + "; A08 " + d.cssDanado.a08.map(x => x.linea).join(",") + "; A09 " + d.cssDanado.a09.map(x => x.linea).join(",") + ".", "");
  L.push("## Conteo independiente", "", "Pantallas con conteo distinto: " + d.distintas + ". Dañados con conteo distinto: " + (coincide(d.d.r, d.d.ind) ? 0 : 1) + ".", "");
  L.push("## Variantes dañadas a proposito", "", "| Variante | Detectada | Detalle |", "|---|---|---|");
  for (const v of d.variantes) L.push("| " + v.nombre + " | " + (v.detectada ? "si" : "no") + " | " + v.detalle + " |");
  L.push("");
  return L.join("\n");
}

/* ---------- casos ---------- */
let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};

const entradasAntes = () => readdirSync(SITIO).filter(n => /\.(js|css|html)$/.test(n)).sort().map(n => n + ":" + sha(readFileSync(join(SITIO, n)))).join("\n");
const huellasAntes = entradasAntes();

/* unidades: un fragmento chico con su resultado esperado (fallas por regla y controles) */
const distintasUnidades = [];
const unidad = (nombre, nodos, fallasEsperadas, controlesEsperados) => {
  const raiz = envolver(nodos);
  const r = revisar(raiz);
  igual(cuenta(r), fallasEsperadas, "unidad " + nombre + ": fallas");
  igual(r.controles, controlesEsperados, "unidad " + nombre + ": controles");
  if (!coincide(r, contarIndependiente(raiz))) distintasUnidades.push(nombre);
};
unidad("boton con texto", h("button", {}, "Guardar"), "", 1);
unidad("boton con aria-label", h("button", { "aria-label": "Cerrar" }), "", 1);
unidad("boton con aria-labelledby", [h("span", { id: "et" }, "Etiqueta"), h("button", { "aria-labelledby": "et" })], "", 1);
unidad("boton con aria-labelledby a un id que no existe", h("button", { "aria-labelledby": "nada" }), "A01:1", 1);
unidad("boton con aria-labelledby a un elemento vacio", [h("span", { id: "v" }), h("button", { "aria-labelledby": "v" })], "A01:1", 1);
unidad("boton solo con icono oculto", h("button", {}, h("span", { "aria-hidden": "true" }, "x")), "A01:1", 1);
unidad("buscador sin nombre", h("input", { type: "search" }), "A01:1", 1);
unidad("input oculto", h("input", { type: "hidden" }), "", 0);
unidad("input de envio con value", h("input", { type: "submit", value: "Enviar" }), "", 1);
unidad("select sin nombre", h("select", {}), "A01:1", 1);
unidad("summary con texto", h("summary", {}, "Detalle"), "", 1);
unidad("div con tabindex 0 sin nombre", h("div", { tabindex: 0 }), "A01:1", 1);
unidad("div con tabindex -1", h("div", { tabindex: -1 }), "", 0);
unidad("img sin alt", h("img", { src: "x.png" }), "A02:1", 0);
unidad("img con alt vacio sin aria-hidden", h("img", { src: "x.png", alt: "" }), "A02:1", 0);
unidad("img con alt vacio y aria-hidden", h("img", { src: "x.png", alt: "", "aria-hidden": "true" }), "", 0);
unidad("img con alt", h("img", { src: "x.png", alt: "Logo" }), "", 0);
unidad("svg con rol img sin nombre", s("svg", { role: "img" }), "A02:1", 0);
unidad("svg con rol img y aria-label", s("svg", { role: "img", "aria-label": "Grafica" }), "", 0);
unidad("tabindex 1", h("div", { tabindex: 1 }, "x"), "A03:1", 1);
unidad("tabindex 0", h("div", { tabindex: 0 }, "x"), "", 1);
unidad("rol button valido con tabindex", h("div", { role: "button", tabindex: 0 }, "Abrir"), "", 1);
unidad("rol abstracto", h("div", { role: "widget" }), "A04:1", 0);
unidad("rol inexistente", h("div", { role: "grafico" }), "A04:1", 0);
unidad("dos roles, uno inexistente", h("div", { role: "button foo", tabindex: 0 }, "x"), "A04:1", 1);
unidad("roles alert y status", [h("div", { role: "alert" }, "a"), h("div", { role: "status" }, "b")], "", 0);
unidad("enlace con texto", h("a", { href: "#/x" }, "Ir"), "", 1);
unidad("enlace sin texto", h("a", { href: "#/x" }), "A05:1", 1);
unidad("enlace con solo un icono oculto", h("a", { href: "#/x" }, h("span", { "aria-hidden": "true" }, "x")), "A05:1", 1);
unidad("enlace con imagen con alt", h("a", { href: "#/x" }, h("img", { src: "x.png", alt: "Inicio" })), "", 1);
unidad("a sin href y sin texto", h("a", {}), "", 0);
unidad("encabezado vacio", h("h2", {}), "A06:1", 0);
unidad("encabezado de espacios", h("h3", {}, "   "), "A06:1", 0);
unidad("encabezado con texto", h("h3", {}, "Titulo"), "", 0);
unidad("encabezado con solo un hijo oculto", h("h2", {}, h("span", { "aria-hidden": "true" }, "oculto")), "A06:1", 0);
unidad("img enfocable sin alt ni nombre", h("img", { src: "x.png", tabindex: 2 }), "A01:1,A02:1,A03:1", 1);
igual(distintasUnidades, [], "unidades: el conteo independiente coincide en todas");

/* pantallas: lo que se arma con el visor tal como esta */
const dat = recorrido();
for (const f of dat.filas.filter(x => x.grupo === "buenos")) igual(f.fallas, 0, "pantalla " + f.id + ": sin fallas");
for (const f of dat.filas) igual(f.igual, true, "pantalla " + f.id + ": el conteo independiente coincide");
igual(dat.filas.filter(f => f.grupo === "buenos").length, 11, "once pantallas buenas");
igual(dat.filas.filter(f => f.grupo === "sitio").length, 7, "siete pantallas del sitio");
igual(dat.fallasBuenos, 0, "datos buenos: 0 fallas");
igual(dat.distintas, 0, "pantallas: 0 distintas en el conteo independiente");
igual(porTipoTexto(dat.porId.menu.r), "a:5,input:search:1,summary:4", "menu: controles por tipo");
igual(porTipoTexto(dat.porId["menu-sin-coincidencias"].r), "a:1,input:search:1", "menu sin tableros: controles por tipo");
igual(porTipoTexto(dat.porId.landing.r), "button:2,input:text:1,summary:1", "landing: controles por tipo");
igual(porTipoTexto(dat.porId.tablero.r), "button:3,input:search:1,tabindex:16", "tablero: controles por tipo");
igual(dat.porId["tablero-vacio"].r.controles, 0, "tablero vacio: sin controles");
igual(dat.porId.ilustraciones.r.controles, 0, "ilustraciones: sin controles");
igual(dat.porId.hero.r.controles, 0, "encabezado sin emblema: sin controles");
igual(dat.porId["tarjeta-kpi"].r.controles, 1, "tarjeta: un enlace");
igual(dat.porId.tablero.r.elementos > 350, true, "tablero: la tabla de 50 renglones se recorre");
igual(dat.filas.every(f => f.elementos > 0), true, "toda pantalla trae elementos");

/* datos dañados: exactamente lo sembrado */
igual(cuenta(dat.d.r), J.SEMBRADAS, "dañados: las fallas son las sembradas");
igual(coincide(dat.d.r, dat.d.ind), true, "dañados: el conteo independiente coincide");
for (const [regla, n] of [["A01", 1], ["A02", 2], ["A03", 1], ["A04", 1], ["A05", 1], ["A06", 1]]) igual(dat.d.r.fallas.filter(f => f.regla === regla).length, n, "dañados: " + regla + " x" + n);
igual(dat.d.r.controles, 3, "dañados: tres controles (boton con icono, enlace y boton con tabindex)");

/* CSS: bueno, dañado y el del sitio */
igual([dat.cssBueno.a07.length, dat.cssBueno.a08.length, dat.cssBueno.a09.length], [0, 0, 0], "css bueno: sin A07, A08 ni A09");
igual(dat.cssBueno.hayReducir, true, "css bueno: declara prefers-reduced-motion");
igual(dat.cssDanado.hayReducir, false, "css dañado: no declara prefers-reduced-motion");
igual(dat.cssDanado.a07.map(x => x.linea), [3, 4], "css dañado: A07 en las lineas 3 y 4");
igual(dat.cssDanado.a07.map(x => x.prop), ["transition", "animation"], "css dañado: A07 por transition y animation");
igual(dat.cssDanado.a08.map(x => x.linea), [2, 7], "css dañado: A08 en las lineas 2 y 7 (la 6 esta en @media min-width)");
igual(dat.cssDanado.a08.map(x => x.valor), ["480px", "420px"], "css dañado: A08 con su valor");
igual(dat.cssDanado.a09.map(x => x.linea), [8, 9], "css dañado: A09 en las lineas 8 y 9 (line-height no cuenta)");
igual(dat.cssDanado.a09.map(x => x.cubierta), [false, true], "css dañado: A09 cubierta por (pointer: coarse) solo la de la linea 9");
igual(leerCSS(J.CSS_DANADO).length, 12, "css dañado: doce reglas leidas (incluye las dos de @keyframes y las de los @media)");
igual(dat.css.reglas > 100, true, "estilo.css: se leen mas de cien reglas");
igual(dat.css.hayReducir, true, "estilo.css: declara prefers-reduced-motion con animation y transition");
igual(dat.css.a07.length, 0, "estilo.css: sin A07");
igual(dat.css.a08.every(x => parseFloat(x.valor) > 375), true, "estilo.css: todo A08 informado pasa de 375 px");
igual(dat.css.a09.every(x => parseFloat(x.valor) < 44), true, "estilo.css: todo A09 informado es menor a 44 px");

/* variantes dañadas a proposito: la suite debe detectarlas todas */
igual(dat.variantes.length, 7, "siete variantes dañadas");
for (const v of dat.variantes) igual(v.detectada, true, "variante detectada: " + v.nombre);

/* informe: dos corridas completas dan el mismo texto */
const informe1 = informe(dat);
const informe2 = informe(recorrido());
igual(informe1 === informe2, true, "dos corridas dan el mismo informe");
igual(informe1.includes(ROLES_VALIDOS.join(", ")), true, "el informe copia la lista de roles");
igual(/\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/.test(informe1), false, "el informe no lleva fecha ni hora");
igual(/[A-Za-z]:\\|\/Users\//.test(informe1), false, "el informe no lleva rutas absolutas");

/* solo lectura, sin red */
igual(entradasAntes() === huellasAntes, true, "las entradas del sitio no cambian");
igual(llamadasRed.length, 0, "ninguna llamada a fetch");
const RED = [["fet", "ch("], ["XMLHttp", "Request"], ["node:", "http"], ["node:", "net"], ["node:", "dns"], ["Web", "Socket"], ["node:", "child_process"]].map(p => p.join(""));
const propios = ["a11y.prueba.js", "dom_juguete.js", "juguete_visor.js"].map(n => readFileSync(join(AQUI, n), "utf8"));
igual(RED.filter(p => propios.some(t => t.includes(p))), [], "los tres archivos no tocan red ni procesos");
igual(propios.some(t => /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(t)), false, "los tres archivos no traen bytes de control");

/* ---------- salida ---------- */
mkdirSync(SALIDA, { recursive: true });
writeFileSync(join(SALIDA, "a11y_informe.md"), informe1, "utf8");
const resumen = {
  casos: ok + mal, casosBien: ok, casosMal: mal,
  pantallas: dat.filas.length, controles: dat.controles,
  fallasEnDatosBuenos: dat.fallasBuenos, fallasDelSitio: dat.fallasSitio,
  hallazgosA08: dat.css.a08.length, hallazgosA09: dat.css.a09.length,
  conteoIndependienteDistintas: dat.distintas + distintasUnidades.length,
  variantesDetectadas: dat.variantes.filter(v => v.detectada).length,
};
writeFileSync(join(SALIDA, "a11y_resumen.json"), JSON.stringify(resumen, null, 2) + "\n", "utf8");

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) + " casos" : "a11y: " + ok + " de " + ok + " casos");
console.log("fallas en datos buenos: " + dat.fallasBuenos + "; fallas del sitio: " + dat.fallasSitio + "; hallazgos A08: " + dat.css.a08.length + ", A09: " + dat.css.a09.length + "; conteo independiente distinto: " + resumen.conteoIndependienteDistintas);
console.log("informe: a11y_informe.md y a11y_resumen.json");
process.exit(mal || dat.fallasSitio ? 1 : 0);
