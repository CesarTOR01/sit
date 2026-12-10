// Comprobaciones estáticas de adaptación a pantalla (r48c), sin navegador: node pruebas/r48c.prueba.js
// Lee ../sitio/estilo.css, los HTML y algunos JS. Incluye los casos de r48b (cada caso que fallaba debe pasar) y casos de no regresión.
// Sale con 0 sólo si todos los casos pasan.
import { readFileSync } from "node:fs";

const leer = (r) => readFileSync(new URL(r, import.meta.url), "utf8");
const css = leer("../sitio/estilo.css");
const index = leer("../sitio/index.html");
const ver = leer("../sitio/ver.html");
const diag = leer("../sitio/diagnostico.html");
const graficas = leer("../sitio/graficas.js");
const bloques = leer("../sitio/bloques.js");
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
const base = (s) => R.filter((r) => r.media === null && r.sels.includes(s)); // sólo las reglas fuera de @media
const coarse = R.filter((r) => r.media && /pointer:\s*coarse/.test(r.media));
const minAlto = (s) => Math.max(0, ...coarse.filter((r) => r.sels.includes(s)).map((r) => px(prop(r, "min-height")) || 0));
const ultimo = (lista, p) => { const v = lista.map((r) => prop(r, p)).filter(Boolean); return v.length ? v[v.length - 1] : null; };

// ---- contraste (WCAG) ----
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (h) => { const n = parseInt(h.slice(1), 16); return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const token = (sel, nombre) => {
  const r = deSel(sel)[0];
  const m = r && new RegExp(nombre + "\\s*:\\s*(#[0-9a-fA-F]{6})").exec(r.cuerpo);
  return m ? m[1] : "#000000";
};
const CLARO = ":root", OSCURO = ':root[data-theme="dark"]', SISTEMA = ':root:not([data-theme="light"])';

// ---- casos ----
const casos = [];
const caso = (nombre, pasa, fx) => casos.push({ nombre, pasa: !!pasa, fx: fx || null });
const enMedia = (m, s, p, v) => R.some((r) => r.media === m && r.sels.includes(s) && (v === undefined ? prop(r, p) !== null : prop(r, p) === v));

// ===== casos de r48b =====
// puntos de corte y reglas base
caso("hay @media (max-width: 860px)", R.some((r) => r.media === "(max-width: 860px)"));
caso("hay @media (max-width: 440px)", R.some((r) => r.media === "(max-width: 440px)"));
caso("hay @media (pointer: coarse)", coarse.length > 0);
caso("el encabezado se dobla en ≤860 px (.banda-in con flex-wrap)", enMedia("(max-width: 860px)", ".banda-in", "flex-wrap", "wrap"));
caso("la rejilla de dos columnas pasa a una en ≤860 px", enMedia("(max-width: 860px)", ".rejilla", "grid-template-columns", "minmax(0, 1fr)"));
caso("el KPI con detalle ocupa una columna en ≤440 px", enMedia("(max-width: 440px)", ".kpi:has(.detalle)", "grid-column", "1 / -1"));
caso("main puede encogerse (min-width: 0)", deSel("main").some((r) => prop(r, "min-width") === "0"));
caso("no hay overflow-x: hidden que esconda desbordes", !/overflow-x\s*:\s*hidden/.test(css));

// anchos fijos fuera de @media
const anchos = R.filter((r) => r.media === null).flatMap((r) => ["width", "min-width"].map((p) => px(prop(r, p))).filter((v) => v !== null && v > 375).map((v) => r.sels[0] + " " + v));
caso("ningún width ni min-width fijo mayor de 375 px fuera de @media", anchos.length === 0);
const minimoDe = (sel, p) => { const v = /minmax\((\d+)px/.exec(ultimo(base(sel), p) || ""); return v ? Number(v[1]) : 9999; };
caso("las rejillas de KPI y de portada caben en 311 px (columna mínima ≤311)", minimoDe(".kpis", "grid-template-columns") <= 311 && minimoDe(".portada-tarjetas", "grid-template-columns") <= 311);

// alto de pantalla
caso("estilo.css no usa 100vh (usa dvh)", !/(^|[^\d.])100vh/.test(css));
caso("iframe#marco usa dvh en su altura mínima", /dvh/.test(ultimo(base("iframe#marco"), "min-height") || ""));
caso("el menú lateral limita su alto con dvh", /dvh/.test(ultimo(base("nav.lateral"), "max-height") || ""));

// viewport y zonas seguras
for (const [n, h] of [["index.html", index], ["ver.html", ver], ["diagnostico.html", diag]]) {
  caso(n + ": viewport con width=device-width", /name="viewport"[^>]*width=device-width/.test(h));
}
for (const [n, h] of [["index.html", index], ["ver.html", ver], ["diagnostico.html", diag]]) {
  caso(n + ": viewport con viewport-fit=cover", /name="viewport"[^>]*viewport-fit=cover/.test(h), "F-05");
}
caso("estilo.css usa env(safe-area-inset-bottom) (franja fija de Ver como)", /env\(safe-area-inset-bottom/.test(css), "F-05");
caso("los tres HTML declaran lang=\"es\"", [index, ver, diag].every((h) => /<html lang="es"/.test(h)));
caso("el iframe de ver.html tiene title y sandbox", /<iframe[^>]*\btitle="[^"]+"/.test(ver) && /<iframe[^>]*\bsandbox="/.test(ver));

// zonas de toque (pointer: coarse, 44 px)
caso("toque: .pastilla ≥ 44 px", minAlto(".pastilla") >= 44);
caso("toque: enlaces del menú (.gm-items a) ≥ 44 px", minAlto("nav.lateral .gm-items a") >= 44);
caso("toque: controles de Ver como ≥ 44 px", minAlto(".vercomo input") >= 44 && minAlto(".vercomo select") >= 44);
caso("toque: .boton ≥ 44 px", minAlto(".boton") >= 44, "F-07");
caso("toque: caja de búsqueda de la tabla ≥ 44 px", minAlto(".tabla-barra input") >= 44, "F-08");
caso("toque: enlaces del mapa de gerencias ≥ 44 px", minAlto(".mapa-gerencia li a") >= 44, "F-09");
caso("toque: Otras opciones (summary) ≥ 44 px", minAlto("details.otras > summary") >= 44, "F-09");
caso("toque: encabezados de columna ordenables con regla táctil", coarse.some((r) => r.sels.includes("th")), "F-18");
caso("los botones del encabezado de index.html llevan la clase pastilla", (index.match(/<button\b[^>]*>/g) || []).every((b) => /class="[^"]*\bpastilla\b/.test(b)));
caso("los botones y el enlace del encabezado de ver.html llevan la clase pastilla", (ver.match(/<(button|a)\b[^>]*class="[^"]*pastilla[^>]*>/g) || []).length === 3);

// tipografía y campos
caso("letra de .pastilla ≥ 14 px", (px(ultimo(base(".pastilla"), "font-size")) || 0) >= 14, "F-10");
caso("letra de .boton.chico ≥ 14 px", (px(ultimo(base(".boton.chico"), "font-size")) || 0) >= 14, "F-10");
caso("campos de texto a 16 px bajo toque (sin zoom en iOS)", coarse.some((r) => r.sels.some((s) => /input|select/.test(s)) && (px(prop(r, "font-size")) || 0) >= 16), "F-11");
caso("el valor del KPI baja a ≤ 24 px a 375 px (la última regla aplicable)", (px(ultimo(R.filter((r) => r.sels.includes(".kpi .val") && (r.media === null || r.media === "(max-width: 860px)")), "font-size")) || 99) <= 24, "F-12");
caso("la ubicación de la pantalla Confirma la carpeta (code) ≥ 14 px", (px(ultimo(R.filter((r) => r.sels.some((s) => s === "code" || s === ".ubicacion")), "font-size")) || 0) >= 14, "F-14");

// bloques: tablas y gráficas
caso("bloques.js: cada tabla va dentro de .tabla-caja", (bloques.match(/h\("table"/g) || []).length <= (bloques.match(/"tabla-caja"/g) || []).length);
caso("graficas.js: cada tabla va dentro de .tabla-caja", (graficas.match(/h\("table"/g) || []).length <= (graficas.match(/"tabla-caja"/g) || []).length);
caso(".tabla-caja desplaza dentro de su caja (overflow auto)", ultimo(base(".tabla-caja"), "overflow") === "auto");
caso(".tabla-caja limita su alto con dvh o min()", /dvh|min\(/.test(ultimo(base(".tabla-caja"), "max-height") || ""), "F-13");
caso("la primera columna de las tablas queda fija (sticky)", R.some((r) => r.sels.some((s) => /(td|th):first-child/.test(s)) && /sticky/.test(prop(r, "position") || "")), "F-13");
caso("la barra de la tabla puede doblarse (.tabla-barra con flex-wrap)", ultimo(base(".tabla-barra"), "flex-wrap") === "wrap", "F-08");
caso("la gráfica no oculta su valor al levantar el dedo (distingue pointerType)", /pointerType/.test(graficas), "F-17");
caso("ver.js pone el título completo en el título del encabezado (atributo title)", /\$\("titulo"\)\.title\s*=/.test(verJs), "F-02");

// chips, encabezado y tema
const chip = deSel(".chip-banda");
caso(".chip-banda no queda en nowrap sin tope de ancho", !chip.some((r) => prop(r, "white-space") === "nowrap") || chip.some((r) => prop(r, "max-width") !== null), "F-01");
caso("estilo.css declara la propiedad color-scheme", R.some((r) => prop(r, "color-scheme") !== null), "F-15");
caso(".marca-iso fija sólo el alto (width auto)", deSel(".marca-iso").some((r) => prop(r, "width") === "auto"));
caso(".emblema se limita a max-width: 100%", deSel(".emblema").some((r) => prop(r, "max-width") === "100%"));

// contraste
caso("contraste claro: texto secundario sobre tarjeta ≥ 4.5", contraste(token(CLARO, "--tinta2"), token(CLARO, "--tarjeta")) >= 4.5);
caso("contraste oscuro: texto secundario sobre tarjeta ≥ 4.5", contraste(token(OSCURO, "--tinta2"), token(OSCURO, "--tarjeta")) >= 4.5);
caso("contraste claro: chip ok y chip bad sobre su fondo ≥ 4.5", contraste(token(CLARO, "--ok"), token(CLARO, "--ok-bg")) >= 4.5 && contraste(token(CLARO, "--bad"), token(CLARO, "--bad-bg")) >= 4.5);
caso("contraste oscuro: chip na sobre su fondo ≥ 4.5", contraste(token(OSCURO, "--na"), token(OSCURO, "--na-bg")) >= 4.5);
caso("contraste claro: acento de Compras (íconos y filos) sobre tarjeta ≥ 3", contraste(token(CLARO, "--acc-compras"), token(CLARO, "--tarjeta")) >= 3, "F-16");

// ===== casos de r48c: fallas cerradas =====
const cuerpoMedia = (m) => R.filter((r) => r.media === m).map((r) => r.cuerpo).join(" ");
caso("F-01: en ≤860 px el chip se parte (white-space normal, max-width 100%)", enMedia("(max-width: 860px)", ".chip-banda", "white-space", "normal") && enMedia("(max-width: 860px)", ".chip-banda", "max-width", "100%"), "F-01");
caso("F-02: en ≤860 px título y subtítulo admiten dos renglones (line-clamp 2), sin nowrap", enMedia("(max-width: 860px)", ".banda h1", "-webkit-line-clamp", "2") && !/white-space\s*:\s*nowrap/.test(cuerpoMedia("(max-width: 860px)")), "F-02");
caso("F-02: ver.js pone también el nombre de la sesión en title", /\$\("sub"\)\.title\s*=/.test(verJs), "F-02");
caso("F-04: iframe#marco ya no resta 56 px fijos a su altura mínima", !/56px/.test(ultimo(base("iframe#marco"), "min-height") || "56px"), "F-04");
caso("F-04: iframe#marco rellena con el token de tarjeta, no con blanco fijo", ultimo(base("iframe#marco"), "background") === "var(--tarjeta)", "F-04");
caso("F-04: iframe#marco crece para llenar el resto de la pantalla (flex)", /^1 1 auto$/.test(ultimo(base("iframe#marco"), "flex") || ""), "F-04");
caso("F-05: viewport-fit=cover sin impedir el zoom (sin user-scalable ni maximum-scale)", [index, ver, diag].every((h) => !/user-scalable|maximum-scale/.test(h)), "F-05");
caso("F-05: la franja de Ver como respeta la zona segura inferior", /\.franja-vercomo \{[^}]*calc\(8px \+ env\(safe-area-inset-bottom/.test(css), "F-05");
caso("F-05: el encabezado y el marco respetan las zonas seguras laterales", /\.banda \{ padding-left: max\(16px, env\(safe-area-inset-left/.test(css) && /\.marco \{ padding-left: max\(16px, env\(safe-area-inset-left/.test(css) && /safe-area-inset-right/.test(css), "F-05");
caso("F-06: el relleno de respaldo del cuerpo con la franja (r48k: el real es --alto-franja) crece en ≤440 px y suma la zona segura", /@media \(max-width: 440px\) \{[^\n]*body\.con-franja \{ padding-bottom: var\(--alto-franja, calc\((\d+)px \+ env\(safe-area-inset-bottom/.test(css) && Number(/body\.con-franja \{ padding-bottom: var\(--alto-franja, calc\((\d+)px/.exec(css.slice(css.indexOf("@media (max-width: 440px) { .franja-vercomo")))[1]) >= 142, "F-06");
caso("F-07: .boton también mide 44 px de ancho mínimo al tacto", coarse.some((r) => r.sels.includes(".boton") && px(prop(r, "min-width")) === 44), "F-07");
caso("F-08: la caja de búsqueda de la tabla mide 16 px de letra al tacto", coarse.some((r) => r.sels.includes(".tabla-barra input") && px(prop(r, "font-size")) === 16), "F-08");
caso("F-10: los enlaces del menú y los encabezados de columna suben a 14 px al tacto", coarse.some((r) => r.sels.includes("nav.lateral .gm-items a") && px(prop(r, "font-size")) === 14) && coarse.some((r) => r.sels.includes("th") && px(prop(r, "font-size")) === 14), "F-10");
caso("F-11: los campos de Ver como, del menú y de conexión también van a 16 px al tacto", ["nav.lateral input", ".vercomo input", ".vercomo select", '.conectar input[type="text"]', '.conectar input[type="url"]'].every((s) => coarse.some((r) => r.sels.includes(s) && px(prop(r, "font-size")) === 16)), "F-11");
caso("F-12: la regla de 24 px del KPI va después de la última de 28 px", css.lastIndexOf(".kpi .val { font-size: 24px; }") > css.lastIndexOf(".kpi .val { font-size: 28px"), "F-12");
caso("F-13: la caja de la tabla tiene respaldo en vh antes de dvh", /max-height: min\(520px, 70vh\); max-height: min\(520px, 70dvh\)/.test(css), "F-13");
caso("F-13: la primera columna fija sólo existe en pantalla angosta (no fuera de @media)", !R.some((r) => r.media === null && r.sels.some((s) => /(td|th):first-child/.test(s)) && /sticky/.test(prop(r, "position") || "")) && enMedia("(max-width: 860px)", ".tabla-caja td:first-child", "position", "sticky"), "F-13");
caso("F-13: la primera columna fija lleva fondo opaco y la esquina del encabezado queda por encima", enMedia("(max-width: 860px)", ".tabla-caja td:first-child", "background", "var(--tarjeta)") && Number(ultimo(deSel(".tabla-caja th:first-child"), "z-index")) > Number(ultimo(deSel(".tabla-caja td:first-child"), "z-index")), "F-13");
caso("F-14: .ubicacion conserva su corte de línea", deSel(".ubicacion").some((r) => prop(r, "overflow-wrap") === "anywhere"), "F-14");
caso("F-15: color-scheme claro en :root y oscuro en los dos bloques oscuros", [[CLARO, "light"], [OSCURO, "dark"], [SISTEMA, "dark"]].every(([s, v]) => deSel(s).some((r) => prop(r, "color-scheme") === v)), "F-15");
caso("F-16: el acento de Compras sigue claro en el tema oscuro (en los dos bloques)", token(OSCURO, "--acc-compras").toLowerCase() === "#febd29" && token(SISTEMA, "--acc-compras").toLowerCase() === "#febd29", "F-16");
caso("F-16: el acento de Compras en el tema oscuro contrasta ≥ 3 con la tarjeta oscura", contraste(token(OSCURO, "--acc-compras"), token(OSCURO, "--tarjeta")) >= 3, "F-16");
caso("F-17: el valor de la gráfica se oculta al soltar sólo con ratón; con el dedo espera un toque fuera", /e\.pointerType !== "touch"/.test(graficas) && /\{ once: true \}/.test(graficas), "F-17");
caso("F-17: la gráfica sigue ocultando el valor al perder el foco y mostrándolo al entrar", /addEventListener\("blur", ocultar\)/.test(graficas) && /addEventListener\("pointerenter", \(\) => mostrar\(i\)\)/.test(graficas) && /addEventListener\("focus", \(\) => mostrar\(i\)\)/.test(graficas), "F-17");
caso("F-03: en ≤860 px el logo de ver.html se reduce para ganar altura (parcial: el menú de acciones queda aplazado)", /@media \(max-width: 860px\) \{[^\n]*body\.pagina-ver \.marca-iso \{ height: 32px; \}/.test(css), "F-03");

// ===== casos de r48c: no regresión =====
caso("no regresión: el escritorio conserva el marco de 260 px + contenido y el menú pegajoso", ultimo(base(".marco"), "grid-template-columns") === "260px 1fr" && ultimo(base("nav.lateral"), "position") === "sticky");
caso("no regresión: el encabezado de escritorio sigue en 56 px de alto", ultimo(base(".banda-in"), "height") === "56px");
caso("no regresión: la rejilla de escritorio sigue en dos columnas y los KPI en 28 px", ultimo(base(".rejilla"), "grid-template-columns") === "repeat(2, minmax(0, 1fr))" && ultimo(base(".kpi .val"), "font-size") === "28px");
caso("no regresión: la portada de escritorio sigue en dos columnas", /minmax\(0, 1\.1fr\) minmax\(0, \.9fr\)/.test(ultimo(base(".landing-hero"), "grid-template-columns") || ""));
caso("no regresión: nada se declara para pointer: fine ni hay reglas fuera de coarse para pointer", !/pointer:\s*fine/.test(css) && !R.some((r) => r.media === null && r.sels.some((s) => /coarse/.test(s))));
caso("no regresión: .boton no recibe alto ni ancho mínimo fuera del toque", base(".boton").every((r) => prop(r, "min-height") === null && prop(r, "min-width") === null));
caso("no regresión: la regla táctil original de las pastillas sigue igual", /\.pastilla, nav\.lateral input \{ min-height: 44px; \}/.test(css));
caso("no regresión: las reglas táctiles no agregan degradados, sombras, transiciones ni animaciones", coarse.every((r) => !/gradient\(|box-shadow|text-shadow|transition:|animation:/i.test(r.cuerpo)));
caso("no regresión: los selectores con :focus-visible siguen (global, zona de gráfica, menú, Ver como)", css.includes("\n:focus-visible {") && css.includes("svg.graf .zona:focus-visible") && css.includes("nav.lateral details.gm > summary:focus-visible") && css.includes(".vercomo input:focus-visible, .vercomo select:focus-visible, .vercomo .boton:focus-visible, .franja-vercomo .boton:focus-visible"));
caso("no regresión: hay al menos 7 usos de :focus-visible", (css.match(/:focus-visible/g) || []).length >= 7);
caso("no regresión: sin !important nuevo (siguen los 4 de siempre: [hidden] y reducción de movimiento)", (css.match(/!important/g) || []).length === 4);
caso("no regresión: sin estilos ni scripts en línea en los tres HTML", [index, ver, diag].every((h) => !/\sstyle\s*=|<style[\s>]|\son[a-z]+\s*=|<script(?![^>]*\bsrc=)[^>]*>/.test(h)));
caso("no regresión: los tres HTML conservan style-src 'self' y script-src 'self' sin unsafe-*", [index, ver, diag].every((h) => /style-src 'self'/.test(h) && /script-src 'self'/.test(h) && !/unsafe-/.test(h)));
caso("no regresión: ver.html conserva el marco aislado (sandbox allow-scripts, sin allow-same-origin)", /<iframe[^>]*sandbox="allow-scripts"/.test(ver) && !/allow-same-origin/.test(ver));
caso("no regresión: el tema oscuro sigue definiendo sus tokens en los dos bloques", ["--fondo: #091826", "--tarjeta: #0e2235", "--tinta: #ecf3f9"].every((v) => deSel(OSCURO).some((r) => r.cuerpo.includes(v)) && deSel(SISTEMA).some((r) => r.cuerpo.includes(v))));
caso("no regresión: el bloque de media del sistema oscuro sigue existiendo", R.some((r) => r.media === "(prefers-color-scheme: dark)" && r.sels.includes(SISTEMA)));
caso("no regresión: las reglas nuevas no usan colores fijos (sólo tokens y los acentos ya definidos)", !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css.slice(css.indexOf("/* toque (r48c)"), css.indexOf("/* diagnóstico del navegador"))));
caso("no regresión: el bloque del diagnóstico sigue con sus tokens y alturas", /\.diag-item \{[^}]*min-height: 44px/.test(css) && /\.diag-veredicto \{[^}]*font-size: 28px/.test(css));
caso("no regresión: dvh con respaldo en vh en lo que se tocó", /min-height: 60vh; min-height: 60dvh/.test(css) && /70vh\); max-height: min\(520px, 70dvh/.test(css));
caso("no regresión: la franja de Ver como sigue fija y su regla de 440 px sigue en una sola línea", /\.franja-vercomo \{[^}]*position: fixed/.test(css) && /@media \(max-width: 440px\) \{[^\n]*\.franja-vercomo/.test(css));

// ===== casos de r48c2 =====
// F-32: el campo de dirección de la pantalla de conexión mide 44 px de alto con toque
caso("F-32: los campos de texto y de dirección de la conexión miden 44 px de alto al tacto", ['.conectar input[type="text"]', '.conectar input[type="url"]'].every((s) => minAlto(s) === 44), "F-32");
caso("F-32: la regla va dentro de @media (pointer: coarse) y no fuera", !base('.conectar input[type="text"]').some((r) => prop(r, "min-height") !== null) && !base('.conectar input[type="url"]').some((r) => prop(r, "min-height") !== null), "F-32");
caso("F-32: la regla nueva no usa colores fijos ni !important", !/min-height: 44px[^}]*(!important|#[0-9a-fA-F]{3,8}\b)/.test(css.slice(css.indexOf('.conectar input[type="text"], .conectar input[type="url"] { min-height'))) , "F-32");

// E-05: un solo escucha `pointerdown` por documento, con un DOM mínimo simulado
let DOC = null;
class Nodo {
  constructor(tag, texto) { this.tag = tag; this.nodeType = texto === undefined ? 1 : 3; this.hijos = []; this.attrs = {}; this.hidden = false; this.style = {}; this.offsetWidth = 0; this.offsetHeight = 0; this.ownerDocument = DOC; this.escuchas = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "hidden") this.hidden = true; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get classList() { const c = (this.attrs.class || "").split(/\s+/); return { contains: (x) => c.includes(x) }; }
  append(...n) { this.hijos.push(...n); }
  replaceChildren(...n) { this.hijos = [...n]; }
  contains(n) { return n === this || this.hijos.some((x) => x.contains && x.contains(n)); }
  querySelectorAll(sel) { const clase = sel.replace(/^\./, ""); const out = []; const rec = (n) => { for (const x of n.hijos || []) { if (x.nodeType === 1) { if (x.classList.contains(clase)) out.push(x); rec(x); } } }; rec(this); return out; }
  addEventListener(t, f, o) { this.escuchas.push({ t, f, once: !!(o && o.once) }); }
  removeEventListener(t, f) { this.escuchas = this.escuchas.filter((e) => !(e.t === t && e.f === f)); }
}
DOC = new Nodo("#document");
DOC.createElement = (t) => new Nodo(t);
DOC.createElementNS = (_, t) => new Nodo(t);
DOC.createTextNode = (t) => new Nodo("#text", String(t));
const disparar = (n, tipo, ev) => { for (const e of [...n.escuchas]) if (e.t === tipo) { if (e.once) n.removeEventListener(tipo, e.f); e.f(ev); } };
const buscar = (n, pred, out = []) => { for (const x of n.hijos || []) { if (x.nodeType === 1) { if (pred(x)) out.push(x); buscar(x, pred, out); } } return out; };
globalThis.document = DOC;
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ contentRect: { width: 600 } }]); } };
const { grafica } = await import("../sitio/graficas.js");
const datos = { x: ["a", "b", "c"], series: [{ nombre: "uno", valores: [1, 2, 3] }], titulo: "prueba" };
const armar = () => { const raiz = grafica(datos, "linea"); const svg = buscar(raiz, (n) => n.tag === "svg")[0]; const tip = buscar(raiz, (n) => n.classList.contains("tip"))[0]; const zonas = buscar(svg, (n) => n.classList.contains("zona")); return { svg, tip, zonas }; };
const dedo = { pointerType: "touch" }, raton = { pointerType: "mouse" };
const pd = () => DOC.escuchas.filter((e) => e.t === "pointerdown").length;
{
  const g = armar();
  caso("E-05: la gráfica de prueba arma sus tres zonas de lectura y su valor oculto", g.zonas.length === 3 && g.tip.hidden === true);
  disparar(g.zonas[0], "pointerenter", {});
  caso("E-05: al entrar a una zona el valor se muestra", g.tip.hidden === false);
  disparar(g.zonas[0], "pointerleave", dedo);
  caso("E-05: una salida con el dedo deja un solo escucha pointerdown en el documento y el valor visible", pd() === 1 && g.tip.hidden === false, "E-05");
  disparar(g.zonas[1], "pointerleave", dedo);
  caso("E-05: dos salidas seguidas con el dedo dejan un solo escucha", pd() === 1, "E-05");
  for (let i = 0; i < 5; i++) disparar(g.zonas[i % 3], "pointerleave", dedo);
  caso("E-05: siete salidas seguidas con el dedo siguen dejando un solo escucha", pd() === 1, "E-05");
  disparar(DOC, "pointerdown", { target: g.zonas[2] });
  caso("E-05: tocar una zona de la misma gráfica consume el escucha y deja el valor visible", pd() === 0 && g.tip.hidden === false, "E-05");
  disparar(g.zonas[0], "pointerleave", dedo);
  disparar(DOC, "pointerdown", { target: new Nodo("div") });
  caso("E-05: tocar fuera oculta el valor y no deja escuchas", g.tip.hidden === true && pd() === 0, "E-05");
  disparar(g.zonas[0], "pointerenter", {});
  disparar(g.zonas[0], "pointerleave", raton);
  caso("E-05: con el ratón el valor se oculta al salir y no se agrega escucha", g.tip.hidden === true && pd() === 0, "E-05");
  disparar(g.zonas[0], "pointerleave", dedo);
  disparar(DOC, "pointerdown", { target: new Nodo("div") });
  caso("E-05: un escucha ya consumido no se acumula con el siguiente", pd() === 0, "E-05");
}
{
  const a = armar(), b = armar();
  disparar(a.zonas[0], "pointerenter", {});
  disparar(a.zonas[0], "pointerleave", dedo);
  disparar(b.zonas[1], "pointerenter", {});
  disparar(b.zonas[1], "pointerleave", dedo);
  caso("E-05: con dos gráficas, salir de la segunda deja un solo escucha en el documento", pd() === 1, "E-05");
  caso("E-05: con dos gráficas, el valor de la primera se oculta y el de la segunda queda", a.tip.hidden === true && b.tip.hidden === false, "E-05");
  disparar(DOC, "pointerdown", { target: new Nodo("div") });
  caso("E-05: tocar fuera oculta el de la segunda y no deja escuchas", b.tip.hidden === true && pd() === 0, "E-05");
}
caso("E-05: graficas.js quita el escucha anterior con removeEventListener y guarda uno por documento", /escuchaFuera = new WeakMap\(\)/.test(graficas) && /removeEventListener\("pointerdown"/.test(graficas) && /\{ once: true \}/.test(graficas), "E-05");
caso("E-05: graficas.js no usa innerHTML, eval ni almacenamiento", !/innerHTML|eval\(|new Function|localStorage|sessionStorage/.test(graficas), "E-05");

// ---- salida ----
let pasan = 0, fallan = 0;
for (const c of casos) {
  if (c.pasa) pasan++;
  else { fallan++; console.log("FALLA" + (c.fx ? " (" + c.fx + ")" : "") + ":", c.nombre); }
}
const conFalla = new Set(casos.filter((c) => c.fx).map((c) => c.fx));
const cerradas = [...conFalla].filter((f) => casos.filter((c) => c.fx === f).every((c) => c.pasa));
console.log("fallas con todos sus casos en verde: " + cerradas.length + " de " + conFalla.size + " (" + cerradas.join(", ") + ")");
console.log("r48c: " + pasan + " de " + casos.length + " casos pasan" + (fallan ? "; fallan " + fallan : "") + ".");
process.exit(fallan ? 1 : 0);
