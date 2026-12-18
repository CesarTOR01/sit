// Validación del mensaje de descarga que un tablero embebido manda al padre, y los avisos y el limitador del protocolo.
// Lógica pura: sin DOM, red ni almacenamiento, y sin importar nada. Quien la usa (el relevo del marco y la página de arriba)
// calcula por su cuenta de dónde viene el mensaje (delMarco) y se encarga del Blob, del enlace y de la respuesta.
//
// Mensaje del tablero: { sit: "descarga", nombre, tipo, bytes } con bytes como ArrayBuffer.
// Saludo previo: { sit: "descarga_ping" } (lo contesta sólo la página de arriba con { sit: "descarga_listo" }).
// Respuesta a una descarga lanzada: { sit: "descarga_ok" }.
// Ninguna función lanza. Los rechazos traen sólo un motivo de una lista cerrada: nunca el nombre, el contenido ni un mensaje crudo.

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Tope absoluto de un archivo: ningún patrón puede superarlo (un patrón con más se ignora).
export const MAX_BYTES = 5 * 1024 * 1024;
// Largo máximo del nombre del archivo.
export const MAX_NOMBRE = 80;
// Una descarga cada ESPERA_MS y a lo más MAX_DESCARGAS por carga de página.
export const ESPERA_MS = 2000;
export const MAX_DESCARGAS = 5;

export const MOTIVOS = Object.freeze(["forma", "nombre", "tipo", "tamano", "vacio", "firma", "origen", "ritmo", "cupo"]);

// Lista cerrada de archivos permitidos: el nombre, su tipo y su tope de bytes por tablero. Para sumar otro basta una entrada.
export const PATRONES = Object.freeze([
  Object.freeze({ nombre: /^Facturacion_bruta_[A-Za-z0-9_]+\.xlsx$/, tipo: XLSX, maxBytes: 1024 * 1024 }),
]);

const CLAVES = ["sit", "nombre", "tipo", "bytes"];
const rechazo = motivo => ({ ok: false, motivo });

// Objeto simple: no nulo, no arreglo y con el prototipo de Object.
function esObjetoSimple(d) {
  if (d === null || typeof d !== "object" || Array.isArray(d)) return false;
  return Object.getPrototypeOf(d) === Object.prototype;
}

// Exactamente estas claves propias (ni una más, ni una menos, ni símbolos ni ocultas) y todas con valor directo (sin accesores).
function clavesExactas(d, claves) {
  const propias = Reflect.ownKeys(d);
  if (propias.length !== claves.length) return false;
  return claves.every(k => {
    if (!propias.includes(k)) return false;
    const x = Object.getOwnPropertyDescriptor(d, k);
    return !!x && x.enumerable === true && "value" in x;
  });
}

// Sólo las entradas bien formadas de la lista; una con maxBytes por encima de MAX_BYTES se ignora.
function patronesValidos(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.filter(p => !!p && typeof p === "object" && p.nombre instanceof RegExp && typeof p.tipo === "string" &&
    Number.isInteger(p.maxBytes) && p.maxBytes >= 1 && p.maxBytes <= MAX_BYTES);
}

// La prueba del nombre no arrastra estado de una llamada a otra (banderas g e y).
const casa = (re, texto) => new RegExp(re.source, re.flags.replace(/[gy]/g, "")).test(texto);

// Largo de un ArrayBuffer de verdad (marca interna, no la etiqueta que un objeto diga tener); -1 si no lo es.
const largoDe = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
function largoArrayBuffer(b) {
  try { return largoDe.call(b); } catch (_) { return -1; }
}

// Valida contra una lista de patrones dada (para probar con otras listas sin tocar PATRONES).
export function validarConPatrones(datos, opciones, patrones) {
  try {
    const delMarco = opciones !== null && typeof opciones === "object" ? opciones.delMarco : undefined;
    if (delMarco !== true) return rechazo("origen");
    if (!esObjetoSimple(datos) || !clavesExactas(datos, CLAVES) || datos.sit !== "descarga") return rechazo("forma");
    const { nombre, tipo, bytes } = datos;
    if (typeof nombre !== "string" || nombre.length > MAX_NOMBRE) return rechazo("nombre");
    const patron = patronesValidos(patrones).find(p => casa(p.nombre, nombre));
    if (!patron) return rechazo("nombre");
    if (tipo !== patron.tipo) return rechazo("tipo");
    const n = largoArrayBuffer(bytes);
    if (n < 0) return rechazo("forma");
    if (n === 0) return rechazo("vacio");
    if (n > patron.maxBytes) return rechazo("tamano");
    if (n < 4) return rechazo("firma");
    const f = new Uint8Array(bytes, 0, 4); // firma de un archivo ZIP: P, K, 3, 4
    if (f[0] !== 0x50 || f[1] !== 0x4b || f[2] !== 0x03 || f[3] !== 0x04) return rechazo("firma");
    return { ok: true, nombre, tipo, bytes };
  } catch (_) {
    return rechazo("forma");
  }
}

// { ok: true, nombre, tipo, bytes } con los mismos valores validados, o { ok: false, motivo }.
export function validarDescarga(datos, opciones) {
  return validarConPatrones(datos, opciones, PATRONES);
}

// true sólo si el saludo viene del marco y es exactamente { sit: "descarga_ping" }.
export function esPing(datos, opciones) {
  try {
    const delMarco = opciones !== null && typeof opciones === "object" ? opciones.delMarco : undefined;
    if (delMarco !== true) return false;
    return esObjetoSimple(datos) && clavesExactas(datos, ["sit"]) && datos.sit === "descarga_ping";
  } catch (_) {
    return false;
  }
}

export function respuestaListo() { return { sit: "descarga_listo" }; }
export function respuestaDescarga() { return { sit: "descarga_ok" }; }

// El estado de partida de una página recién cargada (el llamador lo guarda y lo reemplaza con el que devuelve permitirDescarga).
export function estadoInicial() { return { ultimo: null, cuenta: 0 }; }

// Limitador: estado { ultimo: ms|null, cuenta } y la hora actual en ms. Si procede, { ok: true, estado: nuevo }; si no,
// { ok: false, motivo: "ritmo" | "cupo" }. No modifica el estado recibido. Con entradas que no son válidas rechaza con "ritmo".
export function permitirDescarga(estado, ahoraMs) {
  try {
    if (estado === null || typeof estado !== "object" || !Number.isFinite(ahoraMs)) return rechazo("ritmo");
    const { ultimo, cuenta } = estado;
    if (!Number.isInteger(cuenta) || cuenta < 0) return rechazo("ritmo");
    if (ultimo !== null && !Number.isFinite(ultimo)) return rechazo("ritmo");
    if (cuenta >= MAX_DESCARGAS) return rechazo("cupo");
    if (ultimo !== null && ahoraMs - ultimo < ESPERA_MS) return rechazo("ritmo");
    return { ok: true, estado: { ultimo: ahoraMs, cuenta: cuenta + 1 } };
  } catch (_) {
    return rechazo("ritmo");
  }
}

// El nombre si pasa algún patrón de PATRONES (y mide a lo más MAX_NOMBRE), o null.
export function nombreSeguro(nombre) {
  try {
    if (typeof nombre !== "string" || nombre.length > MAX_NOMBRE) return null;
    return patronesValidos(PATRONES).some(p => casa(p.nombre, nombre)) ? nombre : null;
  } catch (_) {
    return null;
  }
}
