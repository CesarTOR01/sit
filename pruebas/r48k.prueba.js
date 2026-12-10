// Pruebas del relleno del cuerpo con la franja de "Ver como" (r48k), sin navegador ni red: node pruebas/r48k.prueba.js
// Cubre rellenoParaFranja y observarAlto (vercomo.js) con un ResizeObserver y un elemento simulados, el texto de estilo.css y de app.js,
// y ponerFranja de app.js ejecutada en un contexto aislado (node:vm) con un documento simulado. Sólo datos inventados.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { rellenoParaFranja, observarAlto, textoFranja } from "../sitio/vercomo.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = (r) => readFileSync(new URL(r, import.meta.url), "utf8");
const veces = (texto, re) => (texto.match(re) || []).length;

/* ---- rellenoParaFranja ---- */
igual(rellenoParaFranja(113), 121, "113 da 121 (techo más 8)");
igual(rellenoParaFranja(143.2), 152, "143.2 da 152 (techo más 8)");
igual(rellenoParaFranja(0), 8, "0 da 8");
igual(rellenoParaFranja(113, 4), 117, "una holgura distinta");
igual(rellenoParaFranja(113, 0), 113, "holgura 0");
igual(rellenoParaFranja(5000), 608, "5000 se limita a 600 más 8");
igual(rellenoParaFranja(600), 608, "600 justo");
igual(rellenoParaFranja(600.4), 608, "600.4 también se limita");
igual([162, 181, 200].map(a => rellenoParaFranja(a)), [170, 189, 208], "los altos medidos a 375 px");
igual([113, 113].map(a => rellenoParaFranja(a)), [121, 121], "los altos medidos a 768 y 1280 px");
igual(Number.isInteger(rellenoParaFranja(143.2, 4.5)), true, "el resultado es entero aunque la holgura no lo sea");
igual(rellenoParaFranja(100, "x"), 108, "una holgura que no es número vale 8");
igual(rellenoParaFranja(100, -3), 108, "una holgura negativa vale 8");
igual(rellenoParaFranja(100, NaN), 108, "una holgura NaN vale 8");
igual(["113", "", "abc", NaN, Infinity, -Infinity, -1, undefined, null, {}, [], true].map(a => rellenoParaFranja(a)), Array(12).fill(null), "texto, NaN, Infinity, negativo, undefined y otros tipos dan null");
igual(rellenoParaFranja(), null, "sin argumento da null");

/* ---- observarAlto con un ResizeObserver y un elemento simulados ---- */
class ROFalso {
  static instancias = [];
  constructor(cb) { this.cb = cb; this.observados = []; this.desconexiones = 0; ROFalso.instancias.push(this); }
  observe(e) { this.observados.push(e); }
  disconnect() { this.desconexiones++; }
  aviso() { this.cb([]); }
}
const elementoCon = (alto) => ({ alto, llamadas: 0, getBoundingClientRect() { this.llamadas++; return { height: this.alto }; } });
const nuevo = () => { ROFalso.instancias.length = 0; };

{
  nuevo();
  const el = elementoCon(113), aplicados = [];
  const o = observarAlto(el, r => aplicados.push(r), ROFalso);
  igual([el.llamadas, aplicados], [1, [121]], "mide una vez al empezar y aplica 121");
  igual([ROFalso.instancias.length, ROFalso.instancias[0].observados.length, ROFalso.instancias[0].observados[0] === el], [1, 1, true], "crea un observador sobre el elemento");
  el.alto = 143.2; ROFalso.instancias[0].aviso();
  igual([el.llamadas, aplicados], [2, [121, 152]], "cada aviso vuelve a medir y a aplicar");
  el.alto = 200; ROFalso.instancias[0].aviso(); ROFalso.instancias[0].aviso();
  igual([el.llamadas, aplicados.slice(2)], [4, [208, 208]], "dos avisos, dos mediciones");
  igual(typeof o.desconectar, "function", "devuelve { desconectar }");
  o.desconectar();
  igual(ROFalso.instancias[0].desconexiones, 1, "desconectar desconecta el observador");
  o.desconectar();
  igual(ROFalso.instancias[0].desconexiones, 1, "llamarla dos veces desconecta una sola vez");
  el.alto = 50; ROFalso.instancias[0].aviso();
  igual([el.llamadas, aplicados.length], [4, 4], "un aviso que llega después de desconectar no mide ni aplica");
}
{
  nuevo();
  const el = elementoCon(113), aplicados = [];
  const o = observarAlto(el, r => aplicados.push(r), null);
  igual([el.llamadas, aplicados, ROFalso.instancias.length], [1, [121], 0], "sin RO (null) mide una vez y no crea observador");
  igual(typeof o.desconectar, "function", "sin RO devuelve { desconectar }");
  o.desconectar(); o.desconectar();
  igual(aplicados, [121], "sin RO desconectar no hace nada (ni aplica)");
  const o2 = observarAlto(el, r => aplicados.push(r), "no es función");
  igual([aplicados.length, typeof o2.desconectar], [2, "function"], "un RO que no es función se trata como ausente");
}
{
  nuevo();
  const aplicados = [];
  for (const alto of [NaN, -5, Infinity, "113", undefined, null]) observarAlto(elementoCon(alto), r => aplicados.push(r), ROFalso);
  igual([aplicados, ROFalso.instancias.length], [[], 6], "un alto no válido no llama aplicar (y el observador queda activo)");
  const el = elementoCon(NaN), ap = [];
  observarAlto(el, r => ap.push(r), ROFalso);
  el.alto = 120; ROFalso.instancias[ROFalso.instancias.length - 1].aviso();
  igual(ap, [128], "cuando el alto pasa a valer, el aviso aplica");
}
{
  nuevo();
  const ap = [];
  let o = null, lanzo = false;
  try { o = observarAlto({}, r => ap.push(r), ROFalso); } catch (_) { lanzo = true; }
  igual([lanzo, ap, typeof (o && o.desconectar)], [false, [], "function"], "un elemento sin getBoundingClientRect no lanza ni aplica");
  let lanzo2 = false;
  try { observarAlto(null, r => ap.push(r), ROFalso).desconectar(); observarAlto(undefined, undefined, ROFalso); } catch (_) { lanzo2 = true; }
  igual(lanzo2, false, "elemento nulo o aplicar ausente no lanzan");
  let lanzo3 = false;
  try { observarAlto({ getBoundingClientRect() { throw new Error("x"); } }, r => ap.push(r), ROFalso).desconectar(); } catch (_) { lanzo3 = true; }
  igual([lanzo3, ap], [false, []], "una medición que lanza no lanza hacia afuera");
  class ROQueLanza { constructor() { throw new Error("x"); } }
  let lanzo4 = false, aplicadoSinRO = [];
  try { const o4 = observarAlto(elementoCon(100), r => aplicadoSinRO.push(r), ROQueLanza); o4.desconectar(); } catch (_) { lanzo4 = true; }
  igual([lanzo4, aplicadoSinRO], [false, [108]], "un observador que no se puede crear deja la medición única");
}

/* ---- texto de estilo.css ---- */
const css = leer("../sitio/estilo.css");
igual(veces(css, /body\.con-franja \{/g), 2, "estilo.css: dos reglas body.con-franja (base y ≤440 px)");
igual(/\nbody\.con-franja \{ padding-bottom: var\(--alto-franja, calc\(88px \+ env\(safe-area-inset-bottom, 0px\)\)\); \}/.test(css), true, "estilo.css: la regla base usa var(--alto-franja, con respaldo de 88 px");
igual(/@media \(max-width: 440px\) \{[^\n]*body\.con-franja \{ padding-bottom: var\(--alto-franja, calc\(152px \+ env\(safe-area-inset-bottom, 0px\)\)\); \}/.test(css), true, "estilo.css: la regla de ≤440 px usa var(--alto-franja, con respaldo de 152 px");
igual(veces(css, /var\(--alto-franja,/g), 2, "estilo.css: --alto-franja sólo se lee en esas dos reglas");
igual(/padding-bottom: calc\((88|152)px/.test(css), false, "estilo.css: no queda el relleno fijo viejo");
igual(veces(css, /!important/g), 4, "estilo.css: sin !important nuevo (los 4 de siempre)");
igual(/\.franja-vercomo \{[^}]*position: fixed/.test(css) && /@media \(max-width: 440px\) \{[^\n]*\.franja-vercomo/.test(css), true, "estilo.css: la franja sigue fija y su regla de ≤440 px sigue en una línea");

/* ---- texto de app.js ---- */
const app = leer("../sitio/app.js");
igual(/import \{[^}]*\bobservarAlto\b[^}]*\} from "\.\/vercomo\.js";/.test(app), true, "app.js: importa observarAlto de vercomo.js");
igual(veces(app, /observarAlto\(/g), 1, "app.js: observarAlto se llama en un solo lugar");
igual(veces(app, /setProperty\("--alto-franja"/g), 1, "app.js: setProperty(\"--alto-franja\" presente, una vez");
igual(veces(app, /removeProperty\("--alto-franja"/g), 1, "app.js: removeProperty(\"--alto-franja\" presente, una vez");
igual(veces(app, /setAttribute\("style"/g), 0, "app.js: ningún setAttribute(\"style\"");
igual(veces(app, /innerHTML|insertAdjacentHTML/g), 0, "app.js: ningún innerHTML");
igual(veces(app, /class: "franja-vercomo"/g), 1, "app.js: un solo lugar crea la franja");
igual(/new ResizeObserver|\.style\.cssText|<style/.test(app), false, "app.js: no crea observadores por su cuenta ni usa cssText ni etiquetas style");
{
  const iF = app.indexOf("function ponerFranja()"), fF = app.indexOf("function olvidarVerComo");
  igual(iF > 0 && fF > iF, true, "app.js: ponerFranja está antes de olvidarVerComo");
  const cuerpo = app.slice(iF, fF);
  igual(/desconectar\(\)/.test(cuerpo) && /--alto-franja/.test(cuerpo) && !/safe-area-inset/.test(cuerpo), true, "ponerFranja: desconecta, usa --alto-franja y no suma la zona segura");
}
const vc = leer("../sitio/vercomo.js");
igual(/\bdocument\b|\bwindow\b|fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|console\.|innerHTML/.test(vc), false, "vercomo.js: sigue sin DOM, red ni almacenamiento");
igual((vc.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), ["./acceso.js", "./gerencias.js"], "vercomo.js: sigue dependiendo sólo de acceso.js y gerencias.js");

/* ---- ponerFranja de app.js, ejecutada con un documento simulado ---- */
function escenario(RO) {
  const bitacora = [];
  const clases = new Set();
  const propiedades = {};
  const hijosBody = [];
  const body = {
    classList: { toggle(c, on) { if (on) clases.add(c); else clases.delete(c); } },
    style: {
      setProperty(k, v) { propiedades[k] = v; bitacora.push(["set", k, v]); },
      removeProperty(k) { delete propiedades[k]; bitacora.push(["quitar", k]); },
    },
    append(e) { hijosBody.push(e); },
  };
  const franjas = [];
  const h = (tag, attrs, ...hijos) => {
    const e = {
      tag, attrs, hijos, alto: 143, reemplazos: 0, quitada: false,
      getBoundingClientRect() { return { height: this.alto }; },
      replaceChildren(...n) { this.hijos = n; this.reemplazos++; },
      remove() { this.quitada = true; const i = hijosBody.indexOf(this); if (i >= 0) hijosBody.splice(i, 1); },
    };
    if (attrs && attrs.class === "franja-vercomo") franjas.push(e);
    return e;
  };
  const iF = app.indexOf("function ponerFranja()"), fF = app.indexOf("function olvidarVerComo");
  const contexto = vm.createContext({
    document: { body },
    h, textoFranja, volverAMiVista() {},
    observarAlto: (el, ap) => observarAlto(el, ap, RO),
  });
  vm.runInContext("let vistaComo = null, franja = null, observadorFranja = null, inicioSim = null;\n" + app.slice(iF, fF) +
    "\nglobalThis.__f = { ponerFranja, poner(v) { vistaComo = v; ponerFranja(); }, estado() { return { franja, observadorFranja }; } };", contexto);
  return { f: contexto.__f, clases, propiedades, hijosBody, franjas, bitacora };
}
{
  nuevo();
  const e = escenario(ROFalso);
  e.f.poner(["Comercial"]);
  igual([e.clases.has("con-franja"), e.hijosBody.length, e.franjas.length, ROFalso.instancias.length], [true, 1, 1, 1], "con vista simulada: clase puesta, una franja, un observador");
  igual(e.propiedades, { "--alto-franja": "151px" }, "el relleno es el alto medido (143) más 8, en px y por la API de estilo");
  e.f.poner(["Comercial"]); e.f.poner(["Finanzas", "cartera"]); e.f.poner(["Comercial"]);
  igual([e.franjas.length, e.hijosBody.length, ROFalso.instancias.length, e.franjas[0].reemplazos], [1, 1, 1, 4], "llamarla varias veces no acumula franjas ni observadores; el contenido se reemplaza");
  e.franjas[0].alto = 200; ROFalso.instancias[0].aviso();
  igual(e.propiedades["--alto-franja"], "208px", "el observador sigue valiendo tras reemplazar el contenido: 200 da 208 px");
  e.franjas[0].alto = 113; ROFalso.instancias[0].aviso();
  igual(e.propiedades["--alto-franja"], "121px", "al cambiar de ancho la franja baja a 113 y el relleno a 121 px");
  e.f.poner(null);
  igual([ROFalso.instancias[0].desconexiones, e.clases.has("con-franja"), e.franjas[0].quitada, "--alto-franja" in e.propiedades, e.f.estado().observadorFranja], [1, false, true, false, null], "al quitar la franja: desconecta, quita la clase, la franja y la propiedad");
  ROFalso.instancias[0].aviso();
  igual("--alto-franja" in e.propiedades, false, "un aviso tardío del observador viejo no vuelve a poner la propiedad");
  e.f.poner(["Calidad"]);
  igual([e.franjas.length, ROFalso.instancias.length, e.propiedades["--alto-franja"]], [2, 2, "151px"], "una franja nueva trae un observador nuevo y su propio relleno");
  igual(ROFalso.instancias[0].desconexiones, 1, "el observador viejo no se vuelve a desconectar");
  e.f.poner(null); e.f.poner(null);
  igual([ROFalso.instancias[1].desconexiones, ROFalso.instancias.length], [1, 2], "quitar dos veces desconecta una sola vez y no crea observadores");
}
{
  nuevo();
  const e = escenario(ROFalso);
  e.f.poner(null);
  igual([e.hijosBody.length, ROFalso.instancias.length, e.bitacora], [0, 0, [["quitar", "--alto-franja"]]], "sin vista simulada desde el principio: no hay franja ni observador, sólo se borra la propiedad");
}
{
  const e = escenario(null);
  e.f.poner(["Comercial"]);
  igual(e.propiedades, { "--alto-franja": "151px" }, "sin ResizeObserver mide una vez y aplica el relleno");
  e.f.poner(["Comercial"]); e.f.poner(null);
  igual(["--alto-franja" in e.propiedades, e.franjas[0].quitada], [false, true], "sin ResizeObserver también limpia al quitar la franja");
}

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "r48k: " + ok + " de " + ok + " pruebas bien");
process.exit(mal ? 1 : 0);
