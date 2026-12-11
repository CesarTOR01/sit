// Vista del mapa del SIT: valida el contrato geo/1, agrega por mes o por año y calcula la escala de cinco tonos.
// Módulo sin DOM ni red: lo prueba node y lo usa mapa_pagina.js. Importes en centavos enteros; los totales y los
// porcentajes no pasan por números de punto flotante.

export const CONTRATO = "geo/1";
export const AUDIENCIAS = ["completa", "agregada"];
export const ANIO = "anio";
export const MAX_FILAS = 20000;
export const MAX_PROBLEMAS = 20;
export const TONOS = 5;

// Los 32 estados con su clave ISO 3166-2 y su nombre. La clave de la Ciudad de México es MX-DIF (la que trae Natural Earth); MX-CMX se acepta y se guarda como MX-DIF.
export const ESTADOS_MX = [
  ["MX-AGU", "Aguascalientes"], ["MX-BCN", "Baja California"], ["MX-BCS", "Baja California Sur"], ["MX-CAM", "Campeche"], ["MX-CHP", "Chiapas"],
  ["MX-CHH", "Chihuahua"], ["MX-DIF", "Ciudad de México"], ["MX-COA", "Coahuila"], ["MX-COL", "Colima"], ["MX-DUR", "Durango"],
  ["MX-GUA", "Guanajuato"], ["MX-GRO", "Guerrero"], ["MX-HID", "Hidalgo"], ["MX-JAL", "Jalisco"], ["MX-MEX", "Estado de México"],
  ["MX-MIC", "Michoacán"], ["MX-MOR", "Morelos"], ["MX-NAY", "Nayarit"], ["MX-NLE", "Nuevo León"], ["MX-OAX", "Oaxaca"],
  ["MX-PUE", "Puebla"], ["MX-QUE", "Querétaro"], ["MX-ROO", "Quintana Roo"], ["MX-SLP", "San Luis Potosí"], ["MX-SIN", "Sinaloa"],
  ["MX-SON", "Sonora"], ["MX-TAB", "Tabasco"], ["MX-TAM", "Tamaulipas"], ["MX-TLA", "Tlaxcala"], ["MX-VER", "Veracruz"],
  ["MX-YUC", "Yucatán"], ["MX-ZAC", "Zacatecas"]
];
const NOMBRES_MX = new Map(ESTADOS_MX);
const ALIAS_MX = new Map([["MX-CMX", "MX-DIF"]]);
// Nombres de respaldo de algunos países (el archivo de contornos trae el nombre de todos; si no carga, se muestra la clave)
const NOMBRES_PAIS = new Map([["USA", "Estados Unidos"], ["CAN", "Canadá"], ["GTM", "Guatemala"], ["HND", "Honduras"], ["SLV", "El Salvador"], ["NIC", "Nicaragua"],
  ["CRI", "Costa Rica"], ["PAN", "Panamá"], ["CUB", "Cuba"], ["DOM", "República Dominicana"], ["COL", "Colombia"], ["VEN", "Venezuela"], ["ECU", "Ecuador"],
  ["PER", "Perú"], ["BOL", "Bolivia"], ["CHL", "Chile"], ["ARG", "Argentina"], ["URY", "Uruguay"], ["PRY", "Paraguay"], ["BRA", "Brasil"], ["ESP", "España"]]);

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_PAIS = /^[A-Z]{3}$/;
const RE_LLAVE = /^[A-Za-z0-9_]{1,40}$/;
// llaves que identifican a una persona, un cliente, un pedido, una factura o un código postal: el archivo se rechaza si aparece una
const PROHIBIDAS = /persona|cliente|pedido|factura|postal|^cp$|codigo|nombre|correo|mail|rfc|vendedor|usuario|folio|direccion|telefono|curp/i;
const LLAVES_RAIZ = ["contrato", "audiencia", "meses", "mexico", "mundo", "sin_asignar"];
const LLAVES_FILA = ["clave", "mes", "importe_centavos", "piezas"];
const LLAVES_SIN = ["ambito", "mes", "importe_centavos", "piezas"];

const esObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const entero = Number.isSafeInteger;

export function claveMx(c) {
  if (typeof c !== "string") return null;
  const k = ALIAS_MX.has(c) ? ALIAS_MX.get(c) : c;
  return NOMBRES_MX.has(k) ? k : null;
}
export const nombreMx = c => { const k = claveMx(c); return k ? NOMBRES_MX.get(k) : null; };
export const nombrePais = (c, nombres) => (nombres && Object.prototype.hasOwnProperty.call(nombres, c) && typeof nombres[c] === "string" ? nombres[c] : NOMBRES_PAIS.has(c) ? NOMBRES_PAIS.get(c) : c);

/* ======================= validación de geo/1 ======================= */
// Devuelve { ok, problemas, datos }. `datos` sólo viene si ok y trae las claves de estado ya normalizadas. opciones.audiencia: la que pidió la página.
export function validarGeo(g, opciones = {}) {
  const p = [];
  const hay = t => { if (!p.includes(t)) p.push(t); };
  const fin = () => ({ ok: p.length === 0, problemas: p.length > MAX_PROBLEMAS ? p.slice(0, MAX_PROBLEMAS).concat(["y " + (p.length - MAX_PROBLEMAS) + " problemas más"]) : p, datos: null });
  if (!esObj(g)) { hay("la entrada no es un objeto"); return fin(); }
  const llaves = (o, permitidas, donde) => {
    for (const k of Object.keys(o)) {
      if (permitidas.includes(k)) continue;
      if (PROHIBIDAS.test(k)) hay("campo que identifica persona, cliente, pedido o código postal en " + donde + (RE_LLAVE.test(k) ? ": " + k : ""));
      else hay("campo no permitido en " + donde + (RE_LLAVE.test(k) ? ": " + k : ""));
    }
  };
  llaves(g, LLAVES_RAIZ, "la entrada");
  if (g.contrato !== CONTRATO) hay("el contrato no es " + CONTRATO);
  if (!AUDIENCIAS.includes(g.audiencia)) hay("audiencia no permitida");
  else if (opciones.audiencia !== undefined && opciones.audiencia !== g.audiencia) hay("el archivo es de otra audiencia");
  const agregada = g.audiencia === "agregada";
  let meses = [];
  if (!Array.isArray(g.meses) || !g.meses.length) hay("meses no es una lista con elementos");
  else if (g.meses.some(m => typeof m !== "string" || !RE_MES.test(m))) hay("meses trae valores que no son AAAA-MM");
  else if (g.meses.some((m, i) => i > 0 && m <= g.meses[i - 1])) hay("meses no está en orden ni sin repetir");
  else meses = g.meses.slice();
  const setMeses = new Set(meses);
  // los importes pueden ser negativos (notas de crédito): la escala de tonos sólo cuenta los positivos
  const importe = (f, donde) => { if (!entero(f.importe_centavos)) hay("importe_centavos de " + donde + " no es un entero de centavos"); };
  const piezas = (f, donde) => {
    if (agregada) { if (f.piezas !== undefined) hay("la audiencia agregada no trae piezas (" + donde + ")"); }
    else if (!entero(f.piezas) || f.piezas < 0) hay("piezas de " + donde + " no es un entero de 0 o más");
  };
  const mesDe = (f, donde) => { if (typeof f.mes !== "string" || !RE_MES.test(f.mes)) hay("mes de " + donde + " no es AAAA-MM"); else if (meses.length && !setMeses.has(f.mes)) hay("mes de " + donde + " fuera de meses"); };
  const ambito = (nombre, esMx) => {
    const lista = g[nombre];
    if (!Array.isArray(lista)) { hay(nombre + " no es lista"); return []; }
    if (lista.length > MAX_FILAS) { hay(nombre + " pasa de " + MAX_FILAS + " renglones"); return []; }
    const vistos = new Set(), buenas = [];
    lista.forEach((f, i) => {
      const donde = nombre + "[" + i + "]";
      if (!esObj(f)) { hay(donde + " no es un objeto"); return; }
      llaves(f, LLAVES_FILA, nombre);
      const k = esMx ? claveMx(f.clave) : (typeof f.clave === "string" && RE_PAIS.test(f.clave) ? f.clave : null);
      if (k === null) hay(donde + ": clave " + (esMx ? "de estado" : "de país") + " desconocida");
      mesDe(f, donde); importe(f, donde); piezas(f, donde);
      if (k !== null && typeof f.mes === "string") { const u = k + "|" + f.mes; if (vistos.has(u)) hay(donde + ": renglón repetido para esa clave y mes"); vistos.add(u); }
      buenas.push({ clave: k, mes: f.mes, importe_centavos: f.importe_centavos, piezas: agregada ? null : f.piezas });
    });
    return buenas;
  };
  const mexico = ambito("mexico", true), mundo = ambito("mundo", false);
  const sin = [];
  if (!Array.isArray(g.sin_asignar)) hay("sin_asignar no es lista");
  else if (g.sin_asignar.length > MAX_FILAS) hay("sin_asignar pasa de " + MAX_FILAS + " renglones");
  else {
    const vistos = new Set();
    g.sin_asignar.forEach((f, i) => {
      const donde = "sin_asignar[" + i + "]";
      if (!esObj(f)) { hay(donde + " no es un objeto"); return; }
      llaves(f, LLAVES_SIN, "sin_asignar");
      if (f.ambito !== "mexico" && f.ambito !== "mundo") hay(donde + ": ambito debe ser mexico o mundo");
      mesDe(f, donde); importe(f, donde); piezas(f, donde);
      const u = f.ambito + "|" + f.mes; if (vistos.has(u)) hay(donde + ": renglón repetido para ese ámbito y mes"); vistos.add(u);
      sin.push({ ambito: f.ambito, mes: f.mes, importe_centavos: f.importe_centavos, piezas: agregada ? null : f.piezas });
    });
  }
  const r = fin();
  if (r.ok) r.datos = { contrato: CONTRATO, audiencia: g.audiencia, meses, mexico, mundo, sin_asignar: sin };
  return r;
}

/* ======================= escala de tonos ======================= */
// Cinco tonos por cuantiles de la posición (rango) de cada región con importe mayor que cero. Los importes iguales comparten tono:
// el de la primera posición del grupo de empatados; el orden de la entrada no cambia nada (se desempata por clave). Si todos los
// importes son iguales (o hay una sola región), todos van en el tono 5. El tono 0 es sin facturas y no entra en la escala.
export function tonosPorCuantiles(items) {
  const r = (Array.isArray(items) ? items : []).filter(x => esObj(x) && entero(x.importe_centavos) && x.importe_centavos > 0)
    .slice().sort((a, b) => a.importe_centavos - b.importe_centavos || (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
  const n = r.length, tonos = new Map();
  if (!n) return tonos;
  if (r[0].importe_centavos === r[n - 1].importe_centavos) { for (const x of r) tonos.set(x.clave, TONOS); return tonos; }
  let primero = 0;
  r.forEach((x, i) => { if (i > 0 && x.importe_centavos !== r[i - 1].importe_centavos) primero = i; tonos.set(x.clave, 1 + Math.floor(primero * TONOS / n)); });
  return tonos;
}

/* ======================= agregación ======================= */
const sumar = (a, b, que) => { const s = a + b; if (!entero(s)) throw new Error("La suma de " + que + " se sale del rango."); return s; };
// ambito: "mexico" o "mundo"; mes: "AAAA-MM" (uno de datos.meses) o ANIO. nombres: { clave: nombre } de los contornos (países).
export function agregar(datos, ambito, mes, nombres) {
  if (!esObj(datos) || !Array.isArray(datos.meses)) throw new Error("Datos geo/1 no válidos.");
  if (ambito !== "mexico" && ambito !== "mundo") throw new Error("Ámbito desconocido.");
  if (mes !== ANIO && !datos.meses.includes(mes)) throw new Error("Mes fuera del archivo.");
  const agregada = datos.audiencia === "agregada";
  const porClave = new Map();
  for (const f of datos[ambito]) {
    if (mes !== ANIO && f.mes !== mes) continue;
    const a = porClave.get(f.clave) || { importe: 0, piezas: 0 };
    a.importe = sumar(a.importe, f.importe_centavos, "importes"); if (!agregada) a.piezas = sumar(a.piezas, f.piezas, "piezas");
    porClave.set(f.clave, a);
  }
  const claves = ambito === "mexico" ? ESTADOS_MX.map(e => e[0]) : [...porClave.keys()].sort();
  const regiones = claves.map(clave => {
    const a = porClave.get(clave);
    return { clave, nombre: ambito === "mexico" ? NOMBRES_MX.get(clave) : nombrePais(clave, nombres), importe_centavos: a ? a.importe : 0, piezas: agregada ? null : (a ? a.piezas : 0), tono: 0 };
  });
  const tonos = tonosPorCuantiles(regiones);
  for (const r of regiones) r.tono = tonos.get(r.clave) || 0;
  let sinImp = 0, sinPz = 0;
  for (const f of datos.sin_asignar) if (f.ambito === ambito && (mes === ANIO || f.mes === mes)) { sinImp = sumar(sinImp, f.importe_centavos, "importes"); if (!agregada) sinPz = sumar(sinPz, f.piezas, "piezas"); }
  let total = sinImp, totalPz = sinPz;
  for (const r of regiones) { total = sumar(total, r.importe_centavos, "importes"); if (!agregada) totalPz = sumar(totalPz, r.piezas, "piezas"); }
  const conteo = [0, 0, 0, 0, 0, 0];
  for (const r of regiones) conteo[r.tono]++;
  const cortes = [2, 3, 4, 5].map(t => { const v = regiones.filter(r => r.tono === t).map(r => r.importe_centavos); return v.length ? Math.min(...v) : null; });
  return { ambito, mes, audiencia: datos.audiencia, regiones, sin_asignar: { importe_centavos: sinImp, piezas: agregada ? null : sinPz }, total_centavos: total, total_piezas: agregada ? null : totalPz, conteo_tonos: conteo, cortes };
}

/* ======================= formato y textos ======================= */
const miles = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const fmtPesos = c => (c < 0 ? "-" : "") + "$" + miles(String(Math.floor(Math.abs(c) / 100))) + "." + String(Math.abs(c) % 100).padStart(2, "0");
export const fmtPiezas = n => miles(String(n));
// porcentaje con un decimal, a la mitad hacia arriba, con enteros grandes (BigInt)
export function fmtPct(parte, total) {
  if (!entero(parte) || !entero(total) || total <= 0) return "0.0 %";
  const a = parte < 0 ? -parte : parte;
  const d = (BigInt(a) * 1000n + BigInt(total) / 2n) / BigInt(total);
  return (parte < 0 && d !== 0n ? "-" : "") + (d / 10n).toString() + "." + (d % 10n).toString() + " %";
}
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const nombreMes = m => m === ANIO ? "Todo el año" : (RE_MES.test(m) ? MESES[Number(m.slice(5)) - 1] + " " + m.slice(0, 4) : String(m));

// La lista equivalente: las regiones con facturas, de más a menos, con las mismas cifras que pinta el mapa; el resto se cuenta.
export function filasLista(res) {
  const con = res.regiones.filter(r => r.importe_centavos !== 0).slice().sort((a, b) => b.importe_centavos - a.importe_centavos || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));
  return {
    filas: con.map(r => ({ clave: r.clave, nombre: r.nombre, tono: r.tono, importe_centavos: r.importe_centavos, importe: fmtPesos(r.importe_centavos), piezas: r.piezas === null ? null : fmtPiezas(r.piezas), pct: fmtPct(r.importe_centavos, res.total_centavos) })),
    sin_facturas: res.regiones.length - con.length,
    sin_asignar: { importe_centavos: res.sin_asignar.importe_centavos, importe: fmtPesos(res.sin_asignar.importe_centavos), piezas: res.sin_asignar.piezas === null ? null : fmtPiezas(res.sin_asignar.piezas), pct: fmtPct(res.sin_asignar.importe_centavos, res.total_centavos) },
    total: { importe: fmtPesos(res.total_centavos), piezas: res.total_piezas === null ? null : fmtPiezas(res.total_piezas) }
  };
}
// Texto alternativo del mapa, con el conteo exacto por tono
export function textoAlternativo(res) {
  const un = res.ambito === "mexico" ? ["estado", "estados"] : ["país", "países"];
  const c = res.conteo_tonos, u = n => n + " " + (n === 1 ? un[0] : un[1]);
  const t = [];
  for (let k = TONOS; k >= 1; k--) t.push("tono " + k + (k === TONOS ? " (más)" : k === 1 ? " (menos)" : "") + ": " + u(c[k]));
  if (res.ambito === "mexico" || c[0] > 0) t.push("sin importe positivo: " + u(c[0]));
  return (res.ambito === "mexico" ? "Mapa de México por estado" : "Mapa del mundo por país") + ", pintado según lo facturado en " + nombreMes(res.mes).toLowerCase() + ". " + t.join("; ") + ".";
}

/* ======================= contornos ======================= */
const RE_TRAZO = /^[MLZ0-9 .\-]+$/;
// Revisa un archivo de contornos (mapas/mapa_mexico.json o mapa_mundo.json) antes de pintarlo. Devuelve { ok, problemas, datos }.
export function validarContornos(c, ambito) {
  const p = [];
  if (!esObj(c)) return { ok: false, problemas: ["el archivo de contornos no es un objeto"], datos: null };
  if (!(Number.isFinite(c.w) && c.w >= 100 && c.w <= 5000 && Number.isFinite(c.h) && c.h >= 100 && c.h <= 5000)) p.push("w y h deben estar entre 100 y 5000");
  if (!Array.isArray(c.regiones) || !c.regiones.length || c.regiones.length > 400) p.push("regiones no es una lista de 1 a 400");
  else {
    const vistas = new Set();
    c.regiones.forEach((r, i) => {
      if (!esObj(r) || typeof r.clave !== "string" || typeof r.nombre !== "string" || typeof r.d !== "string") { p.push("regiones[" + i + "] no trae clave, nombre y d"); return; }
      if (ambito === "mexico" ? claveMx(r.clave) === null : !RE_PAIS.test(r.clave)) p.push("regiones[" + i + "]: clave desconocida");
      if (!RE_TRAZO.test(r.d) || r.d.length > 60000) p.push("regiones[" + i + "]: trazo no válido");
      if (vistas.has(r.clave)) p.push("regiones[" + i + "]: clave repetida"); vistas.add(r.clave);
    });
  }
  if (p.length) return { ok: false, problemas: p.slice(0, MAX_PROBLEMAS), datos: null };
  return { ok: true, problemas: [], datos: { w: c.w, h: c.h, regiones: c.regiones.map(r => ({ clave: ambito === "mexico" ? claveMx(r.clave) : r.clave, nombre: r.nombre, d: r.d })) } };
}
