// Consultas del visor 2 sobre la vista facturacion_lineas (un Parquet por audiencia). Funciones puras: sin DOM ni red.
// Copia propia y extendida de las consultas de la prueba de concepto: las consultas 1 a 7 más porVendedor, porSku,
// facturas y dominios. Toda consulta se arma con parámetros (?): el texto que escribe la persona nunca entra al SQL.
// Las columnas y los operadores salen de listas blancas; un filtro inválido se rechaza antes de armar nada.
// Cada consulta recibe las columnas presentes en el archivo de la audiencia y sólo usa ésas: con `fecha` trabaja por
// día; sin `fecha` y con `mes` (archivo agregado) trabaja por mes.

export const TABLA_LINEAS = "facturacion_lineas";
// lista blanca de columnas, en el orden en que se exportan
export const COLUMNAS_PERMITIDAS = ["renglon", "fecha", "mes", "factura", "cliente_id", "cliente", "mercado", "vendedor_id", "sku", "producto", "piezas", "importe_centavos"];
// columnas opcionales del reparto entre ramas (no se filtran por ellas): `parte` (proporción) y la parte de la línea
// que le toca a la rama (importe y piezas). Van juntas las dos `_rama` o ninguna.
export const COLUMNAS_RAMA = ["parte", "importe_centavos_rama", "piezas_rama"];
// columnas que puede traer un archivo: la lista blanca más las del reparto
export const COLUMNAS_ARCHIVO = COLUMNAS_PERMITIDAS.concat(COLUMNAS_RAMA);
// columnas sin las que ninguna consulta funciona (además de fecha o mes)
export const COLUMNAS_BASE = ["piezas", "importe_centavos"];
// métodos de la interfaz Motor, en su orden
export const METODOS = ["totales", "porMes", "mercadoMes", "porVendedor", "porSku", "topClientes", "facturas", "factura", "exportarCSV"];
// operador → cuántos parámetros lleva (null = lista de 1 a n)
export const OPERADORES = { "=": 1, ">=": 1, "<=": 1, "between": 2, "in": null };
// filtros de lista: columna a la que van y cuántos valores admiten
export const FILTROS_LISTA = {
  mercados: { columna: "mercado", max: 10 },
  vendedores: { columna: "vendedor_id", max: 50 },
  clientes: { columna: "cliente_id", max: 200 },
  skus: { columna: "sku", max: 100 }
};
export const MAX_TEXTO = 60;
export const TOPE_TOP = 20;
export const TOPE_FACTURAS = 200;
export const LIMITE_FACTURAS = 50;
export const MAX_DESPLAZAMIENTO = 10000000;
export const TOPE_CLIENTES_DOMINIO = 1000;
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_CONTROL = /[\u0000-\u001f\u007f]/;
const tiene = (cols, c) => cols.indexOf(c) >= 0;

/* ---- fechas ---- */
// fecha ISO real (2026-02-30 no pasa)
export function fechaValida(t) {
  const m = RE_FECHA.exec(typeof t === "string" ? t : "");
  if (!m) return false;
  const a = Number(m[1]), me = Number(m[2]), d = Number(m[3]);
  const f = new Date(Date.UTC(a, me - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === me - 1 && f.getUTCDate() === d;
}

/* ---- columnas presentes ---- */
// las columnas de la audiencia, filtradas por la lista blanca (con las del reparto) y en su orden; sin columnas = la lista base
export function columnasDe(columnas) {
  if (!Array.isArray(columnas)) return COLUMNAS_PERMITIDAS.slice();
  return COLUMNAS_ARCHIVO.filter(c => columnas.indexOf(c) >= 0);
}
// con reparto entre ramas, las sumas y la salida usan la parte de la rama (con el nombre de siempre)
export const conReparto = cols => tiene(cols, "importe_centavos_rama") && tiene(cols, "piezas_rama");
const colImporte = cols => (conReparto(cols) ? "importe_centavos_rama" : "importe_centavos");
const colPiezas = cols => (conReparto(cols) ? "piezas_rama" : "piezas");
// columnas de salida (CSV y renglones): sin las `_rama`, que salen con el nombre importe_centavos y piezas
export function columnasSalida(columnas) {
  const cols = columnasDe(columnas);
  return cols.filter(c => c !== "importe_centavos_rama" && c !== "piezas_rama");
}
// columna de tiempo: fecha (por día) o mes (archivo agregado)
export function columnaTiempo(cols) {
  return tiene(cols, "fecha") ? "fecha" : tiene(cols, "mes") ? "mes" : null;
}
function exigir(cols, nombres, que) {
  for (const n of nombres) if (!tiene(cols, n)) throw new Error("Esta audiencia no tiene la columna " + n + " que pide " + que + ".");
}
function exigirBase(cols) {
  exigir(cols, COLUMNAS_BASE, "el visor");
  if (!columnaTiempo(cols)) throw new Error("Esta audiencia no tiene la columna fecha ni la columna mes.");
}
// métodos disponibles según las columnas (regla del contrato)
export function consultasDisponibles(columnas) {
  const cols = columnasDe(columnas);
  return METODOS.filter(m => {
    if (m === "porSku") return tiene(cols, "sku");
    if (m === "porVendedor") return tiene(cols, "vendedor_id");
    if (m === "topClientes") return tiene(cols, "cliente_id");
    if (m === "facturas") return tiene(cols, "factura");
    if (m === "factura") return tiene(cols, "renglon") && tiene(cols, "factura");
    return true;
  });
}

/* ---- validación de filtros ---- */
// devuelve los filtros limpios (listas sin repetidos, textos recortados) o los errores; nunca ambos.
// Si se dan las columnas presentes, un filtro sobre una columna que no está es un error.
export function validarFiltros(f, columnas) {
  const errores = [], limpio = {};
  const x = f == null ? {} : f;
  if (typeof x !== "object" || Array.isArray(x)) return { ok: false, errores: ["Los filtros deben ser un objeto."], filtros: null };
  for (const k of Object.keys(x)) if (!Object.prototype.hasOwnProperty.call(FILTROS_LISTA, k) && k !== "desde" && k !== "hasta") errores.push("Filtro desconocido: " + k + ".");
  for (const [k, def] of Object.entries(FILTROS_LISTA)) {
    const v = x[k];
    if (v == null) continue;
    if (!Array.isArray(v)) { errores.push("El filtro " + k + " debe ser una lista."); continue; }
    if (v.length > def.max) { errores.push("El filtro " + k + " admite hasta " + def.max + " valores."); continue; }
    const vistos = [];
    for (const e of v) {
      if (typeof e !== "string" || !e.trim()) { errores.push("El filtro " + k + " sólo admite textos no vacíos."); break; }
      const t = e.trim();
      if (t.length > MAX_TEXTO) { errores.push("Un valor de " + k + " pasa de " + MAX_TEXTO + " caracteres."); break; }
      if (RE_CONTROL.test(t)) { errores.push("Un valor de " + k + " trae caracteres de control."); break; }
      if (vistos.indexOf(t) < 0) vistos.push(t);
    }
    if (vistos.length) {
      if (Array.isArray(columnas) && columnas.indexOf(def.columna) < 0) errores.push("El filtro " + k + " no aplica: esta audiencia no tiene la columna " + def.columna + ".");
      else limpio[k] = vistos;
    }
  }
  for (const k of ["desde", "hasta"]) {
    if (x[k] == null || x[k] === "") continue;
    if (!fechaValida(x[k])) errores.push("La fecha " + k + " debe ser una fecha real AAAA-MM-DD.");
    else if (Array.isArray(columnas) && !columnaTiempo(columnas)) errores.push("El filtro " + k + " no aplica: esta audiencia no tiene fecha ni mes.");
    else limpio[k] = x[k];
  }
  if (limpio.desde && limpio.hasta && limpio.desde > limpio.hasta) errores.push("La fecha desde es posterior a la fecha hasta.");
  return errores.length ? { ok: false, errores, filtros: null } : { ok: true, errores: [], filtros: limpio };
}

/* ---- condiciones con lista blanca ---- */
export function condicion(columna, operador, valores) {
  if (COLUMNAS_PERMITIDAS.indexOf(columna) < 0) throw new Error("Columna no permitida: " + columna + ".");
  if (!Object.prototype.hasOwnProperty.call(OPERADORES, operador)) throw new Error("Operador no permitido: " + operador + ".");
  const n = OPERADORES[operador], vs = Array.isArray(valores) ? valores : [valores];
  if (n == null ? vs.length < 1 : vs.length !== n) throw new Error("El operador " + operador + " no lleva " + vs.length + " valores.");
  // fecha: el texto pasa a DATE; mes: se compara con el AAAA-MM de la fecha que llega
  const ph = columna === "fecha" ? "CAST(? AS DATE)" : columna === "mes" ? "substr(?, 1, 7)" : "?";
  if (operador === "in") return { sql: columna + " IN (" + vs.map(() => ph).join(", ") + ")", params: vs.slice() };
  if (operador === "between") return { sql: columna + " BETWEEN " + ph + " AND " + ph, params: vs.slice() };
  return { sql: columna + " " + operador + " " + ph, params: vs.slice() };
}
// WHERE de los filtros ya validados; desde/hasta van contra fecha o, si no hay, contra mes
export function armarWhere(filtros, columnas) {
  const tiempo = columnaTiempo(columnasDe(columnas)) || "fecha";
  const partes = [];
  for (const [k, def] of Object.entries(FILTROS_LISTA)) if (filtros[k] && filtros[k].length) partes.push(condicion(def.columna, "in", filtros[k]));
  if (filtros.desde) partes.push(condicion(tiempo, ">=", filtros.desde));
  if (filtros.hasta) partes.push(condicion(tiempo, "<=", filtros.hasta));
  return { sql: partes.length ? " WHERE " + partes.map(p => p.sql).join(" AND ") : "", params: [].concat(...partes.map(p => p.params)) };
}
function validados(filtros, columnas) {
  const v = validarFiltros(filtros, columnas);
  if (!v.ok) throw new Error("Filtro inválido: " + v.errores.join(" "));
  return v.filtros;
}
function preparar(filtros, columnas) {
  const cols = columnasDe(columnas);
  exigirBase(cols);
  return { cols, w: armarWhere(validados(filtros, cols), cols) };
}

/* ---- las consultas ---- */
// mes AAAA-MM: de la fecha o la columna mes
const mesDe = cols => (columnaTiempo(cols) === "fecha" ? "strftime(fecha, '%Y-%m')" : "mes");
// SUM de enteros en DuckDB da HUGEINT (128 bits); se lleva a BIGINT para que llegue como BigInt de JavaScript
const SUMA = c => "CAST(COALESCE(SUM(" + c + "), 0) AS BIGINT)";
const NULO = "CAST(NULL AS BIGINT)";
// columnas de salida de una línea (exportar y drill), sólo las presentes
// Con reparto entre ramas, importe_centavos y piezas salen con la parte de la rama (nunca la línea completa) y se agrega `parte`.
export function columnasLinea(columnas) {
  const cols = columnasDe(columnas), reparto = conReparto(cols);
  return columnasSalida(cols).map(c => {
    if (c === "fecha") return "strftime(fecha, '%Y-%m-%d') AS fecha";
    if (reparto && c === "importe_centavos") return "importe_centavos_rama AS importe_centavos";
    if (reparto && c === "piezas") return "piezas_rama AS piezas";
    if (c === "parte") return "CAST(parte AS DOUBLE) AS parte";
    return c;
  }).join(", ");
}
// orden estable de la exportación: por renglón o, en el archivo agregado, por mes, mercado y sku
export function ordenExportar(columnas) {
  const cols = columnasDe(columnas);
  if (tiene(cols, "renglon")) return "renglon";
  return ["mes", "fecha", "mercado", "sku", "producto"].filter(c => tiene(cols, c)).join(", ");
}

// 1 · totales (clientes y facturas null si falta su columna)
export function consultaTotales(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  const clientes = tiene(cols, "cliente_id") ? "COUNT(DISTINCT cliente_id)" : NULO, facturas = tiene(cols, "factura") ? "COUNT(DISTINCT factura)" : NULO;
  return { sql: "SELECT COUNT(*) AS renglones, " + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos, " + clientes + " AS clientes, " + facturas + " AS facturas FROM " + TABLA_LINEAS + w.sql, params: w.params };
}
// 2 · por mes
export function consultaPorMes(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  const mes = mesDe(cols);
  return { sql: "SELECT " + (mes === "mes" ? "mes" : mes + " AS mes") + ", " + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY mes ORDER BY mes", params: w.params };
}
// 3 · mercado por mes
export function consultaMercadoMes(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  exigir(cols, ["mercado"], "mercado por mes");
  const mes = mesDe(cols);
  return { sql: "SELECT mercado, " + (mes === "mes" ? "mes" : mes + " AS mes") + ", " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY mercado, mes ORDER BY mercado, mes", params: w.params };
}
// 4 · top 20 clientes (el nombre sólo si la columna existe)
export function consultaTopClientes(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  exigir(cols, ["cliente_id"], "top de clientes");
  const conNombre = tiene(cols, "cliente");
  return { sql: "SELECT cliente_id, " + (conNombre ? "MIN(cliente) AS cliente, " : "") + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY cliente_id ORDER BY importe_centavos DESC, cliente_id LIMIT " + TOPE_TOP, params: w.params };
}
// 5 · drill a la factura
export function validarFactura(factura) {
  if (typeof factura !== "string" || !factura.trim() || factura.trim().length > MAX_TEXTO || RE_CONTROL.test(factura)) throw new Error("Filtro inválido: la factura debe ser un texto de 1 a " + MAX_TEXTO + " caracteres.");
  return factura.trim();
}
export function consultaFactura(factura, columnas) {
  const cols = columnasDe(columnas);
  exigirBase(cols);
  exigir(cols, ["renglon", "factura"], "el drill a la factura");
  const c = condicion("factura", "=", validarFactura(factura));
  return { sql: "SELECT " + columnasLinea(cols) + " FROM " + TABLA_LINEAS + " WHERE " + c.sql + " ORDER BY renglon", params: c.params };
}
// 6 · exportar lo filtrado
export function consultaExportar(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  return { sql: "SELECT " + columnasLinea(cols) + " FROM " + TABLA_LINEAS + w.sql + " ORDER BY " + ordenExportar(cols), params: w.params };
}
// 7 · filtro cruzado de dos pasos: el segundo paso agrega sus filtros a los del primero
export function consultaDosPasos(paso1, paso2, columnas) {
  const cols = columnasDe(columnas);
  const a = validados(paso1, cols), b = validados(paso2, cols);
  const junto = Object.assign({}, a);
  for (const k of Object.keys(FILTROS_LISTA)) if (b[k]) junto[k] = b[k];
  if (b.desde) junto.desde = b.desde;
  if (b.hasta) junto.hasta = b.hasta;
  return [consultaTotales(a, cols), consultaTotales(junto, cols)];
}
// por vendedor
export function consultaPorVendedor(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  exigir(cols, ["vendedor_id"], "por vendedor");
  return { sql: "SELECT vendedor_id, " + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY vendedor_id ORDER BY importe_centavos DESC, vendedor_id", params: w.params };
}
// por SKU (top 20)
export function consultaPorSku(filtros, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  exigir(cols, ["sku", "producto"], "por SKU");
  return { sql: "SELECT sku, producto, " + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY sku, producto ORDER BY importe_centavos DESC, sku LIMIT " + TOPE_TOP, params: w.params };
}
// página de facturas: límite de 1 a 200 y desplazamiento de 0 en adelante, enteros
export function validarPagina(p) {
  const x = p == null ? {} : p;
  if (typeof x !== "object" || Array.isArray(x)) throw new Error("Filtro inválido: la página debe ser un objeto.");
  const limite = x.limite == null ? LIMITE_FACTURAS : x.limite, desp = x.desplazamiento == null ? 0 : x.desplazamiento;
  if (typeof limite !== "number" || !Number.isInteger(limite) || limite < 1 || limite > TOPE_FACTURAS) throw new Error("Filtro inválido: el límite debe ser un entero de 1 a " + TOPE_FACTURAS + ".");
  if (typeof desp !== "number" || !Number.isInteger(desp) || desp < 0 || desp > MAX_DESPLAZAMIENTO) throw new Error("Filtro inválido: el desplazamiento debe ser un entero de 0 a " + MAX_DESPLAZAMIENTO + ".");
  return { limite, desplazamiento: desp };
}
export function consultaFacturas(filtros, pagina, columnas) {
  const { cols, w } = preparar(filtros, columnas);
  exigir(cols, ["factura", "fecha", "cliente_id"], "la lista de facturas");
  const p = validarPagina(pagina);
  const conNombre = tiene(cols, "cliente");
  return {
    sql: "SELECT factura, strftime(MIN(fecha), '%Y-%m-%d') AS fecha, MIN(cliente_id) AS cliente_id, " + (conNombre ? "MIN(cliente) AS cliente, " : "") + "COUNT(*) AS renglones, " + SUMA(colPiezas(cols)) + " AS piezas, " + SUMA(colImporte(cols)) + " AS importe_centavos FROM " + TABLA_LINEAS + w.sql + " GROUP BY factura ORDER BY MIN(fecha) DESC, factura LIMIT ? OFFSET ?",
    params: w.params.concat([p.limite, p.desplazamiento])
  };
}
// dominios para armar los filtros: una consulta por campo, sólo de las columnas presentes
export function consultasDominios(columnas) {
  const cols = columnasDe(columnas);
  exigirBase(cols);
  const q = {};
  const distintos = c => ({ sql: "SELECT DISTINCT " + c + " AS valor FROM " + TABLA_LINEAS + " WHERE " + c + " IS NOT NULL ORDER BY valor", params: [] });
  if (tiene(cols, "mercado")) q.mercados = distintos("mercado");
  if (tiene(cols, "vendedor_id")) q.vendedores = distintos("vendedor_id");
  if (tiene(cols, "sku")) q.skus = distintos("sku");
  if (tiene(cols, "cliente_id")) q.clientes = { sql: "SELECT cliente_id AS id" + (tiene(cols, "cliente") ? ", MIN(cliente) AS nombre" : "") + " FROM " + TABLA_LINEAS + " WHERE cliente_id IS NOT NULL GROUP BY cliente_id ORDER BY cliente_id LIMIT " + TOPE_CLIENTES_DOMINIO, params: [] };
  q.fechas = columnaTiempo(cols) === "fecha"
    ? { sql: "SELECT strftime(MIN(fecha), '%Y-%m-%d') AS desde, strftime(MAX(fecha), '%Y-%m-%d') AS hasta FROM " + TABLA_LINEAS, params: [] }
    : { sql: "SELECT MIN(mes) || '-01' AS desde, MAX(mes) || '-01' AS hasta FROM " + TABLA_LINEAS, params: [] };
  return q;
}
// renglones del archivo completo
export function consultaRenglones() {
  return { sql: "SELECT COUNT(*) AS renglones FROM " + TABLA_LINEAS, params: [] };
}

/* ---- resultados ---- */
// Date de cualquier contexto (el worker o un marco pueden tener otro constructor)
const esFecha = v => Object.prototype.toString.call(v) === "[object Date]";
// Los enteros (BigInt o número entero) pasan a texto decimal, sin pérdida; las fechas, a AAAA-MM-DD.
export function normalizarValor(v) {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v;
  if (esFecha(v)) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  return v === undefined ? null : v;
}
export function normalizarFila(fila) {
  const r = {};
  for (const k of Object.keys(fila)) r[k] = normalizarValor(fila[k]);
  return r;
}

/* ---- CSV ---- */
// una celda de texto que empieza con = + - @ (o tabulador o retorno) se protege con una comilla simple, salvo un
// número decimal (los enteros llegan como texto y pueden ser negativos); comillas, comas y saltos van entre comillas dobles.
// Los blancos del inicio (todo \s de JavaScript, más la marca de orden de bytes y el espacio de ancho cero) se quitan sólo para decidir:
// si lo que sigue empieza con = + - @ y no es un número, se protege la celda original.
const RE_NUMERO = /^-?\d+(\.\d+)?$/;
const RE_BLANCOS_INICIO = /^[\s\u00a0\ufeff\u200b]+/;
export function celdaCSV(v) {
  if (v === null || v === undefined) return "";
  let t = typeof v === "string" ? v : typeof v === "bigint" ? v.toString() : esFecha(v) ? v.toISOString().slice(0, 10) : String(v);
  if (typeof v === "string") {
    const resto = t.replace(RE_BLANCOS_INICIO, "");
    const delTexto = /^[=+\-@\t\r]/.test(t) && !RE_NUMERO.test(t);
    const delResto = /^[=+\-@]/.test(resto) && !RE_NUMERO.test(resto);
    if (delTexto || delResto) t = "'" + t;
  }
  return /[",\r\n]/.test(t) ? "\"" + t.replace(/"/g, "\"\"") + "\"" : t;
}
export function aCSV(columnas, filas, opciones = {}) {
  const lineas = [columnas.map(celdaCSV).join(",")];
  for (const f of filas) lineas.push(columnas.map(c => celdaCSV(f[c])).join(","));
  return (opciones && opciones.bom ? "﻿" : "") + lineas.join("\r\n") + "\r\n";
}
