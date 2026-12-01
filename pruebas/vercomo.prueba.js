// Pruebas del "Ver como" de Administrador, sin navegador ni red: node pruebas/vercomo.prueba.js
// Usa correos inventados del dominio reservado .test y un servidor simulado de SharePoint.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { identidadComo, identidadPorLlave, esCorreo, textoFranja, tablerosDeSuLista, origenDeEnlace, rutaSimulada, MAX_CORREO, AVISO_SIN_ENTRADA, AVISO_SIN_CATALOGO } from "../sitio/vercomo.js";
import { hashCorreo, MAX_BYTES } from "../sitio/acceso.js";
import { visiblesParaGerencia, GENERAL } from "../sitio/gerencias.js";
import { carpetasALeer } from "../sitio/catalogos.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = (r) => readFileSync(new URL(r, import.meta.url), "utf8");
const correo = (usuario, dominio = "ejemplo.test") => usuario + String.fromCharCode(64) + dominio;
const llave = c => createHash("sha256").update(c).digest("hex");

/* ---- catálogo de acceso inventado ---- */
const A = correo("persona.a"), B = correo("persona.b"), C = correo("persona.c"), D = correo("persona.d"), ADM = correo("admin.x"), ADM2 = correo("admin.y");
const largo = correo("p".repeat(MAX_CORREO - "ejemplo.test".length - 1)); // 254 caracteres justos
const doc = JSON.stringify({
  contrato: "acceso/1",
  personas: {
    [llave(A)]: ["Comercial"],
    [llave(B)]: ["Finanzas", "costo_utilidad"],
    [llave(C)]: ["Dirección"],
    [llave(D)]: ["Comercial", 3],
    [llave(ADM)]: ["Administrador", "Dirección"],
    [llave(ADM2)]: ["Comercial", "administrador"],
    [llave(largo)]: ["Calidad"],
  },
  carpetas: { "Dirección": ["facturacion", "indicadores"], "Finanzas": ["cartera"] },
});
const como = (c, texto = doc, hc = hashCorreo) => identidadComo(texto, c, hc);
const resumen = r => r && [r.gerencia.id, r.etiquetas, r.carpetas];

// lo que imprime la consola mientras se calcula la identidad (no debe haber nada)
const impreso = [];
const consolaReal = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
const callar = () => { for (const k of Object.keys(consolaReal)) console[k] = (...a) => impreso.push(a.map(String).join(" ")); };
const hablar = () => Object.assign(console, consolaReal);

callar();
const rA = await como(A), rB = await como(B), rC = await como(C), rD = await como(D);
const rMay = await como("  " + A.toUpperCase() + " "), rLargo = await como(largo), rLargo1 = await como("p" + largo);
const rSin = await como(correo("nadie")), rAdm = await como(ADM), rAdm2 = await como(ADM2);
const invalidos = await Promise.all(["sin-arroba.ejemplo.test", correo("", "ejemplo.test"), correo("persona", ""), correo("dos", correo("x", "ejemplo.test")), "persona .a" + String.fromCharCode(64) + "ejemplo.test", "", "   "].map(c => como(c)));
const noTexto = await Promise.all([undefined, null, 42, {}, [A]].map(c => como(c)));
const rotos = await Promise.all(["{ no es json", "", "null", JSON.stringify({ contrato: "visor/1", personas: {} }), JSON.stringify({ contrato: "acceso/1" }), null, " ".repeat(MAX_BYTES + 1)].map(t => como(A, t)));
const rLanza = await como(A, doc, async () => { throw new Error("falla"); });
const rSinHash = await como(A, doc, null);
const rHashVacio = await como(A, doc, async () => null);
hablar();

/* ---- identidadComo: personas con entrada ---- */
igual(resumen(rA), ["comercial", ["Comercial"], []], "con entrada: una etiqueta, su gerencia y sin carpetas");
igual(resumen(rB), ["finanzas", ["Finanzas", "costo_utilidad"], ["cartera"]], "con varias etiquetas: la gerencia reconocida y la audiencia");
igual(resumen(rC), ["direccion", ["Dirección"], ["facturacion", "indicadores"]], "con carpetas: las de su etiqueta");
igual(Object.keys(rA), ["etiquetas", "carpetas", "gerencia", "inicio"], "la forma es { etiquetas, carpetas, gerencia, inicio }, como en app.js");
igual(resumen(rMay), resumen(rA), "mayúsculas y espacios a los lados se normalizan igual que hashCorreo");
igual(resumen(rLargo), ["calidad", ["Calidad"], []], "correo de 254 caracteres: vale");

/* ---- identidadComo: null ---- */
igual(rSin, null, "sin entrada: null");
igual(rLargo1, null, "correo de 255 caracteres: null");
igual(invalidos, [null, null, null, null, null, null, null], "sin forma de correo (sin arroba, sin algo a un lado, dos arrobas, con espacio), vacío o en blanco: null");
igual(noTexto, [null, null, null, null, null], "correo que no es texto: null");
igual(rotos, [null, null, null, null, null, null, null], "archivo mal formado, sin contrato, sin personas, sin texto o demasiado grande: null");
igual(rD, null, "entrada mal formada de la persona: null");
igual(rAdm, null, "Administrador: no se puede simular");
igual(rAdm2, null, "Administrador junto a otra etiqueta y en minúsculas: tampoco");
igual([rLanza, rSinHash, rHashVacio], [null, null, null], "nunca lanza: si el hash falla, falta o viene vacío, null");

/* ---- el correo y su hash no salen ni se imprimen ---- */
const todo = JSON.stringify([rA, rB, rC, rMay, rLargo]).toLowerCase();
igual([A, B, C, largo, "persona.a", "ejemplo.test"].some(x => todo.includes(x.toLowerCase())), false, "el resultado no incluye el correo");
igual([A, B, C, largo].some(x => todo.includes(llave(x))), false, "el resultado no incluye el hash del correo");
igual(impreso, [], "nada se imprime en la consola al calcular la identidad");
igual([AVISO_SIN_ENTRADA, AVISO_SIN_CATALOGO, textoFranja(rB.etiquetas)].some(t => t.includes(String.fromCharCode(64))), false, "los avisos y la franja no llevan ningún correo");

/* ---- esCorreo y la franja ---- */
igual([esCorreo(A), esCorreo(" " + A.toUpperCase()), esCorreo(largo), esCorreo("p" + largo), esCorreo("x".repeat(5000))], [true, true, true, false, false], "esCorreo: forma, normalización y tope de 254");
igual(textoFranja(["Finanzas", "costo_utilidad"]), "Vista como una persona del catálogo (etiquetas: Finanzas, costo_utilidad) · sólo presentación; el permiso real es el de SharePoint", "franja: texto con las etiquetas");
igual(AVISO_SIN_ENTRADA, "Esa persona no tiene entrada en el catálogo de acceso: el sitio la presentaría según su Departamento, que no se puede ver para otra cuenta.", "aviso sin entrada: el texto pedido");

/* ---- la vista simulada usa las mismas reglas que la real ---- */
const T = [{ id: "a", grupo: "Comercial" }, { id: "b", grupo: "Finanzas" }, { id: "c", grupo: "Interno", audiencias: ["costo_utilidad"] }, { id: "d", grupo: "General" }, { id: "e" }];
igual(visiblesParaGerencia(T, rB.gerencia, rB.etiquetas).map(t => t.id), ["b", "c"], "menú simulado: sus tableros por grupo y por audiencia");
igual(visiblesParaGerencia(T, rC.gerencia, rC.etiquetas).map(t => t.id), ["a", "b", "c", "d", "e"], "menú simulado: Dirección ve todos");
igual(carpetasALeer({ administrador: false, existentes: ["facturacion", "otra", "cartera"], configuradas: rB.carpetas, propia: "indicadores" }), ["cartera"], "carpetas hermanas simuladas: sólo las de su lista, no todas las que existen");
igual(rA.gerencia === GENERAL, false, "la gerencia simulada es la de sus etiquetas, no la general");

/* ---- leerTextoAcceso: lectura en línea del catálogo de acceso (servidor simulado) ---- */
const memoria = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), volcado: () => JSON.stringify([...m]) }; };
globalThis.sessionStorage = memoria();
globalThis.localStorage = memoria();
globalThis.location = { hostname: "pruebas.invalid", href: "https://pruebas.invalid/", origin: "https://pruebas.invalid", pathname: "/", search: "", hash: "" };
sessionStorage.setItem("sit.sesion", JSON.stringify({ refresh_token: "r", sp: true, host: "h.invalid", tokens: { graph: { t: "tg", vence: Date.now() + 3.6e6 }, sp: { t: "ts", vence: Date.now() + 3.6e6 } } }));
const antes = sessionStorage.volcado() + localStorage.volcado();
const { leerTextoAcceso, FuenteSP } = await import("../sitio/graph.js");
let peticiones = [], servidor = () => ({ estado: 404 });
globalThis.fetch = async (url, init) => {
  peticiones.push(String(url));
  const r = servidor(String(url), init);
  return { ok: r.estado >= 200 && r.estado < 300, status: r.estado, headers: { get: n => (r.cabeceras && r.cabeceras[n]) ?? null }, json: async () => r.json, arrayBuffer: async () => new TextEncoder().encode(r.texto ?? "").buffer };
};
const fuente = new FuenteSP("h.invalid", "/personal/u/Documents/Raiz/indicadores");
const esCatalogo = u => u.includes("/Raiz/acceso/sit-acceso.json");
// el catálogo de acceso se lee con tope, sin pedir antes los metadatos: `largoArchivo` es el Content-Length que declara la respuesta
const sirve = (texto, largoArchivo) => () => ({ estado: 200, texto, ...(largoArchivo === undefined ? {} : { cabeceras: { "Content-Length": String(largoArchivo) } }) });
const texto = async (resp, f = fuente) => { peticiones = []; servidor = resp; return leerTextoAcceso(f); };

igual(await texto(u => esCatalogo(u) ? sirve(doc)(u) : { estado: 500 }), doc, "leerTextoAcceso: el texto del catálogo de la carpeta hermana");
igual(peticiones.length === 1 && peticiones.every(esCatalogo), true, "leerTextoAcceso: sólo pide ese archivo, en el mismo host, en una sola petición (sin metadatos)");
igual(resumen(await como(B, await texto(sirve(doc)))), ["finanzas", ["Finanzas", "costo_utilidad"], ["cartera"]], "leerTextoAcceso + identidadComo: la persona del catálogo leído");
igual([await texto(() => ({ estado: 404 })), await texto(() => ({ estado: 403 })), await texto(() => ({ estado: 500 }))], [null, null, null], "leerTextoAcceso: sin archivo, sin permiso o con error, null");
igual(await texto(sirve(doc, MAX_BYTES + 1)), null, "leerTextoAcceso: demasiado grande, null");
igual(peticiones.length, 1, "leerTextoAcceso: el archivo demasiado grande no se baja");
igual(await texto(sirve(" ".repeat(MAX_BYTES + 1))), null, "leerTextoAcceso: demasiado grande sin Content-Length, null");
igual(await texto(sirve(doc + " ".repeat(MAX_BYTES - Buffer.byteLength(doc)))), doc + " ".repeat(MAX_BYTES - Buffer.byteLength(doc)), "leerTextoAcceso: exactamente el tope se acepta");
igual([await texto(sirve(doc), new FuenteSP("h.invalid", "/personal/u/Documents/Sola")), peticiones.length], [null, 0], "leerTextoAcceso: carpeta sin padre, sin peticiones");
igual(await texto(sirve(doc), { tipo: "carpeta" }), null, "leerTextoAcceso: una fuente local no lee acceso");
igual(sessionStorage.volcado() + localStorage.volcado(), antes, "leerTextoAcceso: no guarda nada en el navegador");

/* ---- estático: vercomo.js sin DOM, red ni almacenamiento ---- */
const vc = leer("../sitio/vercomo.js");
igual(/\bdocument\b|\bwindow\b|fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|\bhistory\.|\blocation\.|console\.|innerHTML/.test(vc), false, "vercomo.js: sin DOM, red, almacenamiento, dirección ni consola");
igual((vc.match(/^import .* from "(.*)";$/gm) || []).map(l => /from "(.*)"/.exec(l)[1]), ["./acceso.js", "./gerencias.js"], "vercomo.js: sólo depende de acceso.js y gerencias.js");

/* ---- estático: app.js crea el control sólo con la identidad real de Administrador ---- */
const app = leer("../sitio/app.js");
igual(/const admin = idn\.entrada && esAdministrador\(etiquetas\);/.test(app) && /if \(admin\) \{ adminReal = true; miVista = \{/.test(app), true, "app.js: adminReal se enciende sólo detrás de esAdministrador de la identidad real");
igual((app.match(/adminReal = true/g) || []).length, 1, "app.js: adminReal se enciende en un solo lugar");
igual((app.match(/controlVerComo\(\)/g) || []).length === 2 && /adminReal && fuente && fuente\.tipo === "graph" \? h\("div", \{\}, controlVerComo\(\), p\) : p/.test(app), true, "app.js: el control sólo se pinta si adminReal (una definición, un uso)");
const iVer = app.indexOf("async function verComo("), cuerpo = app.slice(iVer, app.indexOf("async function volverAMiVista("));
igual(iVer > 0 && cuerpo.indexOf('lista.value = "";') > 0 && cuerpo.indexOf('lista.value = "";') < cuerpo.indexOf("await "), true, "app.js: la elección de la lista se limpia antes de leer nada");
igual(/aviso\.textContent = texto === null \? AVISO_SIN_CATALOGO : AVISO_SIN_ENTRADA;/.test(cuerpo) && !/correo\s*\+|\+\s*correo/.test(cuerpo), true, "app.js: el aviso es un texto fijo, sin el correo");
igual(/!adminReal \|\| !miVista/.test(cuerpo) && /extras = \{ admin: false, carpetas: idn\.carpetas \}/.test(cuerpo), true, "app.js: la vista simulada no es de Administrador y lee sólo las carpetas de la persona");
const seccion = app.slice(app.indexOf('/* ---------- "Ver como"'),app.indexOf("function olvidarVerComo"));
igual(seccion.length > 500 && !/localStorage|sessionStorage|\bhistory\.|\blocation\.|innerHTML|insertAdjacentHTML|console\./.test(seccion), true, "app.js: Ver como no usa almacenamiento, dirección, historial, consola ni HTML crudo");
igual([(app.match(/localStorage|sessionStorage/g) || []).length, (app.match(/innerHTML|insertAdjacentHTML/g) || []).length, (app.match(/\bhistory\./g) || []).length], [0, 0, 3], "app.js: sin almacenamiento ni HTML crudo; el historial, igual que antes (3 usos)");
igual((app.match(/olvidarVerComo\(\);/g) || []).length, 3, "app.js: se olvida la vista simulada al entrar, al cerrar sesión y al olvidar el equipo");

/* ---- estático: ver.html y ver.js no cambian de identidad; la CSP no cambia ---- */
igual(/vercomo|vistaComo|identidadComo/.test(leer("../sitio/ver.js") + leer("../sitio/ver.html")), false, "ver.html y ver.js no saben de Ver como: los enlaces abren con la identidad real");
const csp = html => { const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html); return m ? m[1] : ""; };
igual(csp(leer("../sitio/index.html")), "default-src 'self'; img-src 'self' data:; connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://*.sharepoint.com; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'", "index.html: la CSP no cambia");

/* ---- estático: estilos con los tokens del sitio ---- */
const css = leer("../sitio/estilo.css");
const reglasVc = css.split("}").filter(r => /vercomo|con-franja/.test(r));
igual(reglasVc.length >= 6 && reglasVc.every(r => !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(r)), true, "estilo.css: el control y la franja usan sólo los tokens del tema (claro y oscuro)");
igual(/\.franja-vercomo \{[^}]*position: fixed/.test(css) && /@media \(max-width: 440px\) \{[^\n]*\.franja-vercomo/.test(css), true, "estilo.css: franja fija, ajustada en pantallas angostas");

/* ---- el catálogo de la carpeta de quien administra no se cuela en la vista de otra persona ---- */
{
  const T = (id, origen) => origen ? { id, archivo: id + ".json", titulo: id, grupo: "Comercial", origen } : { id, archivo: id + ".json", titulo: id, grupo: "Comercial" };
  const todos = [T("fact_empresa"), T("fact_nacional", "facturacion_nacional"), T("ventas_nacional", "ventas_2027_nacional")];
  const ids = l => l.map(t => t.id);
  igual(ids(tablerosDeSuLista(todos, ["facturacion_nacional", "ventas_2027_nacional"], "facturacion")), ["fact_nacional", "ventas_nacional"], "la carpeta de quien administra no está en su lista: salen sólo las hermanas");
  igual(ids(tablerosDeSuLista(todos, ["facturacion", "inventario_pt"], "facturacion")), ["fact_empresa", "fact_nacional", "ventas_nacional"], "si la carpeta del enlace está en su lista, se conserva");
  igual(ids(tablerosDeSuLista(todos, ["Facturacion"], "facturacion")), ["fact_empresa", "fact_nacional", "ventas_nacional"], "la comparación de nombres no distingue mayúsculas");
  igual(ids(tablerosDeSuLista(todos, [], "facturacion")), ["fact_nacional", "ventas_nacional"], "lista vacía: sólo las hermanas");
  igual(ids(tablerosDeSuLista(todos, undefined, undefined)), ["fact_nacional", "ventas_nacional"], "sin lista ni carpeta: sólo las hermanas");
  igual(ids(tablerosDeSuLista(todos, [5, null, "facturacion"], "facturacion")).length, 3, "elementos que no son texto se ignoran");
  igual(tablerosDeSuLista(null, ["facturacion"], "facturacion"), [], "tableros que no es lista: vacío");
  igual(ids(tablerosDeSuLista([null, 5, T("x")], ["facturacion"], "facturacion")), ["x"], "renglones rotos se descartan");
  igual(todos.length, 3, "no modifica la lista de entrada");
  const app = leer("../sitio/app.js");
  igual(/if \(vistaComo && !inicioSim && f\.tipo === "graph"\) return tablerosDeSuLista\(/.test(app) && /ajustar: ajustarVista/.test(app), true, "el menú se filtra con tablerosDeSuLista (ajustarVista) sólo en vista simulada y sin carpeta de inicio");
  igual(/const principal = idn\.inicio \? fuenteHermana\(origen \|\| f, idn\.inicio\) : origen;/.test(app) && /await conectar\(principal \|\| f, CONFIG\.catalogo\)/.test(app), true, "la vista simulada lee la carpeta de inicio de la persona como carpeta principal");
  igual(/const f = fuenteReal \|\| fuente;/.test(app) && /conectar\(f, CONFIG\.catalogo\)/.test(app) && /fuenteReal = null; inicioSim = null/.test(app), true, "volver a mi vista y olvidar restauran la carpeta real");
}

/* ---- carpeta de inicio de la persona (campo opcional `inicio`) ---- */
{
  const k1 = "a".repeat(64), k2 = "b".repeat(64), k3 = "c".repeat(64);
  const texto = inicio => JSON.stringify({ contrato: "acceso/1", personas: { [k1]: ["Comercial"], [k2]: ["Comercial"], [k3]: ["Comercial"] }, carpetas: { Comercial: ["facturacion_nacional"] }, inicio });
  igual(identidadPorLlave(texto({ [k1]: "facturacion_nacional" }), k1).inicio, "facturacion_nacional", "la identidad trae su carpeta de inicio");
  igual(identidadPorLlave(texto({ [k1]: "facturacion_nacional" }), k2).inicio, null, "sin entrada en inicio: null");
  igual(identidadPorLlave(texto({ [k1]: "../x" }), k1).inicio, null, "nombre con .. no vale");
  igual(identidadPorLlave(texto({ [k1]: "a/b" }), k1).inicio, null, "nombre con diagonal no vale");
  igual(identidadPorLlave(texto({ [k1]: "acceso" }), k1).inicio, null, "carpeta reservada acceso no vale");
  igual(identidadPorLlave(texto({ [k1]: "Marca" }), k1).inicio, null, "carpeta reservada marca no vale (sin distinguir mayúsculas)");
  igual(identidadPorLlave(texto({ [k1]: 5 }), k1).inicio, null, "valor que no es texto no vale");
  igual(identidadPorLlave(texto(["x"]), k1).inicio, null, "inicio que es lista se ignora");
  igual(identidadPorLlave(texto("x"), k1).inicio, null, "inicio que es texto se ignora");
  igual(identidadPorLlave(texto({ [k1]: "x".repeat(65) }), k1).inicio, null, "nombre de 65 caracteres no vale");
  igual(identidadPorLlave(texto({ [k1]: "facturacion" }), k1).carpetas, ["facturacion_nacional"], "inicio no cambia las carpetas de su lista");
  igual(identidadPorLlave(JSON.stringify({ contrato: "acceso/1", personas: { [k1]: ["Comercial"] } }), k1).inicio, null, "archivo sin campo inicio: null");
  igual(identidadPorLlave(texto({ ["__proto__"]: "x", constructor: "y" }), k1).inicio, null, "llaves de prototipo no se heredan");
  igual(textoFranja(["Comercial"], "facturacion_nacional").includes("enlace a la carpeta facturacion_nacional"), true, "la franja dice la carpeta del enlace");
  igual(textoFranja(["Comercial"]), textoFranja(["Comercial"], null), "sin inicio la franja es la de siempre");
  igual(textoFranja(["Comercial"], "").includes("enlace"), false, "inicio vacío no aparece");
  // enlaces de la vista simulada: ver.html abre con la carpeta guardada de quien administra
  igual(origenDeEnlace({ origen: "ventas_2027" }, "facturacion_nacional", "facturacion"), "ventas_2027", "un tablero de hermana lleva su origen");
  igual(origenDeEnlace({}, "facturacion_nacional", "facturacion"), "facturacion_nacional", "tablero de la carpeta de inicio distinta de la guardada: pide su carpeta");
  igual(origenDeEnlace({}, "Facturacion", "facturacion"), null, "inicio igual a la guardada (sin distinguir mayúsculas): sin o");
  igual(origenDeEnlace({}, null, "facturacion"), null, "sin vista simulada: sin o");
  igual(origenDeEnlace({}, "facturacion_nacional", null), null, "sin carpeta guardada conocida: sin o");
  igual(origenDeEnlace(null, "x", "y"), "x", "renglón nulo no lanza");
  igual(origenDeEnlace({ origen: 5 }, "x", "y"), "x", "origen que no es texto se ignora");
  const app2 = leer("../sitio/app.js");
  igual(/origenDeEnlace\(t, inicioSim, fuenteReal \? nombreDeCarpeta\(fuenteReal\.carpeta\) : null\)/.test(app2), true, "hrefDe usa origenDeEnlace con la carpeta real guardada");
  // la carpeta principal de la vista simulada se pasa a ver.html como `v` (ruta desde la carpeta padre de la guardada)
  const SIT = { host: "ejemplo.invalid", carpeta: "/personal/x/Documents/SIT/facturacion" };
  const en = carpeta => ({ host: "ejemplo.invalid", carpeta });
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/facturacion_fv/r04")), "facturacion_fv/r04", "persona de otra carpeta: la rama dentro de la carpeta declarada");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/facturacion_fv/inicio")), "facturacion_fv/inicio", "sin inicio propio: la carpeta de inicio de la declarada");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/facturacion_nacional")), "facturacion_nacional", "una hermana de la guardada: un solo tramo");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/facturacion")), null, "la misma carpeta guardada: sin v");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/OTRA/facturacion_fv")), null, "fuera de la carpeta padre de la guardada: sin v");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/acceso")), null, "una reservada: sin v");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/a/b/c/d")), null, "más de tres tramos: sin v");
  igual(rutaSimulada(SIT, en("/personal/x/Documents/SIT/a/../b")), null, "con '..': sin v");
  igual(rutaSimulada(SIT, { host: "otro.invalid", carpeta: "/personal/x/Documents/SIT/facturacion_fv/r04" }), null, "otro dominio: sin v");
  igual([rutaSimulada(null, SIT), rutaSimulada(SIT, null), rutaSimulada({}, {}), rutaSimulada(SIT, { host: SIT.host, carpeta: 5 })], [null, null, null, null], "entradas rotas no lanzan");
  igual(/rutaSimulada\(fuenteReal, principalSim\)/.test(app2) && /principalSim = principal;/.test(app2), true, "hrefDe y verComo usan la carpeta principal simulada");
  igual((app2.match(/principalSim = null/g) || []).length >= 3, true, "volver a mi vista y olvidar la limpian");
  const ver2 = leer("../sitio/ver.js");
  igual(/fuenteRelativa\(fuente, v\)/.test(ver2) && /base, rutaCatalogo/.test(ver2), true, "ver.js pasa la base a cargarTablero");
}

console.log(mal ? "FALLARON " + mal + " de " + (ok + mal) : "vercomo: " + ok + " de " + ok + " pruebas bien");
process.exit(mal ? 1 : 0);
