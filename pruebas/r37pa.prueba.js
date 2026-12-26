// Pruebas de la lectura condicional con copia en memoria (cache: "revalidar"), sin navegador ni red: node pruebas/r37pa.prueba.js
// El servidor es simulado: cuenta las peticiones y contesta 200 con ETag, 304, 401, 403, 404, otro ETag y cuerpos corruptos.
// Los archivos, nombres y sellos son de juguete (dominio de pruebas h.invalid).
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { esRevalidable, etagValido, crearCopias, crearContador, leerRevalidando, MAX_COPIA, MAX_COPIAS, VALOR_CACHE } from "../sitio/revalidar.js";
import { cargarTablero, releerPorCatalogo } from "../sitio/carga_tablero.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const falla = async f => { try { await f(); return null; } catch (e) { return e; } };
const tick = () => new Promise(r => setImmediate(r));
const enc = s => new TextEncoder().encode(s).buffer;
const hex = buf => createHash("sha256").update(Buffer.from(buf)).digest("hex");
const sha = async b => hex(b);
const LEN = 300 * 1024;
const GRANDE = (marca) => enc("<html>" + marca.repeat(LEN - 13) + "</html>"); // 300 KB exactos
const A = GRANDE("a"), B = GRANDE("b");
const HA = hex(A), HB = hex(B);
const CLAVE = "h.invalid|/personal/u/Documents/Raiz/indicadores|t1.html";

/* ================= 1. qué renglones marcan la caché ================= */
igual(esRevalidable({ cache: "revalidar" }), true, "esRevalidable: el texto exacto revalidar");
igual(VALOR_CACHE, "revalidar", "el valor del campo es revalidar");
for (const v of [true, 1, 0, false, "Revalidar", "REVALIDAR", " revalidar", "revalidar ", "revalidar".repeat(30), "", null, undefined, {}, ["revalidar"], "no-store", "no-cache"]) {
  igual(esRevalidable({ cache: v }), false, "esRevalidable: el valor " + JSON.stringify(v === undefined ? "(indefinido)" : v) + " se ignora");
}
igual([esRevalidable({}), esRevalidable(null), esRevalidable(undefined), esRevalidable("revalidar"), esRevalidable(5), esRevalidable([])], [false, false, false, false, false, false], "esRevalidable: sin campo o con un renglón que no es objeto, no");

/* ================= 2. etags ================= */
for (const e of ['"abc"', 'W/"w1"', '"{0A1B-2C},7"', '""']) igual(etagValido(e), true, "etagValido: " + e);
for (const e of ["abc", '"a\r\nb"', '"' + "x".repeat(300) + '"', "", "W/abc", '"a b"', '"a"b"', null, undefined, 5]) igual(etagValido(e), false, "etagValido: no vale " + JSON.stringify(e === undefined ? "(indefinido)" : e));

/* ================= 3. el servidor simulado y la lectura condicional ================= */
function mundo(guion, { esperado } = {}) {
  const etags = [], modos = [], copias = crearCopias(), contador = crearContador();
  let n = 0, cuerpos = 0;
  const pedir = async (etag, directa) => {
    etags.push(etag === null || etag === undefined ? null : etag);
    modos.push(directa === true);
    n++;
    const r = typeof guion === "function" ? guion(n, etag) : guion[n - 1];
    if (!r) throw new Error("sin respuesta " + n);
    if (r.error) throw r.error;
    return { status: r.status, headers: { get: h => String(h).toLowerCase() === "etag" ? (r.etag ?? null) : null }, arrayBuffer: async () => { cuerpos++; return r.cuerpo.slice(0); } };
  };
  return { pedir, etags, modos, copias, contador, esperado, get cuerpos() { return cuerpos; } };
}
const lee = (w, esperado = w.esperado, clave = CLAVE) => leerRevalidando({ pedir: w.pedir, clave, copias: w.copias, esperado, sha256: sha, contador: w.contador });
const r200 = (cuerpo, etag) => ({ status: 200, etag, cuerpo });
const r304 = { status: 304 };
const eHttp = estado => Object.assign(new Error("respondió " + estado), { codigo: "x", estado });

{
  const w = mundo([r200(A, '"v1"')], { esperado: HA });
  const r = await lee(w);
  igual([hex(r.buf), r.desdeCopia, Object.keys(r)], [HA, false, ["buf", "desdeCopia"]], "primera lectura: 200, el cuerpo completo y desdeCopia false");
  igual(w.etags, [null], "primera lectura: sin If-None-Match");
  igual(w.contador, { peticiones: 1, bytesPedidos: LEN, bytesBajados: LEN, copiasUsadas: 0, copiasDescartadas: 0 }, "primera lectura: una petición y 300 KB bajados");
  igual(w.copias.tamano, 1, "primera lectura: queda una copia en memoria");
}
{
  const w = mundo([r200(A, '"v1"'), r304], { esperado: HA });
  await lee(w);
  const r2 = await lee(w);
  igual([hex(r2.buf), r2.desdeCopia], [HA, true], "segunda lectura con 304: la copia");
  igual(w.etags, [null, '"v1"'], "segunda lectura: manda el ETag guardado en If-None-Match");
  igual(w.contador, { peticiones: 2, bytesPedidos: 2 * LEN, bytesBajados: LEN, copiasUsadas: 1, copiasDescartadas: 0 }, "segunda lectura: dos peticiones, 300 KB bajados y 600 KB pedidos");
  igual(w.cuerpos, 1, "el 304 no baja el cuerpo");
}
{
  // la comparación del mismo tablero de 300 KB reabierto: sin copia y con copia
  const sin = mundo(() => r200(A, '"v1"'));
  await lee(sin, undefined); await lee(sin, undefined);
  const con = mundo([r200(A, '"v1"'), r304], { esperado: HA });
  await lee(con); await lee(con);
  igual([sin.contador.peticiones, sin.contador.bytesBajados, con.contador.peticiones, con.contador.bytesBajados], [2, 2 * LEN, 2, LEN], "reabrir un tablero de 300 KB: sin caché 2 peticiones y 600 KB; con caché 2 peticiones y 300 KB");
}
{
  const w = mundo([r200(A, '"v1"'), r304, r304], { esperado: HA });
  await lee(w);
  const r2 = await lee(w);
  new Uint8Array(r2.buf)[0] ^= 255; // quien recibe el buffer lo cambia
  const r3 = await lee(w);
  igual([hex(r3.buf), r3.desdeCopia, r3.buf !== r2.buf, r3.buf !== w.copias.obtener(CLAVE).buf], [HA, true, true, true], "el buffer que se entrega es una copia propia: cambiarlo no daña la copia guardada");
}
{
  const w = mundo([r200(A, '"v1"'), r200(A, '"v2"'), r304], { esperado: HA });
  await lee(w);
  const r2 = await lee(w);
  igual([hex(r2.buf), r2.desdeCopia], [HA, false], "ETag distinto: se baja el archivo completo");
  const r3 = await lee(w);
  igual([w.etags, r3.desdeCopia, w.contador.bytesBajados], [[null, '"v1"', '"v2"'], true, 2 * LEN], "ETag distinto: la copia nueva guarda el ETag nuevo y la siguiente lectura es condicional con él");
}
{
  const w = mundo([r200(A, '"v1"'), r200(B, '"v2"'), r304], { esperado: HA });
  await lee(w);
  const r2 = await lee(w, HB);
  igual([hex(r2.buf), r2.desdeCopia, w.etags[1]], [HB, false, null], "renglón con otro sello: la copia vieja no se usa ni se manda su ETag");
  const r3 = await lee(w, HB);
  igual([hex(r3.buf), r3.desdeCopia], [HB, true], "y la copia nueva sirve para el sello nuevo");
}
{
  const w = mundo([r200(A, '"v1"'), r304, r200(A, '"v3"')], { esperado: HA });
  await lee(w);
  new Uint8Array(w.copias.obtener(CLAVE).buf)[10] ^= 255; // la copia en memoria se altera
  const r = await lee(w);
  igual([hex(r.buf), r.desdeCopia, w.etags], [HA, false, [null, '"v1"', null]], "304 con la copia alterada: el sello no cuadra, se descarta y se baja el archivo completo sin condición");
  igual([w.contador.copiasDescartadas, w.contador.copiasUsadas, w.contador.peticiones, w.copias.obtener(CLAVE).etag], [1, 0, 3, '"v3"'], "copia descartada: se cuenta, y la copia nueva toma el ETag del archivo completo");
}
for (const estado of [401, 403, 404]) {
  const w = mundo([r200(A, '"v1"'), { error: eHttp(estado) }, r200(A, '"v1"')], { esperado: HA });
  await lee(w);
  const e = await falla(() => lee(w));
  igual([e && e.estado, w.copias.tamano, w.contador.copiasUsadas], [estado, 0, 0], estado + " con la copia guardada: se lanza el error, no se devuelve la copia y se olvida");
  const r3 = await lee(w);
  igual([r3.desdeCopia, w.etags.slice(2)], [false, [null]], estado + ": la lectura siguiente ya no manda el ETag de la copia olvidada");
}
for (const [rotulo, error] of [["500", eHttp(500)], ["de red", Object.assign(new Error("sin red"), { codigo: "red" })]]) {
  const w = mundo([r200(A, '"v1"'), { error }, r304], { esperado: HA });
  await lee(w);
  const e = await falla(() => lee(w));
  igual([e === error, w.copias.tamano], [true, 1], "error " + rotulo + ": se lanza y la copia se conserva (sólo se usa tras un 304)");
  const r3 = await lee(w);
  igual([r3.desdeCopia, hex(r3.buf)], [true, HA], "error " + rotulo + ": una lectura posterior con 304 sí usa la copia");
}
{
  const w = mundo(() => r200(A, '"v1"'));
  await lee(w, undefined); await lee(w, undefined);
  igual([w.etags, w.copias.tamano, w.contador.copiasUsadas, w.contador.peticiones], [[null, null], 0, 0, 2], "renglón sin sello: no se guarda copia ni se manda If-None-Match");
}
{
  const w = mundo([r200(A, '"v1"'), r200(B, '"v2"')], { esperado: HA });
  await lee(w);
  const r2 = await lee(w); // el cuerpo no cuadra con el sello del renglón
  igual([hex(r2.buf), w.copias.tamano], [HB, 0], "200 con un cuerpo que no cuadra: se entrega (quien llama comprueba el sello) pero no se guarda, y la copia vieja se olvida");
}
{
  const w = mundo(() => r200(A, undefined), { esperado: HA });
  await lee(w); await lee(w);
  igual([w.etags, w.copias.tamano], [[null, null], 0], "200 sin ETag: no hay copia ni condición");
}
for (const e of ["abc", '"a\r\nb"', '"' + "x".repeat(300) + '"', "", "W/abc", '"a b"']) {
  const w = mundo(() => r200(A, e), { esperado: HA });
  await lee(w);
  igual(w.copias.tamano, 0, "un ETag no válido (" + JSON.stringify(e.slice(0, 12)) + ") no se guarda");
}
for (const e of ['W/"w1"', '"{0A1B-2C},7"']) {
  const w = mundo([r200(A, e), r304], { esperado: HA });
  await lee(w);
  const r = await lee(w);
  igual([w.etags[1], r.desdeCopia], [e, true], "el ETag " + e + " se guarda y se manda tal cual");
}
{
  const w = mundo([r304, r200(A, '"v1"')], { esperado: HA });
  const r = await lee(w);
  igual([hex(r.buf), w.etags, w.contador.peticiones, w.contador.copiasDescartadas], [HA, [null, null], 2, 0], "un 304 sin haber mandado condición (sin copia): se vuelve a pedir el archivo completo");
}
{
  const w = mundo([r304, r304], { esperado: HA });
  const e = await falla(() => lee(w));
  igual([e && e.estado, w.copias.tamano], [304, 0], "un 304 que se repite sin condición se lanza como error");
}
{
  const w = mundo([{ status: 206, cuerpo: A }], { esperado: HA });
  const e = await falla(() => lee(w));
  igual(e && e.estado, 206, "una respuesta que no es 200 ni 304 se lanza como error");
}
{
  const w = mundo([r200(A, '"v1"'), r304], { esperado: HA.toUpperCase() });
  await lee(w);
  const r = await lee(w);
  igual(r.desdeCopia, true, "el sello se compara sin distinguir mayúsculas");
}
{
  const GR = new ArrayBuffer(MAX_COPIA + 1), JUSTO = new ArrayBuffer(MAX_COPIA);
  const w = mundo(() => r200(GR, '"g"'), { esperado: hex(GR) });
  const r = await lee(w);
  igual([r.buf.byteLength, w.copias.tamano], [MAX_COPIA + 1, 0], "un archivo mayor que MAX_COPIA se entrega pero no se guarda");
  const w2 = mundo(() => r200(JUSTO, '"j"'), { esperado: hex(JUSTO) });
  await lee(w2);
  igual(w2.copias.tamano, 1, "un archivo de exactamente MAX_COPIA sí se guarda");
}
{
  const c = crearCopias();
  for (let i = 0; i <= MAX_COPIAS; i++) c.guardar("k" + i, { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) });
  igual([c.tamano, c.obtener("k0"), c.obtener("k" + MAX_COPIAS) !== null], [MAX_COPIAS, null, true], "las copias en memoria tienen tope: sale la más vieja");
  c.guardar("k1", { etag: '"nuevo"', sello: "s", buf: new ArrayBuffer(1) });
  c.guardar("otra", { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) });
  igual([c.obtener("k1") !== null, c.obtener("k2")], [true, null], "volver a guardar una clave la deja como la más nueva");
}
{
  const c1 = crearCopias(), c2 = crearCopias();
  c1.guardar("k", { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) });
  igual([c1.tamano, c2.tamano, c2.obtener("k")], [1, 0, null], "cada almacén de copias es independiente (no hay estado global)");
  c1.olvidar("k");
  igual(c1.tamano, 0, "olvidar quita la copia");
  c1.guardar("a", { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) }); c1.guardar("b", { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) }); c1.vaciar();
  igual(c1.tamano, 0, "vaciar quita todas");
  const k1 = crearContador(), k2 = crearContador();
  k1.peticiones = 5;
  igual([k2.peticiones, Object.keys(k2)], [0, ["peticiones", "bytesPedidos", "bytesBajados", "copiasUsadas", "copiasDescartadas"]], "cada contador es independiente y empieza en cero");
}
{
  const w = mundo([r200(A, '"v1"'), r200(B, '"v2"')], { esperado: HA });
  await lee(w, HA, "h|c|a.html");
  await lee(w, HB, "h|c|b.html");
  igual([w.etags, w.copias.tamano], [[null, null], 2], "cada archivo tiene su copia: leer otro no manda el ETag del primero");
}
{
  const w = mundo([r200(A, '"v1"'), r304], { esperado: HA });
  const r1 = await leerRevalidando({ pedir: w.pedir, clave: CLAVE, copias: w.copias, esperado: HA, sha256: sha });
  const r2 = await leerRevalidando({ pedir: w.pedir, clave: CLAVE, copias: w.copias, esperado: HA, sha256: sha });
  igual([r1.desdeCopia, r2.desdeCopia], [false, true], "sin contador propio la lectura funciona igual");
}

/* ---- la caché HTTP del navegador: cuándo se pide con ella y cuándo no (`directa`) ---- */
{
  const w = mundo([r200(A, '"v1"')], { esperado: HA });
  await lee(w);
  igual(w.modos, [false], "primera lectura sin copia: sin `directa` (el navegador puede revalidar su copia en disco)");
}
{
  const w = mundo([r200(B, '"mal"'), r200(A, '"v1"'), r304], { esperado: HA });
  const r1 = await lee(w);
  igual([hex(r1.buf), w.copias.tamano, w.copias.forzada(CLAVE)], [HB, 0, true], "un cuerpo que no cuadra con el sello no se guarda y marca el archivo para pedirlo sin la caché HTTP");
  const r2 = await lee(w);
  igual([hex(r2.buf), w.modos, w.copias.forzada(CLAVE), w.copias.tamano], [HA, [false, true], false, 1], "la lectura siguiente va con `directa` y, al cuadrar, se quita la marca y se guarda la copia");
  await lee(w);
  igual([w.modos[2], w.etags[2]], [false, '"v1"'], "con la copia buena la lectura vuelve a ser condicional y sin `directa`");
}
{
  const w = mundo([r200(A, '"v1"'), r304, r200(A, '"v3"')], { esperado: HA });
  await lee(w);
  new Uint8Array(w.copias.obtener(CLAVE).buf)[3] ^= 255;
  await lee(w);
  igual(w.modos, [false, false, true], "tras descartar una copia alterada, el archivo completo se pide con `directa` (sin la caché HTTP)");
}
{
  const w = mundo([r304, r200(A, '"v1"')], { esperado: HA });
  await lee(w);
  igual(w.modos, [false, true], "un 304 sin haber mandado condición: el segundo intento va con `directa`");
}
{
  const w = mundo(() => r200(B, '"mal"'));
  await lee(w, undefined); await lee(w, undefined);
  igual([w.modos, w.copias.forzada(CLAVE)], [[false, false], false], "sin sello en el renglón no hay con qué comparar: nunca se marca");
}
{
  const c = crearCopias();
  c.forzar("a", true); c.forzar("b", true);
  igual([c.forzada("a"), c.forzada("b"), c.forzada("c")], [true, true, false], "crearCopias: forzar y forzada");
  c.forzar("a", false);
  c.guardar("b", { etag: '"e"', sello: "s", buf: new ArrayBuffer(1) });
  igual([c.forzada("a"), c.forzada("b")], [false, false], "crearCopias: forzar(…, false) y guardar quitan la marca");
  c.forzar("z", true); c.vaciar();
  igual(c.forzada("z"), false, "crearCopias: vaciar quita las marcas");
  const c2 = crearCopias();
  c.forzar("x", true);
  igual(c2.forzada("x"), false, "las marcas son de cada almacén");
}

/* ================= 4. con cargarTablero y releerPorCatalogo (origen simulado) ================= */
const CATALOGO = "sit-catalogo.json";
const IDN = { gerencia: { id: "comercial" }, etiquetas: ["Comercial"], accesoRoto: false, entrada: true, carpetas: [] };
const HTML1 = "<html>tablero de prueba, version 1</html>", HTML2 = "<html>tablero de prueba, version 2</html>";
const T1 = enc(HTML1), T2 = enc(HTML2);
const S1 = hex(T1), S2 = hex(T2);
const CRUDO = "<html>" + "tablero comprimido de prueba ".repeat(60) + "</html>";
const GZ = (() => { const g = gzipSync(Buffer.from(CRUDO)); return g.buffer.slice(g.byteOffset, g.byteOffset + g.length); })();
const renglon = (extra = {}) => ({ id: "t1", tipo: "embebido", titulo: "Tablero de prueba", archivo: "t1.html", sha256: S1, ...extra });
const renglonGz = (extra = {}) => ({ id: "t1", tipo: "embebido", titulo: "Tablero comprimido", archivo: "t1.html.gz", compresion: "gzip", sha256: hex(GZ), bytes: GZ.byteLength, bytes_descomprimidos: Buffer.from(CRUDO).length, sha256_descomprimido: hex(Buffer.from(CRUDO)), ...extra });

// El origen: `leer` es la lectura de siempre (sin copia); `leerRevalidando` es la condicional, con el servidor `serv(n, etag)`.
function origenSim({ catalogo, serv, conCondicional = true, copias = crearCopias() }) {
  const log = [], etags = [], contador = crearContador();
  let n = 0;
  const o = {
    carpeta: "/sites/ejemplo/Documents/indicadores", log, etags, contador, copias,
    leer: async ruta => {
      log.push("leer:" + ruta); await tick();
      if (ruta === CATALOGO) return enc(JSON.stringify(typeof catalogo === "function" ? catalogo() : catalogo));
      const r = serv(++n, null);
      if (r.error) throw r.error;
      return r.cuerpo.slice(0);
    },
  };
  if (conCondicional) {
    o.leerRevalidando = async (ruta, { esperado, sha256 }) => {
      log.push("revalidando:" + ruta); await tick();
      const pedir = async (etag, forzada) => {
        etags.push(etag ?? null);
        const r = serv(++n, etag);
        if (r.error) throw r.error;
        return { status: r.status, headers: { get: h => String(h).toLowerCase() === "etag" ? (r.etag ?? null) : null }, arrayBuffer: async () => r.cuerpo.slice(0) };
      };
      return (await leerRevalidando({ pedir, clave: o.carpeta + "|" + ruta, copias, esperado, sha256, contador })).buf;
    };
  }
  return o;
}
const paramsDe = (origen, esperas = []) => ({
  id: "t1", o: null, fuente: origen, rutaCatalogo: CATALOGO,
  perfil: async () => ({ nombre: "Persona Ficticia", departamento: "Ventas", llave: "x" }),
  identidad: async () => IDN,
  fuenteHermana: () => null,
  visiblesParaGerencia: ts => ts,
  esAdministrador: et => Array.isArray(et) && et.includes("Administrador"),
  catalogoNoDisponible: e => !!e && e.codigo === "no-existe",
  sha256: sha,
  esperar: async ms => { esperas.push(ms); },
});
const servFijo = (cuerpo, etag) => (n, cond) => cond ? r304 : r200(cuerpo, etag);

{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon()] }, serv: servFijo(T1, '"e1"') });
  const r = await cargarTablero(paramsDe(o));
  igual([r.estado, r.html, o.log.filter(x => x.endsWith("t1.html")), o.etags.length], ["ok", HTML1, ["leer:t1.html"], 0], "sin el campo cache: el archivo se lee como siempre y no hay lectura condicional");
}
for (const v of [true, 1, "Revalidar", "x".repeat(60), "no-store", null]) {
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: v })] }, serv: servFijo(T1, '"e1"') });
  const r = await cargarTablero(paramsDe(o));
  igual([r.estado, o.log.filter(x => x.startsWith("revalidando:")).length, o.contador.peticiones], ["ok", 0, 0], "cache con el valor " + JSON.stringify(v === null ? "(nulo)" : v) + ": se ignora y se lee como siempre");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: servFijo(T1, '"e1"') });
  const r1 = await cargarTablero(paramsDe(o));
  igual([r1.estado, r1.html, o.log.filter(x => x.endsWith("t1.html")), o.etags], ["ok", HTML1, ["revalidando:t1.html"], [null]], "cache revalidar, primera carga: lectura condicional sin ETag (200)");
  const r2 = await cargarTablero(paramsDe(o));
  igual([r2.estado, r2.html, o.etags, o.contador.copiasUsadas], ["ok", HTML1, [null, '"e1"'], 1], "cache revalidar, segunda carga: If-None-Match con el ETag, 304 y la copia");
  igual([o.contador.peticiones, o.contador.bytesBajados, o.contador.bytesPedidos], [2, T1.byteLength, 2 * T1.byteLength], "cache revalidar: dos peticiones, los bytes de una descarga y los de dos lecturas");
  igual(o.log.filter(x => x.startsWith("leer:") && x !== "leer:" + CATALOGO), [], "cache revalidar: el archivo nunca se lee por la vía sin copia");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [{ ...renglon({ cache: "revalidar" }), sha256: undefined }] }, serv: servFijo(T1, '"e1"') });
  await cargarTablero(paramsDe(o)); await cargarTablero(paramsDe(o));
  igual([o.etags, o.copias.tamano], [[null, null], 0], "cache revalidar sin sha256 en el renglón: no hay copia");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglonGz({ cache: "revalidar" })] }, serv: servFijo(GZ, '"g1"') });
  const r1 = await cargarTablero(paramsDe(o));
  const r2 = await cargarTablero(paramsDe(o));
  igual([r1.estado, r1.html === CRUDO, r2.estado, r2.html === CRUDO, o.etags, o.contador.bytesBajados], ["ok", true, "ok", true, [null, '"g1"'], GZ.byteLength], "renglón con gzip y cache revalidar: la copia es el archivo comprimido, el sello se comprueba sobre ella y se descomprime");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglonGz()] }, serv: servFijo(GZ, '"g1"') });
  const r = await cargarTablero(paramsDe(o));
  igual([r.estado, r.html === CRUDO, o.etags.length, o.log.filter(x => x.startsWith("revalidando:")).length], ["ok", true, 0, 0], "renglón con gzip y sin cache: como siempre, sin lectura condicional");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: (n, cond) => n === 1 ? r200(T1, '"e1"') : { error: eHttp(403) } });
  await cargarTablero(paramsDe(o));
  const e = await falla(() => cargarTablero(paramsDe(o)));
  igual([e && e.estado, o.copias.tamano, o.contador.copiasUsadas], [403, 0, 0], "con el permiso retirado (403) la carga lanza el error y no devuelve la copia");
}
for (const estado of [401, 404]) {
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: n => n === 1 ? r200(T1, '"e1"') : { error: eHttp(estado) } });
  await cargarTablero(paramsDe(o));
  const e = await falla(() => cargarTablero(paramsDe(o)));
  igual([e && e.estado, o.copias.tamano], [estado, 0], "con " + estado + " la carga lanza el error y no devuelve la copia");
}
{
  const esperas = [];
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: n => n === 1 ? r200(T2, '"mal"') : r200(T1, '"e1"') });
  const r = await cargarTablero(paramsDe(o, esperas));
  igual([r.estado, r.html, esperas, o.etags, o.copias.tamano], ["ok", HTML1, [30000], [null, null], 1], "cuerpo que no cuadra con el sello: no se guarda, se reintenta con la espera de siempre y la copia es la del archivo bueno");
}
{
  const esperas = [];
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: () => r200(T2, '"mal"') });
  const r = await cargarTablero(paramsDe(o, esperas));
  igual([r.estado, o.copias.tamano, esperas.length], ["sello", 0, 10], "un cuerpo corrupto en todos los intentos termina en estado sello y no deja copia");
}
{
  let cat = renglon({ cache: "revalidar" });
  const o = origenSim({ catalogo: () => ({ contrato: "visor/1", tableros: [cat] }), serv: (n, cond) => cat.sha256 === S1 ? (cond ? r304 : r200(T1, '"e1"')) : r200(T2, '"e2"') });
  await cargarTablero(paramsDe(o));
  cat = renglon({ cache: "revalidar", sha256: S2 });
  const r = await cargarTablero(paramsDe(o));
  igual([r.html, o.etags], [HTML2, [null, null]], "renglón con otro sello: no se manda el ETag de la copia vieja y se baja el archivo nuevo");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: servFijo(T1, '"e1"'), conCondicional: false });
  const r = await cargarTablero(paramsDe(o));
  igual([r.estado, r.html, o.log.filter(x => x.endsWith("t1.html"))], ["ok", HTML1, ["leer:t1.html"], ], "un origen sin lectura condicional (fuente local) lee como siempre");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar", sha256: S2, archivo: "t1.v2.html" })] }, serv: servFijo(T2, '"e2"') });
  const visto = renglon({ cache: "revalidar" });
  const res = await releerPorCatalogo({ origen: o, rutaCatalogo: CATALOGO, visto, sha256: sha });
  igual([res.cambio, res.html, o.log.filter(x => x.endsWith("t1.v2.html")), o.etags], [true, HTML2, ["revalidando:t1.v2.html"], [null]], "relectura de un renglón con cache revalidar y otro sello: lectura condicional del archivo nuevo");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar" })] }, serv: servFijo(T1, '"e1"') });
  const res = await releerPorCatalogo({ origen: o, rutaCatalogo: CATALOGO, visto: renglon({ cache: "revalidar" }), sha256: sha });
  igual([res.cambio, o.log.filter(x => x !== "leer:" + CATALOGO), o.contador.peticiones], [false, [], 0], "relectura sin cambio en el catálogo: no se pide ningún archivo");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ sha256: S2, archivo: "t1.v2.html" })] }, serv: servFijo(T2, '"e2"') });
  const res = await releerPorCatalogo({ origen: o, rutaCatalogo: CATALOGO, visto: renglon(), sha256: sha });
  igual([res.cambio, o.log.filter(x => x.endsWith("t1.v2.html")), o.etags.length], [true, ["leer:t1.v2.html"], 0], "relectura de un renglón sin cache: lectura de siempre");
}
{
  const o = origenSim({ catalogo: { contrato: "visor/1", tableros: [renglon({ cache: "revalidar", sha256: S2, archivo: "t1.v2.html" })] }, serv: () => r200(T1, '"mal"') });
  const e = await falla(() => releerPorCatalogo({ origen: o, rutaCatalogo: CATALOGO, visto: renglon({ cache: "revalidar" }), sha256: sha }));
  igual([e && e.message, o.copias.tamano], ["a medio sincronizar", 0], "relectura con un cuerpo que no cuadra: el error de siempre y sin copia");
}

/* ================= 5. FuenteSP (graph.js) con un servidor simulado ================= */
const memoria = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), volcado: () => JSON.stringify([...m]) }; };
globalThis.sessionStorage = memoria();
globalThis.localStorage = memoria();
globalThis.location = { hostname: "pruebas.invalid", href: "https://pruebas.invalid/", origin: "https://pruebas.invalid", pathname: "/", search: "", hash: "" };
sessionStorage.setItem("sit.sesion", JSON.stringify({ refresh_token: "r", sp: true, host: "h.invalid", tokens: { graph: { t: "tg", vence: Date.now() + 3.6e6 }, sp: { t: "ts", vence: Date.now() + 3.6e6 } } }));
const almacenAntes = sessionStorage.volcado() + localStorage.volcado();
const { FuenteSP, ErrorGraph, contadorRevalidar, olvidarCopias } = await import("../sitio/graph.js");
let peticiones = [], inits = [], servidor = () => ({ estado: 404 });
globalThis.fetch = async (url, init) => {
  peticiones.push(String(url)); inits.push(init);
  const r = servidor(String(url), init);
  if (r.cae) throw new TypeError("sin red");
  return { ok: r.estado >= 200 && r.estado < 300, status: r.estado, headers: { get: h => String(h).toLowerCase() === "etag" ? (r.etag ?? null) : null }, json: async () => ({}), arrayBuffer: async () => (r.cuerpo || new ArrayBuffer(0)).slice(0) };
};
const fSP = new FuenteSP("h.invalid", "/personal/u/Documents/Raiz/indicadores");
// un servidor que sirve `cuerpo` con `etag` y contesta 304 a un If-None-Match igual
const sirve = (cuerpo, etag) => (u, init) => init.headers["If-None-Match"] === etag ? { estado: 304 } : { estado: 200, etag, cuerpo };
const reset = () => { peticiones = []; inits = []; };

{
  const copias = crearCopias(), contador = crearContador();
  servidor = sirve(T1, '"e1"');
  reset();
  const b1 = await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador });
  igual([hex(b1), peticiones.length, inits[0].headers["If-None-Match"], inits[0].cache, inits[0].headers.Authorization], [S1, 1, undefined, "no-cache", "Bearer ts"], "FuenteSP: primera lectura sin copia: sin If-None-Match, con no-cache (el navegador revalida su copia) y el token de SharePoint");
  igual(peticiones[0].endsWith("/$value") && peticiones[0].startsWith("https://h.invalid/personal/u/_api/web/GetFileByServerRelativePath("), true, "FuenteSP: lee el archivo de la carpeta en el mismo dominio");
  const b2 = await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador });
  igual([hex(b2), peticiones.length, inits[1].headers["If-None-Match"], inits[1].cache, inits[1].headers.Authorization], [S1, 2, '"e1"', "no-store", "Bearer ts"], "FuenteSP: la segunda lleva If-None-Match, sigue con no-store y con el token, y el 304 devuelve la copia");
  igual([contador.peticiones, contador.bytesBajados, contador.copiasUsadas], [2, T1.byteLength, 1], "FuenteSP: el contador cuenta las peticiones y los bytes");
}
{
  servidor = () => ({ estado: 304 });
  reset();
  const e = await falla(() => fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias: crearCopias(), contador: crearContador() }));
  igual([e instanceof ErrorGraph, e && e.codigo, e && e.estado, peticiones.length], [true, "graph", 304, 1], "FuenteSP: un 304 a una petición sin If-None-Match es un error (sólo vale si se mandó la condición)");
}
for (const [estado, codigo] of [[403, "sin-permiso"], [404, "no-existe"]]) {
  const copias = crearCopias();
  servidor = sirve(T1, '"e1"');
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  servidor = () => ({ estado });
  const e = await falla(() => fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() }));
  igual([e instanceof ErrorGraph, e && e.codigo, e && e.estado, copias.tamano], [true, codigo, estado, 0], "FuenteSP: " + estado + " con la copia guardada lanza ErrorGraph " + codigo + " y no devuelve la copia");
}
{
  const copias = crearCopias();
  servidor = sirve(T1, '"e1"');
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  servidor = () => ({ estado: 500 });
  const e = await falla(() => fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() }));
  igual([e && e.codigo, copias.tamano], ["graph", 1], "FuenteSP: 500 lanza ErrorGraph graph");
  servidor = () => ({ cae: true });
  const e2 = await falla(() => fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() }));
  igual(e2 instanceof ErrorGraph && e2.codigo, "red", "FuenteSP: sin conexión lanza ErrorGraph red");
}
{
  const copias = crearCopias();
  servidor = sirve(T1, '"e1"');
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S2, sha256: sha, copias, contador: crearContador() });
  igual(inits[0].headers["If-None-Match"], undefined, "FuenteSP: con otro sello en el renglón no se manda el ETag de la copia vieja");
}
{
  const copias = crearCopias();
  servidor = sirve(T1, '"e1"');
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  reset();
  const otra = new FuenteSP("h.invalid", "/personal/u/Documents/Raiz/otra");
  await otra.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual(inits[0].headers["If-None-Match"], undefined, "FuenteSP: la copia de una carpeta no se usa para otra");
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual(inits[0].headers["If-None-Match"], '"e1"', "FuenteSP: y la copia de la primera carpeta sigue ahí");
}
{
  servidor = sirve(T1, '"e1"');
  olvidarCopias();
  const antes = contadorRevalidar();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha });
  reset();
  servidor = sirve(T1, '"e1"');
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha });
  igual(inits[0].headers["If-None-Match"], '"e1"', "FuenteSP: sin copias propias usa las de la pestaña");
  olvidarCopias();
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha });
  igual([inits[0].headers["If-None-Match"], contadorRevalidar().peticiones - antes.peticiones], [undefined, 3], "FuenteSP: olvidarCopias vacía las copias de la pestaña; contadorRevalidar cuenta las peticiones");
}
/* ---- el modo de caché de cada petición ---- */
{
  servidor = () => ({ estado: 200, cuerpo: T1 });
  for (const [rotulo, hacer] of [["leer", () => fSP.leer("t1.html")], ["leerTope", () => fSP.leerTope("t1.html", 1e6)], ["metadatos", () => fSP.metadatos("t1.html")], ["archivosDeCarpeta", () => fSP.archivosDeCarpeta()], ["pedir sin modo", () => fSP.pedir("https://h.invalid/personal/u/_api/x")]]) {
    reset();
    await hacer();
    igual(inits[0].cache, "no-store", "sin el campo cache del renglón, " + rotulo + " pide con no-store");
  }
  for (const [pedido, saliente] of [["no-cache", "no-cache"], ["force-cache", "no-store"], ["reload", "no-store"], ["default", "no-store"], ["only-if-cached", "no-store"], [undefined, "no-store"], ["NO-CACHE", "no-store"]]) {
    reset();
    await fSP.pedir("https://h.invalid/personal/u/_api/x", { cache: pedido });
    igual(inits[0].cache, saliente, "pedir con cache " + JSON.stringify(pedido === undefined ? "(indefinido)" : pedido) + " sale con " + saliente + " (sólo no-cache se admite)");
  }
}
for (const [estado, codigo] of [[403, "sin-permiso"], [404, "no-existe"]]) {
  const copias = crearCopias();
  servidor = () => ({ estado });
  reset();
  const e = await falla(() => fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() }));
  igual([e instanceof ErrorGraph, e && e.codigo, inits[0].cache, copias.tamano], [true, codigo, "no-cache", 0], "FuenteSP: " + estado + " en una lectura con no-cache lanza ErrorGraph " + codigo + " y no devuelve nada");
}
{
  const copias = crearCopias();
  servidor = () => ({ estado: 200, etag: '"x"', cuerpo: T2 });
  reset();
  const b1 = await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual([hex(b1), inits[0].cache, copias.tamano], [S2, "no-cache", 0], "FuenteSP: un cuerpo que no cuadra con el sello se entrega a quien comprueba el sello y no se guarda");
  servidor = () => ({ estado: 200, etag: '"x"', cuerpo: T2 });
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual([inits[0].cache, inits[0].headers["If-None-Match"]], ["no-store", undefined], "FuenteSP: tras un cuerpo que no cuadró, la siguiente lectura va con no-store (sin pasar por la caché del navegador)");
  servidor = sirve(T1, '"e1"');
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual([inits[0].cache, copias.tamano], ["no-store", 1], "FuenteSP: y cuando por fin cuadra se guarda la copia");
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual([inits[0].cache, inits[0].headers["If-None-Match"]], ["no-store", '"e1"'], "FuenteSP: con la copia en memoria, la condicional va con no-store (para ver el 304)");
  copias.olvidar(CLAVE);
  reset();
  await fSP.leerRevalidando("t1.html", { esperado: S1, sha256: sha, copias, contador: crearContador() });
  igual(inits[0].cache, "no-cache", "FuenteSP: sin copia y sin marca, vuelve a pedir con no-cache");
}
igual(sessionStorage.volcado() + localStorage.volcado(), almacenAntes, "no se guarda ninguna copia en el almacenamiento del navegador");

/* ================= 6. estáticas ================= */
{
  const rev = leer("../sitio/revalidar.js"), graph = leer("../sitio/graph.js"), carga = leer("../sitio/carga_tablero.js"), app = leer("../sitio/app.js"), ver = leer("../sitio/ver.js");
  igual(/^import /m.test(rev), false, "revalidar.js no importa nada");
  igual(/\bdocument\b|\bwindow\b|fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|IndexedDB|\bcaches\b|innerHTML|insertAdjacentHTML|\beval\(|new Function|blob:|setTimeout|window\.open/.test(rev), false, "revalidar.js: sin DOM, red, almacenamiento (ni IndexedDB ni Cache API), reloj ni HTML o código dinámico");
  igual(/import \{ leerRevalidando, crearCopias, crearContador \} from "\.\/revalidar\.js";/.test(graph), true, "graph.js usa revalidar.js");
  igual(/init\.headers\["If-None-Match"\]/.test(graph) && /headers: \{ "If-None-Match": etag \}/.test(graph), true, "graph.js: el 304 sólo se acepta si se mandó If-None-Match, y sólo se manda con el ETag de una copia");
  const iLec = graph.indexOf("async leerRevalidando"), fuera = graph.slice(0, iLec) + graph.slice(graph.indexOf("return buf;", iLec));
  igual(/cache: init\.cache === "no-cache" \? "no-cache" : "no-store"/.test(graph) && !/force-cache|cache: "default"|cache: "reload"|only-if-cached/.test(graph), true, "graph.js: las peticiones salen con no-store y sólo se admite no-cache, ningún otro modo");
  igual([iLec > 0, /\{ cache: "no-cache" \}/.test(graph.slice(iLec, graph.indexOf("return buf;", iLec))), /\{ cache: "no-cache" \}/.test(fuera)], [true, true, false], "graph.js: sólo leerRevalidando pide no-cache");
  igual(/import \{ esRevalidable \} from "\.\/revalidar\.js";/.test(carga) && !/"revalidar"|If-None-Match|no-cache|no-store/.test(carga), true, "carga_tablero.js decide con esRevalidable y no repite el valor, la cabecera ni el modo de caché");
  const iMetodo = graph.indexOf("async leerRevalidando");
  igual(iMetodo > 0 && !/localStorage|sessionStorage|indexedDB|IndexedDB/.test(graph.slice(iMetodo, graph.indexOf("return buf;", iMetodo))), true, "leerRevalidando no guarda nada en el navegador");
  igual(/revalidar|leerRevalidando/.test(app), false, "app.js no cambia: el campo sólo lo lee la lectura de los tableros embebidos");
  igual(/revalidar|If-None-Match|ETag|no-cache/.test(ver), false, "ver.js no cambia");
  igual(/console\.(log|info|warn|error)\([^)]*(etag|cache)/i.test(rev + graph + carga), false, "el campo cache y los ETag no se imprimen");
  igual(/[\u00ab\u00bb]/.test(rev + graph + carga), false, "revalidar.js, graph.js y carga_tablero.js: sin comillas angulares de cita");
}

console.log("r37pa: " + ok + " de " + (ok + mal) + " pruebas bien");
process.exit(mal ? 1 : 0);
