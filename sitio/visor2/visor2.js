// Visor 2 · motor de consulta en el navegador (DuckDB-WASM alojado en el mismo origen) sobre un Parquet por audiencia.
// crearVisor2(config) → Promise<Motor> con la interfaz del contrato del motor (R-32).
// - El Parquet lo baja el anfitrión con config.bajar(ruta); este módulo no conoce tokens ni direcciones de SharePoint
//   y no hace peticiones propias: sólo arma las direcciones del motor alojado (worker, módulo, .wasm y la extensión
//   de Parquet), todas del mismo origen que la página.
// - La barrera por audiencia es el archivo: antes de crear la vista se revisan la audiencia, el tamaño y las columnas
//   (lista blanca y prohibidas). Si algo falla, el archivo se borra del motor y se lanza un Error que no muestra datos.
// - config.duckdb (opcional) sustituye la carga del módulo real: sirve para probar el flujo completo en node.
import * as Q from "./consultas_visor2.js";

export const AUDIENCIAS = ["completa", "agregada", "vendedor"];
export const MAX_BYTES = 64 * 1024 * 1024;
export const TOPE_MAX_BYTES = 1024 * 1024 * 1024;
export const BASE_MOTOR = "motor/";
// cualquier columna cuyo nombre contenga uno de estos textos hace que el archivo se rechace
export const PROHIBIDAS = ["rfc", "correo", "email", "telefono", "contacto", "domicilio", "sueldo", "salario", "nomina", "direccion_fiscal"];
// columnas obligatorias por audiencia
export const OBLIGATORIAS = {
  completa: ["renglon", "fecha", "factura", "cliente_id", "piezas", "importe_centavos"],
  vendedor: ["renglon", "fecha", "factura", "cliente_id", "piezas", "importe_centavos"],
  agregada: ["mes", "piezas", "importe_centavos"]
};
// columnas de la lista blanca que además se prohíben en una audiencia
export const PROHIBIDAS_AUDIENCIA = {
  completa: ["mes"],
  vendedor: ["mes", "parte", "importe_centavos_rama", "piezas_rama"],
  agregada: ["cliente", "cliente_id", "factura", "renglon", "fecha", "vendedor_id", "parte", "importe_centavos_rama", "piezas_rama"]
};
// la única extensión que se carga
export const EXTENSIONES = ["parquet.duckdb_extension.wasm"];
export const ARCHIVOS_MOTOR = { worker: "duckdb-browser-eh.worker.js", modulo: "duckdb-browser.rel.mjs", wasm: "duckdb-eh.wasm" };
// familia de tipo que se espera por columna (las demás son texto)
export const TIPOS_ESPERADOS = { renglon: "entero", piezas: "entero", importe_centavos: "entero", fecha: "fecha", parte: "decimal", importe_centavos_rama: "entero", piezas_rama: "entero" };
export const AJUSTES_INICIO = ["SET autoinstall_known_extensions = false", "SET autoload_known_extensions = false"];
// se ejecutan después del LOAD y antes de aceptar cualquier SQL; el orden importa (el cierre de la configuración va al final)
export const AJUSTES_CIERRE = ["SET enable_external_access = false", "SET lock_configuration = true"];

// completa y agregada sin etiqueta; vendedor con etiqueta opaca (r y dos o tres dígitos)
const RE_ARCHIVO = /^facturacion_(?:(completa|agregada)|(vendedor)_r\d{2,3})\.parquet$/;
const RE_URL_SEGURA = /^[A-Za-z0-9:/._~%-]+$/;
const RE_CONTROL = /[\u0000-\u001f\u007f]/g;
const MAX_RUTA = 2048;

/* ---- errores propios (texto en español, sin valores de datos) ---- */
function falla(mensaje) {
  const e = new Error(mensaje);
  e.propio = true;
  return e;
}
// nombre de columna para un mensaje: sin caracteres de control y acotado
export function nombreSeguro(n) {
  const t = String(n).replace(RE_CONTROL, "");
  return t.length > 60 ? t.slice(0, 60) + "…" : t;
}

/* ---- archivo y audiencia ---- */
// último tramo de la ruta (separador / o \)
export function nombreArchivo(ruta) {
  if (typeof ruta !== "string" || !ruta) return null;
  const partes = ruta.split(/[\\/]/);
  return partes[partes.length - 1] || null;
}
// audiencia que da el nombre del archivo (facturacion_completa, facturacion_agregada o facturacion_vendedor_rNN) o null
export function audienciaDeArchivo(nombre) {
  const m = RE_ARCHIVO.exec(typeof nombre === "string" ? nombre : "");
  return m ? (m[1] || m[2]) : null;
}
// familia de un tipo de DuckDB
export function familiaTipo(tipo) {
  const t = String(tipo || "").trim().toUpperCase();
  if (/^(TINYINT|SMALLINT|INTEGER|INT|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|INT1|INT2|INT4|INT8)$/.test(t)) return "entero";
  if (t === "DATE") return "fecha";
  if (/^VARCHAR(\(\d+\))?$/.test(t) || t === "TEXT" || t === "STRING") return "texto";
  return "otro";
}
// ¿tipo decimal de DuckDB? (DOUBLE, FLOAT, REAL o DECIMAL con o sin precisión); aparte de familiaTipo, que no lo cuenta
export function esTipoDecimal(tipo) {
  const t = String(tipo || "").trim().toUpperCase();
  return /^(DOUBLE|FLOAT|REAL|FLOAT4|FLOAT8)$/.test(t) || /^DECIMAL(\(\d+(,\s*\d+)?\))?$/.test(t);
}
// ¿bytes de un Parquet completo? (PAR1 al principio y al final)
export function pareceParquet(bytes) {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 12) return false;
  const n = bytes.length, m = [0x50, 0x41, 0x52, 0x31];
  for (let i = 0; i < 4; i++) if (bytes[i] !== m[i] || bytes[n - 4 + i] !== m[i]) return false;
  return true;
}

/* ---- validación del esquema (pura) ---- */
// datos = { audiencia, ruta, bytes?, maxBytes?, columnas? }; columnas = [{ nombre, tipo }] o [nombre].
// bytes y columnas son opcionales para poder revisar la audiencia antes de bajar y el esquema después de registrar.
// → { ok, errores, audiencia, nombre, columnas } (columnas: las presentes, en el orden de la lista blanca)
export function validarEsquema(datos) {
  const d = datos && typeof datos === "object" ? datos : {};
  const errores = [];
  const audiencia = typeof d.audiencia === "string" ? d.audiencia : "";
  if (AUDIENCIAS.indexOf(audiencia) < 0) errores.push("La audiencia declarada no es válida.");
  const nombre = nombreArchivo(d.ruta);
  const delArchivo = audienciaDeArchivo(nombre);
  if (!delArchivo) errores.push("El nombre del archivo no corresponde a ninguna audiencia (facturacion_completa, facturacion_agregada o facturacion_vendedor_rNN, .parquet).");
  else if (delArchivo !== audiencia) errores.push("La audiencia declarada no coincide con la del nombre del archivo.");
  const max = Number.isInteger(d.maxBytes) && d.maxBytes > 0 ? d.maxBytes : MAX_BYTES;
  if (d.bytes != null) {
    if (!Number.isInteger(d.bytes) || d.bytes <= 0) errores.push("El archivo está vacío o su tamaño no es válido.");
    else if (d.bytes > max) errores.push("El archivo pasa del tamaño máximo de " + max + " bytes.");
  }
  let presentes = null;
  if (d.columnas != null) {
    if (!Array.isArray(d.columnas) || !d.columnas.length) errores.push("El archivo no trae columnas.");
    else {
      const vistos = [];
      for (const c of d.columnas) {
        const n = c && typeof c === "object" ? c.nombre : c;
        const tipo = c && typeof c === "object" ? c.tipo : null;
        if (typeof n !== "string" || !n) { errores.push("El archivo trae una columna sin nombre."); continue; }
        const bajo = n.toLowerCase();
        if (vistos.indexOf(bajo) >= 0) { errores.push("Columna repetida: " + nombreSeguro(n) + "."); continue; }
        vistos.push(bajo);
        const prohibida = PROHIBIDAS.find(p => bajo.indexOf(p) >= 0);
        if (prohibida) { errores.push("Columna prohibida: " + nombreSeguro(n) + "."); continue; }
        if (Q.COLUMNAS_ARCHIVO.indexOf(n) < 0) { errores.push("Columna fuera de la lista blanca: " + nombreSeguro(n) + "."); continue; }
        if ((PROHIBIDAS_AUDIENCIA[audiencia] || []).indexOf(n) >= 0) { errores.push("La audiencia " + audiencia + " no puede traer la columna " + n + "."); continue; }
        if (tipo != null) {
          const esperado = TIPOS_ESPERADOS[n] || "texto", real = esperado === "decimal" ? (esTipoDecimal(tipo) ? "decimal" : "otro") : familiaTipo(tipo);
          if (real !== esperado) errores.push("La columna " + n + " no es de tipo " + esperado + ".");
        }
      }
      for (const o of OBLIGATORIAS[audiencia] || []) if (vistos.indexOf(o) < 0) errores.push("Falta la columna obligatoria " + o + ".");
      // reparto entre ramas: las dos columnas `_rama` van juntas
      if ((vistos.indexOf("importe_centavos_rama") >= 0) !== (vistos.indexOf("piezas_rama") >= 0)) errores.push("Las columnas importe_centavos_rama y piezas_rama deben venir juntas.");
      presentes = Q.columnasDe(d.columnas.map(c => c && typeof c === "object" ? c.nombre : c));
    }
  }
  return { ok: errores.length === 0, errores, audiencia: delArchivo, nombre, columnas: errores.length ? null : presentes };
}

/* ---- direcciones del motor (mismo origen) ---- */
export function direccionMotor(base, nombre, ubicacion) {
  if (typeof base !== "string" || !base || !base.endsWith("/") || /[?#]/.test(base)) throw falla("La carpeta del motor debe ser una ruta que termine en /.");
  if (typeof nombre !== "string" || !nombre || /[\\/?#]/.test(nombre)) throw falla("Archivo del motor no válido.");
  if (!ubicacion || typeof ubicacion.href !== "string") throw falla("No se conoce la dirección de la página.");
  let u, pagina;
  try { pagina = new URL(ubicacion.href); u = new URL(base + nombre, pagina.href); }
  catch (e) { throw falla("La dirección del motor no es válida."); }
  if (pagina.origin === "null" || u.origin !== pagina.origin || (u.protocol !== "https:" && u.protocol !== "http:")) throw falla("La dirección del motor no es del mismo origen que la página.");
  if (u.username || u.password || u.search || u.hash || !RE_URL_SEGURA.test(u.href)) throw falla("La dirección del motor no es válida.");
  return u.href;
}
export function direccionExtension(base, nombre, ubicacion) {
  if (EXTENSIONES.indexOf(nombre) < 0) throw falla("Extensión no permitida.");
  return direccionMotor(base, nombre, ubicacion);
}
export function direccionesMotor(base, ubicacion) {
  return {
    worker: direccionMotor(base, ARCHIVOS_MOTOR.worker, ubicacion),
    modulo: direccionMotor(base, ARCHIVOS_MOTOR.modulo, ubicacion),
    wasm: direccionMotor(base, ARCHIVOS_MOTOR.wasm, ubicacion),
    extension: direccionExtension(base, EXTENSIONES[0], ubicacion)
  };
}

/* ---- configuración ---- */
export function validarConfig(config) {
  const c = config && typeof config === "object" ? config : null;
  if (!c) throw falla("Falta la configuración del visor.");
  if (typeof c.bajar !== "function") throw falla("La configuración debe traer la función bajar.");
  if (typeof c.ruta !== "string" || !c.ruta.trim() || c.ruta.length > MAX_RUTA || /[\u0000-\u001f\u007f]/.test(c.ruta)) throw falla("La ruta del archivo no es válida.");
  if (AUDIENCIAS.indexOf(c.audiencia) < 0) throw falla("La audiencia declarada no es válida.");
  const base = c.base == null ? BASE_MOTOR : c.base;
  if (c.maxBytes != null && (!Number.isInteger(c.maxBytes) || c.maxBytes < 1 || c.maxBytes > TOPE_MAX_BYTES)) throw falla("El tamaño máximo no es válido.");
  if (c.duckdb != null && typeof c.duckdb !== "function") throw falla("La fábrica de DuckDB debe ser una función.");
  return { bajar: c.bajar, ruta: c.ruta, audiencia: c.audiencia, base, maxBytes: c.maxBytes == null ? MAX_BYTES : c.maxBytes, duckdb: c.duckdb || fabricaNavegador };
}
// la carga real: worker y módulo alojados (mismo origen)
async function fabricaNavegador(urls) {
  const worker = new Worker(urls.worker);
  try { return { modulo: await import(urls.modulo), worker }; }
  catch (e) { worker.terminate(); throw e; }
}
function aBytes(b) {
  if (Object.prototype.toString.call(b) === "[object ArrayBuffer]") return new Uint8Array(b);
  if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  return null;
}

/* ---- el motor ---- */
export async function crearVisor2(config) {
  const c = validarConfig(config);
  const urls = direccionesMotor(c.base, globalThis.location);
  const previo = validarEsquema({ audiencia: c.audiencia, ruta: c.ruta });
  if (!previo.ok) throw falla("No se abrió el archivo: " + previo.errores.join(" "));
  const nombre = previo.nombre;

  let worker = null, db = null, conn = null, registrado = false, cerrado = false;
  async function limpiar() {
    if (registrado && db) { try { await db.dropFile(nombre); } catch (e) { /* ya no está */ } }
    registrado = false;
    if (conn) { try { await conn.close(); } catch (e) { /* ya cerrada */ } }
    if (db) { try { await db.terminate(); } catch (e) { /* ya terminado */ } }
    if (worker) { try { worker.terminate(); } catch (e) { /* ya terminado */ } }
    conn = null; db = null; worker = null;
  }
  async function correr(q) {
    if (cerrado || !conn) throw falla("El motor está cerrado.");
    let st = null;
    try {
      st = await conn.prepare(q.sql);
      const t = await st.query(...q.params);
      return t.toArray().map(f => Q.normalizarFila(typeof f.toJSON === "function" ? f.toJSON() : f));
    } catch (e) {
      if (e && e.propio) throw e;
      const x = falla("La consulta no se pudo completar.");
      x.cause = e;
      throw x;
    } finally {
      if (st) { try { await st.close(); } catch (e) { /* sin efecto */ } }
    }
  }

  // la bajada corre mientras arranca el motor
  const bajada = Promise.resolve().then(() => c.bajar(c.ruta));
  bajada.catch(() => {});
  let cap;
  try {
    const t0 = Date.now();
    const fab = await c.duckdb(urls);
    worker = fab && fab.worker;
    const modulo = fab && fab.modulo;
    if (!modulo || typeof modulo.AsyncDuckDB !== "function") throw falla("El módulo de DuckDB no es válido.");
    db = new modulo.AsyncDuckDB(typeof modulo.VoidLogger === "function" ? new modulo.VoidLogger() : null, worker);
    await db.instantiate(urls.wasm, null);
    conn = await db.connect();
    for (const s of AJUSTES_INICIO) await conn.query(s);
    await conn.query("LOAD '" + urls.extension + "'");
    const msArranque = Date.now() - t0;

    let crudo;
    try { crudo = await bajada; } catch (e) { const x = falla("No se pudo bajar el archivo de la audiencia."); x.cause = e; throw x; }
    const bytes = aBytes(crudo);
    if (!bytes) throw falla("La bajada no devolvió bytes.");
    // registerFileBuffer transfiere el buffer al worker y lo deja en 0 bytes: el tamaño se guarda antes
    const nBytes = bytes.byteLength;
    const porTamano = validarEsquema({ audiencia: c.audiencia, ruta: c.ruta, bytes: nBytes, maxBytes: c.maxBytes });
    if (!porTamano.ok) throw falla("No se abrió el archivo: " + porTamano.errores.join(" "));
    if (!pareceParquet(bytes)) throw falla("No se abrió el archivo: no es un Parquet completo (¿bajada incompleta?).");

    await db.registerFileBuffer(nombre, bytes);
    registrado = true;
    const desc = await conn.query("DESCRIBE SELECT * FROM read_parquet('" + nombre + "')");
    const columnas = desc.toArray().map(f => { const o = typeof f.toJSON === "function" ? f.toJSON() : f; return { nombre: o.column_name, tipo: o.column_type }; });
    const esquema = validarEsquema({ audiencia: c.audiencia, ruta: c.ruta, bytes: nBytes, maxBytes: c.maxBytes, columnas });
    if (!esquema.ok) throw falla("No se abrió el archivo: " + esquema.errores.join(" "));
    const cols = esquema.columnas;
    // el contenido pasa a una tabla en memoria: con el acceso externo apagado el motor real ya no lee ni el archivo registrado
    // (comprobado en A con DuckDB-WASM), así que el cierre va después y las consultas leen sólo la tabla
    await conn.query("CREATE OR REPLACE VIEW " + Q.TABLA_LINEAS + " AS SELECT " + cols.join(", ") + " FROM read_parquet('" + nombre + "')");
    await conn.query("CREATE TABLE " + Q.TABLA_LINEAS + "_mem AS SELECT * FROM " + Q.TABLA_LINEAS);
    await conn.query("DROP VIEW " + Q.TABLA_LINEAS);
    await conn.query("ALTER TABLE " + Q.TABLA_LINEAS + "_mem RENAME TO " + Q.TABLA_LINEAS);
    // cierre del motor: sin acceso externo y con la configuración bloqueada, antes de aceptar cualquier consulta
    for (const s of AJUSTES_CIERRE) await conn.query(s);

    const renglones = Number((await correr(Q.consultaRenglones()))[0].renglones);
    // dominios: sólo las claves cuya columna existe, más desde y hasta
    const qd = Q.consultasDominios(cols), dominios = {};
    for (const k of ["mercados", "vendedores", "skus"]) if (qd[k]) dominios[k] = (await correr(qd[k])).map(r => r.valor);
    if (qd.clientes) dominios.clientes = (await correr(qd.clientes)).map(r => (r.nombre != null ? { id: r.id, nombre: r.nombre } : { id: r.id }));
    const fechas = (await correr(qd.fechas))[0] || {};
    dominios.desde = fechas.desde || null;
    dominios.hasta = fechas.hasta || null;
    cap = { audiencia: c.audiencia, columnas: cols, consultas: Q.consultasDisponibles(cols), renglones, dominios, msArranque };
  } catch (e) {
    await limpiar();
    if (e && e.propio) throw e;
    const x = falla("No se pudo arrancar el motor de consulta.");
    x.cause = e;
    throw x;
  }

  const cols = cap.columnas;
  const copia = o => JSON.parse(JSON.stringify(o));
  // un método que la audiencia no admite (según sus columnas) se niega antes de armar nada
  const admite = m => { if (cerrado) throw falla("El motor está cerrado."); if (cap.consultas.indexOf(m) < 0) throw falla("Esta audiencia no admite esa consulta."); };
  async function cerrar() {
    if (cerrado) return;
    cerrado = true;
    await limpiar();
  }
  return Object.freeze({
    capacidades: async () => { if (cerrado) throw falla("El motor está cerrado."); const r = copia(cap); delete r.msArranque; return r; },
    tiempoArranque: () => cap.msArranque,
    totales: async f => { admite("totales"); return correr(Q.consultaTotales(f, cols)); },
    porMes: async f => { admite("porMes"); return correr(Q.consultaPorMes(f, cols)); },
    mercadoMes: async f => { admite("mercadoMes"); return correr(Q.consultaMercadoMes(f, cols)); },
    porVendedor: async f => { admite("porVendedor"); return correr(Q.consultaPorVendedor(f, cols)); },
    porSku: async f => { admite("porSku"); return correr(Q.consultaPorSku(f, cols)); },
    topClientes: async f => { admite("topClientes"); return correr(Q.consultaTopClientes(f, cols)); },
    facturas: async (f, pagina) => { admite("facturas"); return correr(Q.consultaFacturas(f, pagina, cols)); },
    factura: async id => { admite("factura"); return correr(Q.consultaFactura(id, cols)); },
    exportarCSV: async (f, opciones) => { admite("exportarCSV"); return Q.aCSV(Q.columnasSalida(cols), await correr(Q.consultaExportar(f, cols)), { bom: !!(opciones && opciones.bom) }); },
    cerrar
  });
}
