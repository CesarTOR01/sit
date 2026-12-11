// Simplifica los contornos de Natural Earth (dominio público) a un archivo por mapa para la vista del mapa del SIT.
// Sólo biblioteca estándar de node. Uso:
//   node herramientas/simplificar_mapas.js --mundo <ne_110m_admin_0_countries.geojson> --estados <archivo admin_1 con los estados de México> --salida <carpeta> [--tope 150000]
// Escribe <carpeta>/mapa_mexico.json y <carpeta>/mapa_mundo.json: { version, fuente, licencia, w, h, tolerancia, regiones: [{ clave, nombre, d }] }.
// La tolerancia (Douglas-Peucker, en unidades del dibujo de 1000 de ancho) sube hasta que cada archivo pesa menos que el tope (150,000 bytes por omisión).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ESTADOS_MX, claveMx } from "../sitio/mapa.js";

export const TOPE_BYTES = 150000;
export const ANCHO = 1000;
const LAT_MIN = -58, LAT_MAX = 84;
const FUENTE = "Natural Earth (naturalearthdata.com)", LICENCIA = "Dominio público";

/* ---------- geometría ---------- */
const distSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
// Douglas-Peucker sin recursión sobre una línea abierta; conserva siempre los dos extremos
export function simplificarLinea(pts, eps) {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const guardar = new Uint8Array(n); guardar[0] = 1; guardar[n - 1] = 1;
  const pila = [[0, n - 1]];
  while (pila.length) {
    const [i, j] = pila.pop();
    let max = -1, k = -1;
    for (let m = i + 1; m < j; m++) { const d = distSeg(pts[m], pts[i], pts[j]); if (d > max) { max = d; k = m; } }
    if (max > eps) { guardar[k] = 1; pila.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => guardar[i]);
}
// Un anillo cerrado (primer punto = último): se parte en el punto más lejano del primero y se simplifican las dos mitades
export function simplificarAnillo(anillo, eps) {
  const p = anillo.slice(0, -1);
  if (p.length < 4) return anillo.slice();
  let k = 1, max = -1;
  for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]); if (d > max) { max = d; k = i; } }
  const a = simplificarLinea(p.slice(0, k + 1), eps), b = simplificarLinea(p.slice(k).concat([p[0]]), eps);
  const r = a.concat(b.slice(1));
  return r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r : r.concat([r[0]]);
}
export const areaAnillo = a => { let s = 0; for (let i = 0; i < a.length - 1; i++) s += a[i][0] * a[i + 1][1] - a[i + 1][0] * a[i][1]; return Math.abs(s) / 2; };

/* ---------- lectura de Natural Earth ---------- */
const anillosDe = g => !g ? [] : g.type === "Polygon" ? g.coordinates.map(a => [a]).slice(0, 1) : g.type === "MultiPolygon" ? g.coordinates.map(poli => poli[0]).map(a => [a]) : [];
const sinAcentos = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const POR_NOMBRE = new Map(ESTADOS_MX.map(e => [sinAcentos(e[1]), e[0]]));
for (const [n, k] of [["distrito federal", "MX-DIF"], ["mexico city", "MX-DIF"], ["coahuila de zaragoza", "MX-COA"], ["michoacan de ocampo", "MX-MIC"], ["veracruz de ignacio de la llave", "MX-VER"], ["mexico", "MX-MEX"], ["state of mexico", "MX-MEX"]]) POR_NOMBRE.set(n, k);

// Los estados de México de un archivo admin_1 de Natural Earth: los que traen adm0_a3 = MEX (o iso_3166_2 con MX-). Deben ser 32.
// Se ignoran (y se cuentan) las entidades cuya clave no cumple ^MX-[A-Z]{3}$ y las que no se reconocen; si no salen 32 estados, se detiene.
export function estadosDeMexicoConConteo(geojson) {
  const fs = (geojson && geojson.features) || [];
  const mx = fs.filter(f => f.properties && (f.properties.adm0_a3 === "MEX" || f.properties.iso_a2 === "MX" || /^MX-/.test(String(f.properties.iso_3166_2 || ""))));
  const por = new Map();
  let ignoradas = 0;
  for (const f of mx) {
    const p = f.properties, iso = p.iso_3166_2;
    const k = (typeof iso === "string" && iso !== "") ? (/^MX-[A-Z]{3}$/.test(iso) ? claveMx(iso) : null) : (POR_NOMBRE.get(sinAcentos(p.name_es)) || POR_NOMBRE.get(sinAcentos(p.name)) || null);
    if (k === null) { ignoradas++; continue; }
    if (por.has(k)) por.get(k).anillos.push(...anillosDe(f.geometry));
    else por.set(k, { clave: k, nombre: ESTADOS_MX.find(e => e[0] === k)[1], anillos: anillosDe(f.geometry) });
  }
  if (por.size !== 32) throw new Error("Se esperaban 32 estados de México y el archivo trae " + por.size + " (" + ignoradas + " entidades ignoradas). Natural Earth trae los estados de México en el archivo de escala 10m (ne_10m_admin_1_states_provinces); el de 50m no los trae.");
  return { estados: ESTADOS_MX.map(e => por.get(e[0])), ignoradas };
}
export const estadosDeMexico = geojson => estadosDeMexicoConConteo(geojson).estados;
const claveDePais = p => { for (const k of ["ISO_A3", "ISO_A3_EH", "ADM0_A3"]) if (typeof p[k] === "string" && /^[A-Z]{3}$/.test(p[k])) return p[k]; return null; };
export function paisesDelMundo(geojson) {
  const por = new Map();
  for (const f of (geojson && geojson.features) || []) {
    const p = f.properties || {}, k = claveDePais(p);
    if (k === null || k === "ATA") continue;
    const nombre = p.NAME_ES || p.NAME_LONG || p.NAME || k;
    if (por.has(k)) por.get(k).anillos.push(...anillosDe(f.geometry)); else por.set(k, { clave: k, nombre, anillos: anillosDe(f.geometry) });
  }
  return [...por.values()].sort((a, b) => (a.clave < b.clave ? -1 : 1));
}

/* ---------- proyección ---------- */
// Mundo: equirrectangular de −180 a 180 de longitud y de LAT_MIN a LAT_MAX de latitud, de 1000 de ancho.
export function proyectarMundo(regiones) {
  const k = ANCHO / 360, h = Math.ceil((LAT_MAX - LAT_MIN) * k);
  return { w: ANCHO, h, regiones: regiones.map(r => ({ clave: r.clave, nombre: r.nombre, anillos: r.anillos.map(([a]) => a.map(([lon, lat]) => [(lon + 180) * k, (LAT_MAX - Math.max(LAT_MIN, Math.min(LAT_MAX, lat))) * k])) })) };
}
// México: equirrectangular con la longitud escalada por el coseno de la latitud media, ajustada a 1000 de ancho.
export function proyectarMexico(regiones) {
  let lon0 = Infinity, lon1 = -Infinity, lat0 = Infinity, lat1 = -Infinity;
  for (const r of regiones) for (const [a] of r.anillos) for (const [lon, lat] of a) { lon0 = Math.min(lon0, lon); lon1 = Math.max(lon1, lon); lat0 = Math.min(lat0, lat); lat1 = Math.max(lat1, lat); }
  const c = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180), k = ANCHO / ((lon1 - lon0) * c);
  return { w: ANCHO, h: Math.ceil((lat1 - lat0) * k), regiones: regiones.map(r => ({ clave: r.clave, nombre: r.nombre, anillos: r.anillos.map(([a]) => a.map(([lon, lat]) => [(lon - lon0) * c * k, (lat1 - lat) * k])) })) };
}

/* ---------- trazo y tamaño ---------- */
const num = v => { const s = (Math.round(v * 10) / 10).toString(); return s === "-0" ? "0" : s; };
export function trazo(anillos) {
  return anillos.map(a => "M" + a.slice(0, -1).map(p => num(p[0]) + " " + num(p[1])).join("L") + "Z").join("");
}
// minArea: los anillos más chicos se descartan, salvo el más grande de cada región
export function generar(proy, eps, minArea) {
  return proy.regiones.map(r => {
    const s = r.anillos.map(a => simplificarAnillo(a, eps)).filter(a => a.length >= 4).map(a => ({ a, area: areaAnillo(a) }));
    s.sort((x, y) => y.area - x.area);
    const quedan = s.filter((x, i) => i === 0 || x.area >= minArea).map(x => x.a);
    return { clave: r.clave, nombre: r.nombre, d: trazo(quedan) };
  }).filter(r => r.d.length > 0);
}
// Sube la tolerancia (y el área mínima) hasta que el archivo cabe en el tope; devuelve el objeto a escribir y la tolerancia usada
export function ajustar(proy, tope = TOPE_BYTES, extra = {}) {
  let eps = 0.2, minArea = 0.3;
  for (let i = 0; i < 60; i++) {
    const salida = Object.assign({ version: 1, fuente: FUENTE, licencia: LICENCIA }, extra, { w: proy.w, h: proy.h, tolerancia: Math.round(eps * 1000) / 1000, regiones: generar(proy, eps, minArea) });
    const bytes = Buffer.byteLength(JSON.stringify(salida));
    if (bytes < tope) return { salida, bytes };
    eps *= 1.3; minArea *= 1.5;
  }
  throw new Error("No se logró bajar el archivo del tope de " + tope + " bytes.");
}

/* ---------- uso desde la línea de comandos ---------- */
function opciones(argv) {
  const o = { tope: TOPE_BYTES };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--mundo") o.mundo = v; else if (k === "--estados") o.estados = v; else if (k === "--salida") o.salida = v; else if (k === "--tope") o.tope = Number(v);
    else throw new Error("Opción desconocida: " + k);
  }
  if (!o.mundo || !o.estados || !o.salida || !Number.isFinite(o.tope) || o.tope < 1000) throw new Error("Uso: node simplificar_mapas.js --mundo <archivo> --estados <archivo> --salida <carpeta> [--tope 150000]");
  return o;
}
function principal() {
  const o = opciones(process.argv.slice(2));
  mkdirSync(o.salida, { recursive: true });
  const trabajos = [
    ["mapa_mexico.json", () => { const r = estadosDeMexicoConConteo(JSON.parse(readFileSync(o.estados, "utf8"))); console.log("México: " + r.estados.length + " estados, " + r.ignoradas + " entidades ignoradas"); return proyectarMexico(r.estados); }, "Estados de México (iso_3166_2)"],
    ["mapa_mundo.json", () => proyectarMundo(paisesDelMundo(JSON.parse(readFileSync(o.mundo, "utf8")))), "Países del mundo (ISO_A3)"]
  ];
  for (const [archivo, armar, que] of trabajos) {
    const r = ajustar(armar(), o.tope, { contenido: que });
    writeFileSync(join(o.salida, archivo), JSON.stringify(r.salida));
    console.log(archivo + ": " + r.salida.regiones.length + " regiones, " + r.bytes + " bytes, tolerancia " + r.salida.tolerancia);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { principal(); } catch (e) { console.error("Error: " + e.message); process.exit(1); }
}
