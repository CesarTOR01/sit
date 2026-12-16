// Pruebas del validador del mensaje de descarga de los tableros embebidos, sin navegador ni red: node pruebas/dx1a.prueba.js
// Cubre validarDescarga (forma, nombre, tipo, bytes, firma, origen), esPing, el limitador, las respuestas, nombreSeguro,
// los patrones por tablero y que ninguna función lance. Datos inventados: nombres como Facturacion_bruta_Ejemplo_1.xlsx.
// Los caracteres especiales se arman con String.fromCharCode.
import { readFileSync } from "node:fs";
import {
  MAX_BYTES, MAX_NOMBRE, ESPERA_MS, MAX_DESCARGAS, MOTIVOS, PATRONES,
  validarDescarga, validarConPatrones, esPing, respuestaListo, respuestaDescarga, estadoInicial, permitirDescarga, nombreSeguro,
} from "../sitio/descarga.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const falla = f => { try { f(); return null; } catch (e) { return e; } };

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const NOMBRE = "Facturacion_bruta_Ejemplo_1.xlsx";
const MIB = 1024 * 1024;
const BARRA_INV = String.fromCharCode(92), E_AGUDA = String.fromCharCode(233), ENIE = String.fromCharCode(241), NUL = String.fromCharCode(0), SALTO = String.fromCharCode(10);

// ArrayBuffer de n bytes que empieza con la firma de un archivo ZIP
const zip = n => { const b = new Uint8Array(n); b[0] = 0x50; b[1] = 0x4b; b[2] = 0x03; b[3] = 0x04; return b.buffer; };
const bueno = (extra = {}) => ({ sit: "descarga", nombre: NOMBRE, tipo: XLSX, bytes: zip(100), ...extra });
const ver = (m, delMarco = true) => validarDescarga(m, { delMarco });
const rechazos = []; // todo rechazo que se vea, para revisar al final que ninguno trae datos
const rechaza = (m, delMarco = true) => { const r = ver(m, delMarco); if (r.ok === false) rechazos.push(r); return r.ok === false ? r.motivo : "ACEPTADO"; };

/* ================= 1. el mensaje bueno ================= */
{
  const m = bueno();
  const r = ver(m);
  igual([r.ok, r.nombre, r.tipo, r.bytes === m.bytes, Object.keys(r)], [true, NOMBRE, XLSX, true, ["ok", "nombre", "tipo", "bytes"]], "mensaje bueno: ok con los mismos valores");
  igual(r === m, false, "mensaje bueno: el resultado es un objeto nuevo");
}
{
  const m = Object.freeze(bueno());
  igual(ver(m).ok, true, "mensaje bueno y congelado: ok (no se modifica)");
  const antes = JSON.stringify(Object.keys(m));
  ver(m);
  igual(JSON.stringify(Object.keys(m)), antes, "validar no cambia el mensaje");
}
igual(ver(bueno({ nombre: "Facturacion_bruta_X.xlsx" })).ok, true, "nombre corto: ok");
igual(ver(bueno({ nombre: "Facturacion_bruta_" + "A".repeat(MAX_NOMBRE - 23) + ".xlsx" })).ok, true, "nombre de 80 caracteres justos: ok");
igual(rechaza(bueno({ nombre: "Facturacion_bruta_" + "A".repeat(MAX_NOMBRE - 22) + ".xlsx" })), "nombre", "nombre de 81 caracteres: nombre");

/* ================= 2. las cuatro claves, exactas ================= */
for (const k of ["sit", "nombre", "tipo", "bytes"]) {
  const m = bueno(); delete m[k];
  igual(rechaza(m), "forma", "clave faltante " + k + ": forma");
}
for (const k of ["extra", "html", "tema"]) {
  igual(rechaza(bueno({ [k]: 1 })), "forma", "clave de más " + k + ": forma");
}
for (const sit of ["tema", "Descarga", "descarga ", "", "descarga_ok", 5, null]) {
  igual(rechaza(bueno({ sit })), "forma", "sit distinto " + JSON.stringify(sit) + ": forma");
}

/* ================= 3. el nombre ================= */
const nombresMalos = [
  "../" + NOMBRE, "a/" + NOMBRE, NOMBRE + "/..", BARRA_INV + NOMBRE, "x" + BARRA_INV + NOMBRE,
  "Facturacion bruta_Ejemplo.xlsx", "Facturacion_bruta_ Ejemplo.xlsx", "Facturacion_bruta_Ejemplo" + E_AGUDA + ".xlsx", "Facturacion_bruta_Ni" + ENIE + "o.xlsx",
  NOMBRE + ".exe", "Facturacion_bruta_Ejemplo.xlsx.xlsx", "Facturacion_bruta_Ejemplo.XLSX", "Facturacion_bruta_Ejemplo.Xlsx",
  "", "Facturacion_bruta_.xlsx", "facturacion_bruta_Ejemplo.xlsx", "Facturacion_bruta_Ejemplo.xls", NOMBRE + SALTO, "Facturacion_bruta_Eje" + NUL + "mplo.xlsx",
];
for (const nombre of nombresMalos) {
  igual(rechaza(bueno({ nombre })), "nombre", "nombre malo (" + nombresMalos.indexOf(nombre) + "): nombre");
}
for (const nombre of [5, null, undefined, ["x"], { toString: () => NOMBRE }, true]) {
  igual(rechaza(bueno({ nombre })), "nombre", "nombre que no es cadena (" + typeof nombre + "): nombre");
}
igual(rechaza(bueno({ nombre: "x".repeat(100000) })), "nombre", "nombre larguísimo: nombre sin trabajo extra");

/* ================= 4. el tipo ================= */
for (const tipo of [XLSX.toUpperCase(), XLSX + " ", " " + XLSX, XLSX + "; charset=utf-8", "text/html", "image/svg+xml", "application/zip", "", 5, null]) {
  igual(rechaza(bueno({ tipo })), "tipo", "tipo malo " + JSON.stringify(tipo) + ": tipo");
}

/* ================= 5. los bytes ================= */
{
  const falsa = { byteLength: 100, slice: () => null }; falsa[Symbol.toStringTag] = "ArrayBuffer";
  const clon = new Uint8Array(zip(100));
  const casos = [
    ["Uint8Array", clon], ["DataView", new DataView(zip(100))], ["arreglo", [0x50, 0x4b, 3, 4]], ["cadena", "PK" + String.fromCharCode(3, 4)],
    ["null", null], ["undefined", undefined], ["número", 100], ["objeto con byteLength", { byteLength: 100 }],
    ["objeto que dice ser ArrayBuffer", falsa], ["objeto con el prototipo de ArrayBuffer", Object.create(ArrayBuffer.prototype)],
  ];
  for (const [nombre, bytes] of casos) igual(rechaza(bueno({ bytes })), "forma", "bytes " + nombre + ": forma");
}
igual(rechaza(bueno({ bytes: new ArrayBuffer(0) })), "vacio", "bytes vacío: vacio");
igual(ver(bueno({ bytes: zip(4) })).ok, true, "bytes de 4 con la firma: ok");
igual(ver(bueno({ bytes: zip(MIB) })).ok, true, "bytes de 1 MiB exactos (tope del patrón): ok");
igual(rechaza(bueno({ bytes: zip(MIB + 1) })), "tamano", "bytes de 1 MiB + 1: tamano");
igual(rechaza(bueno({ bytes: zip(MAX_BYTES) })), "tamano", "bytes de 5 MiB para el patrón de 1 MiB: tamano");
igual(rechaza(bueno({ bytes: new ArrayBuffer(MIB + 1) })), "tamano", "demasiado grande y sin firma: tamano antes que firma");
igual(rechaza(bueno({ bytes: new ArrayBuffer(100) })), "firma", "bytes sin firma ZIP: firma");
{
  const b = zip(100); new Uint8Array(b)[2] = 0x05; new Uint8Array(b)[3] = 0x06; // firma de un ZIP vacío, no la de un archivo
  igual(rechaza(bueno({ bytes: b })), "firma", "firma 50 4B 05 06: firma");
}
{
  const corto = new Uint8Array([0x50, 0x4b, 0x03]).buffer;
  igual(rechaza(bueno({ bytes: corto })), "firma", "firma ZIP pero de 3 bytes: firma");
  igual(rechaza(bueno({ bytes: new Uint8Array([0x50]).buffer })), "firma", "un solo byte: firma");
}

/* ================= 6. el origen ================= */
for (const [nombre, opciones] of [["false", { delMarco: false }], ["ausente", {}], ["sin opciones", undefined], ["opciones nulas", null], ["cadena true", { delMarco: "true" }], ["número 1", { delMarco: 1 }], ["opciones que no son objeto", 5]]) {
  const r = validarDescarga(bueno(), opciones);
  if (r.ok === false) rechazos.push(r);
  igual(r, { ok: false, motivo: "origen" }, "delMarco " + nombre + ": origen");
}
igual(validarDescarga(undefined, { delMarco: false }), { ok: false, motivo: "origen" }, "origen se decide antes de mirar el contenido");
igual(validarDescarga(bueno({ nombre: 5 }), { delMarco: false }).motivo, "origen", "origen gana aunque el contenido también esté mal");

/* ================= 7. objetos raros y que nunca lance ================= */
{
  const heredado = Object.create(bueno());
  const sinProto = Object.assign(Object.create(null), bueno());
  class Mensaje { constructor() { Object.assign(this, bueno()); } }
  const conAccesor = { sit: "descarga", tipo: XLSX, bytes: zip(100) }; Object.defineProperty(conAccesor, "nombre", { enumerable: true, get: () => NOMBRE });
  const conAccesorQueLanza = { sit: "descarga", nombre: NOMBRE, tipo: XLSX }; Object.defineProperty(conAccesorQueLanza, "bytes", { enumerable: true, get() { throw new Error("no"); } });
  const conSimbolo = bueno(); conSimbolo[Symbol("x")] = 1;
  const oculta = bueno(); Object.defineProperty(oculta, "oculta", { value: 1, enumerable: false });
  const casos = [["propiedades heredadas", heredado], ["sin prototipo", sinProto], ["instancia de una clase", new Mensaje()], ["con accesor", conAccesor], ["con accesor que lanza", conAccesorQueLanza], ["con clave símbolo", conSimbolo], ["con clave oculta", oculta], ["arreglo", [bueno()]]];
  for (const [nombre, m] of casos) igual(rechaza(m), "forma", "objeto raro (" + nombre + "): forma");
}
{
  const circular = bueno(); circular.yo = circular;
  const proxy = new Proxy(bueno(), { ownKeys() { throw new Error("no"); } });
  const entradas = [["undefined", undefined], ["null", null], ["número", 7], ["cadena", "descarga"], ["booleano", true], ["función", () => 1], ["símbolo", Symbol("x")], ["bigint", 10n], ["fecha", new Date(0)], ["arreglo vacío", []], ["circular", circular], ["proxy que lanza", proxy]];
  for (const [nombre, e] of entradas) {
    let r, lanzo = false;
    try { r = ver(e); } catch (_) { lanzo = true; }
    if (!lanzo && r.ok === false) rechazos.push(r);
    igual([lanzo, !lanzo && r.ok === false && MOTIVOS.includes(r.motivo)], [false, true], "entrada rara (" + nombre + "): rechaza sin lanzar");
  }
  igual(falla(() => validarDescarga(bueno(), { get delMarco() { throw new Error("no"); } })), null, "opciones con accesor que lanza: no lanza");
}

/* ================= 8. los rechazos no traen datos ================= */
{
  igual(rechazos.length > 40, true, "se juntaron rechazos de todos los casos anteriores");
  igual(rechazos.every(r => Object.keys(r).join() === "ok,motivo" && r.ok === false && MOTIVOS.includes(r.motivo)), true, "todo rechazo es { ok: false, motivo } con un motivo de la lista");
  const texto = JSON.stringify(rechazos);
  igual([texto.includes("Facturacion"), texto.includes("xlsx"), texto.includes("PK"), texto.includes("Error")], [false, false, false, false], "ningún rechazo trae el nombre, el contenido ni un mensaje");
  igual(new Set(rechazos.map(r => r.motivo)).size >= 6, true, "se ejercitaron al menos seis motivos distintos");
}

/* ================= 9. patrones por tablero ================= */
{
  const P1 = { nombre: /^Uno_[0-9]+\.xlsx$/, tipo: XLSX, maxBytes: 100 };
  const P2 = { nombre: /^Dos_[0-9]+\.xlsx$/, tipo: XLSX, maxBytes: 1000 };
  const val = (nombre, n, lista) => validarConPatrones({ sit: "descarga", nombre, tipo: XLSX, bytes: zip(n) }, { delMarco: true }, lista).motivo || "ok";
  const dos = [P1, P2];
  igual([val("Uno_1.xlsx", 100, dos), val("Uno_1.xlsx", 101, dos)], ["ok", "tamano"], "patrón uno: su propio tope de 100 bytes");
  igual([val("Dos_1.xlsx", 1000, dos), val("Dos_1.xlsx", 1001, dos)], ["ok", "tamano"], "patrón dos: su propio tope de 1000 bytes");
  igual(val("Dos_1.xlsx", 500, dos), "ok", "lo que pasa de 100 pero cabe en 1000 pasa sólo con el patrón dos");
  igual(val("Uno_1.xlsx", 500, dos), "tamano", "el mismo tamaño con el patrón uno no pasa");
  igual(val("Tres_1.xlsx", 10, dos), "nombre", "un nombre que no casa con ninguno: nombre");
  const grande = { nombre: /^Grande_[0-9]+\.xlsx$/, tipo: XLSX, maxBytes: MAX_BYTES + 1 };
  igual(val("Grande_1.xlsx", 10, [grande]), "nombre", "un patrón con maxBytes mayor que MAX_BYTES se ignora");
  const justo = { nombre: /^Justo_[0-9]+\.xlsx$/, tipo: XLSX, maxBytes: MAX_BYTES };
  igual([val("Justo_1.xlsx", MAX_BYTES, [justo]), val("Justo_1.xlsx", MAX_BYTES + 1, [justo])], ["ok", "tamano"], "patrón con el tope de 5 MiB: 5 MiB exactos pasan y 5 MiB + 1 no");
  const otroTipo = { nombre: /^Csv_[0-9]+\.xlsx$/, tipo: "text/csv", maxBytes: 100 };
  igual([val("Csv_1.xlsx", 10, [otroTipo]), validarConPatrones({ sit: "descarga", nombre: "Csv_1.xlsx", tipo: "text/csv", bytes: zip(10) }, { delMarco: true }, [otroTipo]).ok], ["tipo", true], "cada patrón lleva su propio tipo");
  const malos = [null, undefined, 5, {}, { nombre: "x", tipo: XLSX, maxBytes: 10 }, { nombre: /a/, tipo: 5, maxBytes: 10 }, { nombre: /a/, tipo: XLSX, maxBytes: 0 }, { nombre: /a/, tipo: XLSX, maxBytes: 1.5 }, { nombre: /a/, tipo: XLSX, maxBytes: -1 }];
  igual(val("Uno_1.xlsx", 10, [...malos, P1]), "ok", "las entradas mal formadas se ignoran y la buena sigue sirviendo");
  igual([val("Uno_1.xlsx", 10, undefined), val("Uno_1.xlsx", 10, "x"), val("Uno_1.xlsx", 10, [])], ["nombre", "nombre", "nombre"], "una lista que no es lista, o vacía: nada se permite");
  const global = { nombre: /^Uno_[0-9]+\.xlsx$/g, tipo: XLSX, maxBytes: 100 };
  igual([val("Uno_1.xlsx", 10, [global]), val("Uno_1.xlsx", 10, [global]), val("Uno_1.xlsx", 10, [global])], ["ok", "ok", "ok"], "un patrón con bandera g no arrastra estado entre llamadas");
  const copia = [...PATRONES, { nombre: /^Otro_[A-Za-z0-9_]+\.xlsx$/, tipo: XLSX, maxBytes: 2000 }];
  igual([val("Otro_x.xlsx", 2000, copia), val("Otro_x.xlsx", 2001, copia), val(NOMBRE, 100, copia)], ["ok", "tamano", "ok"], "un patrón nuevo en una copia de la lista funciona sin tocar el código y deja los de antes");
  igual(validarDescarga({ sit: "descarga", nombre: "Otro_x.xlsx", tipo: XLSX, bytes: zip(10) }, { delMarco: true }).motivo, "nombre", "validarDescarga sigue usando sólo la lista de PATRONES");
}
igual(PATRONES.length, 1, "hoy hay un solo patrón");
igual([PATRONES[0].tipo, PATRONES[0].maxBytes, PATRONES[0].nombre.source], [XLSX, MIB, "^Facturacion_bruta_[A-Za-z0-9_]+\\.xlsx$"], "el patrón de Facturacion_bruta_: tipo, tope de 1 MiB y nombre");
igual([MAX_BYTES, MAX_NOMBRE, ESPERA_MS, MAX_DESCARGAS], [5 * MIB, 80, 2000, 5], "las constantes: 5 MiB, 80 caracteres, 2000 ms y 5 descargas");
igual(MOTIVOS, ["forma", "nombre", "tipo", "tamano", "vacio", "firma", "origen", "ritmo", "cupo"], "la lista de motivos");
igual([Object.isFrozen(PATRONES), Object.isFrozen(PATRONES[0]), Object.isFrozen(MOTIVOS)], [true, true, true], "PATRONES, su entrada y MOTIVOS están congelados");
igual([falla(() => PATRONES.push({})) instanceof TypeError, falla(() => { MOTIVOS[0] = "x"; }) instanceof TypeError, falla(() => { PATRONES[0].maxBytes = 1; }) instanceof TypeError], [true, true, true], "intentar cambiarlos lanza (módulo estricto)");

/* ================= 10. el saludo previo ================= */
const ping = (d, o = { delMarco: true }) => esPing(d, o);
igual(ping({ sit: "descarga_ping" }), true, "esPing: el mensaje exacto del marco");
igual([ping({ sit: "descarga_ping", x: 1 }), ping({ sit: "descarga_ping", nombre: NOMBRE }), ping({})], [false, false, false], "esPing: una clave de más o ninguna: false");
igual([ping({ sit: "descarga" }), ping({ sit: "descarga_ping " }), ping({ sit: "Descarga_ping" }), ping({ sit: "descarga_listo" }), ping({ sit: 5 })], [false, false, false, false, false], "esPing: sit distinto: false");
igual([esPing({ sit: "descarga_ping" }, { delMarco: false }), esPing({ sit: "descarga_ping" }, {}), esPing({ sit: "descarga_ping" }), esPing({ sit: "descarga_ping" }, null), esPing({ sit: "descarga_ping" }, { delMarco: "true" }), esPing({ sit: "descarga_ping" }, { delMarco: 1 })], [false, false, false, false, false, false], "esPing: delMarco falso, ausente o no booleano: false");
igual([ping(null), ping(undefined), ping(5), ping("descarga_ping"), ping([]), ping(["descarga_ping"]), ping(() => 1), ping(Symbol("x"))], [false, false, false, false, false, false, false, false], "esPing: lo que no es objeto: false");
{
  const sinProto = Object.assign(Object.create(null), { sit: "descarga_ping" });
  const heredado = Object.create({ sit: "descarga_ping" });
  const accesor = {}; Object.defineProperty(accesor, "sit", { enumerable: true, get: () => "descarga_ping" });
  const lanza = {}; Object.defineProperty(lanza, "sit", { enumerable: true, get() { throw new Error("no"); } });
  const simbolo = { sit: "descarga_ping" }; simbolo[Symbol("x")] = 1;
  const proxy = new Proxy({ sit: "descarga_ping" }, { ownKeys() { throw new Error("no"); } });
  igual([ping(sinProto), ping(heredado), ping(accesor), ping(lanza), ping(simbolo), ping(proxy)], [false, false, false, false, false, false], "esPing: prototipo raro, accesores, símbolos o proxy: false sin lanzar");
  igual(falla(() => esPing({ sit: "descarga_ping" }, { get delMarco() { throw new Error("no"); } })), null, "esPing: opciones con accesor que lanza: no lanza");
}

/* ================= 11. respuestas ================= */
{
  const a = respuestaListo(), b = respuestaListo();
  igual([a, a === b], [{ sit: "descarga_listo" }, false], "respuestaListo: { sit: descarga_listo } y un objeto nuevo cada vez");
  a.sit = "otra";
  igual(respuestaListo(), { sit: "descarga_listo" }, "respuestaListo: cambiar uno no cambia el siguiente");
  const c = respuestaDescarga(), d = respuestaDescarga();
  igual([c, c === d], [{ sit: "descarga_ok" }, false], "respuestaDescarga: { sit: descarga_ok } y un objeto nuevo cada vez");
  c.x = 1;
  igual(respuestaDescarga(), { sit: "descarga_ok" }, "respuestaDescarga: cambiar uno no cambia el siguiente");
}

/* ================= 12. limitador ================= */
{
  const e0 = estadoInicial();
  igual([e0, estadoInicial() === e0], [{ ultimo: null, cuenta: 0 }, false], "estadoInicial: { ultimo: null, cuenta: 0 } y nuevo cada vez");
  const r1 = permitirDescarga(e0, 10000);
  igual([r1.ok, r1.estado, e0], [true, { ultimo: 10000, cuenta: 1 }, { ultimo: null, cuenta: 0 }], "la primera descarga se acepta y no modifica el estado recibido");
  igual(r1.estado === e0, false, "el estado nuevo es otro objeto");
  igual(permitirDescarga(r1.estado, 11999), { ok: false, motivo: "ritmo" }, "la segunda a 1999 ms: ritmo");
  const r2 = permitirDescarga(r1.estado, 12000);
  igual([r2.ok, r2.estado], [true, { ultimo: 12000, cuenta: 2 }], "la segunda a 2000 ms: se acepta");
  igual(permitirDescarga(r1.estado, 10000), { ok: false, motivo: "ritmo" }, "en el mismo instante: ritmo");
  igual(permitirDescarga(r1.estado, 5000), { ok: false, motivo: "ritmo" }, "si el reloj va hacia atrás: ritmo");
  igual(r1.estado, { ultimo: 10000, cuenta: 1 }, "los rechazos y aceptaciones no cambian el estado de partida");
}
{
  let e = estadoInicial(); const vistos = [];
  for (let i = 0; i < MAX_DESCARGAS; i++) { const r = permitirDescarga(e, i * 2000); vistos.push(r.ok); if (r.ok) e = r.estado; }
  igual([vistos, e], [[true, true, true, true, true], { ultimo: 8000, cuenta: 5 }], "cinco descargas a 2000 ms una de otra: las cinco se aceptan");
  igual(permitirDescarga(e, 10000), { ok: false, motivo: "cupo" }, "la sexta, con tiempo de sobra: cupo");
  igual(permitirDescarga(e, 8500), { ok: false, motivo: "cupo" }, "la sexta y además rápida: cupo antes que ritmo");
  igual(permitirDescarga(e, 8000000), { ok: false, motivo: "cupo" }, "la sexta mucho después: sigue siendo cupo");
  igual(permitirDescarga({ ultimo: null, cuenta: 4 }, 1), { ok: true, estado: { ultimo: 1, cuenta: 5 } }, "con cuenta 4 y sin último: se acepta y llega a 5");
  igual(permitirDescarga({ ultimo: null, cuenta: 5 }, 1), { ok: false, motivo: "cupo" }, "con cuenta 5: cupo");
  const congelado = Object.freeze({ ultimo: 0, cuenta: 1 });
  igual(permitirDescarga(congelado, 2000), { ok: true, estado: { ultimo: 2000, cuenta: 2 } }, "con un estado congelado funciona (no lo modifica)");
}
{
  const raros = [["undefined", undefined], ["null", null], ["número", 5], ["cadena", "x"], ["objeto vacío", {}], ["ultimo texto", { ultimo: "a", cuenta: 0 }], ["cuenta negativa", { ultimo: null, cuenta: -1 }], ["cuenta decimal", { ultimo: null, cuenta: 1.5 }], ["ultimo NaN", { ultimo: NaN, cuenta: 0 }], ["cuenta NaN", { ultimo: null, cuenta: NaN }], ["cuenta texto", { ultimo: null, cuenta: "1" }]];
  for (const [nombre, e] of raros) {
    let r, lanzo = false;
    try { r = permitirDescarga(e, 1000); } catch (_) { lanzo = true; }
    igual([lanzo, !lanzo && r.ok === false && MOTIVOS.includes(r.motivo)], [false, true], "limitador con estado raro (" + nombre + "): rechaza sin lanzar");
  }
  for (const [nombre, ahora] of [["undefined", undefined], ["NaN", NaN], ["texto", "5"], ["Infinity", Infinity], ["null", null]]) {
    let r, lanzo = false;
    try { r = permitirDescarga({ ultimo: null, cuenta: 0 }, ahora); } catch (_) { lanzo = true; }
    igual([lanzo, !lanzo && r.ok === false], [false, true], "limitador con hora rara (" + nombre + "): rechaza sin lanzar");
  }
  const conAccesor = { cuenta: 0 }; Object.defineProperty(conAccesor, "ultimo", { enumerable: true, get() { throw new Error("no"); } });
  igual(falla(() => permitirDescarga(conAccesor, 1000)), null, "limitador con un accesor que lanza: no lanza");
}

/* ================= 13. nombreSeguro ================= */
igual([nombreSeguro(NOMBRE), nombreSeguro("Facturacion_bruta_X.xlsx")], [NOMBRE, "Facturacion_bruta_X.xlsx"], "nombreSeguro: devuelve el nombre que pasa el patrón");
igual(nombresMalos.map(n => nombreSeguro(n)).every(r => r === null), true, "nombreSeguro: null para todos los nombres malos de arriba");
igual([nombreSeguro(5), nombreSeguro(null), nombreSeguro(undefined), nombreSeguro({}), nombreSeguro(["x"])], [null, null, null, null, null], "nombreSeguro: lo que no es cadena da null");
igual([nombreSeguro("Facturacion_bruta_" + "A".repeat(MAX_NOMBRE - 23) + ".xlsx") !== null, nombreSeguro("Facturacion_bruta_" + "A".repeat(MAX_NOMBRE - 22) + ".xlsx")], [true, null], "nombreSeguro: 80 caracteres pasa y 81 no");

/* ================= 14. el módulo mismo ================= */
{
  const fuente = readFileSync(new URL("../sitio/descarga.js", import.meta.url), "utf8");
  const prohibidas = ["ev" + "al(", "new Fun" + "ction", "inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document" + ".write", "local" + "Storage", "session" + "Storage", "indexed" + "DB", "blo" + "b:", "XMLHttp" + "Request", "import" + "Scripts", "post" + "Message", "Web" + "Socket", "send" + "Beacon", "window" + ".open", "fet" + "ch(", "win" + "dow"];
  for (const p of prohibidas) igual(fuente.includes(p), false, "descarga.js no contiene " + p);
  igual(new RegExp("\\b" + "docu" + "ment\\b").test(fuente), false, "descarga.js no usa el objeto del documento");
  igual(/^\s*import\b/m.test(fuente) || /\bimport\s*\(/.test(fuente) || /\brequire\s*\(/.test(fuente), false, "descarga.js no importa nada");
  const nombresExportados = ["MAX_BYTES", "MOTIVOS", "PATRONES", "validarDescarga", "esPing", "respuestaListo", "permitirDescarga", "respuestaDescarga", "nombreSeguro"];
  igual(nombresExportados.every(n => new RegExp("^export (const|function) " + n + "\\b", "m").test(fuente)), true, "descarga.js exporta todo lo que pide el Encargo");
  igual(/export default/.test(fuente), false, "descarga.js no tiene exportación por omisión");
}

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) + " casos" : ok + " de " + ok + " casos correctos");
process.exit(mal ? 1 : 0);
