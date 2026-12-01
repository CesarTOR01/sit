// Pruebas del diagnóstico del navegador, sin navegador ni red: node pruebas/diagnostico.prueba.js
// Usa la descompresión, la huella y el CSS simulado; la descompresión real es la de node.
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { medir, veredicto, versionDe, ESTILOS, MENSAJE_SI, MENSAJE_NO, AYUDA_NO } from "../sitio/diagnostico.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");

const memoria = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
// un entorno completo con las APIs reales de node; cada prueba le quita o le rompe una pieza
const entorno = (cambios = {}) => ({
  DecompressionStream, Blob, Response, TextDecoder, TextEncoder, atob: globalThis.atob, crypto: webcrypto,
  localStorage: memoria(), sessionStorage: memoria(),
  fetch: async () => ({ ok: true, status: 200 }),
  CSS: { supports: () => true },
  ...cambios,
});
const por = async (g, url) => Object.fromEntries((await medir(g, url)).map(r => [r.id, r.ok]));
const TODO_SI = { descompresion: true, sha256: true, almacenamiento: true, lectura: true, estilos: true };

/* ---- todo funciona ---- */
igual(await por(entorno()), TODO_SI, "un navegador completo: las cinco comprobaciones dan sí");
{
  const r = await medir(entorno());
  igual(r.map(x => x.id), ["descompresion", "sha256", "almacenamiento", "lectura", "estilos"], "orden y nombres de las comprobaciones");
  igual(r.every(x => typeof x.titulo === "string" && x.titulo && x.detalle === "Funciona."), true, "cada una trae título y detalle");
  igual(veredicto(r), { ok: true, titulo: MENSAJE_SI, fallan: [] }, "veredicto: sí");
}

/* ---- una pieza que falta o falla ---- */
const sin = async (cambios, id, nombre) => {
  const esperado = { ...TODO_SI, [id]: false };
  igual(await por(entorno(cambios)), esperado, nombre);
  const r = await medir(entorno(cambios));
  igual(veredicto(r).ok === false && veredicto(r).titulo === MENSAJE_NO && veredicto(r).fallan.length === 1, true, nombre + ": el veredicto es no y nombra una sola falla");
  igual(r.find(x => x.id === id).detalle.length > 20 && r.find(x => x.id === id).detalle !== "Funciona.", true, nombre + ": el detalle dice qué pasó");
};
await sin({ DecompressionStream: undefined }, "descompresion", "sin DecompressionStream");
await sin({ DecompressionStream: class { constructor() { throw new Error("no gzip"); } } }, "descompresion", "DecompressionStream que lanza");
await sin({ DecompressionStream: class extends TransformStream { constructor() { super({ transform(c, k) { k.enqueue(new TextEncoder().encode("otra cosa")); } }); } } }, "descompresion", "descompresión con resultado distinto");
await sin({ crypto: undefined }, "sha256", "sin crypto");
await sin({ crypto: {} }, "sha256", "crypto sin subtle");
await sin({ crypto: { subtle: { digest: async () => new Uint8Array(32).buffer } } }, "sha256", "huella distinta de la esperada");
await sin({ crypto: { subtle: { digest: async () => { throw new Error("x"); } } } }, "sha256", "digest que lanza");
await sin({ localStorage: undefined }, "almacenamiento", "sin localStorage");
await sin({ sessionStorage: undefined }, "almacenamiento", "sin sessionStorage");
await sin({ localStorage: { getItem() { return null; }, setItem() { throw new Error("cuota"); }, removeItem() {} } }, "almacenamiento", "setItem que lanza (navegación privada)");
await sin({ sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} } }, "almacenamiento", "almacenamiento que no guarda");
await sin({ fetch: undefined }, "lectura", "sin fetch");
await sin({ fetch: async () => { throw new TypeError("sin red"); } }, "lectura", "fetch que falla por red");
await sin({ fetch: async () => ({ ok: false, status: 503 }) }, "lectura", "fetch con error del servidor");
await sin({ fetch: async () => null }, "lectura", "fetch sin respuesta");
await sin({ CSS: undefined }, "estilos", "sin CSS.supports");
await sin({ CSS: {} }, "estilos", "CSS sin supports");
for (const [nombre, prueba] of ESTILOS) {
  const key = Array.isArray(prueba) ? prueba[0] + ":" + prueba[1] : prueba;
  await sin({ CSS: { supports: (...a) => (a.length === 2 ? a[0] + ":" + a[1] : a[0]) !== key } }, "estilos", "sin " + nombre);
}
igual(ESTILOS.map(e => e[0]), ["altura dinámica de pantalla", "selector :has", "selector :focus-visible", "accent-color", "color-mix"], "los estilos que usa el sitio");
{
  const r = await medir(entorno({ CSS: { supports: (...a) => a[0] !== "selector(:has(a))" } }));
  igual(r.find(x => x.id === "estilos").detalle, "Faltan estilos que usa el sitio: selector :has.", "el detalle nombra los estilos que faltan");
}

/* ---- varias fallas y entradas raras ---- */
{
  const r = await medir(entorno({ DecompressionStream: undefined, crypto: undefined }));
  igual(veredicto(r).fallan, ["Descomprimir archivos", "Huella de seguridad (SHA-256)"], "dos fallas: las dos se nombran");
}
igual(veredicto([]).ok, false, "sin resultados no hay sí");
igual(veredicto(undefined).ok, false, "veredicto sin lista: no");
igual(veredicto([{ id: "x", titulo: "t", ok: true }]).ok, false, "una lista incompleta no da sí");
igual((await medir({})).every(r => r.ok === false), true, "un entorno vacío: todo no, sin lanzar");
{
  let pedido = null;
  await medir(entorno({ fetch: async (u, o) => { pedido = [u, o]; return { ok: true }; } }), "diagnostico.html");
  igual(pedido, ["diagnostico.html", { cache: "no-store" }], "la lectura es del propio sitio, sin caché");
}
igual(AYUDA_NO.includes("Actualización de software") && !/TI\b|soporte técnico/.test(AYUDA_NO), true, "la ayuda dice cómo actualizar y no manda a nadie de la empresa");

/* ---- versión de Safari y del sistema ---- */
igual(versionDe("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"), "Safari 17.4 · iPadOS 17.4", "Safari de iPad");
igual(versionDe("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.1 Safari/605.1.15"), "Safari 16.1", "Safari de escritorio: sólo la versión de Safari");
igual(versionDe("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36"), null, "otro navegador: sin versión");
igual([versionDe(""), versionDe(null), versionDe(undefined), versionDe(5)], [null, null, null, null], "entradas que no son texto");

/* ---- la descompresión real de node con los bytes de la muestra ---- */
{
  const sinDS = entorno({ DecompressionStream: undefined });
  igual((await medir(sinDS)).find(r => r.id === "descompresion").ok, false, "(control) sin la API no hay sí aunque los bytes sean buenos");
  igual((await medir(entorno())).find(r => r.id === "descompresion").ok, true, "los bytes de la muestra se descomprimen con la API real a SIT-OK");
}

/* ---- estático ---- */
const html = leer("../sitio/diagnostico.html"), js = leer("../sitio/diagnostico.js"), pag = leer("../sitio/diagnostico_pagina.js"), css = leer("../sitio/estilo.css");
const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "";
const directiva = nombre => { const d = csp.split(";").map(s => s.trim()).find(s => s.startsWith(nombre + " ")); return d ? d.slice(nombre.length + 1).split(/\s+/) : null; };
igual([directiva("default-src"), directiva("script-src"), directiva("style-src"), directiva("connect-src"), directiva("base-uri"), directiva("form-action")], [["'self'"], ["'self'"], ["'self'"], ["'self'"], ["'none'"], ["'none'"]], "CSP: todo del propio sitio, sin red de Microsoft ni SharePoint");
igual(/unsafe-inline|unsafe-eval/.test(csp), false, "CSP: ni 'unsafe-inline' ni 'unsafe-eval'");
igual(/<script(?![^>]*\bsrc=)[^>]*>/.test(html) || /\son[a-z]+\s*=|\sstyle\s*=|<style[\s>]/.test(html), false, "la página: sin script, manejador ni style en línea");
igual([...html.matchAll(/<script[^>]*src="([^"]*)"/g)].map(m => m[1]), ["diagnostico_pagina.js"], "un solo script, del propio sitio");
igual(/https?:\/\//.test(html + js + pag), false, "ninguna dirección absoluta en la página ni en sus módulos");
igual(/innerHTML|insertAdjacentHTML|eval\(|new Function|document\.write|window\.open|XMLHttpRequest|WebSocket|sendBeacon/.test(js + pag), false, "sin HTML crudo, eval, ventanas ni otras salidas de red");
igual(/localStorage|sessionStorage|document\.cookie|indexedDB/.test(pag), false, "la página no guarda nada (sólo el módulo prueba el almacenamiento y borra su clave)");
igual((js.match(/fetch\(|g\.fetch/g) || []).length, 2, "una sola lectura de red, de un archivo propio");
igual(/password|secret|token|apikey|bearer|@[A-Za-z0-9.-]+\.[a-z]{2,}|sharepoint|microsoft/i.test(html + js + pag), false, "sin credenciales, correos, rutas ni dominios de la empresa");
igual(/^import .* from "(.*)";$/gm.test(pag) && (pag.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]).join() === "./diagnostico.js", true, "la página sólo importa diagnostico.js");
igual(js.includes("import "), false, "diagnostico.js no importa nada");
igual(/<h1>Diagnóstico<\/h1>/.test(html) && /aria-live="polite"/.test(html) && /<noscript>/.test(html), true, "título, región viva y aviso sin JavaScript");
{
  const bloque = css.slice(css.indexOf("/* diagnóstico del navegador"));
  igual(bloque.length > 300 && !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(bloque), true, "estilo.css: el diagnóstico usa sólo los tokens del tema");
  igual(/\.diag-item \{[^}]*min-height: 44px/.test(bloque) && /\.diag-veredicto \{[^}]*font-size: 28px/.test(bloque), true, "estilo.css: veredicto grande y renglones de 44 px");
}

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "diagnostico: " + ok + " de " + ok + " pruebas bien");
process.exit(mal ? 1 : 0);
