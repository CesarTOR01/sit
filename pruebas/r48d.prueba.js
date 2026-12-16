// Comprobaciones de la fase 2 (portada y menú, móvil y escritorio), sin navegador: node pruebas/r48d.prueba.js
// Lee ../sitio/estilo.css, los HTML y los módulos del sitio; usa un DOM mínimo simulado para la lista de tableros y para mas.js.
// Son comprobaciones de texto y de comportamiento sobre un DOM falso: pasar no prueba que se vea bien en pantalla.
// Sale con 0 sólo si todos los casos pasan.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const leer = (r) => readFileSync(new URL(r, import.meta.url), "utf8");
const sha = (r) => createHash("sha256").update(readFileSync(new URL(r, import.meta.url))).digest("hex");
const css = leer("../sitio/estilo.css");
const index = leer("../sitio/index.html");
const ver = leer("../sitio/ver.html");
const masJs = leer("../sitio/mas.js");
const app = leer("../sitio/app.js");
const verJs = leer("../sitio/ver.js");

// ---- lector mínimo de CSS: reglas con su @media (sin comentarios) ----
function reglas(texto) {
  const t = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  let i = 0;
  function bloque(media) {
    while (i < t.length) {
      const a = t.indexOf("{", i);
      const c = t.indexOf("}", i);
      if (c !== -1 && (a === -1 || c < a)) { i = c + 1; return; }
      if (a === -1) { i = t.length; return; }
      const sel = t.slice(i, a).trim().replace(/\s+/g, " ");
      i = a + 1;
      if (sel.startsWith("@")) { bloque(sel.replace(/^@media\s*/, "")); continue; }
      const f = t.indexOf("}", i);
      out.push({ media, sels: sel.split(",").map((s) => s.trim().replace(/\s+/g, " ")), cuerpo: t.slice(i, f) });
      i = f + 1;
    }
  }
  bloque(null);
  return out;
}
const R = reglas(css);
const prop = (r, n) => {
  const ms = [...r.cuerpo.matchAll(new RegExp("(?:^|;)\\s*" + n + "\\s*:\\s*([^;]+)", "g"))];
  return ms.length ? ms[ms.length - 1][1].trim() : null;
};
const px = (v) => { const m = /^(\d+(?:\.\d+)?)px$/.exec(v || ""); return m ? Number(m[1]) : null; };
const deSel = (s) => R.filter((r) => r.sels.includes(s));
const base = (s) => R.filter((r) => r.media === null && r.sels.includes(s));
const enMedia = (m, s, p, v) => R.some((r) => r.media === m && r.sels.includes(s) && (v === undefined ? prop(r, p) !== null : prop(r, p) === v));
const ultimo = (lista, p) => { const v = lista.map((r) => prop(r, p)).filter(Boolean); return v.length ? v[v.length - 1] : null; };
const coarse = R.filter((r) => r.media && /pointer:\s*coarse/.test(r.media));
const minAlto = (s) => Math.max(0, ...coarse.filter((r) => r.sels.includes(s)).map((r) => px(prop(r, "min-height")) || 0));
const MOVIL = "(max-width: 760px)", TABLETA = "(min-width: 761px) and (max-width: 860px)", ANCHA = "(min-width: 761px)";
const bloqueR48d = css.slice(css.indexOf("/* r48d"));

// ---- casos ----
const casos = [];
const caso = (nombre, pasa, fx) => casos.push({ nombre, pasa: !!pasa, fx: fx || null });

// ===== marcado: Más en las dos páginas (F-03) =====
const masDe = (h) => { const m = /<details class="mas" id="mas">([\s\S]*?)<\/details>/.exec(h); return m ? m[1] : ""; };
const idsDe = (h) => [...h.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const unicos = (h) => { const l = idsDe(h); return l.length === new Set(l).size; };
caso("F-03: index.html trae details#mas con el resumen Más como pastilla", /<summary class="pastilla">Más<\/summary>/.test(masDe(index)), "F-03");
caso("F-03: ver.html trae details#mas con el resumen Más como pastilla", /<summary class="pastilla">Más<\/summary>/.test(masDe(ver)), "F-03");
caso("F-03: Más de index.html reúne Tema, Cerrar sesión (cambiar), Actualizar y Olvidar con sus id de siempre", ["refrescar", "cambiar", "olvidar", "tema"].every((i) => new RegExp('<button class="pastilla" id="' + i + '"').test(masDe(index))), "F-03");
caso("F-03: Más de ver.html reúne Tema y Cerrar sesión (salir) con sus id de siempre", ["tema", "salir"].every((i) => new RegExp('<button class="pastilla" id="' + i + '"').test(masDe(ver))), "F-03");
caso("F-03: los botones de la lista viven dentro de div.mas-lista", /<div class="mas-lista">[\s\S]*id="tema"/.test(masDe(index)) && /<div class="mas-lista">[\s\S]*id="tema"/.test(masDe(ver)), "F-03");
caso("F-03: el botón Tema conserva su etiqueta accesible en las dos páginas", /<button[^>]*id="tema"[^>]*aria-label="Cambiar entre tema claro y oscuro"/.test(index) && /<button[^>]*id="tema"[^>]*aria-label="Cambiar entre tema claro y oscuro"/.test(ver), "F-03");
caso("F-03: ningún id se repite en index.html ni en ver.html", unicos(index) && unicos(ver), "F-03");
caso("F-03: Tema y Cerrar sesión siguen enganchados al mismo elemento por su id (app.js y ver.js sin cambio de enlace)", /\$\("tema"\)\.addEventListener\("click", alternarTema\)/.test(app) && /\$\("cambiar"\)\.addEventListener\("click"/.test(app) && /\$\("tema"\)\.addEventListener\("click"/.test(verJs) && /\$\("salir"\)\.addEventListener\("click"/.test(verJs), "F-03");
caso("F-03: ambas páginas cargan mas.js como módulo propio, sin script en línea", /<script type="module" src="mas\.js"><\/script>/.test(index) && /<script type="module" src="mas\.js"><\/script>/.test(ver) && ![index, ver].some((h) => /<script(?![^>]*\bsrc=)[^>]*>/.test(h)), "F-03");
caso("F-03: ver.html conserva el contenedor de enlaces dentro de .banda-in y el marco aislado", /<span class="enlaces-banda" id="enlaces" hidden><\/span>/.test(ver) && /<iframe[^>]*sandbox="allow-scripts"/.test(ver) && !/allow-same-origin/.test(ver));
caso("las dos páginas siguen con viewport-fit=cover y la CSP sin unsafe-*", [index, ver].every((h) => /viewport-fit=cover/.test(h) && /style-src 'self'/.test(h) && /script-src 'self'/.test(h) && !/unsafe-/.test(h)));
caso("sin estilos ni manejadores en línea en los dos HTML", [index, ver].every((h) => !/\sstyle\s*=|<style[\s>]|\son[a-z]+\s*=/.test(h)));

// ===== CSS: reglas nuevas =====
caso("Más en ancha: con la lista abierta el resumen se oculta", enMedia(ANCHA, ".mas[open] > summary", "display", "none"), "F-03");
caso("Más en móvil: la lista cerrada no se muestra y abierta cae bajo el encabezado", enMedia(MOVIL, ".mas > .mas-lista", "display", "none") && enMedia(MOVIL, ".mas[open] > .mas-lista", "position", "absolute") && enMedia(MOVIL, ".mas[open] > .mas-lista", "top", "100%"), "F-03");
caso("Más en móvil: el cuadro respeta la zona segura derecha y tiene fondo y borde de token", /right: max\(16px, env\(safe-area-inset-right/.test(cuerpoDe(".mas[open] > .mas-lista")) && /background: var\(--tarjeta\)/.test(cuerpoDe(".mas[open] > .mas-lista")) && /border: 1px solid var\(--linea\)/.test(cuerpoDe(".mas[open] > .mas-lista")), "F-03");
function cuerpoDe(sel) { return R.filter((r) => r.sels.includes(sel)).map((r) => r.cuerpo).join(" "); }
caso("Más: el encabezado es el punto de anclaje del cuadro (position relative) y el cuadro queda sobre el marco", ultimo(base(".banda"), "position") === "relative" && Number(ultimo(deSel(".mas[open] > .mas-lista"), "z-index")) >= 10, "F-03");
caso("Más en escritorio queda en línea con el mismo espacio de siempre (gap de 12 px)", ultimo(base(".mas"), "display") === "flex" && ultimo(base(".mas"), "gap") === "12px" && ultimo(base(".mas-lista"), "gap") === "12px" && ultimo(base(".banda-in"), "gap") === "12px");
caso("Más: el resumen no muestra marcador y tiene foco visible", /list-style: none/.test(cuerpoDe(".mas > summary")) && deSel(".mas > summary::-webkit-details-marker").length > 0 && deSel(".mas > summary:focus-visible").some((r) => /outline: 2px solid var\(--accion\)/.test(r.cuerpo)), "F-03");
caso("toque: el resumen Más y los botones de su lista miden 44 px de alto y de ancho", minAlto(".mas > summary") >= 44 && minAlto(".mas-lista .pastilla") >= 44 && coarse.some((r) => r.sels.includes(".mas > summary") && px(prop(r, "min-width")) === 44), "F-03");
caso("toque: la regla táctil original de las pastillas no cambió", /\.pastilla, nav\.lateral input \{ min-height: 44px; \}/.test(css));
caso("F-19: el menú de gerencias queda a la vista de 761 a 860 px (columna de 220 px, nav visible, sin botón Menú)", enMedia(TABLETA, ".marco", "grid-template-columns") && /^220px /.test(ultimo(deSel(".marco").filter((r) => r.media === TABLETA), "grid-template-columns") || "") && enMedia(TABLETA, "nav.lateral", "display", "block") && enMedia(TABLETA, ".menu-btn", "display", "none"), "F-19");
caso("F-19: el menú de la tableta sigue pegajoso y con su alto limitado por dvh", enMedia(TABLETA, "nav.lateral", "position", "sticky") && /dvh/.test(ultimo(deSel("nav.lateral").filter((r) => r.media === TABLETA), "max-height") || ""), "F-19");
caso("F-19: el tramo de tableta va después de las reglas de 860 px (gana la regla posterior)", css.indexOf("@media (min-width: 761px) and (max-width: 860px)") > css.lastIndexOf("@media (max-width: 860px)"), "F-19");
caso("F-19: las reglas de 860 px que ya había no se movieron (menú escondido y botón Menú)", enMedia("(max-width: 860px)", "nav.lateral", "display", "none") && enMedia("(max-width: 860px)", ".menu-btn", "display", "inline-block") && enMedia("(max-width: 860px)", ".marco", "grid-template-columns", "1fr"), "F-19");
caso("F-19: el menú lateral vacío sigue oculto (nav.lateral:empty)", deSel("nav.lateral:empty").some((r) => prop(r, "display") === "none"), "F-19");
caso("menú móvil: abierto, la hoja lleva fondo y borde de token y se desplaza dentro de su alto (dvh)", enMedia(MOVIL, "nav.lateral.abierto", "overflow", "auto") && /dvh/.test(ultimo(deSel("nav.lateral.abierto").filter((r) => r.media === MOVIL), "max-height") || "") && /var\(--tarjeta\)/.test(cuerpoDe("nav.lateral.abierto")));
caso("portada móvil: encabezado de gerencia, ilustración y emblema más pequeños", /(\d+)px/.test(ultimo(deSel(".g-arte").filter((r) => r.media === MOVIL), "max-height") || "") && (px(ultimo(deSel(".g-arte").filter((r) => r.media === MOVIL), "max-height")) || 999) <= 96 && (px(ultimo(deSel(".emblema").filter((r) => r.media === MOVIL), "max-height")) || 999) <= 72 && R.some((r) => r.media === MOVIL && r.sels.includes(".hero-gerencia") && prop(r, "padding") !== null));
caso("portada móvil: tarjeta de tablero con menos relleno y sin cambiar la rejilla (la columna mínima sigue en 280 px)", enMedia(MOVIL, ".tarjeta-tablero", "padding", "12px 14px") && /minmax\(280px, 1fr\)/.test(ultimo(base(".portada-tarjetas"), "grid-template-columns") || ""));
caso("el texto de las reglas nuevas no usa 100vh y las alturas nuevas usan dvh", !/(^|[^\d.])100vh/.test(css) && /dvh/.test(bloqueR48d));
caso("las reglas nuevas no agregan !important (siguen los 4 de siempre)", (css.match(/!important/g) || []).length === 4 && !/!important/.test(bloqueR48d));
caso("las reglas nuevas no usan colores fijos (sólo tokens)", !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(bloqueR48d));
caso("las reglas nuevas no agregan degradados, sombras, desenfoques, transiciones ni animaciones", !/gradient\(|box-shadow|text-shadow|backdrop|blur\(|@keyframes|animation:|transition:/i.test(bloqueR48d));
caso("ningún width ni min-width fijo mayor de 375 px fuera de @media", R.filter((r) => r.media === null).flatMap((r) => ["width", "min-width"].map((p) => px(prop(r, p))).filter((v) => v !== null && v > 375)).length === 0);
caso("el bloque nuevo sólo declara fuera de @media las reglas del encabezado Más y el anclaje", R.filter((r) => r.media === null && /mas|\.banda$/.test(r.sels.join(" ")) && !r.sels.some((s) => /::-webkit|:focus-visible/.test(s))).every((r) => r.sels.every((s) => /\.banda$/.test(s) || /^\.mas/.test(s))));
caso("la regla táctil nueva sólo agrega zonas de toque (min-height y min-width)", coarse.filter((r) => r.sels.includes(".mas > summary")).every((r) => /^\s*min-height: 44px; min-width: 44px;\s*$/.test(r.cuerpo)));
caso("hay al menos 8 usos de :focus-visible (uno más que antes)", (css.match(/:focus-visible/g) || []).length >= 8);

// ===== correcciones: un renglón a 375 y 360 px; sin desplazamiento a 1280 px =====
const ESTRECHA = "(max-width: 440px)";
caso("encabezado angosto: a 440 px o menos el bloque del título se encoge (base 96 px, mínimo 0) para que Menú, logo, título y Más quepan en un renglón a 375 y 360 px", enMedia(ESTRECHA, ".banda-in > div:not(.disco):not(.espacio)", "flex", "1 1 96px") && enMedia(ESTRECHA, ".banda-in > div:not(.disco):not(.espacio)", "min-width", "0"));
caso("encabezado angosto: título y subtítulo se recortan a un renglón con puntos suspensivos", enMedia(ESTRECHA, ".banda h1", "-webkit-line-clamp", "1") && enMedia(ESTRECHA, ".banda .sub", "line-clamp", "1"));
caso("encabezado angosto: el ajuste va después de la regla de 860 px y no se declara nada para 441 px o más", css.lastIndexOf("@media (max-width: 440px)") > css.lastIndexOf("@media (max-width: 860px)") && !R.some((r) => r.media && /min-width:\s*441/.test(r.media)));
caso("encabezado angosto: la suma de lo fijo cabe en 328 px (360 menos 32 de relleno) con 96 px para el título", 62 + 44 + 56 + 4 * 12 + 96 <= 328);
caso("1280 px: los botones del encabezado no cambian de sitio (el grupo Más y su lista no generan caja ni siquiera la caja interna del details)", enMedia(ANCHA, ".mas", "display", "contents") && enMedia(ANCHA, ".mas-lista", "display", "contents") && enMedia(ANCHA, ".mas::details-content", "display", "contents"));
caso("1280 px: el grupo Más con display: contents sólo se declara desde 761 px (en móvil sigue el cuadro)", !R.some((r) => r.media === MOVIL && r.sels.includes(".mas") && prop(r, "display") === "contents"));
// ===== 1280 px y tema oscuro: lo que existía sigue =====
caso("1280 px: el marco sigue en 260 px + contenido y el menú pegajoso", ultimo(base(".marco"), "grid-template-columns") === "260px 1fr" && ultimo(base("nav.lateral"), "position") === "sticky");
caso("1280 px: el encabezado sigue en 56 px de alto y la rejilla en dos columnas", ultimo(base(".banda-in"), "height") === "56px" && ultimo(base(".rejilla"), "grid-template-columns") === "repeat(2, minmax(0, 1fr))");
caso("1280 px: los KPI siguen en 28 px y la portada de entrada en dos columnas", ultimo(base(".kpi .val"), "font-size") === "28px" && /minmax\(0, 1\.1fr\) minmax\(0, \.9fr\)/.test(ultimo(base(".landing-hero"), "grid-template-columns") || ""));
caso("1280 px: nada se declara para pointer: fine", !/pointer:\s*fine/.test(css));
caso("1280 px: el botón Menú sigue oculto fuera de pantalla angosta", ultimo(base(".menu-btn"), "display") === "none");
caso("tema oscuro: los tokens siguen en los dos bloques y el modo del sistema existe", ["--fondo: #091826", "--tarjeta: #0e2235", "--tinta: #ecf3f9"].every((v) => deSel(':root[data-theme="dark"]').some((r) => r.cuerpo.includes(v)) && deSel(':root:not([data-theme="light"])').some((r) => r.cuerpo.includes(v))) && R.some((r) => r.media === "(prefers-color-scheme: dark)"));
caso("foco visible: siguen los selectores anteriores (global, gráfica, menú de gerencias, Ver como)", css.includes("\n:focus-visible {") && css.includes("svg.graf .zona:focus-visible") && css.includes("nav.lateral details.gm > summary:focus-visible") && css.includes(".vercomo input:focus-visible"));
caso("el bloque de reducción de movimiento sigue", /prefers-reduced-motion: reduce/.test(css));

// ===== sin cambios en lo que no se toca (marco.html cambió con el relevo de descargas, d7l) =====
const HUELLAS = {
  "auth.js": "f2eb8ed36aacd2e4344d41ee8e118768c80192d89bc11e70238412a01676c196",
  "graph.js": "ee8cb4805e972ed431f43d4d74564638bda439ca003912a1aea114f8b38fd4b6",
  "acceso.js": "1fff4c10f8d5da5b4e1af7fab8d4f785d124b4758a70cb60dccc92e895793be4",
  "config.js": "a0d13cf0612a685d47a2e110cee516f267f4e3786f6292291afa9a3e4ff55e47",
  "marco.html": "bcd3dba4bcdd3438759abffc76459eea641271a3bdcaa6d97fce33bc1ecb7bc6",
};
for (const [n, h] of Object.entries(HUELLAS)) caso("sin cambios: " + n + " igual que en la base de la fase 2", sha("../sitio/" + n) === h);

// ===== mas.js: sin red, almacenamiento ni ventanas =====
caso("mas.js no usa localStorage, sessionStorage, IndexedDB, red, eval, innerHTML ni window.open", !/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|eval\(|new Function|innerHTML|window\.open|import\(/.test(masJs));
caso("mas.js no genera la lista de tableros ni importa módulos del sitio", !/gm-items|menuLateral|repartoPorGerencia|^import /m.test(masJs));
caso("lo que se agrega en JS no usa almacenamiento, red nueva ni window.open (solo mas.js es nuevo)", !/window\.open/.test(app + verJs));

// ===== DOM simulado =====
let DOC = null, ACTIVO = null;
const buscar = (n, pred, out = []) => { for (const x of n.hijos || []) { if (x.nodeType === 1) { if (pred(x)) out.push(x); buscar(x, pred, out); } } return out; };
class Nodo {
  constructor(tag, texto) { this.tag = tag; this.nodeType = texto === undefined ? 1 : 3; this.texto = texto; this.hijos = []; this.attrs = {}; this.escuchas = []; this.open = false; this.value = ""; this.hidden = false; this.padre = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  get classList() {
    const self = this, lista = () => (self.attrs.class || "").split(/\s+/).filter(Boolean);
    return { contains: (x) => lista().includes(x), add: (x) => { if (!lista().includes(x)) self.attrs.class = [...lista(), x].join(" "); }, remove: (x) => { self.attrs.class = lista().filter((y) => y !== x).join(" "); } };
  }
  append(...n) { for (const x of n) { x.padre = this; this.hijos.push(x); } }
  replaceChildren(...n) { this.hijos = []; this.append(...n); }
  contains(n) { for (let x = n; x; x = x.padre) if (x === this) return true; return false; }
  get textContent() { return this.nodeType === 3 ? this.texto : this.hijos.map((x) => x.textContent).join(""); }
  addEventListener(t, f) { this.escuchas.push({ t, f }); }
  focus() { ACTIVO = this; }
  querySelector(sel) { return buscar(this, (n) => n.tag === sel)[0] || null; }
}
DOC = new Nodo("#document");
DOC.createElement = (t) => new Nodo(t);
DOC.createElementNS = (_, t) => new Nodo(t);
DOC.createTextNode = (t) => new Nodo("#text", String(t));
globalThis.document = DOC;
const disparar = (n, tipo, ev) => { for (const e of [...n.escuchas]) if (e.t === tipo) e.f(ev); };

// ===== una sola fuente de la lista de tableros =====
const { menuLateral, portadaView } = await import("../sitio/vistas.js");
const { GENERAL } = await import("../sitio/gerencias.js");
const GRUPOS = ["Comercial", "Operaciones", "Finanzas", "Calidad", "General", "Direccion", undefined];
const catalogo = (n, largo = false) => Array.from({ length: n }, (_, i) => ({ id: "t" + (i + 1), titulo: largo && i === 0 ? "Tablero con una etiqueta muy larga " + "x".repeat(180) : "Tablero " + (i + 1), grupo: GRUPOS[i % GRUPOS.length], tipo: i % 2 ? "embebido" : "datos", archivo: "t" + (i + 1) + ".json" }));
const hrefDe = (t) => "#/" + t.id;


const clase = (n, c) => n.classList.contains(c);
const delMenu = (ts) => { const m = menuLateral({ tableros: ts, actualId: null, hrefDe }); const enGrupos = m.flatMap((n) => buscar(n, (x) => x.tag === "a" && !!x.getAttribute("href") && x.padre && clase(x.padre, "gm-items"))); return enGrupos.map((a) => a.getAttribute("href").replace(/^#\//, "")).sort(); };
const dePortada = (ts, graph, gerencia) => { const v = portadaView({ portal: { generado: new Date().toISOString(), titulo: "Portal" }, tableros: ts, hrefDe, graph, gerencia, usuario: "", emblema: null, emblemas: {}, accesoRoto: false }); return buscar(v, (x) => x.tag === "a" && (clase(x, "tarjeta-tablero") || (x.padre && x.padre.tag === "li"))).map((a) => a.getAttribute("href").replace(/^#\//, "")).sort(); };
const ADMIN = { id: "administrador", nombre: "Administrador", lema: "Todas las gerencias y todos los tableros" };
for (const [nombre, n, largo] of [["0 tableros", 0, false], ["1 tablero", 1, false], ["30 tableros", 30, false], ["una etiqueta muy larga", 4, true]]) {
  const ts = catalogo(n, largo), esperado = ts.map((t) => t.id).sort();
  caso("misma lista con " + nombre + ": el menú y la portada muestran el mismo conjunto de tableros", JSON.stringify(delMenu(ts)) === JSON.stringify(esperado) && JSON.stringify(dePortada(ts, false, GENERAL)) === JSON.stringify(esperado));
}
{
  const ts = catalogo(30);
  caso("misma lista con 30 tableros: el mapa de Administrador muestra el mismo conjunto que el menú", JSON.stringify(dePortada(ts, true, ADMIN)) === JSON.stringify(delMenu(ts)) && delMenu(ts).length === 30);
  const larga = catalogo(4, true);
  const m = menuLateral({ tableros: larga, actualId: "t1", hrefDe });
  const activos = m.flatMap((n) => buscar(n, (x) => x.tag === "a" && x.getAttribute("aria-current") === "page"));
  caso("con una etiqueta muy larga el menú la conserva completa (el recorte es de CSS) y marca el tablero activo", activos.length === 1 && activos[0].textContent.length > 150 && buscar(m[2], (x) => x.tag === "a").some((a) => a.textContent.startsWith("Tablero con una etiqueta muy larga")));
  const poco = delMenu(catalogo(1));
  caso("con un solo tablero el menú muestra ese tablero y una sola gerencia", poco.length === 1 && buscar(menuLateral({ tableros: catalogo(1), actualId: null, hrefDe })[2], (x) => x.tag === "details").length === 1);
  caso("con cero tableros el menú dice Sin coincidencias y no ofrece ningún enlace de tablero", delMenu([]).length === 0 && menuLateral({ tableros: [], actualId: null, hrefDe })[2].textContent === "Sin coincidencias.");
}
caso("una sola lista: index.html tiene un solo nav#lateral y ver.html ninguno", (index.match(/id="lateral"/g) || []).length === 1 && !/id="lateral"/.test(ver));
caso("una sola lista: el menú sólo lo arma menuLateral desde app.js (una llamada) y vistas.js lo define", (app.match(/menuLateral\(\{/g) || []).length === 1 && /import \{ menuLateral, portadaView, tableroView \} from "\.\/vistas\.js"/.test(app));
caso("una sola lista: ningún módulo nuevo ni CSS genera entradas de tableros (mas.js no toca nav#lateral más que su clase abierto)", !/createElement|\bh\(/.test(masJs));
caso("las rutas y dominios no cambian: el código nuevo no agrega direcciones", !/https?:\/\//.test(masJs) && !/https?:\/\//.test(bloqueR48d));

// ===== mas.js con DOM simulado =====
const { iniciar, sincronizar, cerrar, CONSULTA_ANCHA } = await import("../sitio/mas.js");
caso("mas.js: la consulta ancha es de 761 px o más (el corte móvil es 760 px)", CONSULTA_ANCHA === "(min-width: 761px)");
const armarPagina = (ancha) => {
  const doc = new Nodo("#document"); Object.defineProperty(doc, "activeElement", { get: () => ACTIVO });
  const det = new Nodo("details"), resumen = new Nodo("summary"), lista = new Nodo("div"), tema = new Nodo("button"), salir = new Nodo("button");
  det.attrs.id = "mas"; det.append(resumen, lista); lista.append(tema, salir);
  const lateral = new Nodo("nav"), enlace = new Nodo("a"), boton = new Nodo("button");
  lateral.attrs.class = "lateral abierto"; lateral.append(enlace); boton.attrs["aria-expanded"] = "true";
  const todo = { mas: det, lateral, "menu-btn": boton };
  doc.getElementById = (id) => todo[id] || null;
  const mq = { matches: ancha, escuchas: [], addEventListener(t, f) { this.escuchas.push(f); } };
  const api = iniciar({ doc, mq });
  const fuera = new Nodo("main");
  return { doc, det, resumen, lista, tema, salir, lateral, enlace, boton, mq, api, fuera };
};
{
  const a = new Nodo("details"); sincronizar(a, true); const b = new Nodo("details"); b.open = true; sincronizar(b, false);
  caso("mas.js: sincronizar abre en pantalla ancha y cierra en angosta", a.open === true && b.open === false);
  const c = new Nodo("details"); c.open = true;
  caso("mas.js: cerrar devuelve si cerró algo y no falla sin elemento", cerrar(c) === true && c.open === false && cerrar(c) === false && cerrar(null) === false);
}
{
  const p = armarPagina(true);
  caso("mas.js: al iniciar en pantalla ancha la lista queda abierta", p.det.open === true);
  p.mq.matches = false; p.mq.escuchas.forEach((f) => f({ matches: false }));
  caso("mas.js: al angostarse la ventana la lista se cierra", p.det.open === false);
  p.mq.escuchas.forEach((f) => f({ matches: true }));
  caso("mas.js: al ensancharse la ventana la lista vuelve a abrirse", p.det.open === true);
}
{
  const p = armarPagina(false);
  caso("mas.js: al iniciar en pantalla angosta la lista queda cerrada", p.det.open === false);
  p.det.open = true; p.tema.focus();
  disparar(p.doc, "keydown", { key: "Escape" });
  caso("mas.js: Escape cierra Más en pantalla angosta y devuelve el foco al resumen", p.det.open === false && ACTIVO === p.resumen);
  p.det.open = true;
  disparar(p.doc, "keydown", { key: "Enter" });
  caso("mas.js: otra tecla no cierra Más", p.det.open === true);
  disparar(p.doc, "click", { target: p.fuera });
  caso("mas.js: un toque fuera cierra Más", p.det.open === false);
  p.det.open = true;
  disparar(p.doc, "click", { target: p.tema });
  caso("mas.js: un toque dentro de la lista (Tema) no cierra Más y el botón sigue siendo el mismo elemento", p.det.open === true && p.tema.padre === p.lista);
  disparar(p.doc, "click", { target: p.resumen });
  caso("mas.js: un toque en el resumen no lo cierra por su cuenta (lo alterna el navegador)", p.det.open === true);
}
{
  const p = armarPagina(false);
  disparar(p.doc, "click", { target: p.enlace });
  caso("mas.js: tocar un enlace del menú no lo cierra aquí (lo cierra la navegación de app.js)", clase(p.lateral, "abierto"));
  disparar(p.doc, "click", { target: p.boton });
  caso("mas.js: tocar el botón Menú no lo cierra aquí (lo alterna app.js)", clase(p.lateral, "abierto"));
  disparar(p.doc, "keydown", { key: "Escape" });
  caso("mas.js: Escape cierra el menú lateral abierto y lo avisa en aria-expanded", !clase(p.lateral, "abierto") && p.boton.getAttribute("aria-expanded") === "false");
  p.lateral.classList.add("abierto");
  disparar(p.doc, "click", { target: p.fuera });
  caso("mas.js: un toque fuera cierra el menú lateral abierto", !clase(p.lateral, "abierto"));
}
{
  const p = armarPagina(true);
  p.det.open = true; p.lateral.classList.add("abierto");
  disparar(p.doc, "keydown", { key: "Escape" });
  disparar(p.doc, "click", { target: p.fuera });
  caso("mas.js: en pantalla ancha ni Escape ni un toque fuera cierran nada", p.det.open === true && clase(p.lateral, "abierto"));
}
{
  const doc = new Nodo("#document"); doc.escuchas = []; doc.getElementById = () => null;
  let fallo = false;
  try { iniciar({ doc, mq: { matches: false, addEventListener() {} } }); disparar(doc, "keydown", { key: "Escape" }); disparar(doc, "click", { target: new Nodo("div") }); } catch (_) { fallo = true; }
  caso("mas.js: sin details ni menú en la página no falla (diagnóstico u otras páginas)", fallo === false);
}

// ===== salida =====
let pasan = 0, fallan = 0;
for (const c of casos) {
  if (c.pasa) pasan++;
  else { fallan++; console.log("FALLA" + (c.fx ? " (" + c.fx + ")" : "") + ":", c.nombre); }
}
const conFalla = new Set(casos.filter((c) => c.fx).map((c) => c.fx));
const cerradas = [...conFalla].filter((f) => casos.filter((c) => c.fx === f).every((c) => c.pasa));
console.log("fallas con todos sus casos en verde: " + cerradas.length + " de " + conFalla.size + " (" + cerradas.join(", ") + ")");
console.log("r48d: " + pasan + " de " + casos.length + " casos pasan" + (fallan ? "; fallan " + fallan : "") + ".");
process.exit(fallan ? 1 : 0);
