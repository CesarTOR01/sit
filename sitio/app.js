// SIT: inicia sesión con la cuenta de la organización, lee el catálogo y los tableros con los permisos de esa cuenta,
// verifica el sha256 cuando el catálogo lo trae y los pinta. También abre una carpeta local con el mismo formato.
// Formato visor/1:
//   catálogo      { contrato:"visor/1", titulo, subtitulo?, generado, tableros:[{ id, titulo, grupo?, audiencias?:[etiqueta], descripcion?, tipo?:"datos"|"embebido"|"consulta", archivo, forma?:"completa"|"agregada"|"vendedor" (sólo consulta), sha256?, bytes?, refresco_min? }] }
//                 refresco_min: cada cuántos minutos se revisa este tablero mientras está abierto y visible (1 a 1440; por omisión CONFIG.releerCadaMin)
//                 (en la organización se llama como CONFIG.catalogo; en una carpeta local, portal.json; `archivo` es relativo a su carpeta)
//                 en la portada la tarjeta muestra el nombre, `actualizado` (fecha y hora ISO de la última publicación; sin ella, la fecha del archivo)
//                 y, si trae `kpi`: { etiqueta, valor|null, meta?, formato, sentido?:"mayor"|"menor", estado? } un mini indicador con su porcentaje de cumplimiento (mini.js)
//   tablero datos { contrato:"visor/1", id, titulo, subtitulo?, generado, fuente?, bloques:[ … ] }
//   tablero embebido: un HTML completo sin red, que se muestra en un marco aislado (ver.html); si está en una carpeta hermana, ver.html lo abre con ?o=<carpeta>
//                 puede guardarse comprimido: { archivo:"x.html.gz", compresion:"gzip", sha256, bytes (del .gz), bytes_descomprimidos (1 a 64 MB), sha256_descomprimido? } (compresion.js)
//   tablero consulta: un archivo Parquet que se abre en consulta.html con los mismos parámetros que un embebido (?t=, &o=, &v=); `forma` es obligatoria; no entra a la relectura automática (tipos_tablero.js)
// Bloques:
//   kpis   { tipo, titulo?, texto?, total?:{etiqueta, valor, formato, unidad?, franjas:[{hasta, estado, etiqueta?}]},
//            items:[{ etiqueta, valor|null, formato, unidad?, meta?, aceptable?, sentido?:"mayor"|"menor", estado?,
//                     comparacion?:{etiqueta, valor}, nota?, detalle?:[{etiqueta, valor|null, meta?, formato?, unidad?}] }] }
//   linea | barras  { tipo, titulo, formato, unidad?, x:[…], series:[{ nombre, valores:[número|null] }] }
//   tabla  { tipo, titulo, columnas:[{ id, titulo, formato?, unidad? }], filas:[[…]] }
//   texto  { tipo, titulo?, texto }
// formato: moneda, moneda_abrev, entero, decimal, pct (fracción: 0.91 = 91%), dias, piezas, fecha, texto, estado (sólo en tabla).
// estado: ok | warn | bad | na. null = “NA”: no es 0 y no entra en barras ni en cálculos.
import "./guardia.js";
import { h } from "./comun.js";
import { landing } from "./landing.js";
import { gerenciaDe, visiblesParaGerencia, esAdministrador, idsDeGerencias, GENERAL } from "./gerencias.js";
import { menuLateral, portadaView, tableroView } from "./vistas.js";
import { temaGuardado, aplicarTema, alternarTema } from "./tema.js";
import { nombreDeCarpeta, textoAvisoTope } from "./catalogos.js";
import { paginaDe, abreEnPagina } from "./tipos_tablero.js";
import { cargarMenu, armarMenu, alAbrir } from "./menu_carga.js";
import { FuenteURL, FuenteArchivos, hayCarpeta, elegirCarpeta, carpetaGuardada, olvidarCarpeta, sha256, aTexto } from "./fuente.js";
import { CONFIG } from "./config.js";
import { vigilar, cambio, refrescoMin } from "./relectura.js";
import { procesarRetorno, iniciarSesion, haySesion, cerrarSesion, puedeLeerArchivos, hostDeSesion, sesionBasica } from "./auth.js";
import { debeEntrarSolo, yaIntento, marcarIntento, limpiarIntento, salioAMano, marcarSalida } from "./reentrada.js";
import { carpetasVerComo } from "./acceso.js";
import { abrirCatalogo, fuenteHermana, fuenteInicioDe, listarHermanas, perfil, identidad, leerEmblemas, leerEmblemasDe, textoError, olvidarEquipo, leerUbicacion, tomarEnlaceDelFragmento, dejarPendiente, hayPendiente, tomarPendiente, hostConocido, configurarDesdeEnlace, mismaUbicacion, catalogoNoDisponible, AVISO_CATALOGO, ErrorGraph, leerTextoAcceso, olvidarCopias } from "./graph.js";
import { identidadPorLlave, opcionesVerComo, avisoCarpetaIlegible, textoFranja, observarAlto, tablerosDeSuLista, origenDeEnlace, rutaSimulada, AVISO_SIN_ENTRADA, AVISO_SIN_CATALOGO } from "./vercomo.js";

// Lo primero de todo: si la dirección trae el enlace del catálogo (#c=...), se saca de la barra y se deja en espera
// hasta que haya sesión. No se imprime, no se guarda en variables del sitio y se borra al usarlo.
let enlaceInvalido = false;
{ const id = tomarEnlaceDelFragmento(); if (id) dejarPendiente(id); else if (id === null) enlaceInvalido = true; }

const $ = id => document.getElementById(id);
const TITULO_PORTADA = document.title;
let fuente = null, portal = null, actualId = null, archivoCatalogo = "portal.json", usuario = "", gerencia = GENERAL;
// lo leído de cada carpeta (catálogo y lista de archivos) con el que se arma el menú; ver menu_carga.js
let estadoMenu = null;
// etiquetas: la entrada de la persona en el catálogo de acceso (null = sin entrada: se usa el departamento);
// accesoRoto: el catálogo de acceso existe pero no se pudo usar y se muestra sólo lo general
let etiquetas = null, accesoRoto = false;
// extras: qué carpetas hermanas le tocan a la persona ({ admin, carpetas }, null = sólo la del enlace); hermanas: su fuente por nombre de carpeta
let extras = null;
const hermanas = new Map();
const fuenteDe = t => (t && t.origen && hermanas.get(t.origen)) || fuente;
// emblema oficial de su gerencia, leído de la carpeta `marca` con su cuenta (null = se muestra la ilustración de respaldo)
let emblema = null;
// los emblemas de todas las gerencias (sólo Administrador los lee, para el mapa de gerencias): { id: {claro, oscuro} | null }
let emblemas = {};
// "Ver como": sólo si la identidad REAL de quien entra es Administrador (adminReal, se decide al entrar). miVista guarda la
// identidad real para volver a ella; vistaComo son las etiquetas de la vista simulada (null = la propia). Todo vive sólo en
// memoria de la página: recargar vuelve a la vista propia.
// fuenteReal es la carpeta del enlace de quien administra mientras la vista simulada lee la carpeta de inicio de la otra persona.
let adminReal = false, miVista = null, vistaComo = null, franja = null, observadorFranja = null, fuenteReal = null, inicioSim = null, principalSim = null;

/* ---------- tema ---------- */
aplicarTema(temaGuardado());
$("tema").addEventListener("click", alternarTema);
$("menu-btn").addEventListener("click", () => { const a = $("lateral").classList.toggle("abierto"); $("menu-btn").setAttribute("aria-expanded", a); });

/* ---------- lectura con control ---------- */
async function leerJSON(ruta, esperado, f = fuente) {
  let buf;
  try { buf = await f.leer(ruta); } catch (e) { const err = new Error(textoError(e)); err.origen = e; throw err; }
  let sello = "sin";
  if (esperado) {
    const real = await sha256(buf);
    if (real !== String(esperado).toLowerCase()) throw new Error("El archivo " + ruta + " no cuadra con su sello (sha256). Puede estar a medio sincronizar: espera a que termine la sincronización y vuelve a intentarlo.");
    sello = "ok";
  }
  let datos;
  try { datos = JSON.parse(aTexto(buf)); } catch (e) { throw new Error(ruta + " no es un JSON válido: " + e.message); }
  if (datos.contrato !== "visor/1") throw new Error(ruta + ": contrato " + JSON.stringify(datos.contrato) + " no soportado (el visor lee visor/1).");
  return { datos, sello };
}

const errorConReintento = (mensaje, id) => h("div", {},
  h("div", { class: "aviso bad", role: "alert" }, mensaje),
  h("p", {}, h("button", { class: "boton sec", onclick: () => mostrarTablero(id) }, "Reintentar")));

// un embebido de una carpeta hermana se abre con `o` (el nombre de esa carpeta); el de la carpeta del enlace, sin él
// (en "Ver como" los de la carpeta de inicio de la otra persona también lo llevan: ver.html abre con la carpeta guardada de quien administra)
// (si la carpeta principal de la vista simulada no es la guardada, `v` la dice como ruta desde la carpeta padre de la guardada y `o` sólo
// hace falta para los de una hermana suya: ver.html abre desde `v`)
const hrefDe = t => {
  const pagina = paginaDe(t.tipo);
  if (pagina === null) return "#/" + encodeURIComponent(t.id);
  const v = fuenteReal && principalSim ? rutaSimulada(fuenteReal, principalSim) : null;
  const o = v ? (typeof t.origen === "string" ? t.origen : null) : origenDeEnlace(t, inicioSim, fuenteReal ? nombreDeCarpeta(fuenteReal.carpeta) : null);
  return pagina + "?t=" + encodeURIComponent(t.id) + (o ? "&o=" + encodeURIComponent(o) : "") + (v ? "&v=" + v.split("/").map(encodeURIComponent).join("/") : "");
};

/* ---------- pantallas ---------- */
const actualizarOlvidar = () => { $("olvidar").hidden = !(leerUbicacion() || haySesion() || hayPendiente()); };
function mostrarConexion({ aviso = null, pendiente = null, ofrecerBasico = false, info = null } = {}) {
  $("marco").hidden = true; $("conectar").hidden = false;
  $("refrescar").hidden = $("cambiar").hidden = true;
  actualizarOlvidar();
  $("marca").textContent = "SIT"; $("marca-sub").textContent = "Sistema de Información Tornel";
  const url = h("input", { type: "url", id: "url", placeholder: "http://localhost:8000/carpeta/", "aria-label": "Dirección base" });
  const porURL = () => { try { conectar(new FuenteURL(url.value.trim()), "portal.json"); } catch (e) { mostrarConexion({ aviso: e.message }); } };
  const locales = [];
  if (pendiente) locales.push(h("div", { class: "opcion" }, h("h4", {}, "Reconectar “" + pendiente.nombre + "”"), h("p", {}, "Es la carpeta que usaste la última vez. El navegador pide tu permiso otra vez para leerla."),
    h("button", { class: "boton", onclick: async () => { const f = await pendiente.pendiente(); if (f) conectar(f, "portal.json"); } }, "Dar permiso y abrir")));
  if (hayCarpeta()) locales.push(h("div", { class: "opcion" }, h("h4", {}, "Carpeta local"), h("p", {}, "Elige una carpeta con ", h("code", {}, "portal.json"), " y los archivos de sus tableros. El navegador sólo la lee y la recuerda."),
    h("button", { class: "boton sec", onclick: async () => { try { conectar(await elegirCarpeta(), "portal.json"); } catch (e) { if (e.name !== "AbortError") mostrarConexion({ aviso: e.message }); } } }, "Elegir carpeta")));
  locales.push(h("div", { class: "opcion" }, h("h4", {}, "Archivos sueltos"), h("p", {}, "Selecciona ", h("code", {}, "portal.json"), " y los archivos de los tableros (o la carpeta completa)."),
    h("label", { class: "boton sec bloque" }, "Elegir archivos", h("input", { type: "file", multiple: true, accept: ".json,application/json", hidden: true, onchange: e => e.target.files.length && conectar(new FuenteArchivos(e.target.files), "portal.json") })), " ",
    h("label", { class: "boton sec bloque" }, "Elegir carpeta", h("input", { type: "file", webkitdirectory: true, hidden: true, onchange: e => e.target.files.length && conectar(new FuenteArchivos(e.target.files), "portal.json") }))));
  if (["localhost", "127.0.0.1"].includes(location.hostname)) locales.push(h("div", { class: "opcion" }, h("h4", {}, "Dirección local"), h("p", {}, "Una dirección en este equipo que sirva ", h("code", {}, "portal.json"), "."), url, h("button", { class: "boton sec", onclick: porURL }, "Conectar")));
  document.body.removeAttribute("data-gerencia");
  $("conectar").replaceChildren(landing({ aviso, info, ofrecerBasico, entrar: () => iniciarSesion({ host: hostConocido() }), entrarBasico: () => iniciarSesion({ basico: true }), extras: ["localhost", "127.0.0.1"].includes(location.hostname) ? locales : [] }));
}

// El frente de la persona toma el acento y la imagen de su gerencia (la del departamento de su perfil).
function aplicarGerencia() {
  if (fuente && fuente.tipo === "graph") document.body.setAttribute("data-gerencia", gerencia.id); else document.body.removeAttribute("data-gerencia");
}
// Los tableros del grupo de su gerencia van primero.
const visibles = ts => fuente && fuente.tipo === "graph" ? visiblesParaGerencia(ts, gerencia, etiquetas) : ts;

// Inicio lleva a la portada (#/); va siempre primero, no lo filtra la búsqueda y se marca activo en la portada
function pintarMenu() {
  const tableros = visibles(portal.tableros), texto = textoAvisoTope(tableros.length, portal.descartados);
  // si el catálogo pasó del tope, el menú lo dice al final (texto plano); sin recorte no se agrega nada
  $("lateral").replaceChildren(...menuLateral({ tableros, actualId, hrefDe, hrefInicio: "#/" }), ...(texto ? [h("p", { class: "aviso warn aviso-tope", role: "status" }, texto)] : []));
}

// silencioso: relectura automática del tablero ya abierto; no muestra "Cargando…", no toca el menú, conserva la posición de
// la página y, si algo falla, deja lo que ya se veía (sólo avisa si el catálogo dejó de estar disponible).
async function mostrarTablero(id, { releer = true, silencioso = false } = {}) {
  const c = $("contenido");
  const y = window.scrollY;
  // cada apertura vuelve a leer el catálogo de la carpeta del tablero: mover el catálogo o cambiar permisos surte efecto en la siguiente apertura
  if (releer && fuente && fuente.tipo === "graph") {
    if (!silencioso) c.replaceChildren(h("p", { class: "sub-tab" }, "Cargando…"));
    try { portal = await releerMenu(id); }
    catch (e) {
      if (catalogoNoDisponible(e.origen)) { mostrarCatalogoVacio(); return false; }
      if (silencioso) return false;
      c.replaceChildren(errorConReintento(e.message, id)); return false;
    }
  }
  const t = visibles(portal.tableros).find(x => x.id === id);
  actualId = t ? t.id : null;
  if (!silencioso || !t) { pintarMenu(); $("lateral").classList.remove("abierto"); $("menu-btn").setAttribute("aria-expanded", "false"); }
  if (!t) { document.title = TITULO_PORTADA; c.replaceChildren(portadaPortal()); return; }
  if (abreEnPagina(t.tipo)) { location.replace(hrefDe(t)); return; }
  if (!silencioso) c.replaceChildren(h("p", { class: "sub-tab" }, "Cargando…"));
  try {
    const { datos, sello } = await leerJSON(t.archivo, t.sha256, fuenteDe(t));
    if (actualId !== t.id) return;
    c.replaceChildren(...tableroView({ titulo: datos.titulo || t.titulo, subtitulo: datos.subtitulo, generado: datos.generado, fuente: datos.fuente, bloques: datos.bloques, sello }));
    document.title = (datos.titulo || t.titulo) + " · SIT";
    if (silencioso) window.scrollTo(0, y);
    ultimaOk = Date.now();
    if (vigilancia) vigilancia.marcar(); // recién leído: la siguiente revisión cuenta desde ahora
  } catch (e) {
    if (silencioso) return false;
    c.replaceChildren(errorConReintento(e.message, id));
    return false;
  }
  if (!silencioso) c.focus({ preventScroll: true });
  return true;
}

// Relectura automática: del tablero de datos abierto, sólo si su archivo cambió (fecha o tamaño), sin bajarlo si no.
// La frescura la fija la última publicación del exportador; esto sólo evita que la pestaña se quede con una copia vieja.
// Cada tablero puede traer su `refresco_min` en el catálogo; si no, vale CONFIG.releerCadaMin. Si la revisión falla se
// avisa (sin tocar lo que se ve) y se reintenta con espera creciente.
let vigilancia = null, ultimaOk = Date.now();
const tableroAbierto = () => portal && actualId ? portal.tableros.find(x => x.id === actualId) : null;
function avisoRelectura(mostrar) {
  let a = document.getElementById("aviso-relectura");
  if (!mostrar) { if (a) a.remove(); return; }
  if (!a) { a = h("div", { class: "aviso warn", id: "aviso-relectura", role: "status" }); $("contenido").prepend(a); }
  const d = new Date(ultimaOk), p = n => String(n).padStart(2, "0");
  a.textContent = "No se pudo actualizar este tablero; se vuelve a intentar solo. Lo que ves se revisó por última vez a las " + p(d.getHours()) + ":" + p(d.getMinutes()) + ".";
}
async function revisarTablero() {
  const t = tableroAbierto();
  if (document.hidden || !t || !fuente || fuente.tipo !== "graph" || abreEnPagina(t.tipo)) return true;
  try {
    const ahora = await fuenteDe(t).metadatos(t.archivo);
    if (cambio(t.meta, ahora) && actualId === t.id && !(await mostrarTablero(t.id, { silencioso: true }))) throw new Error("no se pudo leer");
    ultimaOk = Date.now(); avisoRelectura(false);
    return true;
  } catch (_) { avisoRelectura(true); return false; }
}
vigilancia = vigilar(revisarTablero, () => refrescoMin(tableroAbierto(), CONFIG.releerCadaMin));

const portadaPortal = () => {
  const p = portadaView({ portal, tableros: visibles(portal.tableros), hrefDe, graph: !!(fuente && fuente.tipo === "graph"), gerencia, usuario, emblema, emblemas, accesoRoto });
  return adminReal && fuente && fuente.tipo === "graph" ? h("div", {}, controlVerComo(), p) : p;
};

/* ---------- "Ver como" (sólo Administrador) ---------- */
// Presenta el menú y la portada como los vería otra persona del catálogo de acceso. Los archivos se siguen leyendo con la cuenta
// de quien administra; los enlaces a ver.html abren con su identidad real. Ya no se escribe ningún correo: se elige de una lista.
// La lista de personas se arma con el catálogo de acceso (sólo hashes, etiquetas y el puesto si lo trae); se lee una vez por carpeta
// mientras dura la página y no se guarda. Al elegir, el catálogo se vuelve a leer en línea para decidir la vista.
let listaVC = null, listaVCDe = null, avisosVC = [];
function controlVerComo() {
  const lista = h("select", { id: "vercomo-persona", "aria-label": "Persona a la que ver" }, h("option", { value: "" }, "Cargando…"));
  const aviso = h("p", { class: "aviso warn", role: "status", hidden: true });
  const boton = h("button", { class: "boton sec chico", type: "button", disabled: true }, "Ver");
  lista.disabled = true;
  const llenar = (ops, hayCatalogo, avisos = []) => {
    lista.replaceChildren(h("option", { value: "" }, ops.length ? "Elige una persona…" : "Sin personas en el catálogo"), ...ops.map((o, i) => h("option", { value: String(i) }, o.texto)));
    lista.disabled = boton.disabled = !ops.length;
    if (!hayCatalogo) { aviso.textContent = AVISO_SIN_CATALOGO; aviso.hidden = false; }
    else if (avisos.length) { aviso.textContent = avisos.join(" "); aviso.hidden = false; }
  };
  const f = fuenteReal || fuente;
  if (listaVC && listaVCDe === f) llenar(listaVC, true, avisosVC);
  else (async () => {
    const texto = await leerTextoAcceso(f);
    // carpetas hermanas declaradas en `vercomo_en`: se lee el acceso de cada una (en línea, con la cuenta de quien administra)
    const adicionales = [], fallidas = [];
    for (const c of texto === null ? [] : carpetasVerComo(texto)) {
      const fi = fuenteInicioDe(f, c), t = fi ? await leerTextoAcceso(fi) : null;
      if (t === null) fallidas.push(c); else adicionales.push({ carpeta: c, texto: t, fuente: fi });
    }
    if ((fuenteReal || fuente) !== f) return;
    listaVC = texto === null ? [] : opcionesVerComo(texto, adicionales).map(o => o.origen ? { ...o, fuente: adicionales.find(a => a.carpeta === o.origen).fuente } : o);
    avisosVC = fallidas.map(avisoCarpetaIlegible); listaVCDe = f;
    llenar(listaVC, texto !== null, avisosVC);
  })();
  boton.addEventListener("click", () => verComo(lista, aviso));
  return h("div", { class: "vercomo", role: "group", "aria-label": "Ver como otra persona" },
    h("label", { for: "vercomo-persona" }, "Ver como…"), lista, boton, aviso);
}

async function verComo(lista, aviso) {
  const elegida = listaVC && lista.value !== "" ? listaVC[Number(lista.value)] : null;
  lista.value = "";
  aviso.hidden = true;
  const f = fuenteReal || fuente;
  if (!elegida || !adminReal || !miVista || !f || f.tipo !== "graph") return;
  // una persona de otra carpeta declarada se resuelve con el catálogo de esa carpeta y su carpeta de inicio como punto de partida
  const origen = elegida.origen && elegida.fuente ? elegida.fuente : null;
  const texto = await leerTextoAcceso(origen || f);
  const idn = texto === null ? null : identidadPorLlave(texto, elegida.llave);
  if ((fuenteReal || fuente) !== f || !adminReal) return;
  if (!idn) { aviso.textContent = texto === null ? AVISO_SIN_CATALOGO : AVISO_SIN_ENTRADA; aviso.hidden = false; return; }
  // la carpeta principal es la del enlace de esa persona (su `inicio`); sin ella se queda la de quien administra, filtrada por su lista
  const principal = idn.inicio ? fuenteHermana(origen || f, idn.inicio) : origen;
  fuenteReal = f; inicioSim = principal ? idn.inicio : null; principalSim = principal;
  vistaComo = idn.etiquetas;
  gerencia = idn.gerencia; etiquetas = idn.etiquetas; accesoRoto = false;
  extras = { admin: false, carpetas: idn.carpetas };
  emblema = emblemas[gerencia.id] || null;
  ponerFranja();
  await conectar(principal || f, CONFIG.catalogo);
}

async function volverAMiVista() {
  if (!miVista) return;
  ({ gerencia, etiquetas, accesoRoto, extras, emblema } = miVista);
  const f = fuenteReal || fuente;
  vistaComo = null; fuenteReal = null; inicioSim = null; principalSim = null;
  ponerFranja();
  if (f) await conectar(f, CONFIG.catalogo);
}

// La franja fija se ve en el menú, la portada y los tableros mientras haya una vista simulada. Mientras exista, un solo observador
// mide su alto y lo deja en --alto-franja, que es el relleno inferior del cuerpo (estilo.css); al quitarla se suelta y se borra.
function ponerFranja() {
  document.body.classList.toggle("con-franja", !!vistaComo);
  if (!vistaComo) {
    if (observadorFranja) { observadorFranja.desconectar(); observadorFranja = null; }
    if (franja) { franja.remove(); franja = null; }
    document.body.style.removeProperty("--alto-franja");
    return;
  }
  if (!franja) { franja = h("div", { class: "franja-vercomo", role: "status" }); document.body.append(franja); }
  franja.replaceChildren(h("span", {}, textoFranja(vistaComo, inicioSim)), h("button", { class: "boton sec chico", type: "button", onclick: volverAMiVista }, "Volver a mi vista"));
  if (!observadorFranja) observadorFranja = observarAlto(franja, relleno => document.body.style.setProperty("--alto-franja", relleno + "px"));
}

function olvidarVerComo() { adminReal = false; miVista = null; vistaComo = null; fuenteReal = null; inicioSim = null; principalSim = null; listaVC = null; listaVCDe = null; avisosVC = []; ponerFranja(); }

function ruta() { const m = location.hash.match(/^#\/(.+)$/); return m ? decodeURIComponent(m[1]) : null; }

// El catálogo ya no está donde se guardó: menú vacío y un aviso neutro, nada más (ni dónde estaba ni por qué).
function mostrarCatalogoVacio() {
  portal = null; actualId = null; estadoMenu = null;
  $("conectar").hidden = true; $("marco").hidden = false;
  $("refrescar").hidden = true; $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión"; actualizarOlvidar();
  $("marca").textContent = "SIT"; $("marca-sub").textContent = usuario ? "Sesión de " + usuario : "Sesión iniciada";
  $("lateral").replaceChildren(); aplicarGerencia();
  $("contenido").replaceChildren(h("div", { class: "aviso warn", role: "alert" }, AVISO_CATALOGO));
}

// "Ver como": sólo lo que traería la lista de carpetas de la otra persona (no el catálogo de la carpeta de quien administra)
function ajustarVista(tableros, f) {
  if (vistaComo && !inicioSim && f.tipo === "graph") return tablerosDeSuLista(tableros, extras && extras.carpetas, nombreDeCarpeta(f.carpeta));
  return tableros;
}
// Lo que necesita menu_carga.js: cómo leer un catálogo, la lista de archivos de una carpeta, las hermanas y el ajuste de "Ver como".
const paramsMenu = () => ({ leerCatalogo: leerJSON, listaDe: fx => fx.archivosDeCarpeta(), textoError, ajustar: ajustarVista, extras, hermanas, catalogo: CONFIG.catalogo, fuenteHermana, listarHermanas });

// Lee el catálogo EN LÍNEA (nunca de una copia) de la carpeta del enlace y de las hermanas que le tocan y, en la organización, deja sólo
// los tableros cuyo archivo esta persona puede leer en este momento (una lista de archivos por carpeta). Se llama al conectar.
async function cargarCatalogo(f, archivo) {
  estadoMenu = await cargarMenu({ f, archivo, ...paramsMenu() });
  return armarMenu(estadoMenu, f, ajustarVista);
}

// Al abrir un tablero sólo se relee el catálogo de su carpeta (la propia o la hermana a la que pertenece); las demás carpetas conservan
// lo leído al armar el menú. Si el tablero ya no está en el menú, se lee el menú completo.
async function releerMenu(id) {
  estadoMenu = await alAbrir({ estado: estadoMenu, id, f: fuente, archivo: archivoCatalogo, ...paramsMenu() });
  return armarMenu(estadoMenu, fuente, ajustarVista);
}

async function conectar(f, archivo) {
  fuente = f; archivoCatalogo = archivo;
  try { portal = await cargarCatalogo(f, archivo); }
  catch (e) {
    if (f.tipo === "graph" && catalogoNoDisponible(e.origen)) { mostrarCatalogoVacio(); return; }
    fuente = null; mostrarConexion({ aviso: e.message }); return;
  }
  $("conectar").hidden = true; $("marco").hidden = false;
  // en la organización el tablero se relee solo: el botón Actualizar sólo queda para las fuentes locales de prueba
  $("cambiar").hidden = false; $("refrescar").hidden = f.tipo === "graph"; actualizarOlvidar();
  $("cambiar").textContent = f.tipo === "graph" ? "Cerrar sesión" : "Cambiar fuente";
  $("marca").textContent = "SIT";
  $("marca-sub").textContent = f.tipo === "graph" ? (usuario ? "Sesión de " + usuario : "Sesión iniciada") : "Fuente: " + f.nombre;
  $("marca-sub").title = f.tipo === "graph" ? "Carpeta de origen: " + f.host + f.carpeta : "";
  aplicarGerencia();
  await mostrarTablero(ruta(), { releer: false });
}

// Pantalla de confirmación: muestra de dónde vendrán los tableros antes de guardar la carpeta del enlace.
function confirmarUbicacion(nueva, previa) {
  return new Promise(ok => {
    $("marco").hidden = true; $("conectar").hidden = false; $("refrescar").hidden = true;
    document.body.removeAttribute("data-gerencia");
    const fila = (titulo, u) => h("p", {}, h("strong", {}, titulo), h("br"), h("code", { class: "ubicacion" }, u.host + u.carpeta));
    $("conectar").replaceChildren(h("div", { class: "landing" }, h("section", { class: "landing-hero" }, h("div", { class: "landing-texto" },
      h("h1", { class: "landing-titulo" }, previa ? "Este enlace abre otra carpeta" : "Confirma la carpeta de este enlace"),
      h("p", { class: "aviso warn" }, "SIT mostrará los tableros que haya en esa carpeta. Continúa sólo si conoces a quien te mandó el enlace."),
      fila("Carpeta del enlace", nueva),
      previa ? fila("Carpeta que SIT tenía guardada", previa) : null,
      h("div", { class: "acciones" },
        h("button", { class: "boton grande", onclick: () => ok(true) }, "Abrir esta carpeta"),
        h("button", { class: "boton sec grande", onclick: () => ok(false) }, previa ? "Mantener la anterior" : "Cancelar"))))));
  });
}

async function conectarSesion() {
  const dominio = hostConocido();
  // la sesión se abrió para otro dominio de SharePoint (o sin lectura de archivos): se pide entrar de nuevo con el del catálogo
  if (dominio && !sesionBasica() && hostDeSesion() !== dominio) {
    mostrarConexion({ info: "Para abrir SIT con este enlace, inicia sesión con tu cuenta de la organización." });
    $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión";
    return;
  }
  if (!dominio && !puedeLeerArchivos() && !sesionBasica()) {
    mostrarConexion({ aviso: textoError(new ErrorGraph("sin-ubicacion", "")) });
    $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión";
    return;
  }
  if (!puedeLeerArchivos()) {
    mostrarConexion({ aviso: "Entraste con tu perfil, pero SIT todavía no tiene autorizada la lectura de archivos para tu cuenta. No hay tableros que mostrar hasta que esté autorizada.", ofrecerBasico: false });
    $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión";
    return;
  }
  olvidarVerComo();
  const p = await perfil().catch(() => ({}));
  usuario = p.nombre || ""; gerencia = gerenciaDe(p.departamento); etiquetas = null; accesoRoto = false; extras = null;
  // primera visita con enlace: se resuelve una vez, se guardan sólo drive y carpeta y el enlace se descarta
  const id = tomarPendiente();
  // un enlace que no abre la carpeta ya guardada se confirma a la vista de la persona, con el dominio y la carpeta de origen
  let aplicar = id;
  if (id && !mismaUbicacion(id, leerUbicacion()) && !(await confirmarUbicacion(id, leerUbicacion()))) {
    aplicar = null;
    if (!leerUbicacion()) {
      mostrarConexion({ aviso: "No se abrió ninguna carpeta. Pide un enlace nuevo si lo necesitas." });
      $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión";
      return;
    }
  }
  if (aplicar) {
    try { await configurarDesdeEnlace(aplicar); }
    catch (e) { mostrarConexion({ aviso: textoError(e) }); $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión"; return; }
  }
  try { fuente = await abrirCatalogo(); }
  catch (e) { mostrarConexion({ aviso: textoError(e) }); $("cambiar").hidden = false; $("cambiar").textContent = "Cerrar sesión"; return; }
  // el catálogo de acceso reemplaza al departamento; si existe y no se puede usar, sólo se muestra lo general
  const idn = await identidad(fuente, p);
  gerencia = idn.gerencia; etiquetas = idn.etiquetas; accesoRoto = idn.accesoRoto;
  if (idn.entrada) extras = { admin: esAdministrador(etiquetas), carpetas: idn.carpetas };
  const admin = idn.entrada && esAdministrador(etiquetas);
  emblema = gerencia === GENERAL || admin ? null : await leerEmblemas(fuente, gerencia.id);
  // "Ver como" sólo con la identidad real de Administrador (esAdministrador)
  if (admin) { adminReal = true; miVista = { gerencia, etiquetas, accesoRoto, extras, emblema }; }
  await conectar(fuente, CONFIG.catalogo);
  // Administrador: los emblemas de todas las gerencias se leen aparte, sin retrasar la portada, y si sigue en ella se vuelve a pintar con los logos
  if (admin) {
    const f = fuente;
    leerEmblemasDe(f, idsDeGerencias()).then(m => {
      if (fuente !== f) return;
      emblemas = m;
      if (portal && !actualId && !$("marco").hidden) $("contenido").replaceChildren(portadaPortal());
    }).catch(() => { /* sin emblemas el mapa queda sin logos */ });
  }
}

$("refrescar").addEventListener("click", () => { if (fuente) conectar(fuente, archivoCatalogo); });
$("cambiar").addEventListener("click", async () => {
  marcarSalida(); // cerrar a mano: en esta pestaña no se vuelve a entrar sola
  olvidarCopias();
  if (fuente && fuente.tipo === "graph" || haySesion()) cerrarSesion(); else await olvidarCarpeta();
  olvidarVerComo();
  fuente = portal = null; actualId = null; usuario = ""; gerencia = GENERAL; etiquetas = null; accesoRoto = false; emblema = null; emblemas = {}; extras = null; hermanas.clear(); estadoMenu = null;
  history.replaceState(null, "", location.pathname); mostrarConexion();
});
// Borra todo lo que SIT guardó en este navegador: la ubicación del catálogo, la sesión y la carpeta local recordada.
$("olvidar").addEventListener("click", async () => {
  olvidarCopias(); olvidarEquipo(); try { await olvidarCarpeta(); } catch (_) { /* sin carpeta guardada */ }
  olvidarVerComo();
  fuente = portal = null; actualId = null; usuario = ""; gerencia = GENERAL; etiquetas = null; accesoRoto = false; emblema = null; emblemas = {}; extras = null; hermanas.clear(); estadoMenu = null;
  history.replaceState(null, "", location.pathname); mostrarConexion({ info: "Este equipo quedó olvidado. Para volver a abrir SIT necesitas el enlace del catálogo." });
});
addEventListener("hashchange", () => { if (portal) mostrarTablero(ruta()); });
// Si el navegador restaura la página desde su memoria de navegación (atrás/adelante), se vuelve a cargar: no se muestran copias.
addEventListener("pageshow", e => { if (e.persisted) location.reload(); });

/* ---------- arranque ---------- */
(async () => {
  if (enlaceInvalido && !haySesion()) { mostrarConexion({ aviso: "El enlace no es válido; pide uno nuevo." }); return; }
  const ret = await procesarRetorno();
  if (ret && ret.error) { mostrarConexion({ aviso: textoError(ret.error), ofrecerBasico: ret.error.codigo === "consentimiento" && !ret.basicoIntentado }); return; }
  if (ret && ret.volver && haySesion()) limpiarIntento(); // la sesión quedó guardada: si vence en esta pestaña, se vuelve a entrar sola
  if (ret && ret.volver) {
    const u = new URL(ret.volver, location.href);
    if (u.origin === location.origin && u.pathname !== location.pathname) { location.replace(u.href); return; }
    if (u.hash) history.replaceState(null, "", location.pathname + u.hash);
  }
  const base = new URLSearchParams(location.search).get("fuente");
  if (base && ["localhost", "127.0.0.1"].includes(location.hostname)) { try { await conectar(new FuenteURL(base), "portal.json"); } catch (e) { mostrarConexion({ aviso: e.message }); } return; }
  if (haySesion()) { await conectarSesion(); return; }
  if (hayPendiente()) { mostrarConexion({ info: "Para abrir SIT con este enlace, inicia sesión con tu cuenta de la organización." }); return; }
  // la carpeta del catálogo ya se conoce y no hay sesión (pestaña nueva o sesión vencida): se abre el inicio de sesión sin pedir un clic
  if (debeEntrarSolo({ ubicacion: leerUbicacion(), sesion: false, pendiente: false, local: ["localhost", "127.0.0.1"].includes(location.hostname), intentado: yaIntento(), salio: salioAMano() }) && marcarIntento()) {
    mostrarConexion({ info: "Entrando con tu cuenta de la organización…" });
    await iniciarSesion({ host: hostConocido() });
    return;
  }
  let guardada = null;
  try { guardada = await carpetaGuardada(); } catch (_) { /* sin carpeta guardada */ }
  if (guardada && guardada.fuente) await conectar(guardada.fuente, "portal.json");
  else mostrarConexion({ pendiente: guardada });
})();
