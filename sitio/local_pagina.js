// Página del modo local: el mismo menú, la misma portada y el mismo visor de bloques que el sitio, leyendo el catálogo y los tableros de
// la carpeta `datos/` del servidor local. Sin inicio de sesión, sin red de terceros y sin nada guardado en el navegador:
// el tema vuelve al del sistema al recargar. Sólo arranca en localhost, 127.0.0.1 o [::1].
import "./guardia.js";
import { h } from "./comun.js";
import { menuLateral, portadaView, tableroView } from "./vistas.js";
import { aplicarTema, temaActual, conTema, mensajeTema } from "./tema.js";
import { sha256 } from "./fuente.js";
import { CARPETA, esHostLocal, FuenteLocal, leerCatalogoLocal, leerTableroLocal, cargarEmbebidoLocal, fechaDelCatalogo, textoErrorLocal } from "./fuente_local.js";

const $ = id => document.getElementById(id);
const TITULO_PORTADA = document.title;
let fuente = null, portal = null, actualId = null, pedido = 0;

/* ---------- tema (sin guardarlo) ---------- */
const alternarTema = () => {
  const a = temaActual();
  const oscuro = a === "dark" || (!a && matchMedia("(prefers-color-scheme: dark)").matches);
  aplicarTema(oscuro ? "light" : "dark");
  avisarTema();
};
aplicarTema(null);
$("tema").addEventListener("click", alternarTema);
$("menu-btn").addEventListener("click", () => { const a = $("lateral").classList.toggle("abierto"); $("menu-btn").setAttribute("aria-expanded", a); });

/* ---------- marco aislado de los tableros embebidos (marco.html) ---------- */
const marco = $("tablero-marco");
let marcoListo = false, htmlPendiente = null;
const aMarco = msg => { try { marco.contentWindow.postMessage(msg, "*"); } catch (_) { /* el marco aún no está listo */ } };
function avisarTema() { if (marcoListo) aMarco(mensajeTema(temaActual())); }
function enviarAlMarco() { if (htmlPendiente !== null) { aMarco({ sit: "tablero", html: htmlPendiente }); htmlPendiente = null; } avisarTema(); }
marco.addEventListener("load", () => { marcoListo = true; enviarAlMarco(); });

/* ---------- pantallas ---------- */
const estado = (...hijos) => { $("marco").hidden = true; $("estado").hidden = false; $("estado").replaceChildren(...hijos); };
const aviso = (txt, clase = "bad") => h("div", { class: "aviso " + clase, role: "alert" }, txt);
const hrefDe = t => "#/" + encodeURIComponent(t.id);
const ruta = () => { const m = /^#\/(.+)$/.exec(location.hash); try { return m ? decodeURIComponent(m[1]) : null; } catch (_) { return null; } };
const fechaCorta = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);

function ocultarEmbebido() { marco.hidden = true; htmlPendiente = null; }

function pintarMenu() {
  $("lateral").replaceChildren(...menuLateral({ tableros: portal.tableros, actualId, hrefDe, hrefInicio: "#/" }));
  $("lateral").classList.remove("abierto"); $("menu-btn").setAttribute("aria-expanded", "false");
}

function portada() {
  return portadaView({ portal, tableros: portal.tableros, hrefDe, graph: false, gerencia: null, usuario: "", emblema: null, emblemas: {}, accesoRoto: false });
}

async function mostrarTablero(id) {
  const mio = ++pedido, c = $("contenido");
  ocultarEmbebido();
  const t = id === null ? null : portal.tableros.find(x => x.id === id);
  actualId = t ? t.id : null;
  pintarMenu();
  if (!t) { document.title = TITULO_PORTADA; c.replaceChildren(portada()); return; }
  c.replaceChildren(h("p", { class: "sub-tab" }, "Cargando…"));
  try {
    if (t.tipo === "embebido") {
      const r = await cargarEmbebidoLocal(fuente, t.id, { sha256 });
      if (mio !== pedido) return;
      if (r.estado === "no_existe" || r.estado === "catalogo") { c.replaceChildren(aviso("Ese tablero no existe o no se muestra en esta página.")); return; }
      if (r.estado === "sello") { c.replaceChildren(aviso("El archivo no cuadra con su sello (sha256).")); return; }
      if (r.estado !== "ok") { c.replaceChildren(aviso(r.mensaje)); return; }
      document.title = (t.titulo || "Tablero") + " · SIT";
      c.replaceChildren(h("h2", { class: "titulo-tab" }, t.titulo));
      htmlPendiente = conTema(r.html, temaActual());
      marco.hidden = false;
      if (!marco.getAttribute("src")) marco.src = "marco.html"; // después de escuchar su carga, para no perderla
      else if (marcoListo) enviarAlMarco();
      return;
    }
    const { datos, sello } = await leerTableroLocal(fuente, t, { sha256 });
    if (mio !== pedido) return;
    c.replaceChildren(...tableroView({ titulo: datos.titulo || t.titulo, subtitulo: datos.subtitulo, generado: datos.generado, fuente: datos.fuente, bloques: datos.bloques, sello }));
    document.title = (datos.titulo || t.titulo) + " · SIT";
  } catch (e) {
    if (mio !== pedido) return;
    c.replaceChildren(aviso(textoErrorLocal(e)), h("p", {}, h("button", { class: "boton sec", type: "button", onclick: () => mostrarTablero(id) }, "Reintentar")));
  }
}

async function cargarCatalogo() {
  portal = await leerCatalogoLocal(fuente, { sha256 });
  const f = fechaDelCatalogo(portal);
  $("fecha-catalogo").textContent = f ? "Catálogo del " + fechaCorta(f) : "Catálogo sin fecha";
  $("fecha-catalogo").hidden = false; $("franja-local").hidden = false;
  $("estado").hidden = true; $("marco").hidden = false; $("refrescar").hidden = false;
  $("marca-sub").textContent = "Modo local";
}

$("refrescar").addEventListener("click", async () => {
  try { await cargarCatalogo(); await mostrarTablero(ruta()); } catch (e) { estado(aviso(textoErrorLocal(e))); }
});
addEventListener("hashchange", () => { if (portal) mostrarTablero(ruta()); });
// Si el navegador restaura la página desde su memoria de navegación (atrás/adelante), se vuelve a cargar: no se muestran copias.
addEventListener("pageshow", e => { if (e.persisted) location.reload(); });

/* ---------- arranque ---------- */
(async () => {
  // sin esta comprobación el modo no arranca: en cualquier otro dominio no se lee nada
  if (!esHostLocal(location.hostname)) { estado(aviso("Este modo sólo funciona en la laptop.", "warn")); return; }
  try {
    fuente = new FuenteLocal({ base: new URL(CARPETA, location.href).href, host: location.hostname });
    await cargarCatalogo();
  } catch (e) { estado(aviso(textoErrorLocal(e))); return; }
  await mostrarTablero(ruta());
})();
