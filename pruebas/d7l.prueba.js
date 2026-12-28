// Pruebas del cableado de la descarga (d7l), sin navegador ni red: node pruebas/d7l.prueba.js
// El relevo de marco.html se ejecuta en un contexto aislado con ventanas simuladas; el atendedor de la página de arriba (descarga_ver.js)
// con funciones simuladas. Datos inventados.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { crearAtendedor, entregarArchivo, activarDescarga, ORIGEN_MARCO } from "../sitio/descarga_ver.js";
import { ESPERA_MS, MAX_DESCARGAS } from "../sitio/descarga.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const NOMBRE = "Facturacion_bruta_Ejemplo_1.xlsx";
const zip = n => { const b = new Uint8Array(n); b[0] = 0x50; b[1] = 0x4b; b[2] = 0x03; b[3] = 0x04; return b.buffer; };
const bueno = (extra = {}) => ({ sit: "descarga", nombre: NOMBRE, tipo: XLSX, bytes: zip(100), ...extra });

const marcoHtml = leer("../sitio/marco.html"), descargaJs = leer("../sitio/descarga.js"), verJs = leer("../sitio/ver.js"), verHtml = leer("../sitio/ver.html"), verMod = leer("../sitio/descarga_ver.js");

/* ---- la copia de descarga.js dentro de marco.html es idéntica al módulo (sin export) ---- */
const copia = descargaJs.replace(/^export /gm, "").replace(/\n+$/, "").split("\n").map(l => (l ? "  " + l : l)).join("\n");
igual(marcoHtml.includes(copia), true, "marco.html: la copia en línea de descarga.js es idéntica al módulo");
igual((marcoHtml.match(/inicio: copia de descarga\.js/g) || []).length, 1, "marco.html: una sola copia");
igual(/^import |^export /m.test(copia), false, "la copia no importa ni exporta");

/* ---- marco.html: política y estática ---- */
const pol = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(marcoHtml) || [])[1];
igual(pol, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:", "marco.html: la política no cambió");
igual(/<script[^>]*\ssrc=|\bimport\s*\(|fetch\(|XMLHttpRequest|localStorage|eval\(|new Function/.test(marcoHtml), false, "marco.html: no carga ni toca red ni almacenamiento");
igual(/descarga_listo/.test(marcoHtml) && /respuestaListo\(\)/.test(marcoHtml), true, "marco.html: reenvía descarga_listo");
igual(/\{ sit: "descarga_listo" \}/.test(marcoHtml.slice(marcoHtml.indexOf("---- fin de la copia"))), false, "marco.html: fuera de la copia nunca arma descarga_listo por su cuenta");

/* ---- relevo de marco.html en un contexto aislado ---- */
function montarMarco({ aislado = true, conPadre = true } = {}) {
  const guion = /<script>\n([\s\S]*?)\n<\/script>/.exec(marcoHtml)[1];
  const escuchas = [], arriba = [], adentro = [];
  const padre = { postMessage: (m, o, t) => arriba.push({ m, o, t }) };
  const interior = { postMessage: (m, o) => adentro.push({ m, o }) };
  const f = { contentWindow: interior, addEventListener: () => {}, srcdoc: "" };
  const ctx = { document: { getElementById: () => f }, addEventListener: (t, fn) => { if (t === "message") escuchas.push(fn); }, self: { origin: aislado ? "null" : "https://x.test" }, console };
  ctx.parent = conPadre ? padre : ctx;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(guion, ctx);
  // un mensaje real llega con sus objetos hechos en el mundo del que recibe (clon estructurado): se rehacen en el contexto aislado
  const aMundo = vm.runInContext("(function (s) { var o = {}; for (var k in s) o[k] = s[k]; return o; })", ctx);
  const dar = (origen, datos) => escuchas.forEach(fn => fn({ source: origen === "padre" ? padre : origen === "interior" ? interior : origen,
    data: datos !== null && typeof datos === "object" && !Array.isArray(datos) ? aMundo(datos) : datos }));
  return { escuchas, arriba, adentro, dar, f, interior, padre };
}
{
  const m = montarMarco();
  igual(m.escuchas.length, 2, "relevo: dos escuchas (la de la página de arriba y la del marco interior)");
  // del tablero hacia arriba
  m.dar("interior", { sit: "descarga_ping" });
  igual(m.arriba.map(x => x.m), [{ sit: "descarga_ping" }], "ping del interior sube como ping");
  m.dar("interior", { sit: "descarga_ping", extra: 1 });
  m.dar("interior", { sit: "descarga_listo" });
  m.dar("interior", { sit: "descarga_ok" });
  m.dar("interior", "texto"); m.dar("interior", null); m.dar("interior", [1, 2]);
  igual(m.arriba.length, 1, "del interior no sube nada que no sea el ping exacto o una descarga válida");
  const b = zip(200);
  m.dar("interior", bueno({ bytes: b }));
  igual(m.arriba.length, 2, "una descarga válida sube");
  igual(m.arriba[1].m.sit === "descarga" && m.arriba[1].m.nombre === NOMBRE && m.arriba[1].m.tipo === XLSX && m.arriba[1].m.bytes.byteLength === 200, true, "sube con los mismos valores");
  igual(Object.keys(m.arriba[1].m), ["sit", "nombre", "tipo", "bytes"], "sube un objeto nuevo con sólo cuatro claves");
  igual(m.arriba[1].o, "*", "destino: la página que lo contiene (origen no conocible desde el sandbox)");
  igual(m.arriba[1].t.length === 1 && m.arriba[1].t[0] === m.arriba[1].m.bytes, true, "los bytes se transfieren");
  for (const malo of [bueno({ nombre: "../x.xlsx" }), bueno({ nombre: "Otro.xlsx" }), bueno({ tipo: "text/html" }), bueno({ bytes: new Uint8Array(10).buffer }), bueno({ bytes: new ArrayBuffer(0) }),
    bueno({ bytes: new ArrayBuffer(1024 * 1024 + 1) }), bueno({ bytes: new Uint8Array(zip(10)) }), { ...bueno(), extra: 1 }, { sit: "descarga" }, bueno({ sit: "descarga2" })])
    m.dar("interior", malo);
  igual(m.arriba.length, 2, "descargas inválidas no suben");
  // de otras ventanas no sube nada
  m.dar({}, bueno()); m.dar(null, bueno()); m.dar(undefined, { sit: "descarga_ping" });
  igual(m.arriba.length, 2, "de una ventana que no es el marco interior no sube nada");
  // de arriba hacia el tablero
  m.dar("padre", { sit: "descarga_listo" });
  m.dar("padre", { sit: "descarga_ok" });
  igual(m.adentro.map(x => x.m), [{ sit: "descarga_listo" }, { sit: "descarga_ok" }], "lo que manda la página de arriba baja al tablero");
  m.dar("padre", { sit: "descarga_listo", x: 1 }); m.dar("padre", { sit: "descarga_ping" }); m.dar("padre", { sit: "descarga" }); m.dar("padre", "descarga_listo");
  igual(m.adentro.length, 2, "de arriba sólo baja el listo y el ok exactos");
  m.dar({}, { sit: "descarga_listo" }); m.dar("interior", { sit: "descarga_listo" });
  igual(m.adentro.length, 2, "este marco no contesta listo ni ok por su cuenta ni a pedido de otra ventana");
  m.dar("padre", { sit: "tema", tema: "dark" }); m.dar("padre", { sit: "tablero", html: "<p>x</p>" });
  igual(m.f.srcdoc, "<p>x</p>", "el tablero y el tema siguen llegando como antes");
}
{
  const m = montarMarco({ aislado: false }); igual(m.escuchas.length, 0, "sin origen opaco no pone ninguna escucha");
  const s = montarMarco({ conPadre: false }); igual(s.escuchas.length, 0, "abierto solo no pone ninguna escucha");
}
{
  const m = montarMarco(); m.f.contentWindow = null; m.dar("interior", { sit: "descarga_ping" }); igual(m.arriba.length, 0, "sin marco interior no sube nada");
}

/* ---- atendedor de la página de arriba ---- */
function montarArriba() {
  const marco = {}, ventana = { id: "marco" }, otra = { id: "otra" };
  const envios = [], entregas = [];
  let t = 10000;
  const atender = crearAtendedor({ ventanaMarco: () => ventana, aMarco: m => envios.push(m), ahora: () => t, entregar: (n, ti, b) => entregas.push({ n, ti, b }), mostrar: () => {}, quitar: () => {} });
  const ev = (datos, fuente = ventana, origen = ORIGEN_MARCO) => ({ source: fuente, origin: origen, data: datos });
  return { atender, ventana, otra, envios, entregas, ev, avanzar: ms => { t += ms; } };
}
{
  const a = montarArriba();
  igual(ORIGEN_MARCO, "null", "origen documentado del marco: \"null\"");
  igual(a.atender(a.ev({ sit: "descarga_ping" })), "listo", "el ping se contesta");
  igual(a.envios, [{ sit: "descarga_listo" }], "con descarga_listo");
  igual(a.atender(a.ev({ sit: "descarga_ping" }, a.otra)), "ajeno", "ping de otra ventana: nada");
  igual(a.atender(a.ev({ sit: "descarga_ping" }, a.ventana, "https://evil.test")), "ajeno", "ping con otro origen: nada");
  igual(a.atender(a.ev({ sit: "descarga_ping" }, null)), "ajeno", "ping sin ventana: nada");
  igual(a.atender({ origin: "null", data: { sit: "descarga_ping" } }), "ajeno", "sin source: nada");
  igual(a.envios.length, 1, "sólo el primer ping tuvo respuesta");
  const b = zip(300);
  igual(a.atender(a.ev(bueno({ bytes: b }))), "pendiente", "una descarga válida queda pendiente");
  igual(a.entregas.length, 0, "sin confirmar no se entrega");
  igual(a.atender.confirmar(), "ok", "al confirmar se entrega");
  igual(a.entregas.length === 1 && a.entregas[0].n === NOMBRE && a.entregas[0].ti === XLSX && a.entregas[0].b === b, true, "con nombre, tipo y bytes validados");
  igual(a.envios[1], { sit: "descarga_ok" }, "y se contesta descarga_ok");
  igual(a.atender(a.ev(bueno())), "ritmo", "otra descarga antes de ESPERA_MS: ritmo, sin entregar");
  igual(a.entregas.length, 1, "sin entrega por ritmo");
  igual(a.envios.length, 2, "sin respuesta por ritmo");
  for (let i = 1; i < MAX_DESCARGAS; i++) { a.avanzar(ESPERA_MS); igual(a.atender(a.ev(bueno())), "pendiente", "descarga " + (i + 1) + " permitida"); a.atender.confirmar(); }
  a.avanzar(ESPERA_MS); igual(a.atender(a.ev(bueno())), "cupo", "pasado el cupo por carga de página: rechazo");
  igual(a.entregas.length, MAX_DESCARGAS, "sólo el cupo entregado");
}
{
  const a = montarArriba();
  for (const [datos, motivo] of [[bueno({ nombre: "../a.xlsx" }), "nombre"], [bueno({ tipo: "x" }), "tipo"], [{ sit: "descarga" }, "forma"], [bueno({ bytes: new ArrayBuffer(0) }), "vacio"],
    [bueno({ bytes: new ArrayBuffer(8) }), "firma"], [bueno({ bytes: new ArrayBuffer(1024 * 1024 + 1) }), "tamano"], ["texto", "forma"], [null, "forma"]])
    igual(a.atender(a.ev(datos)), motivo, "descarga inválida: " + motivo);
  igual(a.atender(a.ev(bueno(), a.otra)), "ajeno", "descarga de otra ventana: ajeno");
  igual(a.entregas.length + a.envios.length, 0, "ninguna inválida entrega ni contesta");
  // un rechazo no gasta el cupo ni el ritmo
  igual(a.atender(a.ev(bueno())), "pendiente", "después de rechazos, una válida pasa a la primera");
}
{
  const marcoNulo = crearAtendedor({ ventanaMarco: () => null, aMarco: () => {}, ahora: () => 0, entregar: () => {} });
  igual(marcoNulo({ source: null, origin: "null", data: { sit: "descarga_ping" } }), "ajeno", "sin ventana de marco ni un source null pasa");
  const falla = crearAtendedor({ ventanaMarco: () => ({}), aMarco: () => { throw new Error("x"); }, ahora: () => 0, entregar: () => {} });
  const v = {}; const f2 = crearAtendedor({ ventanaMarco: () => v, aMarco: () => { throw new Error("x"); }, ahora: () => 0, entregar: () => {} });
  igual(f2({ source: v, origin: "null", data: { sit: "descarga_ping" } }), "error", "un fallo al contestar no lanza");
  const g = crearAtendedor({ ventanaMarco: () => v, aMarco: () => {}, ahora: () => 0, entregar: () => { throw new Error("y"); } });
  igual([g({ source: v, origin: "null", data: bueno() }), g.confirmar()], ["pendiente", "error"], "un fallo al entregar no lanza ni contesta ok");
  igual(f2(undefined), "ajeno", "evento vacío: ajeno"); igual(f2(null), "ajeno", "evento nulo: ajeno");
}

/* ---- entregarArchivo con ventana y documento simulados ---- */
{
  const regis = []; let click = 0, revocada = null, espera = null;
  const a = { click: () => click++ };
  const ventana = { URL: { createObjectURL: b => { regis.push(b); return "blob:x/1"; }, revokeObjectURL: u => { revocada = u; } }, Blob: class { constructor(p, o) { this.p = p; this.o = o; } }, setTimeout: (fn, ms) => { espera = { fn, ms }; } };
  const documento = { createElement: t => { regis.push(t); return a; }, body: { appendChild: () => regis.push("INSERTADO") } };
  const b = zip(50);
  entregarArchivo(NOMBRE, XLSX, b, ventana, documento);
  igual(regis[0].p[0] === b && regis[0].o.type === XLSX, true, "Blob con los bytes y el tipo validados");
  igual([regis[1], a.href, a.download, a.rel, click], ["a", "blob:x/1", NOMBRE, "noopener", 1], "enlace con download y una sola pulsación");
  igual(regis.includes("INSERTADO"), false, "el enlace no se inserta en la página");
  igual(revocada, null, "la dirección sigue viva al pulsar"); igual(espera.ms >= 10000, true, "y se revoca después de un rato");
  espera.fn(); igual(revocada, "blob:x/1", "se revoca la dirección");
}

/* ---- estática de ver.js, ver.html y descarga_ver.js ---- */
igual(/addEventListener\("message"/.test(verJs), false, "ver.js no pone escucha propia: la pone descarga_ver.js");
igual(/^import \{ activarDescarga \} from "\.\/descarga_ver\.js";$/m.test(verJs) && /^const descarga = activarDescarga\(marco, aMarco\);$/m.test(verJs), true, "ver.js importa y activa la descarga una vez");
igual(verJs.indexOf("activarDescarga(marco, aMarco)") > verJs.indexOf("const aMarco"), true, "se activa después de definir aMarco");
igual(/innerHTML|insertAdjacent|document\.write|eval\(|new Function|localStorage|sessionStorage|fetch\(|window\.open|\.appendChild|\.append\(|\.prepend\(/.test(verMod), false, "descarga_ver.js: sin HTML dinámico, almacenamiento, red ni inserciones al final (el aviso va antes del marco)");
igual(/^import .* from "\.\/descarga\.js";$/m.test(verMod) && /^import \{ h \} from "\.\/comun\.js";$/m.test(verMod) && (verMod.match(/^import /gm) || []).length === 2, true, "descarga_ver.js sólo importa descarga.js y comun.js");
igual(/e\.source !== w/.test(verMod) && /e\.origin !== ORIGEN_MARCO/.test(verMod) && /delMarco: true/.test(verMod), true, "descarga_ver.js: exige la ventana y el origen del marco");
igual(/revokeObjectURL/.test(verMod) && /createObjectURL/.test(verMod), true, "descarga_ver.js: crea y revoca la dirección");
igual(/script-src 'self'/.test(verHtml) && !/script-src[^;]*unsafe/.test(verHtml), true, "ver.html: la política de scripts no se tocó");
igual(typeof activarDescarga, "function", "activarDescarga se exporta");
/* ---- la única escucha de mensajes de la página de arriba es la de descarga_ver.js, y exige ventana y origen ---- */
import { readdirSync } from "node:fs";
const sitio = new URL("../sitio/", import.meta.url);
const conEscucha = readdirSync(sitio).filter(n => /\.(js|html)$/.test(n) && /addEventListener\(\s*["']message["']|\.onmessage\s*=|window\.onmessage|self\.onmessage/.test(readFileSync(new URL(n, sitio), "utf8"))).sort();
igual(conEscucha, ["descarga_ver.js", "marco.html"], "sólo dos archivos del sitio escuchan mensajes: descarga_ver.js (página de arriba) y marco.html (relevo)");
igual((verMod.match(/addEventListener\(\s*["']message["']/g) || []).length, 1, "descarga_ver.js pone una sola escucha");
igual(/function atender\(e\)[\s\S]*?e\.source !== w[\s\S]*?e\.origin !== ORIGEN_MARCO[\s\S]*?esPing[\s\S]*?validarDescarga/.test(verMod), true, "la escucha comprueba ventana y origen antes de mirar el contenido");
igual(/import\(|<script[^>]*\ssrc=/.test(verMod + verJs.replace(/^import .*$/gm, "")), false, "ni ver.js ni descarga_ver.js cargan código por otra vía");

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) + " casos" : ok + " de " + ok + " casos correctos");
process.exit(mal ? 1 : 0);
