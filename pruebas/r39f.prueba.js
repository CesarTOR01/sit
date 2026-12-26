// Pruebas del modo local del SIT (local.html), sin navegador ni red: node pruebas/r39f.prueba.js [--sin-suites]
// El servidor es simulado y registra cada petición; catálogos, tableros y sellos son de textos inventados.
// Al final corre las demás suites de pruebas/ (una por una, salida 0 = en verde); --sin-suites las omite.
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FuenteLocal, ErrorLocal, esHostLocal, partesSeguras, leerJSONLocal, leerCatalogoLocal, leerTableroLocal, fechaDelCatalogo, cargarEmbebidoLocal, textoErrorLocal, CATALOGO, CARPETA, MAX_CATALOGO } from "../sitio/fuente_local.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const huella = r => createHash("sha256").update(readFileSync(new URL(r, import.meta.url))).digest("hex");
const hex = d => createHash("sha256").update(d).digest("hex");
const sha = async buf => createHash("sha256").update(Buffer.from(buf)).digest("hex");
const cod = async f => { try { await f(); return null; } catch (e) { return e instanceof ErrorLocal ? e.codigo : "otro:" + (e && e.message); } };
const aTexto = buf => new TextDecoder("utf-8").decode(buf);

/* ---------- el servidor simulado ---------- */
const BASE = "http://localhost:8000/datos/";
// respuesta mínima con la forma de fetch: headers.get, ok, status, url y arrayBuffer o body.getReader
function resp(cuerpo, { status = 200, url = null, length = true, stream = false } = {}) {
  const buf = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
  const r = { ok: status >= 200 && status < 300, status, url, headers: { get: k => (k.toLowerCase() === "content-length" && length ? String(buf.length) : null) }, leido: 0, cancelado: false };
  if (stream) {
    r.body = {
      getReader: () => {
        let i = 0;
        return {
          read: async () => {
            if (i >= buf.length) return { done: true };
            const trozo = buf.subarray(i, i + 4); i += 4; r.leido += trozo.length;
            return { done: false, value: new Uint8Array(trozo) };
          },
          cancel: async () => { r.cancelado = true; },
        };
      },
      cancel: async () => { r.cancelado = true; },
    };
  } else r.arrayBuffer = async () => ab;
  return r;
}
// archivos: { "ruta relativa a datos/": texto | Buffer | () => respuesta }
function servidor(archivos, extra = {}) {
  const log = [];
  const fx = async (url, init) => {
    log.push({ url, init });
    if (extra.caido) throw new TypeError("fallo de red");
    const u = new URL(url);
    const clave = u.origin === "http://localhost:8000" && u.pathname.startsWith("/datos/") ? decodeURIComponent(u.pathname.slice(7)) : null;
    const a = clave !== null ? archivos[clave] : undefined;
    if (a === undefined) return resp("no existe", { status: 404 });
    return typeof a === "function" ? a() : resp(a);
  };
  return { fx, log };
}
const fuenteDe = (archivos, opc = {}) => {
  const s = servidor(archivos, opc);
  return { f: new FuenteLocal({ base: BASE, host: "localhost", fetch: s.fx, max: opc.max }), s };
};

/* ---------- datos de ejemplo ---------- */
const J1 = JSON.stringify({ contrato: "visor/1", id: "t1", titulo: "Tablero uno", generado: "2026-12-01T10:00:00Z", bloques: [{ tipo: "texto", texto: "ejemplo" }] });
const catalogo = (tableros, extra = {}) => JSON.stringify({ contrato: "visor/1", titulo: "Catálogo de ejemplo", generado: "2026-12-01T10:00:00Z", tableros, ...extra });
const fila = (id, archivo, sello, extra = {}) => ({ id, titulo: "Tablero " + id, tipo: "datos", archivo, ...(sello ? { sha256: sello } : {}), ...extra });
const HTML = "<html><body>tablero embebido de prueba</body></html>";
const filaE = (extra = {}) => ({ id: "e1", titulo: "Embebido", tipo: "embebido", archivo: "e1.html", sha256: hex(HTML), ...extra });
const CRUDO = "<html>" + "tablero comprimido de prueba ".repeat(60) + "</html>";
const GZ = gzipSync(Buffer.from(CRUDO));

/* ---------- 1. qué es local ---------- */
igual(esHostLocal("localhost"), true, "localhost es local");
igual(esHostLocal("127.0.0.1"), true, "127.0.0.1 es local");
igual(esHostLocal("[::1]"), true, "[::1] es local");
igual(esHostLocal("LOCALHOST"), true, "las mayúsculas no cambian el host");
igual(esHostLocal("ejemplo.invalid"), false, "otro dominio no es local");
igual(esHostLocal("localhost.ejemplo.invalid"), false, "un subdominio que empieza con localhost no es local");
igual(esHostLocal("sub.localhost"), false, "un subdominio de localhost no es local");
igual(esHostLocal("192.168.0.10"), false, "una dirección de la red no es local");
igual(esHostLocal(""), false, "host vacío no es local");
igual(esHostLocal(undefined), false, "sin host no es local");

/* ---------- 2. rutas de archivo ---------- */
igual(partesSeguras("a.json"), ["a.json"], "ruta simple");
igual(partesSeguras("sub/a.json"), ["sub", "a.json"], "ruta con subcarpeta");
igual(partesSeguras("Tablero con espacio.json"), ["Tablero con espacio.json"], "espacio dentro del nombre");
const RECHAZADAS = ["../a.json", "a/../b.json", "..", ".", "./a.json", "a/./b", "a\\b.json", "..\\a.json", "/etc/a.json", "//host/a.json",
  "https://ejemplo.invalid/a.json", "file:///a.json", "data:text/plain,x", "javascript:x", "a%2e%2e/b", "a.json?x=1", "a#b", "", null, 5,
  "a//b.json", "a/", "...", "a.json.", "a\u0000b", "C:/x", "a".repeat(257)];
for (const r of RECHAZADAS) igual(await cod(() => partesSeguras(r)), "ruta", "ruta rechazada: " + JSON.stringify(r));

/* ---------- 3. sólo en la laptop ---------- */
{
  const s = servidor({});
  igual(await cod(() => new FuenteLocal({ base: BASE, host: "ejemplo.invalid", fetch: s.fx })), "no-local", "host de la página que no es local: no se crea la fuente");
  igual(s.log.length, 0, "host que no es local: no se hizo ninguna petición");
}
igual(await cod(() => new FuenteLocal({ base: "http://ejemplo.invalid/datos/", host: "localhost", fetch: servidor({}).fx })), "no-local", "base en otro dominio: no se crea la fuente");
igual(await cod(() => new FuenteLocal({ base: "https://localhost:8000/datos/", host: "localhost", fetch: servidor({}).fx })), "no-local", "base con https: no se crea la fuente");
igual(await cod(() => new FuenteLocal({ base: "no es una dirección", host: "localhost", fetch: servidor({}).fx })), "no-local", "base que no es dirección: no se crea la fuente");
igual(await cod(() => new FuenteLocal({ host: "localhost", fetch: servidor({}).fx })), "no-local", "sin base: no se crea la fuente");
igual(new FuenteLocal({ base: "http://[::1]:8000/datos/", host: "[::1]", fetch: servidor({}).fx }).tipo, "local", "[::1] con su base: fuente local");
igual(new FuenteLocal({ base: "http://127.0.0.1:8000/datos/", host: "127.0.0.1", fetch: servidor({}).fx }).tipo, "local", "127.0.0.1 con su base: fuente local");
igual(new FuenteLocal({ base: "http://localhost:8000/datos", host: "localhost", fetch: servidor({}).fx }).base.pathname, "/datos/", "la base termina en diagonal");
igual(new FuenteLocal({ base: "http://localhost:8000/datos/?x=1#h", host: "localhost", fetch: servidor({}).fx }).base.href, "http://localhost:8000/datos/", "la base no lleva consulta ni fragmento");
igual(new ErrorLocal("ruta", "x") instanceof Error, true, "ErrorLocal es un Error");

/* ---------- 4. lectura de archivos ---------- */
{
  const { f, s } = fuenteDe({ "t1.json": J1, "sub/t 1.json": "{}" });
  igual(aTexto(await f.leer("t1.json")), J1, "lee el contenido del archivo");
  igual(s.log[0].url, "http://localhost:8000/datos/t1.json", "pide la dirección bajo datos/");
  igual(s.log[0].init.cache, "no-store", "la petición va con cache no-store");
  igual(s.log[0].init.credentials, "omit", "la petición va sin credenciales");
  igual(s.log[0].init.redirect, "error", "la petición no sigue redirecciones");
  await f.leer("sub/t 1.json");
  igual(s.log[1].url, "http://localhost:8000/datos/sub/t%201.json", "codifica cada tramo de la ruta");
  igual(f.url("sub/a b.json").href, "http://localhost:8000/datos/sub/a%20b.json", "url() da la dirección completa");
}
igual(await cod(() => fuenteDe({}).f.leer("falta.json")), "no-existe", "archivo ausente: no-existe");
igual(await cod(() => fuenteDe({ "x.json": () => resp("e", { status: 500 }) }).f.leer("x.json")), "http", "respuesta 500: http");
igual(await cod(() => fuenteDe({}, { caido: true }).f.leer("x.json")), "red", "servidor caído: red");
igual(await cod(() => fuenteDe({ "x.json": () => resp("{}", { url: "http://ejemplo.invalid/datos/x.json" }) }).f.leer("x.json")), "http", "respuesta de otro origen: se rechaza");
igual(await cod(() => fuenteDe({ "x.json": () => resp("{}", { url: "http://localhost:8000/datos/x.json" }) }).f.leer("x.json")), null, "respuesta del mismo origen: se acepta");
for (const r of ["../a.json", "a\\b.json", ".", "https://ejemplo.invalid/x.json", "//ejemplo.invalid/x.json"]) {
  const { f, s } = fuenteDe({});
  igual([await cod(() => f.leer(r)), s.log.length], ["ruta", 0], "la ruta " + JSON.stringify(r) + " se rechaza sin hacer petición");
}

/* ---------- 5. tope de lectura ---------- */
{
  let rr = null;
  const { f } = fuenteDe({ "g.json": () => (rr = resp("x".repeat(40), { stream: true })) }, { max: 10 });
  igual(await cod(() => f.leer("g.json")), "tope", "largo declarado sobre el tope: tope");
  igual([rr.leido, rr.cancelado], [0, true], "largo declarado sobre el tope: no se leyó nada y se cancela");
}
{
  let rr = null;
  const { f } = fuenteDe({ "g.json": () => (rr = resp("x".repeat(40), { stream: true, length: false })) }, { max: 10 });
  igual(await cod(() => f.leer("g.json")), "tope", "sin largo declarado: tope");
  igual([rr.leido < 40, rr.cancelado], [true, true], "sin largo declarado: se corta la lectura antes del final");
}
igual((await fuenteDe({ "g.json": () => resp("x".repeat(10), { stream: true }) }, { max: 10 }).f.leer("g.json")).byteLength, 10, "un archivo del tamaño exacto del tope se acepta");
igual(await cod(() => fuenteDe({ "g.json": () => resp("x".repeat(11), { stream: true }) }, { max: 10 }).f.leer("g.json")), "tope", "un byte más del tope: tope");
igual(await cod(() => fuenteDe({ "g.json": () => resp("x".repeat(40), { length: false }) }, { max: 10 }).f.leer("g.json")), "tope", "sin flujo ni largo declarado: tope");
igual(await cod(() => fuenteDe({ "g.json": "x".repeat(40) }).f.leerTope("g.json", 10)), "tope", "leerTope con su propio tope");

/* ---------- 6. un JSON visor/1 y su sello ---------- */
{
  const a = { "t1.json": J1, "malo.json": "esto no es json", "otro.json": JSON.stringify({ contrato: "visor/2" }), "vacio.json": "{}", "nulo.json": "null" };
  const { f } = fuenteDe(a);
  const r = await leerJSONLocal(f, "t1.json", { sha256: sha });
  igual([r.datos.id, r.sello], ["t1", "sin"], "sin sello esperado: se lee y queda sin sello");
  igual((await leerJSONLocal(f, "t1.json", { esperado: hex(J1), sha256: sha })).sello, "ok", "sello que cuadra: ok");
  igual((await leerJSONLocal(f, "t1.json", { esperado: hex(J1).toUpperCase(), sha256: sha })).sello, "ok", "el sello en mayúsculas también cuadra");
  igual(await cod(() => leerJSONLocal(f, "t1.json", { esperado: "0".repeat(64), sha256: sha })), "sello", "sello que no cuadra: sello");
  igual(await cod(() => leerJSONLocal(f, "malo.json", { sha256: sha })), "formato", "JSON dañado: formato");
  igual(await cod(() => leerJSONLocal(f, "otro.json", { sha256: sha })), "formato", "contrato distinto: formato");
  igual(await cod(() => leerJSONLocal(f, "vacio.json", { sha256: sha })), "formato", "sin contrato: formato");
  igual(await cod(() => leerJSONLocal(f, "nulo.json", { sha256: sha })), "formato", "JSON null: formato");
}

/* ---------- 7. el catálogo local ---------- */
{
  const { f, s } = fuenteDe({ "sit-catalogo.json": catalogo([fila("t1", "t1.json", hex(J1)), fila("t2", "t2.json")]) });
  const c = await leerCatalogoLocal(f, { sha256: sha });
  igual([c.tableros.length, c.tableros[0].id, c.titulo], [2, "t1", "Catálogo de ejemplo"], "lee el catálogo y sus tableros");
  igual(s.log[0].url, "http://localhost:8000/datos/sit-catalogo.json", "el catálogo se pide como sit-catalogo.json bajo datos/");
  igual(fechaDelCatalogo(c), "2026-12-01", "la fecha del catálogo sale de generado");
}
igual([CATALOGO, CARPETA, MAX_CATALOGO], ["sit-catalogo.json", "datos/", 1048576], "constantes del modo local");
igual(await cod(() => leerCatalogoLocal(fuenteDe({}).f, { sha256: sha })), "no-existe", "catálogo ausente: no-existe");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": "texto que no es json" }).f, { sha256: sha })), "formato", "catálogo corrupto: formato");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": JSON.stringify({ contrato: "visor/2", tableros: [] }) }).f, { sha256: sha })), "formato", "catálogo con otro contrato: formato");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": catalogo(undefined) }).f, { sha256: sha })), "formato", "catálogo sin lista de tableros: formato");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": catalogo([{ id: "t1", archivo: "a.json" }]) }).f, { sha256: sha })), "formato", "renglón sin título: formato");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": catalogo([fila("t1", "a.json"), fila("t1", "b.json")]) }).f, { sha256: sha })), "formato", "ids repetidos: formato");
igual(await cod(() => leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": "x".repeat(MAX_CATALOGO + 1) }).f, { sha256: sha })), "tope", "catálogo sobre el tope: tope");
{
  const c = await leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": catalogo([fila("t1", "t1.json"), fila("t2", "../x.json"), fila("t3", "a\\b.json"), fila("t4", "https://ejemplo.invalid/a.json")]) }).f, { sha256: sha });
  igual(c.tableros.map(t => t.id), ["t1"], "los renglones con ruta no válida se omiten");
}
{
  const c = await leerCatalogoLocal(fuenteDe({ "sit-catalogo.json": catalogo([fila("t1", "t1.json", null, { origen: "otra" })]) }).f, { sha256: sha });
  igual("origen" in c.tableros[0], false, "un renglón no puede traer origen: no hay carpetas hermanas");
}
igual(fechaDelCatalogo({}), null, "sin generado: sin fecha");
igual(fechaDelCatalogo({ generado: "ayer" }), null, "generado que no es fecha: sin fecha");
igual(fechaDelCatalogo({ generado: "2026-12-01" }), "2026-12-01", "generado sólo con fecha");
igual(fechaDelCatalogo({ generado: "20261201" }), null, "generado sin guiones: sin fecha");
igual(fechaDelCatalogo(null), null, "sin catálogo: sin fecha");

/* ---------- 8. un tablero de datos ---------- */
{
  const { f, s } = fuenteDe({ "t1.json": J1 });
  igual((await leerTableroLocal(f, fila("t1", "t1.json", hex(J1)), { sha256: sha })).sello, "ok", "tablero con sello que cuadra: ok");
  igual(s.log.length, 1, "un tablero es una sola petición");
  igual((await leerTableroLocal(f, fila("t1", "t1.json"), { sha256: sha })).sello, "sin", "tablero sin sello en el renglón: sin sello");
  igual(await cod(() => leerTableroLocal(f, fila("t1", "t1.json", "1".repeat(64)), { sha256: sha })), "sello", "tablero con sello que no cuadra: sello");
  igual(await cod(() => leerTableroLocal(f, fila("t9", "t9.json"), { sha256: sha })), "no-existe", "tablero ausente: no-existe");
}

/* ---------- 9. un tablero embebido (mismo flujo del modo normal) ---------- */
{
  const { f, s } = fuenteDe({ "sit-catalogo.json": catalogo([filaE()]), "e1.html": HTML });
  const r = await cargarEmbebidoLocal(f, "e1", { sha256: sha });
  igual([r.estado, r.html], ["ok", HTML], "embebido: estado ok y el HTML tal cual");
  igual(s.log.map(x => x.url), [BASE + "sit-catalogo.json", BASE + "e1.html"], "embebido: una lectura del catálogo y una del archivo");
}
{
  const { f, s } = fuenteDe({ "sit-catalogo.json": catalogo([filaE({ sha256: "0".repeat(64) })]), "e1.html": HTML });
  igual(await cod(() => cargarEmbebidoLocal(f, "e1", { sha256: sha })), "sello", "embebido con sello que no cuadra: sello, sin reintentos");
  igual(s.log.length, 2, "embebido con sello que no cuadra: el archivo se pide una sola vez");
}
igual((await cargarEmbebidoLocal(fuenteDe({ "sit-catalogo.json": catalogo([filaE()]), "e1.html": HTML }).f, "zz", { sha256: sha })).estado, "no_existe", "embebido que no está en el catálogo: no_existe");
igual((await cargarEmbebidoLocal(fuenteDe({ "sit-catalogo.json": catalogo([fila("d1", "d1.json")]) }).f, "d1", { sha256: sha })).estado, "no_existe", "un tablero de datos no se abre como embebido");
igual((await cargarEmbebidoLocal(fuenteDe({}).f, "e1", { sha256: sha })).estado, "catalogo", "embebido con catálogo ausente: catalogo");
{
  const fg = { id: "e1", titulo: "Embebido comprimido", tipo: "embebido", archivo: "e1.html.gz", compresion: "gzip", sha256: hex(GZ), bytes: GZ.length, bytes_descomprimidos: Buffer.byteLength(CRUDO), sha256_descomprimido: hex(CRUDO) };
  const r = await cargarEmbebidoLocal(fuenteDe({ "sit-catalogo.json": catalogo([fg]), "e1.html.gz": GZ }).f, "e1", { sha256: sha });
  igual([r.estado, r.html === CRUDO], ["ok", true], "embebido comprimido: se descomprime y cuadra");
}
{
  const { f, s } = fuenteDe({ "sit-catalogo.json": catalogo([filaE({ archivo: "../x.html" })]) });
  igual([await cod(() => cargarEmbebidoLocal(f, "e1", { sha256: sha })), s.log.length], ["ruta", 1], "embebido con ruta que sale de la carpeta: se rechaza sin pedirla");
}

/* ---------- 10. mensajes ---------- */
igual(textoErrorLocal(new ErrorLocal("red", "Mensaje uno")), "Mensaje uno", "texto de un ErrorLocal");
igual(textoErrorLocal(new Error("Mensaje dos")), "Mensaje dos", "texto de un Error");
igual(textoErrorLocal("cadena"), "cadena", "texto de una cadena");

/* ---------- 11. la página: política de contenido y estructura ---------- */
const html = leer("../sitio/local.html"), pagina = leer("../sitio/local_pagina.js"), modulo = leer("../sitio/fuente_local.js"), css = leer("../sitio/local.css");
const politica = (leer("../sitio/local.html").match(/http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || "";
const directiva = (p, n) => { const d = p.split(";").map(x => x.trim()).find(x => x.split(/\s+/)[0] === n); return d ? d.split(/\s+/).slice(1) : null; };
igual(politica !== "", true, "local.html trae su propia política de contenido");
igual(directiva(politica, "default-src"), ["'none'"], "local.html: default-src 'none'");
igual(directiva(politica, "script-src"), ["'self'"], "local.html: script-src sólo 'self'");
igual(directiva(politica, "style-src"), ["'self'"], "local.html: style-src sólo 'self'");
igual(directiva(politica, "connect-src"), ["'self'"], "local.html: connect-src sólo 'self' (sin terceros)");
igual(directiva(politica, "frame-src"), ["'self'"], "local.html: el marco sólo puede ser de este sitio");
igual(directiva(politica, "img-src"), ["'self'", "data:"], "local.html: imágenes del sitio y data:");
igual(directiva(politica, "base-uri"), ["'none'"], "local.html: base-uri 'none'");
igual(directiva(politica, "form-action"), ["'none'"], "local.html: form-action 'none'");
igual(/unsafe-inline|unsafe-eval/.test(politica), false, "local.html: ni 'unsafe-inline' ni 'unsafe-eval'");
igual(/https?:|\*/.test(politica), false, "local.html: la política no nombra direcciones de terceros ni comodines");
igual(/<script(?![^>]*\bsrc=)[^>]*>/.test(html), false, "local.html: sin script en línea");
igual(/\son[a-z]+\s*=|\sstyle\s*=|<style[\s>]/.test(html), false, "local.html: sin manejadores, style ni bloque style en línea");
igual(/https?:\/\//.test(html), false, "local.html: sin direcciones absolutas");
igual(/<iframe[^>]*sandbox="allow-scripts"/.test(html) && !/allow-same-origin/.test(html), true, "local.html: el marco de tableros sigue aislado");
igual(/<iframe[^>]*\ssrc=/.test(html), false, "local.html: la dirección del marco la pone local_pagina.js tras escuchar su carga");
igual(/<script type="module" src="local_pagina\.js"><\/script>/.test(html) && /href="local\.css"/.test(html), true, "local.html carga local_pagina.js y local.css");
igual(/auth\.js|graph\.js|config\.js|app\.js|ver\.js/.test(html), false, "local.html no carga los módulos de sesión");
igual(/id="franja-local"[^>]*role="status"/.test(html) && /Modo local: sin inicio de sesión/.test(html) && /id="fecha-catalogo"/.test(html), true, "local.html: franja visible con el aviso de modo local y la fecha del catálogo");
igual(/name="robots" content="noindex, nofollow"/.test(html) && /name="referrer" content="no-referrer"/.test(html), true, "local.html: sin indexar y sin referer");

/* ---------- 12. la página: sin sesión, sin red de terceros, sin almacenamiento ---------- */
const importes = (rel, visto = new Set()) => {
  if (visto.has(rel)) return visto;
  visto.add(rel);
  for (const m of leer("../sitio/" + rel).matchAll(/(?:from|import)\s+"\.\/([^"]+)"/g)) importes(m[1], visto);
  return visto;
};
const cadena = importes("local_pagina.js");
igual(["fuente_local.js", "vistas.js", "tema.js", "carga_tablero.js"].every(x => cadena.has(x)), true, "local_pagina.js llega a fuente_local, vistas, tema y carga_tablero");
igual(["auth.js", "graph.js", "config.js", "acceso.js", "emblemas_carga.js", "app.js", "ver.js"].filter(x => cadena.has(x)), [], "ningún módulo de la cadena de local_pagina.js es de sesión, Microsoft o SharePoint");
const nombresDe = (txt, modulo_) => { const m = new RegExp('import \\{([^}]*)\\} from "\\./' + modulo_ + '"').exec(txt); return m ? m[1].split(",").map(x => x.trim()).sort() : null; };
igual(nombresDe(pagina, "tema\\.js"), ["aplicarTema", "conTema", "mensajeTema", "temaActual"], "local_pagina.js sólo toma de tema.js lo que no guarda nada");
igual(nombresDe(pagina, "fuente\\.js"), ["sha256"], "local_pagina.js sólo toma sha256 de fuente.js (sin carpetas guardadas)");
igual(nombresDe(modulo, "fuente\\.js"), ["aTexto", "sha256 as sha256Hex"], "fuente_local.js sólo toma sha256 y aTexto de fuente.js");
for (const [nombre, txt] of [["local_pagina.js", pagina], ["fuente_local.js", modulo], ["local.html", html], ["local.css", css]]) {
  igual(/localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|openDatabase/i.test(txt), false, nombre + ": sin almacenamiento del navegador");
}
for (const [nombre, txt] of [["local_pagina.js", pagina], ["fuente_local.js", modulo]]) {
  igual(/\beval\s*\(|new Function|innerHTML|blob:|window\.open|importScripts|XMLHttpRequest|WebSocket|sendBeacon/.test(txt), false, nombre + ": sin eval, Function, innerHTML, blob:, window.open ni otras salidas");
  igual(/https?:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\])/.test(txt), false, nombre + ": sin direcciones de terceros");
  igual(/Authorization|Bearer|acquireToken|msal|microsoft|sharepoint/i.test(txt), false, nombre + ": sin token, cuenta ni servicios de Microsoft");
  igual(new RegExp("[" + String.fromCharCode(171, 187) + "]").test(txt), false, nombre + ": sin comillas angulares de citas");
}
igual(pagina.indexOf('esHostLocal(location.hostname)') > 0 && pagina.indexOf('esHostLocal(location.hostname)') < pagina.indexOf("new FuenteLocal("), true, "local_pagina.js: comprueba el host antes de crear la fuente");
igual(/Este modo sólo funciona en la laptop/.test(pagina) && /Este modo sólo funciona en la laptop/.test(modulo), true, "el aviso de que sólo funciona en la laptop está en la página y en el módulo");
igual((pagina.match(/new FuenteLocal\(/g) || []).length, 1, "local_pagina.js crea la fuente en un solo lugar");
igual(/aplicarTema\(null\)/.test(pagina) && !/guardarTema|temaGuardado/.test(pagina), true, "local_pagina.js: el tema parte del sistema y no se guarda");
igual(/#[0-9a-fA-F]{3,8}\b|@import|url\(/.test(css), false, "local.css: sin colores fijos, importaciones ni direcciones");
igual(/var\(--(?:warn-bg|warn|tinta|tarjeta)\)/.test(css), true, "local.css: usa los tokens del tema");

/* ---------- 13. el modo normal no cambió ---------- */
// Huellas SHA-256 de las páginas y módulos existentes, tal como llegaron en insumos\SHA256.txt. Si la copia vigente del sitio cambió
// por otro trabajo, hay que actualizar esta tabla; el modo local no debe ser la causa de un cambio.
const HUELLAS = {
  "index.html": "E3FCF18F0D73CB4FD835505CFFB283840AED0BE124F0386CA18334D26B07478C",
  "ver.html": "9BA9F4E40764D0226E12670B40454B0B4BF43BE8E2029E981EF997CDD1D7DBE8",
  "marco.html": "25AAA0759991F4E4981092D97C678AE7833880E0259FDB31BB115DB1FBD2D152",
  "auth.js": "F2EB8ED36AACD2E4344D41EE8E118768C80192D89BC11E70238412A01676C196",
  "graph.js": "EE8CB4805E972ED431F43D4D74564638BDA439CA003912A1AEA114F8B38FD4B6",
  "config.js": "A0D13CF0612A685D47A2E110CEE516F267F4E3786F6292291AFA9A3E4FF55E47",
  "app.js": "22BBEABF521549FAFD9C6B71C1A34CF42BD5B4848FFA40727F5728061BF16A06",
  "ver.js": "D1DEA3850F7ED3933C368FEEE524FC81D6CD06EEB83ECA4E75377E7A17054666",
  "fuente.js": "2E2A013A79D90DD921EE6EE56E952D05819F0660EE849D8DB35B33079B582B4A",
  "carga_tablero.js": "63946CAF758D0C73F79F3C3C05CDDD8B69A4D11343ED285D46126E61D9245086",
  "menu_carga.js": "E2A79DBB0FAB63AB34AA3BF78E450531749ECCAA5E5B31B6503CE8B93F411F98",
  "lecturatope.js": "632F23A60BF89963C1FC4466F69BD4F30BED756D832D25118212D6CB31290658",
};
for (const [nombre, esperada] of Object.entries(HUELLAS)) igual(huella("../sitio/" + nombre), esperada.toLowerCase(), nombre + ": no cambió (misma huella que en insumos)");
for (const nombre of ["index.html", "ver.html", "app.js", "ver.js"]) {
  igual(/local\.html|local_pagina|fuente_local|local\.css/.test(leer("../sitio/" + nombre)), false, nombre + ": no enlaza ni importa nada del modo local");
}

/* ---------- 14. servir_local.py (sólo lectura del texto: no se ejecuta) ---------- */
const py = leer("../herramientas/servir_local.py");
const bloque = nombre => (new RegExp(nombre + " = \\{[^}]*\\}").exec(py) || [""])[0];
igual(/DIRECCION = "127\.0\.0\.1"/.test(py) && /ThreadingHTTPServer\(\(DIRECCION, /.test(py), true, "servir_local.py: enlaza sólo 127.0.0.1");
igual(/0\.0\.0\.0|ThreadingHTTPServer\(\(\s*""|HTTPServer\(\(\s*""|::\)/.test(py), false, "servir_local.py: no enlaza 0.0.0.0, la dirección vacía ni todas las interfaces");
igual(/SimpleHTTPRequestHandler|list_directory|os\.listdir|os\.scandir|os\.walk|\bglob\b/.test(py), false, "servir_local.py: no lista directorios");
igual(/def do_GET/.test(py) && /def do_HEAD/.test(py) && /do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = _no_permitido/.test(py) && /"Allow", "GET, HEAD"/.test(py), true, "servir_local.py: sólo GET y HEAD");
igual(/self\.headers\.get\("Host", ""\) not in validos/.test(py) && /localhost:\{puerto\}/.test(py), true, "servir_local.py: rechaza un encabezado Host que no sea local");
igual(["Cache-Control\": \"no-store", "X-Content-Type-Options\": \"nosniff", "Referrer-Policy\": \"no-referrer", "X-Frame-Options", "Cross-Origin-Resource-Policy"].every(x => py.includes(x)), true, "servir_local.py: cabeceras de seguridad");
igual([...py.matchAll(/^(?:import|from)\s+([A-Za-z_]+)/gm)].map(m => m[1]).sort(), ["argparse", "http", "http", "os", "posixpath", "sys", "urllib"], "servir_local.py: sólo biblioteca estándar");
igual(/\.py|\.db|\.csv|\.xlsx|\.parquet|\.env/.test(bloque("EXT_SITIO") + bloque("EXT_DATOS")), false, "servir_local.py: sólo entrega extensiones de sitio y de datos");
igual(bloque("EXT_SITIO") !== "" && bloque("EXT_DATOS") !== "", true, "servir_local.py: tiene sus listas de extensiones");
igual(/--datos/.test(py) && /--sitio/.test(py) && /--puerto/.test(py) && /Termina con Ctrl\+C/.test(py), true, "servir_local.py: argumentos documentados en su encabezado");
igual(/\.git/.test(py) && /hay_repositorio_arriba\(datos\)/.test(py) && /dentro_de\(sitio, datos\)/.test(py), true, "servir_local.py: no sirve datos dentro de un repositorio ni dentro del sitio");
igual(/CABECERAS_DATOS = \{"Content-Security-Policy": "sandbox"\}/.test(py), true, "servir_local.py: lo que sale de /datos/ lleva la cabecera Content-Security-Policy: sandbox");
igual(/CABECERAS_DATOS if partes\[0\] == "datos" else None/.test(py), true, "servir_local.py: sólo lo de /datos/ lleva el sandbox; el sitio no");
igual(/startswith\("\."\)/.test(py) && /"\.\."/.test(py) && /"\\\\" in crudo/.test(py), true, "servir_local.py: rechaza rutas ocultas, con .. y con contrabarra");
igual(/def log_message\(self, \*args\):\s*\n\s*pass/.test(py), true, "servir_local.py: no registra rutas ni nombres de archivos");
igual(new RegExp("[A-Za-z]:[" + String.fromCharCode(92) + "]|One" + "Drive|@[a-z]+[.]com", "i").test(py + modulo + pagina + html + css), false, "ningún archivo nuevo trae rutas ni correos");

/* ---------- resultado ---------- */
console.log("r39f: " + ok + " de " + (ok + mal) + " casos");
let sMal = 0;
if (!process.argv.includes("--sin-suites")) {
  const dir = new URL("./", import.meta.url);
  const suites = readdirSync(dir).filter(n => n.endsWith(".prueba.js") && n !== "r39f.prueba.js").sort();
  let sOk = 0;
  for (const nombre of suites) {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(nombre, dir))], { encoding: "utf8", timeout: 180000 });
    if (r.status === 0) sOk++; else { sMal++; console.log("SUITE EN ROJO:", nombre, "(salida " + r.status + ")"); }
  }
  console.log("suites del sitio: " + sOk + " de " + suites.length);
}
process.exit(mal || sMal ? 1 : 0);
