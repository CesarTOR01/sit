// Vista interactiva del tablero de facturación sobre la interfaz Motor (contrato R-32). Módulo ES sin red ni
// almacenamiento. Funciones puras (filtros, pesos con BigInt, porcentajes, paginación, barras) y montarVista, que dibuja
// sólo con createElement, createElementNS y textContent. Los filtros se aplican en el motor: cada cambio relanza las
// consultas; la vista nunca filtra renglones por su cuenta.

export const TIPOS = ["mes", "mercado", "vendedor", "sku", "cliente"];
const LISTA_DE = { mercado: "mercados", vendedor: "vendedores", sku: "skus", cliente: "clientes" };
export const MAX_FILTRO = { mercados: 10, vendedores: 50, skus: 100, clientes: 200 };
export const MAX_TEXTO = 60;
export const POR_PAGINA = 50;
const NOMBRE_TIPO = { mes: "Mes", fechas: "Fechas", mercado: "Mercado", vendedor: "Vendedor", sku: "SKU", cliente: "Cliente" };
const NOMBRE_AUDIENCIA = { completa: "Completa", agregada: "Agregada (por mes, mercado y SKU)", vendedor: "Vendedor" };
export const CONSULTAS = ["totales", "porMes", "mercadoMes", "porVendedor", "porSku", "topClientes", "facturas", "factura", "exportarCSV"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ---- fechas y meses ---- */
export function fechaValida(t) {
  const m = RE_FECHA.exec(typeof t === "string" ? t : "");
  if (!m) return false;
  const a = Number(m[1]), me = Number(m[2]), d = Number(m[3]);
  const f = new Date(Date.UTC(a, me - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === me - 1 && f.getUTCDate() === d;
}
// "2026-02" → { desde: "2026-02-01", hasta: "2026-02-28" }
export function rangoMes(mes) {
  const m = typeof mes === "string" ? RE_MES.exec(mes) : null;
  if (!m) return null;
  const ultimo = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { desde: mes + "-01", hasta: mes + "-" + String(ultimo).padStart(2, "0") };
}
// el mes si desde y hasta son exactamente un mes completo; si no, null
export function mesDeRango(desde, hasta) {
  if (typeof desde !== "string" || desde.length !== 10) return null;
  const r = rangoMes(desde.slice(0, 7));
  return r && r.desde === desde && r.hasta === hasta ? desde.slice(0, 7) : null;
}
export function nombreMes(mes) {
  const m = typeof mes === "string" ? RE_MES.exec(mes) : null;
  return m ? MESES[Number(m[2]) - 1] + " " + m[1] : String(mes);
}
export function mesCorto(mes) {
  const m = typeof mes === "string" ? RE_MES.exec(mes) : null;
  return m ? MESES[Number(m[2]) - 1] : String(mes);
}

/* ---- estado de filtros ---- */
export function estadoVacio() {
  return { mercados: [], vendedores: [], skus: [], clientes: [], desde: null, hasta: null };
}
// los métodos que trae capacidades().consultas; si un motor no la trae, se deduce de las columnas con la regla del contrato
export function consultasDisponibles(caps) {
  if (caps && Array.isArray(caps.consultas)) return CONSULTAS.filter(q => caps.consultas.indexOf(q) >= 0);
  const cols = caps && Array.isArray(caps.columnas) ? caps.columnas : [];
  const t = c => cols.indexOf(c) >= 0;
  return CONSULTAS.filter(q => (q === "porVendedor" ? t("vendedor_id") : q === "porSku" ? t("sku") : q === "topClientes" ? t("cliente_id")
    : q === "facturas" ? t("factura") : q === "factura" ? t("renglon") && t("factura") : true));
}
// qué partes de la pantalla existen: la vista no ofrece lo que consultas no lista
export function ofrecimientos(caps) {
  const q = consultasDisponibles(caps), h = m => q.indexOf(m) >= 0;
  return { mes: h("porMes"), mercado: h("mercadoMes"), vendedor: h("porVendedor"), sku: h("porSku"), cliente: h("topClientes"),
    facturas: h("facturas"), drill: h("factura"), exportar: h("exportarCSV") };
}
// qué filtros ofrece la vista: hace falta la columna y la gráfica donde se hace clic; la audiencia vendedor no filtra vendedor
export function filtrosOfrecidos(caps) {
  const cols = caps && Array.isArray(caps.columnas) ? caps.columnas : [];
  const tiene = c => cols.indexOf(c) >= 0, o = ofrecimientos(caps);
  return { mes: (tiene("fecha") || tiene("mes")) && o.mes, mercado: tiene("mercado") && o.mercado,
    vendedor: tiene("vendedor_id") && caps.audiencia !== "vendedor" && o.vendedor, sku: tiene("sku") && o.sku, cliente: tiene("cliente_id") && o.cliente };
}
// devuelve un estado nuevo y limpio: listas de textos sin repetir, dentro de los topes, sólo filtros ofrecidos
export function validarEstado(estado, caps) {
  const of = caps ? filtrosOfrecidos(caps) : { mes: true, mercado: true, vendedor: true, sku: true, cliente: true };
  const e = estado && typeof estado === "object" ? estado : {};
  const r = estadoVacio();
  for (const [tipo, k] of Object.entries(LISTA_DE)) {
    if (!of[tipo] || !Array.isArray(e[k])) continue;
    const vistos = [];
    for (const v of e[k]) {
      if (typeof v !== "string") continue;
      const t = v.trim();
      if (t && t.length <= MAX_TEXTO && vistos.indexOf(t) < 0) vistos.push(t);
    }
    r[k] = vistos.slice(0, MAX_FILTRO[k]);
  }
  if (of.mes) {
    const d = fechaValida(e.desde) ? e.desde : null, h = fechaValida(e.hasta) ? e.hasta : null;
    if (!(d && h && d > h)) { r.desde = d; r.hasta = h; }
  }
  return r;
}
export function filtroActivo(estado, tipo, valor) {
  if (!estado) return false;
  if (tipo === "mes") return mesDeRango(estado.desde, estado.hasta) === valor;
  const k = LISTA_DE[tipo];
  return !!k && Array.isArray(estado[k]) && estado[k].indexOf(valor) >= 0;
}
// un clic en una barra: si el filtro está puesto lo quita, si no lo pone (el mes pone desde y hasta del mes completo)
export function alternarFiltro(estado, tipo, valor, caps) {
  const e = validarEstado(estado, caps);
  if (caps && !filtrosOfrecidos(caps)[tipo]) return e;
  if (tipo === "mes") {
    const r = rangoMes(valor);
    if (!r) return e;
    if (e.desde === r.desde && e.hasta === r.hasta) { e.desde = null; e.hasta = null; } else { e.desde = r.desde; e.hasta = r.hasta; }
    return e;
  }
  const k = LISTA_DE[tipo];
  if (!k || typeof valor !== "string" || !valor.trim() || valor.trim().length > MAX_TEXTO) return e;
  const v = valor.trim(), i = e[k].indexOf(v);
  if (i >= 0) e[k].splice(i, 1);
  else if (e[k].length < MAX_FILTRO[k]) e[k].push(v);
  return e;
}
export function quitarFiltro(estado, tipo, valor, caps) {
  const e = validarEstado(estado, caps);
  if (tipo === "mes" || tipo === "fechas") { e.desde = null; e.hasta = null; return e; }
  const k = LISTA_DE[tipo];
  if (k) e[k] = e[k].filter(x => x !== valor);
  return e;
}
export function limpiarFiltros() { return estadoVacio(); }
export function hayFiltros(estado) {
  if (!estado) return false;
  return Object.values(LISTA_DE).some(k => Array.isArray(estado[k]) && estado[k].length > 0) || !!estado.desde || !!estado.hasta;
}
// el objeto filtros del contrato: sólo las claves con valor
export function aFiltrosMotor(estado) {
  const r = {};
  if (!estado) return r;
  for (const k of ["mercados", "vendedores", "clientes", "skus"]) if (Array.isArray(estado[k]) && estado[k].length) r[k] = estado[k].slice();
  if (estado.desde) r.desde = estado.desde;
  if (estado.hasta) r.hasta = estado.hasta;
  return r;
}
// filtros cruzados: cada gráfica se calcula con los filtros menos el de su propia dimensión
export function filtrosSin(estado, tipo) {
  const r = aFiltrosMotor(estado);
  if (tipo === "mes") { delete r.desde; delete r.hasta; } else if (LISTA_DE[tipo]) delete r[LISTA_DE[tipo]];
  return r;
}
// las consultas de un cambio de filtros: totales y facturas con todos los filtros; cada gráfica sin el de su dimensión;
// sólo los métodos que lista consultas
export function planConsultas(estado, caps, pagina = { limite: POR_PAGINA, desplazamiento: 0 }) {
  const q = consultasDisponibles(caps), plan = [{ clave: "totales", metodo: "totales", filtros: aFiltrosMotor(estado) }];
  for (const [metodo, tipo] of [["porMes", "mes"], ["mercadoMes", "mercado"], ["porVendedor", "vendedor"], ["porSku", "sku"], ["topClientes", "cliente"]])
    if (q.indexOf(metodo) >= 0) plan.push({ clave: metodo, metodo, filtros: filtrosSin(estado, tipo) });
  if (q.indexOf("facturas") >= 0) plan.push({ clave: "facturas", metodo: "facturas", filtros: aFiltrosMotor(estado), pagina: Object.assign({}, pagina) });
  return plan;
}
// tarjetas de totales; clientes y facturas null (agregada) se muestran como no aplica
export function tarjetasTotales(totales, caps) {
  const t = totales || {};
  const v = (x, f) => (x === null || x === undefined ? "no aplica" : f(x));
  return [
    { clave: "renglones", rotulo: caps && caps.audiencia === "agregada" ? "Filas agregadas" : "Renglones", valor: v(t.renglones, formatearEntero) },
    { clave: "piezas", rotulo: "Piezas", valor: v(t.piezas, formatearEntero) },
    { clave: "importe_centavos", rotulo: "Importe", valor: v(t.importe_centavos, formatearPesos), ancha: true },
    { clave: "clientes", rotulo: "Clientes", valor: v(t.clientes, formatearEntero) },
    { clave: "facturas", rotulo: "Facturas", valor: v(t.facturas, formatearEntero) }
  ];
}
// fichas de los filtros activos; nombres es un Map cliente_id → nombre (vacío si la audiencia no trae nombres)
export function etiquetasFiltros(estado, nombres) {
  const r = [];
  if (!estado) return r;
  const mes = mesDeRango(estado.desde, estado.hasta);
  if (mes) r.push({ tipo: "mes", valor: mes, texto: "Mes: " + nombreMes(mes) });
  else if (estado.desde || estado.hasta) r.push({ tipo: "fechas", valor: null, texto: "Fechas: " + (estado.desde || "inicio") + " a " + (estado.hasta || "fin") });
  for (const [tipo, k] of Object.entries(LISTA_DE)) {
    for (const v of Array.isArray(estado[k]) ? estado[k] : []) {
      const nombre = tipo === "cliente" && nombres && typeof nombres.get === "function" ? nombres.get(v) : undefined;
      r.push({ tipo, valor: v, texto: NOMBRE_TIPO[tipo] + ": " + (nombre ? nombre + " (" + v + ")" : v) });
    }
  }
  return r;
}

/* ---- enteros, pesos y porcentajes con BigInt ---- */
export function aBigInt(v) {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return Number.isSafeInteger(v) ? BigInt(v) : null;
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  return null;
}
export function sumarCentavos(lista) {
  let s = 0n;
  for (const v of Array.isArray(lista) ? lista : []) {
    const b = aBigInt(v);
    if (b === null) return null;
    s += b;
  }
  return s.toString();
}
const miles = d => d.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
// centavos (texto, número entero seguro o BigInt) → pesos con separador de miles y dos decimales; sin flotantes
export function formatearPesos(centavos) {
  const b = aBigInt(centavos);
  if (b === null) return "sin dato";
  const neg = b < 0n, d = (neg ? -b : b).toString().padStart(3, "0");
  return (neg ? "−" : "") + "$" + miles(d.slice(0, -2)) + "." + d.slice(-2);
}
export function formatearEntero(v) {
  const b = aBigInt(v);
  if (b === null) return "sin dato";
  return (b < 0n ? "−" : "") + miles((b < 0n ? -b : b).toString());
}
// parte / total con una décima, redondeo a la mitad hacia arriba; total 0 o inválido → —
export function porcentaje(parte, total) {
  const p = aBigInt(parte), t = aBigInt(total);
  if (p === null || t === null || t === 0n) return "—";
  const x = p * 1000n, neg = (x < 0n) !== (t < 0n);
  const ax = x < 0n ? -x : x, at = t < 0n ? -t : t;
  const q = (ax * 2n + at) / (2n * at);
  const s = q.toString().padStart(2, "0");
  return (neg && q !== 0n ? "−" : "") + s.slice(0, -1) + "." + s.slice(-1) + "%";
}

/* ---- paginación de facturas ---- */
export function paginacion(total, pagina, porPagina = POR_PAGINA) {
  const t = aBigInt(total);
  const n = t === null || t < 0n ? 0 : Number(t);
  const pp = Number.isSafeInteger(porPagina) && porPagina >= 1 && porPagina <= 200 ? porPagina : POR_PAGINA;
  const paginas = Math.max(1, Math.ceil(n / pp));
  const p = Math.min(Math.max(Number.isSafeInteger(pagina) ? pagina : 1, 1), paginas);
  const desplazamiento = (p - 1) * pp;
  return { pagina: p, paginas, limite: pp, desplazamiento, primero: n ? desplazamiento + 1 : 0, ultimo: Math.min(desplazamiento + pp, n), total: n };
}

/* ---- adaptación a capacidades().columnas ---- */
export function columnaCliente(caps) {
  return caps && Array.isArray(caps.columnas) && caps.columnas.indexOf("cliente") >= 0 ? "cliente" : "cliente_id";
}
export function textoCliente(fila, caps) {
  if (!fila) return "";
  const c = columnaCliente(caps);
  return fila[c] != null ? String(fila[c]) : fila.cliente_id != null ? String(fila.cliente_id) : "";
}
const tieneCol = (caps, c) => !!caps && Array.isArray(caps.columnas) && caps.columnas.indexOf(c) >= 0;
export function columnasFacturas(caps) {
  const cli = columnaCliente(caps);
  return [
    { clave: "factura", titulo: "Factura" }, { clave: "fecha", titulo: "Fecha" },
    { clave: cli, titulo: cli === "cliente" ? "Cliente" : "Cliente (id)" },
    { clave: "renglones", titulo: "Renglones", num: true, entero: true }, { clave: "piezas", titulo: "Piezas", num: true, entero: true },
    { clave: "importe_centavos", titulo: "Importe", num: true, pesos: true }
  ].filter(c => c.clave === "renglones" || tieneCol(caps, c.clave));
}
export function columnasLineas(caps) {
  const cli = columnaCliente(caps);
  return [
    { clave: "renglon", titulo: "Renglón", num: true, entero: true }, { clave: "fecha", titulo: "Fecha" },
    { clave: cli, titulo: cli === "cliente" ? "Cliente" : "Cliente (id)" }, { clave: "mercado", titulo: "Mercado" },
    { clave: "vendedor_id", titulo: "Vendedor" }, { clave: "sku", titulo: "SKU" }, { clave: "producto", titulo: "Producto" },
    { clave: "piezas", titulo: "Piezas", num: true, entero: true }, { clave: "importe_centavos", titulo: "Importe", num: true, pesos: true },
    { clave: "parte", titulo: "Parte", num: true }
  ].filter(c => tieneCol(caps, c.clave));
}
export function textoCelda(fila, col) {
  const v = fila ? fila[col.clave] : null;
  if (v == null) return "";
  if (col.pesos) return formatearPesos(v);
  if (col.entero) return formatearEntero(v);
  return String(v);
}

/* ---- datos de las gráficas (sin DOM) ---- */
// importe por mercado a partir de mercadoMes, sumado con BigInt; orden por importe desc y mercado
export function mercadosDeMercadoMes(filas) {
  const m = new Map();
  for (const f of Array.isArray(filas) ? filas : []) {
    const b = aBigInt(f.importe_centavos);
    if (b === null) continue;
    m.set(f.mercado, (m.get(f.mercado) || 0n) + b);
  }
  return Array.from(m.entries()).sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([mercado, v]) => ({ mercado, importe_centavos: v.toString() }));
}
// barras: fracción del largo respecto del mayor valor absoluto (con BigInt), texto en pesos y si su filtro está puesto
export function datosBarras(filas, opciones = {}) {
  const { clave, etiqueta, tipo, estado, valor = "importe_centavos" } = opciones;
  const lista = (Array.isArray(filas) ? filas : []).map(f => {
    const b = aBigInt(f[valor]);
    return { clave: String(f[clave]), etiqueta: etiqueta ? etiqueta(f) : String(f[clave]), valor: b === null ? 0n : b };
  });
  let max = 0n;
  for (const b of lista) { const a = b.valor < 0n ? -b.valor : b.valor; if (a > max) max = a; }
  return lista.map(b => {
    const a = b.valor < 0n ? -b.valor : b.valor;
    return { clave: b.clave, etiqueta: b.etiqueta, valor: b.valor.toString(), texto: formatearPesos(b.valor),
      fraccion: max === 0n ? 0 : Number((a * 10000n) / max) / 10000, activo: filtroActivo(estado, tipo, b.clave) };
  });
}
export function describirGrafica(titulo, barras) {
  if (!barras || !barras.length) return titulo + ": sin datos.";
  let mayor = barras[0];
  for (const b of barras) if (BigInt(b.valor) > BigInt(mayor.valor)) mayor = b;
  const activos = barras.filter(b => b.activo).map(b => b.etiqueta);
  return titulo + ": " + barras.length + (barras.length === 1 ? " barra" : " barras") + ". La mayor es " + mayor.etiqueta + " con " + mayor.texto + "." +
    (activos.length ? " Filtrado por " + activos.join(", ") + "." : "");
}
export function nombreArchivoCSV(audiencia) {
  return "facturacion_" + (Object.prototype.hasOwnProperty.call(NOMBRE_AUDIENCIA, audiencia) ? audiencia : "datos") + "_filtrada.csv";
}

/* ---- pantalla ---- */
const NS_SVG = "http://www.w3.org/2000/svg";
const ALTO_FILA = 36, ALTO_MES = 160, PIE_MES = 20;
let vistas = 0;

export function montarVista(raiz, opciones = {}) {
  const { motor, tema } = opciones || {};
  if (!raiz || typeof raiz.append !== "function" || !raiz.ownerDocument) throw new Error("Falta el elemento raíz de la vista.");
  if (!motor || typeof motor.totales !== "function" || typeof motor.capacidades !== "function") throw new Error("Falta el motor.");
  const doc = raiz.ownerDocument, win = doc.defaultView;
  const uid = "r32v" + (++vistas);
  const trama = uid + "-trama";
  const el = (tag, clase, texto) => {
    const e = doc.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined && texto !== null) e.textContent = texto;
    return e;
  };
  const sv = (tag, attrs) => {
    const e = doc.createElementNS(NS_SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
    return e;
  };
  const boton = (texto, clase, alClic) => {
    const b = el("button", clase || "v-btn", texto);
    b.type = "button";
    b.addEventListener("click", alClic);
    return b;
  };
  const mensaje = e => (e && e.message ? e.message : String(e));

  let caps = null, estado = estadoVacio(), pagina = 1, ronda = 0, rondaFac = 0, destruido = false, ultimo = null, abierta = null;
  let nombres = new Map(), focoPendiente = null;
  const modos = {};

  function ponerTema(t) {
    const r = doc.documentElement;
    if (t === "dark" || t === "light") r.setAttribute("data-theme", t);
    else if (t === null) r.removeAttribute("data-theme");
  }
  if (tema !== undefined) ponerTema(tema);

  /* armazón */
  const cont = el("div", "r32-vista");
  const cab = el("div", "v-cab");
  const contexto = el("p", "v-contexto", "");
  const exportar = boton("Exportar lo filtrado (CSV)", "v-btn v-principal", () => exportarCSV());
  exportar.disabled = true;
  cab.append(contexto, exportar);
  const filtrosCaja = el("div", "v-filtros");
  filtrosCaja.setAttribute("role", "group");
  filtrosCaja.setAttribute("aria-label", "Filtros activos");
  filtrosCaja.tabIndex = -1;
  const aviso = el("p", "v-aviso", "Cargando…");
  aviso.setAttribute("role", "status");
  aviso.setAttribute("aria-live", "polite");
  const errorCaja = el("div", "v-error");
  errorCaja.setAttribute("role", "alert");
  errorCaja.hidden = true;
  const vacioCaja = el("div", "v-vacio");
  vacioCaja.hidden = true;
  const cuerpo = el("div", "v-cuerpo");
  cuerpo.hidden = true;
  const tarjetas = el("section", "v-tarjetas");
  tarjetas.setAttribute("aria-label", "Totales de lo filtrado");
  const graficas = el("div", "v-graficas");
  const PANELES = [
    { id: "mes", titulo: "Importe por mes", tipo: "mes", vertical: true },
    { id: "mercado", titulo: "Importe por mercado", tipo: "mercado" },
    { id: "vendedor", titulo: "Importe por vendedor", tipo: "vendedor" },
    { id: "sku", titulo: "Top 20 SKU por importe", tipo: "sku" },
    { id: "cliente", titulo: "Top 20 clientes por importe", tipo: "cliente" }
  ];
  for (const p of PANELES) {
    p.caja = el("section", "v-panel v-panel-" + p.id);
    const h = el("h3", null, p.titulo);
    h.id = uid + "-h-" + p.id;
    p.caja.setAttribute("aria-labelledby", h.id);
    p.cambio = boton("Ver como tabla", "v-btn v-chico", () => { modos[p.id] = modos[p.id] === "tabla" ? "grafica" : "tabla"; pintarPanel(p); });
    const enc = el("div", "v-panel-cab");
    enc.append(h, p.cambio);
    p.cuerpo = el("div", "v-panel-cuerpo");
    p.caja.append(enc, p.cuerpo);
    graficas.append(p.caja);
    modos[p.id] = "grafica";
  }
  const facturasCaja = el("section", "v-facturas");
  const hFac = el("h3", null, "Facturas");
  hFac.id = uid + "-h-facturas";
  facturasCaja.setAttribute("aria-labelledby", hFac.id);
  const infoFac = el("p", "v-info");
  infoFac.tabIndex = -1;
  const tablaFac = el("div", "v-tabla-caja");
  const navFac = el("div", "v-paginas");
  navFac.setAttribute("role", "group");
  navFac.setAttribute("aria-label", "Páginas de facturas");
  facturasCaja.append(hFac, infoFac, tablaFac, navFac);
  const lineasCaja = el("section", "v-lineas");
  lineasCaja.hidden = true;
  cuerpo.append(tarjetas, graficas, facturasCaja, lineasCaja);
  cont.append(cab, filtrosCaja, aviso, errorCaja, vacioCaja, cuerpo);
  raiz.replaceChildren(cont);

  /* tablas */
  function tabla(columnas, filas, celdaPrimera, titulo) {
    const t = el("table", "v-tabla");
    if (titulo) t.append(el("caption", "v-sr", titulo));
    const thead = el("thead"), tr = el("tr");
    for (const c of columnas) {
      const th = el("th", c.num ? "num" : null, c.titulo);
      th.scope = "col";
      tr.append(th);
    }
    thead.append(tr);
    const tb = el("tbody");
    for (const f of filas) {
      const fila = el("tr");
      columnas.forEach((c, j) => {
        if (j === 0) {
          const th = el("th", c.num ? "num" : null);
          th.scope = "row";
          if (celdaPrimera) th.append(celdaPrimera(f)); else th.textContent = textoCelda(f, c);
          fila.append(th);
        } else fila.append(el("td", c.num ? "num" : null, textoCelda(f, c)));
      });
      tb.append(fila);
    }
    t.append(thead, tb);
    const caja = el("div", "v-tabla-caja");
    caja.append(t);
    return caja;
  }

  /* gráficas */
  function defsTrama() {
    const defs = sv("defs");
    const p = sv("pattern", { id: trama, patternUnits: "userSpaceOnUse", width: 6, height: 6 });
    p.append(sv("rect", { width: 6, height: 6, class: "v-trama-fondo" }), sv("path", { d: "M0 6 L6 0 M-1 1 L1 -1 M5 7 L7 5", class: "v-trama-linea" }));
    defs.append(p);
    return defs;
  }
  function barraClic(g, p, b, ofrece) {
    const titulo = sv("title");
    titulo.textContent = b.etiqueta + ": " + b.texto + (ofrece ? (b.activo ? " (clic para quitar el filtro)" : " (clic para filtrar)") : "");
    g.append(titulo);
    if (ofrece) g.addEventListener("click", () => cambiarFiltro(p.tipo, b.clave));
  }
  function graficaHorizontal(p, barras, ofrece) {
    const s = sv("svg", { class: "v-svg" + (barras.some(b => b.activo) ? " con-seleccion" : ""), width: "100%", height: barras.length * ALTO_FILA + 2,
      role: "img", "aria-label": describirGrafica(p.titulo, barras) });
    s.append(defsTrama());
    barras.forEach((b, i) => {
      const y = i * ALTO_FILA;
      const g = sv("g", { class: "v-barra" + (b.activo ? " activo" : "") + (ofrece ? " v-clic" : "") });
      const et = sv("text", { x: 0, y: y + 13, class: "v-et" });
      et.textContent = (b.activo ? "✓ " : "") + b.etiqueta;
      const val = sv("text", { x: "100%", y: y + 13, "text-anchor": "end", class: "v-val" });
      val.textContent = b.texto;
      const pista = sv("rect", { x: 0, y: y + 18, width: "100%", height: 12, class: "v-pista" });
      const r = sv("rect", { x: 0, y: y + 18, width: (b.fraccion * 100).toFixed(2) + "%", height: 12, class: "v-r" });
      if (b.activo) r.style.fill = "url(#" + trama + ")";
      g.append(pista, r, et, val);
      barraClic(g, p, b, ofrece);
      s.append(g);
    });
    return s;
  }
  function graficaVertical(p, barras, ofrece) {
    const n = barras.length, slot = 100 / n;
    const s = sv("svg", { class: "v-svg" + (barras.some(b => b.activo) ? " con-seleccion" : ""), width: "100%", height: ALTO_MES + PIE_MES,
      role: "img", "aria-label": describirGrafica(p.titulo, barras) });
    s.append(defsTrama());
    s.append(sv("line", { x1: 0, x2: "100%", y1: ALTO_MES + 0.5, y2: ALTO_MES + 0.5, class: "v-eje" }));
    barras.forEach((b, i) => {
      const alto = b.fraccion > 0 ? Math.max(1, b.fraccion * (ALTO_MES - 16)) : 0;
      const g = sv("g", { class: "v-barra" + (b.activo ? " activo" : "") + (ofrece ? " v-clic" : "") });
      const zona = sv("rect", { x: (i * slot).toFixed(3) + "%", y: 0, width: slot.toFixed(3) + "%", height: ALTO_MES + PIE_MES, class: "v-zona" });
      const r = sv("rect", { x: (i * slot + slot * 0.15).toFixed(3) + "%", y: ALTO_MES - alto, width: (slot * 0.7).toFixed(3) + "%", height: alto, class: "v-r" });
      if (b.activo) r.style.fill = "url(#" + trama + ")";
      const et = sv("text", { x: ((i + 0.5) * slot).toFixed(3) + "%", y: ALTO_MES + 15, "text-anchor": "middle", class: "v-et" });
      et.textContent = mesCorto(b.clave);
      g.append(zona, r, et);
      if (b.activo) {
        const marca = sv("text", { x: ((i + 0.5) * slot).toFixed(3) + "%", y: Math.max(12, ALTO_MES - alto - 4), "text-anchor": "middle", class: "v-marca" });
        marca.textContent = "✓";
        g.append(marca);
      }
      barraClic(g, p, b, ofrece);
      s.append(g);
    });
    return s;
  }
  function tablaBarras(p, barras, ofrece) {
    const cols = [{ clave: "etiqueta", titulo: p.id === "mes" ? "Mes" : NOMBRE_TIPO[p.tipo] }, { clave: "texto", titulo: "Importe", num: true },
      { clave: "pct", titulo: "% de lo mostrado", num: true }];
    const suma = sumarCentavos(barras.map(b => b.valor));
    const filas = barras.map(b => ({ etiqueta: (b.activo ? "✓ " : "") + b.etiqueta, texto: b.texto, pct: porcentaje(b.valor, suma), b }));
    const caja = tabla(cols, filas, null, p.titulo);
    if (ofrece) {
      const t = caja.firstChild;
      const th = el("th", null, "Filtro");
      th.scope = "col";
      t.tHead.rows[0].append(th);
      Array.from(t.tBodies[0].rows).forEach((fila, i) => {
        const b = barras[i], td = el("td");
        const bt = boton(b.activo ? "Quitar filtro" : "Filtrar", "v-btn v-chico", () => {
          focoPendiente = { panel: p.id, clave: b.clave };
          cambiarFiltro(p.tipo, b.clave);
        });
        bt.setAttribute("aria-pressed", String(b.activo));
        bt.setAttribute("aria-label", (b.activo ? "Quitar filtro " : "Filtrar por ") + b.etiqueta);
        bt.dataset.clave = b.clave;
        td.append(bt);
        fila.append(td);
      });
    }
    return caja;
  }
  function barrasDe(p) {
    const d = ultimo;
    switch (p.id) {
      case "mes": return datosBarras(d.porMes, { clave: "mes", etiqueta: f => nombreMes(f.mes), tipo: "mes", estado });
      case "mercado": return datosBarras(d.mercados, { clave: "mercado", tipo: "mercado", estado });
      case "vendedor": return datosBarras(d.vendedores, { clave: "vendedor_id", tipo: "vendedor", estado });
      case "sku": return datosBarras(d.skus, { clave: "sku", etiqueta: f => (f.producto ? f.sku + " · " + f.producto : f.sku), tipo: "sku", estado });
      default: return datosBarras(d.clientes, { clave: "cliente_id", etiqueta: f => textoCliente(f, caps), tipo: "cliente", estado });
    }
  }
  function pintarPanel(p) {
    if (!ultimo) return;
    const barras = barrasDe(p), ofrece = filtrosOfrecidos(caps)[p.tipo], tablaModo = modos[p.id] === "tabla";
    p.cambio.textContent = tablaModo ? "Ver como gráfica" : "Ver como tabla";
    if (!barras.length) { p.cuerpo.replaceChildren(el("p", "v-nada", "Sin datos con estos filtros.")); return; }
    p.cuerpo.replaceChildren(tablaModo ? tablaBarras(p, barras, ofrece) : p.vertical ? graficaVertical(p, barras, ofrece) : graficaHorizontal(p, barras, ofrece));
    if (focoPendiente && focoPendiente.panel === p.id) {
      const destino = Array.from(p.cuerpo.querySelectorAll("button")).find(x => x.dataset.clave === focoPendiente.clave);
      (destino || p.cambio).focus();
      focoPendiente = null;
    }
  }

  /* tarjetas, filtros, facturas y líneas */
  function pintarContexto() {
    const agregada = caps.audiencia === "agregada";
    const partes = ["Audiencia: " + (NOMBRE_AUDIENCIA[caps.audiencia] || String(caps.audiencia)),
      formatearEntero(caps.renglones) + (agregada ? " filas agregadas" : " renglones")];
    const dm = caps.dominios || {};
    if (dm.desde && dm.hasta) partes.push(agregada ? dm.desde.slice(0, 7) + " a " + dm.hasta.slice(0, 7) : dm.desde + " a " + dm.hasta);
    if (!agregada && columnaCliente(caps) === "cliente_id") partes.push("clientes por id");
    if (Array.isArray(caps.columnas) && caps.audiencia === "vendedor" && caps.columnas.indexOf("vendedor_id") < 0) partes.push("rama de varios vendedores");
    contexto.textContent = partes.join(" · ");
  }
  function pintarFiltros(enfocar) {
    const et = etiquetasFiltros(estado, nombres);
    if (!et.length) filtrosCaja.replaceChildren(el("span", "v-sin", "Sin filtros. Haz clic en una barra, o abre una gráfica como tabla, para filtrar."));
    else {
      const hijos = [el("span", "v-rotulo", "Filtros:")];
      for (const e of et) {
        const ficha = el("span", "v-ficha");
        const q = boton("Quitar", "v-btn v-chico", () => { estado = quitarFiltro(estado, e.tipo, e.valor, caps); refrescar(true); });
        q.setAttribute("aria-label", "Quitar " + e.texto);
        ficha.append(el("span", null, e.texto), q);
        hijos.push(ficha);
      }
      hijos.push(boton("Limpiar todo", "v-btn v-chico", () => { estado = limpiarFiltros(); refrescar(true); }));
      filtrosCaja.replaceChildren(...hijos);
    }
    if (enfocar) { const b = filtrosCaja.querySelector("button"); (b || filtrosCaja).focus(); }
  }
  function pintarTarjetas() {
    tarjetas.replaceChildren(...tarjetasTotales(ultimo.totales, caps).map(t => {
      const d = el("div", "v-tarjeta" + (t.ancha ? " v-tarjeta-ancha" : "") + (t.valor === "no aplica" ? " v-no-aplica" : ""));
      d.append(el("span", "v-rot", t.rotulo), el("span", "v-cifra", t.valor));
      return d;
    }));
  }
  function pintarFacturas() {
    const of = ofrecimientos(caps);
    facturasCaja.hidden = !of.facturas;
    if (!of.facturas || !ultimo.facturas) return;
    const pg = paginacion(ultimo.totales.facturas, pagina);
    infoFac.textContent = pg.total ? "Facturas " + formatearEntero(pg.primero) + " a " + formatearEntero(pg.ultimo) + " de " + formatearEntero(pg.total) +
      (of.drill ? ". Abre una para ver sus líneas." : ".") : "Sin facturas.";
    const cols = columnasFacturas(caps);
    tablaFac.replaceChildren(tabla(cols, ultimo.facturas, f => {
      if (!of.drill) return doc.createTextNode(f.factura);
      const b = boton(f.factura, "v-enlace", () => abrirFactura(f.factura));
      b.setAttribute("aria-expanded", String(abierta === f.factura));
      b.setAttribute("aria-controls", uid + "-lineas");
      return b;
    }, "Facturas de lo filtrado"));
    const ant = boton("Anterior", "v-btn v-chico", () => cambiarPagina(pg.pagina - 1));
    ant.disabled = pg.pagina <= 1;
    const sig = boton("Siguiente", "v-btn v-chico", () => cambiarPagina(pg.pagina + 1));
    sig.disabled = pg.pagina >= pg.paginas;
    navFac.replaceChildren(ant, el("span", "v-pagina", "Página " + pg.pagina + " de " + pg.paginas), sig);
  }
  async function cambiarPagina(n) {
    const pg = paginacion(ultimo.totales.facturas, n);
    const mia = ++rondaFac;
    infoFac.textContent = "Consultando facturas…";
    try {
      const filas = await motor.facturas(aFiltrosMotor(estado), { limite: pg.limite, desplazamiento: pg.desplazamiento });
      if (destruido || mia !== rondaFac) return;
      pagina = pg.pagina;
      ultimo.facturas = filas;
      pintarFacturas();
      infoFac.focus();
    } catch (e) { if (!destruido && mia === rondaFac) mostrarError(e); }
  }
  async function abrirFactura(id) {
    if (!ofrecimientos(caps).drill) return;
    if (abierta === id) { cerrarLineas(); return; }
    try {
      const filas = await motor.factura(id);
      if (destruido) return;
      abierta = id;
      pintarFacturas();
      const h = el("h3", null, "Líneas de la factura " + id);
      h.tabIndex = -1;
      const cerrar = boton("Cerrar", "v-btn v-chico", cerrarLineas);
      const enc = el("div", "v-panel-cab");
      enc.append(h, cerrar);
      lineasCaja.id = uid + "-lineas";
      lineasCaja.replaceChildren(enc, filas.length ? tabla(columnasLineas(caps), filas, null, "Líneas de la factura " + id) : el("p", "v-nada", "La factura no tiene líneas."));
      lineasCaja.hidden = false;
      h.focus();
    } catch (e) { if (!destruido) mostrarError(e); }
  }
  function cerrarLineas() {
    const id = abierta;
    abierta = null;
    lineasCaja.hidden = true;
    lineasCaja.replaceChildren();
    if (ultimo) pintarFacturas();
    const b = Array.from(tablaFac.querySelectorAll("button")).find(x => x.textContent === id);
    if (b) b.focus();
  }

  /* consultas */
  function mostrarError(e) {
    aviso.textContent = "";
    errorCaja.replaceChildren(el("p", null, "No se pudo consultar: " + mensaje(e)), boton("Reintentar", "v-btn", () => (caps ? refrescar(false) : iniciar())));
    errorCaja.hidden = false;
    cuerpo.hidden = true;
    vacioCaja.hidden = true;
  }
  function pintarTodo() {
    const t = ultimo.totales, vacio = t.renglones === "0";
    errorCaja.hidden = true;
    vacioCaja.hidden = !vacio;
    cuerpo.hidden = vacio;
    exportar.disabled = vacio;
    if (vacio) {
      const hijos = [el("p", null, hayFiltros(estado) ? "Ningún renglón cumple los filtros." : "El archivo no trae renglones.")];
      if (hayFiltros(estado)) hijos.push(boton("Quitar filtros", "v-btn", () => { estado = limpiarFiltros(); refrescar(true); }));
      vacioCaja.replaceChildren(...hijos);
      aviso.textContent = "Sin renglones con estos filtros.";
      return;
    }
    pintarTarjetas();
    const of = ofrecimientos(caps);
    for (const p of PANELES) { p.caja.hidden = !of[p.id]; if (of[p.id]) pintarPanel(p); }
    pintarFacturas();
    aviso.textContent = "Listo: " + formatearEntero(t.renglones) + " renglones" + (hayFiltros(estado) ? " con los filtros." : ".");
  }
  async function refrescar(enfocarFiltros) {
    const mia = ++ronda;
    rondaFac++;
    estado = validarEstado(estado, caps);
    pintarFiltros(enfocarFiltros);
    const plan = planConsultas(estado, caps);
    aviso.textContent = "Consultando…";
    cont.setAttribute("aria-busy", "true");
    try {
      const res = await Promise.all(plan.map(c => (c.metodo === "facturas" ? motor.facturas(c.filtros, c.pagina) : motor[c.metodo](c.filtros))));
      if (destruido || mia !== ronda) return;
      const r = {};
      plan.forEach((c, i) => { r[c.clave] = res[i]; });
      ultimo = { totales: (r.totales && r.totales[0]) || { renglones: "0", piezas: "0", importe_centavos: "0", clientes: null, facturas: null },
        porMes: r.porMes || [], mercados: mercadosDeMercadoMes(r.mercadoMes), vendedores: r.porVendedor || [], skus: r.porSku || [],
        clientes: r.topClientes || [], facturas: r.facturas || null };
      pagina = 1;
      if (abierta !== null) { abierta = null; lineasCaja.hidden = true; lineasCaja.replaceChildren(); }
      pintarTodo();
    } catch (e) {
      if (!destruido && mia === ronda) mostrarError(e);
    } finally {
      if (!destruido && mia === ronda) cont.removeAttribute("aria-busy");
    }
  }
  function cambiarFiltro(tipo, valor) {
    estado = alternarFiltro(estado, tipo, valor, caps);
    refrescar(false);
  }
  async function exportarCSV() {
    if (destruido || !caps) return;
    exportar.disabled = true;
    aviso.textContent = "Preparando el CSV…";
    try {
      const texto = await motor.exportarCSV(aFiltrosMotor(estado), { bom: true });
      if (destruido) return;
      const url = win.URL.createObjectURL(new win.Blob([texto], { type: "text/csv;charset=utf-8" }));
      const a = el("a");
      a.href = url;
      a.download = nombreArchivoCSV(caps.audiencia);
      a.hidden = true;
      cont.append(a);
      a.click();
      a.remove();
      win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
      aviso.textContent = "CSV listo: " + formatearEntero(ultimo ? ultimo.totales.renglones : "0") + " renglones.";
    } catch (e) {
      if (!destruido) aviso.textContent = "No se pudo exportar: " + mensaje(e);
    } finally {
      if (!destruido) exportar.disabled = !ultimo || ultimo.totales.renglones === "0";
    }
  }
  async function iniciar() {
    errorCaja.hidden = true;
    aviso.textContent = "Cargando…";
    try {
      caps = await motor.capacidades();
      if (destruido) return;
      const clientes = caps && caps.dominios && Array.isArray(caps.dominios.clientes) ? caps.dominios.clientes : [];
      nombres = new Map(clientes.filter(c => c && c.nombre).map(c => [c.id, c.nombre]));
      exportar.hidden = !ofrecimientos(caps).exportar;
      pintarContexto();
    } catch (e) {
      caps = null;
      if (!destruido) mostrarError(e);
      return;
    }
    await refrescar(false);
  }
  const listo = iniciar();

  return {
    listo,
    ponerTema,
    estado: () => validarEstado(estado, caps),
    destruir() {
      destruido = true;
      ronda++;
      rondaFac++;
      raiz.replaceChildren();
    }
  };
}
