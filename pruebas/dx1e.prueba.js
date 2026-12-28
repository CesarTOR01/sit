// Pruebas de la confirmación antes de descargar (dx1e), sin navegador ni red: node pruebas/dx1e.prueba.js
// Las mismas comprobaciones se corren sobre los módulos buenos (todas deben pasar) y sobre nueve variantes dañadas (cada una debe
// hacer fallar al menos una). Datos inventados, armados en memoria.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as bueno from "../sitio/descarga_ver.js";
import { ESPERA_MS, MAX_DESCARGAS } from "../sitio/descarga.js";
import { instalar, Elemento } from "./dom_juguete.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const huella = r => createHash("sha256").update(readFileSync(new URL(r, import.meta.url))).digest("hex");
const HUELLAS = {
  "../sitio/descarga.js": "8420b4fe1dc9f83f08ead4a9d79ad21507d5b8c11555cdb5a112e1b205ea4d8c",
  "../sitio/marco.html": "bcd3dba4bcdd3438759abffc76459eea641271a3bdcaa6d97fce33bc1ecb7bc6",
};
for (const [ruta, sha] of Object.entries(HUELLAS)) igual(huella(ruta), sha, "antes: huella de " + ruta);

const MOD = leer("../sitio/descarga_ver.js"), VER = leer("../sitio/ver.js");
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const N1 = "Facturacion_bruta_Ejemplo_1.xlsx", N2 = "Facturacion_bruta_Ejemplo_2.xlsx";
const MIB = 1024 * 1024;
const zip = n => { const b = new Uint8Array(n); b[0] = 0x50; b[1] = 0x4b; b[2] = 0x03; b[3] = 0x04; return b.buffer; };
const msg = (nombre = N1, n = 100, extra = {}) => ({ sit: "descarga", nombre, tipo: XLSX, bytes: zip(n), ...extra });

// sin red: cualquier intento de leer fuera se cuenta
let salidasDeRed = 0;
globalThis.fetch = () => { salidasDeRed++; throw new Error("sin red"); };

/* ---- lo que le falta al DOM de juguete para este aviso ---- */
let pulsados = [], focos = 0;
Elemento.prototype.insertBefore = function (n, ref) {
  if (n.parentNode) n.parentNode.quitar(n);
  const i = this.childNodes.indexOf(ref);
  n.parentNode = this;
  this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, n);
  return n;
};
Elemento.prototype.remove = function () { if (this.parentNode) this.parentNode.quitar(this); };
Elemento.prototype.focus = function () { focos++; };
Elemento.prototype.disparar = function (tipo) { for (const e of this.escuchas.slice()) if (e.tipo === tipo) e.fn({ type: tipo, target: this }); };
Elemento.prototype.click = function () {
  if (this.localName === "a") pulsados.push({ nombre: this.download, href: this.href });
  this.disparar("click");
};

/* ---- una página de juguete con el marco y la descarga activada ---- */
function montar(mod) {
  const doc = instalar();
  pulsados = []; focos = 0;
  const caja = doc.createElement("body"), marco = doc.createElement("iframe");
  caja.append(marco);
  const ventana = { id: "marco" };
  marco.contentWindow = ventana;
  const blobs = [], envios = [], relojes = [];
  let t = 10000, oyente = null;
  globalThis.addEventListener = (tipo, fn) => { if (tipo === "message") oyente = fn; };
  globalThis.window = {
    URL: { createObjectURL: b => { blobs.push(b); return "blob:x/" + blobs.length; }, revokeObjectURL: () => {} },
    Blob: class { constructor(partes, o) { this.partes = partes; this.tipo = o.type; } },
    setTimeout: (fn, ms) => { relojes.push(ms); },
  };
  Date.now = () => t;
  const api = mod.activarDescarga(marco, m => envios.push(m));
  const recibir = (datos, fuente = ventana, origen = "null") => oyente({ source: fuente, origin: origen, data: datos });
  const avisos = () => caja.querySelectorAll(".aviso");
  const botones = () => caja.querySelectorAll("button");
  const boton = texto => botones().find(b => b.textContent === texto);
  const todos = () => { const sal = []; const bajar = e => { for (const n of e.children) { sal.push(n); bajar(n); } }; bajar(caja); return sal; };
  return { caja, marco, api, recibir, avisos, botones, boton, todos, blobs, envios, relojes, avanzar: ms => { t += ms; } };
}

/* ---- ver.js: la función que muestra un tablero y la de salir, con todo lo demás simulado ---- */
function mostrarDe(verSrc, descarga) {
  const fuente = /^function mostrar\(html\) \{[\s\S]*?^\}/m.exec(verSrc)[0];
  const nodo = {};
  return new Function("$", "marco", "descarga", "tiempoMostrado", "conTema", "temaActual", "marcoListo", "enviar", "fechaCorta",
    "let pendiente = null;\n" + fuente + "\nreturn mostrar;")(() => nodo, {}, descarga, true, x => x, () => "light", false, () => {}, x => x);
}
function salirDe(verSrc, descarga) {
  const flecha = /^\$\("salir"\)\.addEventListener\("click", (.*)\);$/m.exec(verSrc)[1];
  return new Function("marcarSalida", "cerrarSesion", "descarga", "location", "return " + flecha)(() => {}, () => {}, descarga, { replace: () => {} });
}

/* ================= las comprobaciones ================= */
function correr(mod, verSrc) {
  const res = [];
  const ver = (a, b, nombre) => res.push([nombre, JSON.stringify(a), JSON.stringify(b)]);
  const tramo = (nombre, f) => { try { f(); } catch (e) { ver("lanzó " + e.message, "sin errores", nombre); } };

  tramo("un mensaje válido", () => {
    const p = montar(mod);
    ver(p.recibir(msg(N1, 1023)), "pendiente", "1: un mensaje válido queda pendiente");
    ver(p.avisos().length, 1, "1: un solo aviso");
    ver([pulsados.length, p.blobs.length, p.envios.length], [0, 0, 0], "1: sin clic no hay descarga, ni Blob, ni respuesta");
    p.avanzar(10 * 60 * 1000);
    ver([pulsados.length, p.blobs.length, p.relojes.length], [0, 0, 0], "1: minutos después sigue sin descargar y sin reloj puesto");
    const a = p.avisos()[0];
    ver(a.getAttribute("role"), "status", "5: el aviso es role=status");
    ver(a.getAttribute("aria-live"), null, "5: sin aria-live aparte");
    ver(a.textContent.includes(N1), true, "5: dice el nombre del archivo");
    ver(a.textContent.includes("1023 B"), true, "5: dice el tamaño");
    ver(p.botones().map(b => b.textContent), ["Descargar", "Descartar"], "5: dos botones con nombre");
    ver(p.botones().map(b => b.getAttribute("type")), ["button", "button"], "5: botones de tipo button");
    ver(p.todos().filter(n => n.hasAttribute("tabindex") || n.hasAttribute("autofocus")).length, 0, "5: sin tabindex ni autofocus");
    ver(focos, 0, "5: no mueve el foco");
    ver(p.caja.children.indexOf(a) < p.caja.children.indexOf(p.marco), true, "5: el aviso va antes del marco");
    ver(/[\\/]/.test(a.textContent) || new RegExp("de" + "cis|apr" + "ob", "i").test(a.textContent), false, "5: el texto no trae rutas ni otra cosa");
  });

  tramo("confirmar", () => {
    const p = montar(mod);
    const m = msg(N1, 5120);
    p.recibir(m);
    p.boton("Descargar").click();
    ver(pulsados.map(x => x.nombre), [N1], "2: se descarga una vez con el nombre");
    ver([p.blobs.length, p.blobs[0].partes[0] === m.bytes, p.blobs[0].tipo], [1, true, XLSX], "2: mismos bytes y mismo tipo");
    ver(p.envios, [{ sit: "descarga_ok" }], "2: contesta al marco");
    ver(p.avisos().length, 0, "2: el aviso se quita");
  });

  tramo("confirmar dos veces", () => {
    const entregas = [], envios = [], v = {};
    let quitados = 0;
    const at = mod.crearAtendedor({ ventanaMarco: () => v, aMarco: x => envios.push(x), ahora: () => 0, entregar: (n, ti, b) => entregas.push(n), mostrar: () => {}, quitar: () => { quitados++; } });
    ver(at.confirmar(), "nada", "2: confirmar sin pendiente no hace nada");
    ver(at({ source: v, origin: "null", data: msg() }), "pendiente", "1: el atendedor devuelve pendiente");
    ver(entregas.length, 0, "1: validar no llama a entregar");
    ver([at.confirmar(), at.confirmar()], ["ok", "nada"], "2: la segunda confirmación no hace nada");
    ver([entregas.length, envios.length], [1, 1], "2: una sola entrega y una sola respuesta");
    ver(quitados > 0, true, "2: quita el aviso");
  });

  tramo("reemplazo", () => {
    const p = montar(mod);
    p.recibir(msg(N1, 1024));
    p.avanzar(ESPERA_MS - 1);
    ver(p.recibir(msg(N2, 5120)), "ritmo", "3: antes de la espera: ritmo");
    ver([p.avisos().length, p.avisos()[0].textContent.includes(N1)], [1, true], "3: el rechazado por ritmo no toca el pendiente");
    p.avanzar(1);
    const m2 = msg(N2, 5120);
    ver(p.recibir(m2), "pendiente", "3: pasada la espera, el nuevo queda pendiente");
    ver(p.avisos().length, 1, "3: nunca dos avisos");
    const texto = p.avisos()[0].textContent;
    ver([texto.includes(N2), texto.includes("5,0 KB"), texto.includes(N1), texto.includes("1,0 KB")], [true, true, false, false], "E-2: el aviso dice el nombre y el tamaño del segundo");
    p.boton("Descargar").click();
    ver([pulsados.map(x => x.nombre), p.blobs[0].partes[0] === m2.bytes, p.blobs[0].partes[0].byteLength], [[N2], true, 5120], "E-2: se entrega el segundo");
  });

  tramo("cupo", () => {
    const p = montar(mod);
    const palabras = [];
    for (let i = 0; i < MAX_DESCARGAS + 1; i++) { palabras.push(p.recibir(msg())); p.avanzar(ESPERA_MS); }
    ver(palabras, ["pendiente", "pendiente", "pendiente", "pendiente", "pendiente", "cupo"], "3: los reemplazos cuentan para el cupo");
    ver(p.avisos().length, 1, "3: tras el cupo queda el último pendiente");
    ver(pulsados.length, 0, "3: nada se descargó solo");
  });

  tramo("rechazos", () => {
    const p = montar(mod);
    const casos = [["nombre", msg("Otro.xlsx")], ["nombre", msg("../" + N1)], ["tipo", msg(N1, 100, { tipo: "text/html" })], ["forma", msg(N1, 100, { extra: 1 })],
      ["vacio", msg(N1, 100, { bytes: new ArrayBuffer(0) })], ["firma", msg(N1, 100, { bytes: new ArrayBuffer(8) })], ["tamano", msg(N1, MIB + 1)], ["forma", "texto"], ["forma", null]];
    for (const [i, [motivo, datos]] of casos.entries()) ver(p.recibir(datos), motivo, "4: rechazo " + i + ": " + motivo);
    ver(p.recibir(msg(), { id: "otra" }), "ajeno", "4: otra ventana");
    ver(p.recibir(msg(), p.marco.contentWindow, "https://otro.test"), "ajeno", "4: otro origen");
    ver([p.avisos().length, p.botones().length, p.envios.length, pulsados.length], [0, 0, 0, 0], "4: ningún rechazo crea aviso ni contesta");
    ver(p.recibir({ sit: "descarga_ping" }), "listo", "4: el saludo sigue igual");
    ver([p.envios, p.avisos().length], [[{ sit: "descarga_listo" }], 0], "4: el saludo no crea aviso");
  });

  tramo("descartar", () => {
    const p = montar(mod);
    p.recibir(msg());
    p.boton("Descartar").click();
    ver([p.avisos().length, pulsados.length, p.blobs.length, p.envios.length], [0, 0, 0, 0], "6: descartar quita sin entregar ni contestar");
  });

  tramo("tamaño límite de punta a punta", () => {
    for (const [n, texto] of [[4, "4 B"], [1023, "1023 B"], [1024, "1,0 KB"], [5120, "5,0 KB"], [MIB, "1,0 MB"]]) {
      const p = montar(mod);
      p.recibir(msg(N1, n));
      ver(p.avisos()[0].textContent.includes("(" + texto + ")"), true, "5: en el aviso, " + n + " bytes se leen " + texto);
    }
  });

  tramo("tamaño como texto", () => {
    for (const [n, texto] of [[0, "0 B"], [1, "1 B"], [1023, "1023 B"], [1024, "1,0 KB"], [1535, "1,5 KB"], [5120, "5,0 KB"], [MIB - 1, "1,0 MB"], [MIB, "1,0 MB"], [5 * MIB, "5,0 MB"],
      [-1, ""], [1.5, ""], ["5", ""], [NaN, ""], [undefined, ""]])
      ver(mod.tamanoTexto(n), texto, "5: tamanoTexto(" + String(n) + ")");
  });

  tramo("recarga del marco", () => {
    const p = montar(mod);
    p.recibir(msg());
    const viejo = p.boton("Descargar");
    p.marco.disparar("load");
    ver(p.avisos().length, 0, "E-1: al recargarse el marco se quita el aviso");
    viejo.click();
    ver([pulsados.length, p.envios.length], [0, 0], "E-1: y ya no hay nada que descargar");
  });

  tramo("cambio de tablero", () => {
    const p = montar(mod);
    p.recibir(msg());
    const viejo = p.boton("Descargar");
    mostrarDe(verSrc, p.api)("<p>otro</p>");
    ver(p.avisos().length, 0, "E-1: al mostrar otro contenido se quita el aviso");
    viejo.click();
    ver([pulsados.length, p.envios.length], [0, 0], "E-1: lo del tablero anterior no se puede descargar");
  });

  tramo("cerrar sesión", () => {
    const p = montar(mod);
    p.recibir(msg());
    const viejo = p.boton("Descargar");
    salirDe(verSrc, p.api)();
    ver(p.avisos().length, 0, "E-1: al cerrar sesión se quita el aviso");
    viejo.click();
    ver([pulsados.length, p.envios.length], [0, 0], "E-1: y no queda nada pendiente");
  });

  tramo("soltar sin pendiente", () => {
    const p = montar(mod);
    p.api.soltar(); p.api.soltar();
    ver([p.avisos().length, p.recibir(msg())], [0, "pendiente"], "E-1: soltar sin pendiente no estorba");
  });

  return res;
}

/* ---- variantes dañadas: el módulo se carga desde una copia cambiada en memoria ---- */
const base = new URL("../sitio/", import.meta.url);
function cambiar(texto, de, a) {
  if (!texto.includes(de)) throw new Error("la variante no encontró su punto: " + de);
  return texto.replace(de, () => a);
}
async function cargar(fuente) {
  const absoluta = fuente.replace(/from "\.\/(descarga|comun)\.js"/g, (_, n) => 'from "' + new URL(n + ".js", base).href + '"');
  return import("data:text/javascript," + encodeURIComponent(absoluta));
}
const VARIANTES = [
  ["entrega directa al validar", [["espera = { nombre: r.nombre, tipo: r.tipo, bytes: r.bytes };", "entregar(r.nombre, r.tipo, r.bytes);\n      espera = { nombre: r.nombre, tipo: r.tipo, bytes: r.bytes };"]]],
  ["aviso sin botón", [['h("button", { type: "button", onclick: () => alDescargar() }, "Descargar"), " ",', ""]]],
  ["aviso sin nombre", [['"El tablero preparó un archivo: " + nombre + " ("', '"El tablero preparó un archivo ("']]],
  ["tamaño mal calculado", [["(bytes / 1024).toFixed(1)", "(bytes / 1000).toFixed(1)"]]],
  ["dos avisos apilados", [["descartar(); // un solo aviso a la vez", ""]]],
  ["aviso que roba el foco", [['{ type: "button", onclick: () => alDescargar() }', '{ type: "button", autofocus: true, onclick: () => alDescargar() }']]],
  ["confirmar entrega dos veces", [["descartar(); // antes de entregar", "quitar(); // antes de entregar"]]],
  ["descartar entrega", [["atender.descartar = descartar;", "atender.descartar = () => { confirmar(); };"]]],
];
const VARIANTE_VER = ["el pendiente sobrevive al cambio de tablero", "  descarga.soltar(); // lo que quedó pendiente era del contenido anterior\n", ""];

const primera = correr(bueno, VER), segunda = correr(bueno, VER);
for (const [nombre, obtenido, esperado] of primera) {
  if (obtenido === esperado) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", obtenido, "\n  esperado:", esperado); }
}
igual(segunda, primera, "8: dos corridas iguales");

const detecta = res => res.some(([, a, b]) => a !== b);
let variantes = 0;
for (const [nombre, cambios] of VARIANTES) {
  let fuente = MOD;
  for (const [de, a] of cambios) fuente = cambiar(fuente, de, a);
  igual(detecta(correr(await cargar(fuente), VER)), true, "7: se detecta la variante: " + nombre);
  variantes++;
}
{
  const [nombre, de, a] = VARIANTE_VER;
  igual(detecta(correr(bueno, cambiar(VER, de, a))), true, "7: se detecta la variante: " + nombre);
  variantes++;
}
igual(variantes, 9, "7: nueve variantes dañadas");

/* ---- estáticas ---- */
igual(/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|child_process|localStorage|sessionStorage|innerHTML/.test(MOD), false, "8: descarga_ver.js sin red, procesos, almacenamiento ni HTML crudo");
igual(/\.focus\(|autofocus|tabindex|aria-live/.test(MOD), false, "5: descarga_ver.js no toca el foco");
igual((VER.match(/descarga\.soltar\(\)/g) || []).length, 2, "E-1: ver.js suelta el pendiente al mostrar y al salir");
igual(salidasDeRed, 0, "8: ningún intento de red");
for (const [ruta, sha] of Object.entries(HUELLAS)) igual(huella(ruta), sha, "después: huella de " + ruta);

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "dx1e: " + ok + " de " + ok);
process.exit(mal ? 1 : 0);
