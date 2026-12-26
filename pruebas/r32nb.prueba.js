// Pruebas de la página de consulta del sitio (barra r32n, parte nb), sin navegador ni red: node pruebas/r32nb.prueba.js
// Cubre: ubicarTablero (sin bajar el archivo), la bajada del Parquet (consulta_bajar.js), el flujo de la página con un motor falso y
// un Parquet falso (consulta_flujo.js), el texto de consulta.html y de consulta_pagina.js, y la búsqueda de construcciones prohibidas.
// La fuente es simulada y registra cada petición; catálogos, archivos y sellos son de textos inventados (dominio de pruebas
// https://ejemplo.invalid). El motor real, SharePoint real y el navegador no se tocan.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { cargarTablero, ubicarTablero, FORMAS_CONSULTA } from "../sitio/carga_tablero.js";
import { ErrorTope } from "../sitio/lecturatope.js";
import { crearBajar, codigoDe, ErrorBajada, AVISOS, REINTENTABLES, TOPE_BYTES } from "../sitio/consulta_bajar.js";
import { abrirConsulta, cambiarTema, renglonValido, TEXTOS } from "../sitio/consulta_flujo.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const falla = async f => { try { await f(); return null; } catch (e) { return e; } };
const enc = s => new TextEncoder().encode(s).buffer;
const hex = buf => createHash("sha256").update(Buffer.from(buf)).digest("hex");
const tick = () => new Promise(r => setImmediate(r));

const CATALOGO = "sit-catalogo.json";
const PQ = "datos/ejemplo.parquet";
const BUF = enc("PAR1 bytes inventados de prueba PAR1"); // no es un Parquet: sólo bytes para la bajada
const SELLO = hex(BUF);
const T1 = enc("<html>tablero de prueba</html>");
const S1 = hex(T1), S3 = hex(enc("<html>otro tablero</html>"));
const fila = (extra = {}) => ({ id: "c1", tipo: "consulta", titulo: "Consulta de prueba", archivo: PQ, forma: "completa", ...extra });
const emb = (sello, extra = {}) => ({ id: "c1", tipo: "embebido", titulo: "Tablero de prueba", archivo: "t1.html", ...(sello === undefined ? {} : { sha256: sello }), ...extra });
const catalogo = (...ts) => ({ contrato: "visor/1", tableros: ts });
const IDN = { gerencia: { id: "comercial" }, etiquetas: ["Comercial"], accesoRoto: false, entrada: true, carpetas: ["facturacion"] };
const ADMIN = { ...IDN, etiquetas: ["Administrador"], carpetas: [] };

/* ---------- el mundo simulado ----------
   cat(k): catálogo en la k-ésima lectura · embebido(k, ruta): contenido de un archivo leído con leer · parquet(k, ruta, max): lo que devuelve leerTope */
function armar(opc = {}) {
  const log = [], n = { cat: 0, arch: 0, tope: 0, perfil: 0, identidad: 0, hermana: 0, sha: 0 }, rutas = [], topes = [], esperas = [];
  const origenDe = nombre => ({
    nombre,
    carpeta: "/sites/ejemplo/Documents/" + (nombre || "indicadores"),
    leer: async ruta => {
      const etiqueta = (nombre ? nombre + "/" : "") + ruta;
      log.push("ini:" + etiqueta); await tick(); log.push("fin:" + etiqueta);
      if (ruta === CATALOGO) {
        n.cat++;
        const c = opc.cat(n.cat);
        if (c instanceof Error) throw c;
        return enc(typeof c === "string" ? c : JSON.stringify(c));
      }
      n.arch++; rutas.push(etiqueta);
      if (!opc.embebido) throw new Error("no se esperaba leer el archivo " + etiqueta);
      const a = opc.embebido(n.arch, ruta);
      if (a instanceof Error) throw a;
      return a;
    },
    leerTope: async (ruta, max) => {
      n.tope++; rutas.push((nombre ? nombre + "/" : "") + ruta); topes.push(max);
      const a = opc.parquet ? opc.parquet(n.tope, ruta, max) : BUF;
      if (a instanceof Error) throw a;
      return a;
    },
  });
  const fuente = origenDe(null), hermana = origenDe("facturacion"), baseSim = origenDe("rama");
  const params = {
    id: "c1", o: opc.o === undefined ? null : opc.o, fuente, base: opc.base ? baseSim : undefined, rutaCatalogo: CATALOGO,
    perfil: async () => { n.perfil++; log.push("ini:perfil"); await tick(); log.push("fin:perfil"); return { nombre: "Persona Ficticia", departamento: "Ventas", llave: "x" }; },
    identidad: async () => { n.identidad++; log.push("ini:acceso"); await tick(); log.push("fin:acceso"); return opc.idn || IDN; },
    fuenteHermana: (f, carpeta) => { n.hermana++; n.hermanaDe = f; return carpeta === "facturacion" ? hermana : origenDe(carpeta); },
    visiblesParaGerencia: opc.visibles || (ts => ts),
    esAdministrador: et => Array.isArray(et) && et.includes("Administrador"),
    catalogoNoDisponible: e => !!e && e.codigo === "no-existe",
    sha256: async b => { n.sha++; return hex(b); },
    esperar: async ms => { esperas.push(ms); },
  };
  return { params, log, n, rutas, topes, esperas, fuente, hermana, baseSim };
}
const pos = (log, s) => log.indexOf(s);
const unCat = (...ts) => () => catalogo(...ts);

/* ================= 1. ubicarTablero ================= */
{
  const m = armar({ cat: unCat(fila()) });
  const res = await ubicarTablero({ ...m.params, tipo: "consulta" });
  igual([res.estado, res.t.id, res.origen === m.fuente, res.idn.entrada], ["ok", "c1", true, true], "ubicar: un tablero propio de tipo consulta");
  igual(Object.keys(res).sort(), ["estado", "idn", "origen", "t"], "ubicar: devuelve sólo estado, t, origen e idn");
  igual([m.n.tope, m.n.arch, m.rutas], [0, 0, []], "ubicar: no baja el archivo del tablero (ninguna petición del Parquet)");
  igual([m.n.perfil, m.n.identidad, m.n.cat], [1, 1, 1], "ubicar: perfil, acceso y catálogo una sola vez");
  const iPerfil = pos(m.log, "ini:perfil"), fPerfil = pos(m.log, "fin:perfil");
  const iAcc = pos(m.log, "ini:acceso"), fAcc = pos(m.log, "fin:acceso"), iCat = pos(m.log, "ini:" + CATALOGO), fCat = pos(m.log, "fin:" + CATALOGO);
  igual(iPerfil >= 0 && fPerfil < Math.min(iAcc, iCat), true, "ubicar: el perfil va primero");
  igual(Math.max(iAcc, iCat) < Math.min(fAcc, fCat), true, "ubicar: acceso y catálogo corren a la vez");
  igual(m.log.filter(x => x.startsWith("ini:")).length, 3, "ubicar: tres lecturas en total (perfil, acceso, catálogo)");
}
{
  const m = armar({ o: "facturacion", cat: unCat(fila()) });
  const res = await ubicarTablero({ ...m.params, tipo: "consulta" });
  igual([res.estado, res.origen === m.hermana, m.n.tope], ["ok", true, 0], "ubicar: carpeta hermana permitida con o");
  igual(pos(m.log, "fin:acceso") < pos(m.log, "ini:facturacion/" + CATALOGO), true, "ubicar con o: el acceso termina antes de pedir el catálogo");
}
{
  const m = armar({ o: "contabilidad", cat: unCat(fila()) });
  igual([(await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, m.n.cat], ["no_existe", 0], "ubicar: hermana que no le toca: no_existe sin leer el catálogo");
}
{
  const m = armar({ o: "contabilidad", idn: ADMIN, cat: unCat(fila()) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, "ok", "ubicar: Administrador abre cualquier carpeta hermana válida");
}
{
  const m = armar({ cat: unCat(emb(S1)) });
  igual([(await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, m.n.arch], ["no_existe", 0], "ubicar: un id de tipo embebido buscado como consulta: no_existe");
}
{
  const m = armar({ cat: unCat(fila()) });
  igual((await ubicarTablero({ ...m.params })).estado, "no_existe", "ubicar: un id de tipo consulta buscado sin tipo (embebido): no_existe");
  igual((await ubicarTablero({ ...m.params, tipo: "embebido" })).estado, "no_existe", "ubicar: un id de tipo consulta buscado como embebido: no_existe");
}
{
  const m = armar({ cat: unCat(emb(S1)) });
  igual((await ubicarTablero({ ...m.params })).estado, "ok", "ubicar: sin tipo busca embebidos (el valor por omisión)");
}
{
  const m = armar({ cat: unCat(fila({ forma: undefined })) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, "no_existe", "ubicar: un renglón consulta sin forma: no_existe");
}
for (const forma of ["", "Completa", 7, null, "agregado"]) {
  const m = armar({ cat: unCat(fila({ forma })) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, "no_existe", "ubicar: forma inválida " + JSON.stringify(forma) + ": no_existe");
}
for (const forma of FORMAS_CONSULTA) {
  const m = armar({ cat: unCat(fila({ forma })) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).t.forma, forma, "ubicar: forma válida " + forma);
}
{
  const m = armar({ cat: unCat(fila({ archivo: undefined })) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, "no_existe", "ubicar: un renglón sin archivo: no_existe");
  const m2 = armar({ cat: unCat(fila({ archivo: 5 })) });
  igual((await ubicarTablero({ ...m2.params, tipo: "consulta" })).estado, "no_existe", "ubicar: un archivo que no es texto: no_existe");
}
{
  const m = armar({ visibles: () => [], cat: unCat(fila()) });
  igual([(await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, m.n.tope], ["no_existe", 0], "ubicar: un tablero que no le toca a la persona: no_existe");
}
{
  let vio = null;
  const m = armar({ visibles: (ts, g, et) => { vio = [ts.length, g.id, et]; return ts; }, cat: unCat(fila(), null, { sin: "id" }) });
  await ubicarTablero({ ...m.params, tipo: "consulta" });
  igual(vio, [1, "comercial", ["Comercial"]], "ubicar: visiblesParaGerencia recibe los renglones con id, la gerencia y las etiquetas");
}
{
  const e = Object.assign(new Error("no existe"), { codigo: "no-existe" });
  const m = armar({ cat: () => e });
  igual([(await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, m.n.tope], ["catalogo", 0], "ubicar: catálogo no disponible");
}
{
  const e = Object.assign(new Error("fallo del servidor"), { codigo: "graph" });
  const m = armar({ cat: () => e });
  igual((await falla(() => ubicarTablero({ ...m.params, tipo: "consulta" }))) === e, true, "ubicar: otro error de lectura del catálogo se propaga");
}
{
  const m = armar({ cat: () => ({ contrato: "otro/9", tableros: [] }) });
  igual((await falla(() => ubicarTablero({ ...m.params, tipo: "consulta" }))).message, "El catálogo no tiene el formato esperado.", "ubicar: contrato que no es visor/1");
}
{
  const m = armar({ cat: unCat(fila()) });
  igual([(await ubicarTablero({ ...m.params, tipo: "datos" })).estado, m.n.perfil, m.n.cat], ["no_existe", 0, 0], "ubicar: un tipo desconocido: no_existe sin leer nada");
}
{
  const m = armar({ base: true, idn: ADMIN, cat: unCat(fila()) });
  const res = await ubicarTablero({ ...m.params, tipo: "consulta" });
  igual([res.estado, res.origen === m.baseSim], ["ok", true], "ubicar con base (Administrador): el catálogo sale de la carpeta simulada");
  const m2 = armar({ base: true, idn: IDN, cat: unCat(fila()) });
  igual([(await ubicarTablero({ ...m2.params, tipo: "consulta" })).estado, m2.n.cat], ["no_existe", 0], "ubicar con base sin ser Administrador: no_existe sin leer el catálogo");
}
{
  const m = armar({ cat: unCat(fila({ archivo: "datos/ejemplo.csv" })) });
  igual((await ubicarTablero({ ...m.params, tipo: "consulta" })).estado, "ok", "ubicar: no revisa la extensión del archivo (eso lo hace el flujo)");
}

/* ---- cargarTablero conserva su comportamiento (seis casos del modelo, por la nueva ruta) ---- */
{
  const m = armar({ cat: unCat(emb(S1)), embebido: () => T1 });
  const res = await cargarTablero(m.params);
  igual([res.estado, res.html, m.rutas], ["ok", "<html>tablero de prueba</html>", ["t1.html"]], "cargarTablero sin o: ok, con el HTML y el archivo del renglón");
  igual([m.n.perfil, m.n.identidad, m.n.cat, m.n.arch], [1, 1, 1, 1], "cargarTablero sin o: perfil, acceso, catálogo y archivo una sola vez");
  igual(pos(m.log, "ini:t1.html") > Math.max(pos(m.log, "fin:acceso"), pos(m.log, "fin:" + CATALOGO)), true, "cargarTablero sin o: el archivo se pide después de acceso y catálogo");
  igual(Object.keys(res).sort(), ["estado", "html", "idn", "origen", "t"], "cargarTablero: devuelve lo mismo que antes");
}
{
  const m = armar({ o: "facturacion", cat: unCat(emb(S1)), embebido: () => T1 });
  const res = await cargarTablero(m.params);
  igual([res.estado, res.origen === m.hermana, m.rutas], ["ok", true, ["facturacion/t1.html"]], "cargarTablero con o: el archivo sale de la carpeta hermana");
  igual(m.log.filter(x => x.startsWith("ini:")).length, 4, "cargarTablero con o: cuatro lecturas, en serie");
}
{
  const e = Object.assign(new Error("no existe"), { codigo: "no-existe" });
  const m = armar({ cat: () => e, embebido: () => T1 });
  igual([(await cargarTablero(m.params)).estado, m.n.arch], ["catalogo", 0], "cargarTablero: catálogo no disponible, sin leer el archivo");
}
{
  const m = armar({ cat: unCat(emb(S3)), embebido: () => T1 });
  const res = await cargarTablero(m.params);
  igual([res.estado, m.n.cat, m.n.arch, m.esperas.length], ["sello", 11, 11, 10], "cargarTablero: un sello que nunca cuadra: un intento más diez reintentos");
}
{
  const m = armar({ cat: unCat(fila()), embebido: () => T1 });
  igual([(await cargarTablero(m.params)).estado, m.n.arch], ["no_existe", 0], "cargarTablero: un renglón de tipo consulta no se abre como embebido");
}
{
  const m = armar({ cat: unCat({ id: "c1", tipo: "embebido" }), embebido: () => T1 });
  igual([(await cargarTablero(m.params)).estado, m.n.arch], ["no_existe", 0], "cargarTablero: un embebido sin archivo: no_existe");
}

/* ================= 2. crearBajar ================= */
function bajarCon(o = {}) {
  const reg = { tope: [], sha: 0 };
  const origen = { leerTope: async (ruta, max) => { reg.tope.push([ruta, max]); const a = o.lee ? o.lee(ruta, max) : BUF; if (a instanceof Error) throw a; return a; } };
  const t = fila(o.t || {});
  const bajar = crearBajar({ origen, t, sha256: async b => { reg.sha++; return hex(b); }, tope: o.tope || 1000 });
  return { bajar, reg, t };
}
const rechazo = async p => { try { await p; return null; } catch (e) { return e; } };
const sp = (codigo, estado) => Object.assign(new Error("SharePoint respondió " + estado + ". texto interno del servicio"), { codigo, estado });
{
  const { bajar, reg } = bajarCon();
  const buf = await bajar(PQ);
  igual([buf.byteLength, reg.tope], [BUF.byteLength, [[PQ, 1000]]], "bajar: baja el archivo con el tope");
}
{
  const { bajar, reg } = bajarCon();
  const e = await rechazo(bajar("datos/otro.parquet"));
  igual([e instanceof ErrorBajada, e.codigo, reg.tope.length], [true, "ruta", 0], "bajar: una ruta distinta de la del renglón se rechaza sin pedir nada");
}
{
  const { bajar } = bajarCon({ lee: () => new ErrorTope() });
  const e = await rechazo(bajar(PQ));
  igual([e.codigo, e.message], ["demasiado-grande", AVISOS["demasiado-grande"]], "bajar: tope excedido");
}
{
  const { bajar } = bajarCon({ lee: () => sp("sin-permiso", 403) });
  const e = await rechazo(bajar(PQ));
  igual([e.codigo, e.message], ["sin-permiso", "No tienes permiso para consultar este archivo."], "bajar: 403 con el texto de permiso");
  igual(e.message.includes("SharePoint") || e.message.includes("interno"), false, "bajar: el mensaje de SharePoint no llega");
}
{
  const { bajar } = bajarCon({ lee: () => sp("no-existe", 404) });
  igual((await rechazo(bajar(PQ))).codigo, "no-existe", "bajar: 404");
}
{
  const { bajar } = bajarCon({ lee: () => Object.assign(new Error("sin red"), { codigo: "red" }) });
  igual((await rechazo(bajar(PQ))).codigo, "red", "bajar: error de red");
}
{
  const { bajar } = bajarCon({ lee: () => sp("sin-sesion", 401) });
  igual((await rechazo(bajar(PQ))).codigo, "sin-sesion", "bajar: sesión vencida (401)");
  const b2 = bajarCon({ lee: () => Object.assign(new Error("vencida"), { codigo: "vencida" }) });
  igual((await rechazo(b2.bajar(PQ))).codigo, "sin-sesion", "bajar: sesión vencida (error de sesión)");
}
{
  const { bajar } = bajarCon({ lee: () => sp("graph", 500) });
  const e = await rechazo(bajar(PQ));
  igual([e.codigo, e.message], ["otro", "No se pudo leer el archivo."], "bajar: cualquier otro error: texto genérico");
}
{
  const { bajar } = bajarCon({ lee: () => new Error("detalle interno") });
  const e = await rechazo(bajar(PQ));
  igual(e.message.includes("detalle interno"), false, "bajar: un error desconocido no deja pasar su texto");
}
{
  const { bajar, reg } = bajarCon({ t: { sha256: SELLO } });
  const buf = await bajar(PQ);
  igual([buf.byteLength, reg.sha], [BUF.byteLength, 1], "bajar: sello correcto");
  const m = bajarCon({ t: { sha256: SELLO.toUpperCase() } });
  igual((await m.bajar(PQ)).byteLength, BUF.byteLength, "bajar: sello del renglón en mayúsculas");
}
{
  const { bajar } = bajarCon({ t: { sha256: "0".repeat(64) } });
  let devuelto = null;
  const e = await falla(async () => { devuelto = await bajar(PQ); });
  igual([e.codigo, e.message, devuelto], ["sello", AVISOS.sello, null], "bajar: sello distinto: rechaza y nunca devuelve el archivo");
}
{
  const { bajar, reg } = bajarCon();
  await bajar(PQ);
  igual(reg.sha, 0, "bajar: sin sello en el renglón, no se calcula nada");
}
{
  const { bajar, reg } = bajarCon({ t: { bytes: 2000 } });
  const e = await rechazo(bajar(PQ));
  igual([e.codigo, reg.tope.length], ["demasiado-grande", 0], "bajar: los bytes del renglón pasan del tope: no se baja");
  const ig = bajarCon({ t: { bytes: 1000 } });
  igual((await ig.bajar(PQ)).byteLength, BUF.byteLength, "bajar: los bytes del renglón iguales al tope: se baja");
}
{
  const { bajar } = bajarCon({ lee: () => new Uint8Array(2000).buffer });
  igual((await rechazo(bajar(PQ))).codigo, "demasiado-grande", "bajar: si la fuente devuelve más que el tope, se rechaza");
}
{
  const sha = async b => hex(b);
  const okO = { leerTope: async () => BUF };
  igual((await falla(async () => crearBajar({ origen: {}, t: fila(), sha256: sha, tope: 10 }))) instanceof ErrorBajada, true, "crearBajar: sin leerTope en la fuente");
  igual((await falla(async () => crearBajar({ origen: okO, t: fila(), sha256: sha, tope: 0 }))) instanceof ErrorBajada, true, "crearBajar: tope inválido");
  igual((await falla(async () => crearBajar({ origen: okO, t: fila({ archivo: undefined }), sha256: sha, tope: 10 }))).codigo, "ruta", "crearBajar: renglón sin archivo");
  igual((await falla(async () => crearBajar({ origen: okO, t: fila(), sha256: null, tope: 10 }))) instanceof ErrorBajada, true, "crearBajar: sin función de sello");
  igual((await falla(async () => crearBajar())) instanceof ErrorBajada, true, "crearBajar: sin argumentos");
}
{
  igual([codigoDe(null), codigoDe({ estado: 404 }), codigoDe({ codigo: "sin-ubicacion" }), codigoDe(new ErrorBajada("red"))], ["otro", "no-existe", "sin-ubicacion", "red"], "codigoDe: casos sueltos");
  igual(REINTENTABLES.every(c => typeof AVISOS[c] === "string"), true, "los códigos con reintento tienen texto");
  igual(AVISOS.sello, "El archivo no cuadra con su sello. Puede estar a medio sincronizar: vuelve a intentarlo en unos minutos.", "el aviso del sello es el del contrato");
  igual([TOPE_BYTES, new ErrorBajada("x").codigo], [67108864, "otro"], "el tope es el del motor y un código desconocido es 'otro'");
}

/* ================= 3. el flujo de la página, con motor falso y Parquet falso ================= */
const SESION_VENCIDA = Object.assign(new Error("sesión vencida"), { codigo: "sin-sesion" });
function pagina(opc = {}) {
  const m = armar({ o: opc.o, idn: opc.idn, base: opc.base, cat: opc.cat || unCat(fila(opc.fila || {})), parquet: opc.parquet, embebido: opc.embebido });
  const ev = { avisos: [], cargando: [], perfil: [], encontrado: [], abierto: 0, listo: 0, ir: [], recordado: [], motores: [], montados: [], bajado: null };
  const motorFalso = { cerrado: 0, cerrar: async () => { motorFalso.cerrado++; } };
  const vistaFalsa = { id: "vista" };
  const params = new URLSearchParams(opc.q === undefined ? "t=c1" : opc.q);
  const p = m.params;
  const a = {
    parametros: params, url: "https://ejemplo.invalid/consulta.html?" + params.toString(),
    haySesion: () => opc.sesion !== false, puedeLeerArchivos: () => opc.archivos !== false,
    recordarDestino: u => ev.recordado.push(u), ir: u => ev.ir.push(u),
    abrirCatalogo: async () => { if (opc.sinCatalogo) throw opc.sinCatalogo; return m.fuente; },
    fuenteRelativa: (f, v) => (v === "rama" ? m.baseSim : null),
    rutaCatalogo: CATALOGO, perfil: p.perfil, identidad: p.identidad, fuenteHermana: p.fuenteHermana, visiblesParaGerencia: p.visiblesParaGerencia,
    esAdministrador: p.esAdministrador, catalogoNoDisponible: p.catalogoNoDisponible, sha256: p.sha256,
    crearMotor: async o => {
      ev.motores.push({ ruta: o.ruta, audiencia: o.audiencia, base: o.base, maxBytes: o.maxBytes });
      if (opc.motorFalla) throw opc.motorFalla;
      let buf;
      try { buf = await o.bajar(o.ruta); } catch (e) { const x = new Error("No se pudo arrancar el motor de consulta."); x.cause = e; throw x; }
      ev.bajado = buf.byteLength;
      if (opc.motorFallaTras) throw opc.motorFallaTras;
      return motorFalso;
    },
    montar: mo => { ev.montados.push(mo); if (opc.vistaFalla) throw new Error("detalle del DOM"); return vistaFalsa; },
    ui: {
      perfil: pf => ev.perfil.push(pf && pf.nombre), encontrado: t => ev.encontrado.push(t.id), abierto: () => { ev.abierto++; },
      cargando: t => ev.cargando.push(t), aviso: o => ev.avisos.push(o), listo: () => { ev.listo++; },
    },
  };
  return { a, ev, m, motorFalso, vistaFalsa };
}

/* ---- sesión y permisos ---- */
{
  const { a, ev, m } = pagina({ sesion: false });
  const r = await abrirConsulta(a);
  igual([r.estado, ev.recordado, ev.ir], ["sesion", ["https://ejemplo.invalid/consulta.html?t=c1"], ["index.html"]], "flujo sin sesión: guarda el destino y va a index.html");
  igual([m.n.perfil, m.n.cat, m.n.tope, ev.avisos.length], [0, 0, 0, 0], "flujo sin sesión: no lee nada ni muestra avisos");
}
{
  const { a, ev } = pagina({ q: "" });
  const r = await abrirConsulta(a);
  igual([r.estado, r.codigo, ev.avisos[0].texto, ev.recordado.length], ["aviso", "falta", TEXTOS.falta, 0], "flujo sin el parámetro t: 'Falta indicar el tablero.'");
}
{
  const { a, ev, m } = pagina({ archivos: false });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, m.n.cat], ["sin-archivos", TEXTOS.sinArchivos, 0], "flujo sin permiso de archivos: aviso y no lee el catálogo");
  igual(ev.avisos[0].reintentar, false, "flujo sin permiso de archivos: sin 'Reintentar'");
}

/* ---- el tablero no existe, forma o archivo malos ---- */
{
  const { a, ev } = pagina({ cat: unCat(fila({ id: "otro" })) });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, ev.motores.length], ["no-disponible", "Ese tablero no está disponible.", 0], "flujo: un tablero que no existe: aviso sin crear el motor");
}
{
  const { a, ev, m } = pagina({ fila: { forma: "Completa" } });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, m.n.tope, ev.motores.length], ["no-disponible", "Ese tablero no está disponible.", 0, 0], "flujo: forma mala: aviso y no se baja nada");
}
{
  const { a, ev, m } = pagina({ fila: { archivo: "datos/ejemplo.csv" } });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, m.n.tope], ["no-disponible", "Ese tablero no está disponible.", 0], "flujo: un archivo que no termina en .parquet: aviso");
}
{
  const { a, ev } = pagina({ cat: unCat(emb(S1)), embebido: () => T1 });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.motores.length], ["no-disponible", 0], "flujo: el id de un tablero embebido no se abre como consulta");
}
{
  const e = Object.assign(new Error("no existe"), { codigo: "no-existe" });
  const { a, ev } = pagina({ cat: () => e });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, ev.avisos[0].clase], ["catalogo", TEXTOS.catalogo, "warn"], "flujo: catálogo no disponible: aviso de advertencia");
}
igual([renglonValido(fila()), renglonValido(fila({ forma: "x" })), renglonValido(fila({ archivo: "a.PARQUET" })), renglonValido(null)], [true, false, true, false], "renglonValido: forma conocida y extensión .parquet");

/* ---- el motor arranca ---- */
{
  const { a, ev, motorFalso, vistaFalsa } = pagina();
  const r = await abrirConsulta(a);
  igual([r.estado, r.t.id, r.vista === vistaFalsa, r.motor === motorFalso], ["montada", "c1", true, true], "flujo: el motor arranca y se monta la vista");
  igual(ev.motores, [{ ruta: PQ, audiencia: "completa", base: "motor/", maxBytes: TOPE_BYTES }], "flujo: el motor recibe la ruta de t.archivo, la audiencia igual a la forma, la carpeta motor/ y el tope");
  igual([ev.bajado, ev.montados[0] === motorFalso, ev.avisos.length, ev.listo], [BUF.byteLength, true, 0, 1], "flujo: el Parquet falso llega entero, la vista recibe el motor y no hay avisos");
  igual(ev.cargando, [TEXTOS.buscando, TEXTOS.preparando], "flujo: los dos mensajes de espera, en orden");
  igual([ev.perfil, ev.encontrado, ev.abierto], [["Persona Ficticia"], ["c1"], 1], "flujo: la pantalla recibe el perfil, el tablero encontrado y la apertura del catálogo");
}
for (const forma of ["completa", "agregada", "vendedor"]) {
  const { a, ev } = pagina({ fila: { forma } });
  await abrirConsulta(a);
  igual([ev.motores[0].audiencia, ev.motores[0].ruta], [forma, PQ], "flujo: audiencia " + forma + " igual a la forma del renglón");
}
{
  const { a } = pagina();
  delete a.ui;
  igual((await abrirConsulta(a)).estado, "montada", "flujo: funciona sin funciones de pantalla");
}
{
  const { a, m } = pagina({ q: "t=c1&o=facturacion" });
  const r = await abrirConsulta(a);
  igual([r.estado, m.rutas], ["montada", ["facturacion/" + PQ]], "flujo con o: el Parquet sale de la carpeta hermana");
}
{
  const { a, m } = pagina({ q: "t=c1&v=rama", base: true, idn: ADMIN });
  const r = await abrirConsulta(a);
  igual([r.estado, m.rutas], ["montada", ["rama/" + PQ]], "flujo con v (Administrador): el Parquet sale de la carpeta simulada");
}
{
  const { a, ev } = pagina({ q: "t=c1&v=rama", base: true, idn: IDN });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.motores.length], ["no-disponible", 0], "flujo con v sin ser Administrador: aviso");
}
{
  const { a, ev } = pagina({ q: "t=c1&v=desconocida" });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto], ["no-disponible", "Ese tablero no está disponible."], "flujo con v que no existe: aviso");
}

/* ---- errores al bajar: texto de la página, nunca el de SharePoint ---- */
{
  const { a, ev, motorFalso } = pagina({ parquet: () => sp("sin-permiso", 403) });
  const r = await abrirConsulta(a);
  igual([r.estado, r.codigo, ev.avisos[0].texto, ev.avisos[0].reintentar], ["aviso", "sin-permiso", "No tienes permiso para consultar este archivo.", false], "flujo 403: 'No tienes permiso…', sin Reintentar");
  igual([ev.montados.length, ev.listo, motorFalso.cerrado], [0, 0, 0], "flujo 403: no se monta la vista");
}
{
  const { a, ev } = pagina({ parquet: () => sp("no-existe", 404) });
  await abrirConsulta(a);
  igual([ev.avisos[0].texto, ev.avisos[0].reintentar], ["El archivo no existe o fue movido.", false], "flujo 404: el archivo no existe");
}
{
  const { a, ev, m } = pagina({ fila: { bytes: TOPE_BYTES + 1 } });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, m.n.tope], ["demasiado-grande", AVISOS["demasiado-grande"], 0], "flujo: el renglón declara más bytes que el tope: no se baja");
}
{
  const { a, ev } = pagina({ fila: { sha256: "0".repeat(64) } });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, ev.avisos[0].reintentar, ev.montados.length], ["sello", AVISOS.sello, true, 0], "flujo: sello distinto: aviso con Reintentar y sin cifras");
}
{
  const { a, ev } = pagina({ fila: { sha256: SELLO } });
  const r = await abrirConsulta(a);
  igual([r.estado, ev.montados.length], ["montada", 1], "flujo: sello correcto: se monta");
}
{
  const { a, ev } = pagina({ parquet: () => Object.assign(new Error("sin red"), { codigo: "red" }) });
  await abrirConsulta(a);
  igual([ev.avisos[0].texto, ev.avisos[0].reintentar], [AVISOS.red, true], "flujo: error de red: aviso con Reintentar");
}
{
  const { a, ev } = pagina({ parquet: () => SESION_VENCIDA });
  await abrirConsulta(a);
  igual([ev.avisos[0].texto, ev.avisos[0].reintentar], [AVISOS["sin-sesion"], false], "flujo: sesión vencida al bajar: aviso");
}
{
  const { a, ev } = pagina({ parquet: () => Object.assign(new Error("SharePoint respondió 500. cuerpo secreto"), { codigo: "graph", estado: 500 }) });
  await abrirConsulta(a);
  igual([ev.avisos[0].texto, JSON.stringify(ev.avisos).includes("secreto")], ["No se pudo leer el archivo.", false], "flujo: el mensaje de SharePoint no llega crudo a la pantalla");
}
{
  const { a, ev } = pagina({ sinCatalogo: Object.assign(new Error("sin ubicación"), { codigo: "sin-ubicacion" }) });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, ev.abierto], ["sin-ubicacion", AVISOS["sin-ubicacion"], 0], "flujo: sin catálogo en el equipo: aviso y no se muestra Cerrar sesión");
}
{
  const { a, ev } = pagina({ sinCatalogo: Object.assign(new Error("SharePoint respondió 500. detalle"), { codigo: "graph", estado: 500 }) });
  await abrirConsulta(a);
  igual([ev.avisos[0].texto, ev.avisos[0].reintentar], ["No se pudo leer el archivo.", true], "flujo: error al abrir el catálogo: texto de la página");
}

/* ---- errores del motor y de la vista: texto de la página, nunca el del motor ---- */
{
  const { a, ev } = pagina({ motorFalla: new Error("WASM abort: detalle interno del motor") });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, ev.avisos[0].reintentar], ["motor", TEXTOS.motor, true], "flujo: el motor no arranca: aviso con Reintentar");
  igual(JSON.stringify(ev.avisos).includes("detalle interno"), false, "flujo: el mensaje del motor no llega crudo a la pantalla");
  igual([ev.montados.length, ev.listo], [0, 0], "flujo: con el motor caído no se monta la vista");
}
{
  const { a, ev } = pagina({ motorFallaTras: new Error("fallo al abrir la base: detalle interno") });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.bajado, ev.avisos[0].texto], ["motor", BUF.byteLength, TEXTOS.motor], "flujo: el Parquet baja bien y el motor falla después: aviso del motor, no el de la bajada");
}
{
  const { a, ev, motorFalso } = pagina({ vistaFalla: true });
  const r = await abrirConsulta(a);
  igual([r.codigo, ev.avisos[0].texto, motorFalso.cerrado, ev.listo], ["vista", TEXTOS.vista, 1, 0], "flujo: la vista falla al montarse: se cierra el motor y se avisa");
  igual(JSON.stringify(ev.avisos).includes("detalle del DOM"), false, "flujo: el mensaje de la vista no llega crudo a la pantalla");
}

/* ---- tema ---- */
{
  const reg = [];
  cambiarTema({ alternar: () => reg.push(["alternar"]), actual: () => "dark", vista: { ponerTema: t => reg.push(["vista", t]) } });
  igual(reg, [["alternar"], ["vista", "dark"]], "tema: cambia el tema de la página y se lo pasa a la vista");
  const reg2 = [];
  cambiarTema({ alternar: () => reg2.push(["alternar"]), actual: () => null, vista: { ponerTema: t => reg2.push(["vista", t]) } });
  igual(reg2, [["alternar"], ["vista", null]], "tema: sin elección (seguir al sistema) la vista recibe null");
  const reg3 = [];
  cambiarTema({ alternar: () => reg3.push(["alternar"]), actual: () => "light", vista: null });
  igual(reg3, [["alternar"]], "tema: sin vista montada sólo cambia el tema de la página");
}

/* ================= 4. consulta.html ================= */
const html = leer("../sitio/consulta.html"), ver = leer("../sitio/ver.html");
const csp = h => { const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(h); return m ? m[1] : ""; };
const directiva = (p, nombre) => { const d = p.split(";").map(s => s.trim()).find(s => s.startsWith(nombre + " ")); return d ? d.slice(nombre.length + 1).split(/\s+/) : null; };
const resto = p => p.split(";").map(s => s.trim()).filter(s => s && !s.startsWith("script-src ") && !s.startsWith("worker-src "));
const pC = csp(html), pV = csp(ver);
igual(pC, "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://*.sharepoint.com; frame-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'", "consulta.html: la política de contenido exacta");
igual([directiva(pC, "script-src"), directiva(pC, "worker-src")], [["'self'", "'wasm-unsafe-eval'"], ["'self'"]], "consulta.html: script-src con wasm-unsafe-eval y worker-src 'self'");
igual(/unsafe-inline|'unsafe-eval'/.test(pC), false, "consulta.html: ni unsafe-inline ni unsafe-eval");
igual(resto(pC), resto(pV), "consulta.html: fuera de esas dos directivas, la misma política que ver.html");
igual(/worker-src|wasm-unsafe-eval/.test(pV), false, "ver.html sigue sin esos permisos");
igual([(html.match(/<script\b/g) || []).length, /<script type="module" src="consulta_pagina\.js"><\/script>/.test(html)], [1, true], "consulta.html: un solo script y es de módulo");
igual(/<script(?![^>]*\bsrc=)[^>]*>/.test(html) || /\son[a-z]+\s*=|\sstyle\s*=/.test(html), false, "consulta.html: sin script, manejador ni style en línea");
igual(/<style[\s>]/.test(html) || /innerHTML/.test(html), false, "consulta.html: sin bloque style ni innerHTML");
igual([/<html lang="es">/.test(html), /viewport-fit=cover/.test(html), /name="robots" content="noindex, nofollow"/.test(html), /name="referrer" content="no-referrer"/.test(html)], [true, true, true, true], "consulta.html: idioma, viewport-fit, noindex y referrer");
igual(/href="estilo\.css"/.test(html) && /href="vista\/vista\.css"/.test(html), true, "consulta.html: las hojas estilo.css y vista/vista.css");
igual(["volver", "titulo", "sub", "tema", "salir", "estado", "raiz"].every(id => html.includes('id="' + id + '"')), true, "consulta.html: la cabecera y los contenedores que usa la página");
igual(/<iframe/.test(html), false, "consulta.html: sin marcos");

/* ================= 5. consulta_pagina.js ================= */
const pag = leer("../sitio/consulta_pagina.js");
const importes = pag.split("\n").filter(l => l.startsWith("import "));
igual(importes[0], 'import "./guardia.js";', "consulta_pagina.js: guardia.js es lo primero que se importa");
igual(importes.filter(l => l.includes("guardia.js")).length, 1, "consulta_pagina.js: importa la guarda una sola vez");
igual(importes.some(l => l.includes('from "./vista/motor_real.js"') && l.includes("crearMotorRealPagina")) && importes.some(l => l.includes('from "./vista/vista.js"') && l.includes("montarVista")), true, "consulta_pagina.js: usa la vista y el motor real de las rutas fijas vista/");
igual(pag.split("\n").length <= 70, true, "consulta_pagina.js: el montaje con el DOM cabe en pocas líneas");
igual(/cambiarTema\(\{ alternar: alternarTema, actual: temaActual, vista \}\)/.test(pag), true, "consulta_pagina.js: el botón de tema pasa por cambiarTema con la vista montada");
igual(/crearMotor: crearMotorRealPagina/.test(pag) && /abrirConsulta\(/.test(pag), true, "consulta_pagina.js: el flujo recibe el motor real");

/* ================= 6. construcciones prohibidas en lo nuevo ================= */
const nuevos = ["carga_tablero.js", "consulta_bajar.js", "consulta_flujo.js", "consulta_pagina.js", "consulta.html"].map(f => leer("../sitio/" + f)).join("\n");
for (const p of ["eval(", "new Function", "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "localStorage", "sessionStorage", "indexedDB", "blob:", "XMLHttpRequest", "importScripts", "postMessage", "WebSocket", "sendBeacon", "window.open"]) {
  igual(nuevos.includes(p), false, "lo nuevo no contiene " + p);
}
{
  const carga = leer("../sitio/carga_tablero.js"), bajar = leer("../sitio/consulta_bajar.js"), flujo = leer("../sitio/consulta_flujo.js");
  igual(/document|window|fetch|localStorage|sessionStorage|innerHTML/.test(carga + bajar + flujo), false, "carga_tablero.js, consulta_bajar.js y consulta_flujo.js sin DOM, red ni almacenamiento");
  igual((carga.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), ["./cargainicial.js", "./compresion.js", "./relectura.js", "./catalogos.js", "./revalidar.js"], "carga_tablero.js sigue importando sólo módulos puros");
  igual((flujo.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), ["./carga_tablero.js", "./consulta_bajar.js"], "consulta_flujo.js sólo importa carga_tablero.js y consulta_bajar.js");
  igual(/^export (async )?function (cargarTablero|ubicarTablero|releerPorCatalogo)\b/m.test(carga) && /export async function ubicarTablero/.test(carga), true, "carga_tablero.js exporta cargarTablero, ubicarTablero y releerPorCatalogo");
}

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "r32nb: " + ok + " de " + ok + " pruebas bien");
process.exit(mal ? 1 : 0);
