// Pinta la vista del mapa (mapa.js) en mapa.html con datos de ejemplo inventados (ejemplo_geo1.js).
// No guarda nada, no manda nada y no pide inicio de sesión: la única lectura de red son dos archivos de contornos del propio sitio.
import { ANIO, validarGeo, validarContornos, agregar, filasLista, textoAlternativo, fmtPesos, fmtPiezas, fmtPct, nombreMes } from "./mapa.js";
import { crearEjemplo } from "./ejemplo_geo1.js";
import { temaGuardado, aplicarTema } from "./tema.js";

const NS = "http://www.w3.org/2000/svg";
const AUDIENCIAS = [["completa", "Dirección comercial"], ["agregada", "Vista agregada (sin piezas)"]];
const AMBITOS = [
  { id: "mexico", titulo: "México, por estado", unidad: "estados", archivo: "mapas/mapa_mexico.json", sin: "Facturas cuya dirección no permite ubicar el estado. Cuentan en el total." },
  { id: "mundo", titulo: "Exportación, por país", unidad: "países", archivo: "mapas/mapa_mundo.json", sin: "Facturas de clientes sin país en el catálogo. Cuentan en el total.",
    nota: "El país sale del cliente de la factura. Cada mapa tiene su propia escala de tonos; Sin asignar no entra en la escala." }
];
const AYUDA = "Elige un estado o un país con el cursor, con el toque o con Tab y Enter para ver su cifra. Escape quita la selección.";

const estado = { audiencia: "completa", mes: ANIO, sel: null };
const datos = {};
const contornos = {};   // ámbito → undefined (cargando), null (no cargó) o { w, h, regiones }
const resultados = {};  // ámbito → resultado de agregar, el que está en pantalla

const crear = (etiqueta, clase, texto) => { const e = document.createElement(etiqueta); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };
const svg = (etiqueta, atributos) => { const e = document.createElementNS(NS, etiqueta); for (const [k, v] of Object.entries(atributos || {})) e.setAttribute(k, String(v)); return e; };

function campo(id, texto, opciones, valor, alCambiar) {
  const caja = crear("div", "geo-campo"), et = crear("label", null, texto), sel = crear("select");
  et.htmlFor = id; sel.id = id;
  for (const [v, t] of opciones) { const o = crear("option", null, t); o.value = v; sel.append(o); }
  sel.value = valor;
  sel.addEventListener("change", () => { alCambiar(sel.value); document.getElementById(id).focus(); });
  caja.append(et, sel);
  return caja;
}

const nombresDe = c => { const o = {}; if (c) for (const r of c.regiones) o[r.clave] = r.nombre; return o; };
const textoRegion = (res, r) => r.importe_centavos !== 0
  ? r.nombre + ": " + fmtPesos(r.importe_centavos) + (r.piezas === null ? "" : " · " + fmtPiezas(r.piezas) + " piezas") + " · " + fmtPct(r.importe_centavos, res.total_centavos) + " de lo que ves · " + (r.tono > 0 ? "tono " + r.tono + " de 5" : "fuera de la escala (importe no positivo)")
  : r.nombre + ": sin facturas con este filtro";

function textoEstado() {
  if (!estado.sel) return AYUDA;
  const res = resultados[estado.sel.ambito], r = res && res.regiones.find(x => x.clave === estado.sel.clave);
  return r ? textoRegion(res, r) : AYUDA;
}
function mostrar(t) { const e = document.getElementById("geo-estado"); if (e) e.textContent = t; }

function seleccionar(ambito, clave) {
  estado.sel = clave ? { ambito, clave } : null;
  for (const p of document.querySelectorAll(".geo-reg")) p.classList.toggle("sel", !!clave && p.dataset.ambito === ambito && p.dataset.clave === clave);
  for (const f of document.querySelectorAll(".geo-lista tbody tr[data-clave]")) f.classList.toggle("sel", !!clave && f.dataset.ambito === ambito && f.dataset.clave === clave);
  mostrar(textoEstado());
}

function dibujo(a, res) {
  const c = contornos[a.id];
  if (c === undefined) { const p = crear("p", "geo-nota", "Cargando el mapa…"); p.setAttribute("role", "status"); return p; }
  if (c === null) { const p = crear("p", "aviso bad geo-aviso", "No se pudo cargar el dibujo del mapa. La lista de abajo sigue funcionando."); p.setAttribute("role", "alert"); return p; }
  const lienzo = svg("svg", { viewBox: "0 0 " + c.w + " " + c.h, class: "geo-dibujo", role: "group", "aria-label": textoAlternativo(res) });
  const porClave = new Map(res.regiones.map(r => [r.clave, r]));
  for (const k of c.regiones) {
    const r = porClave.get(k.clave) || { clave: k.clave, nombre: k.nombre, importe_centavos: 0, piezas: res.total_piezas === null ? null : 0, tono: 0 };
    const p = svg("path", { d: k.d, class: "geo-reg t" + r.tono, tabindex: "0", role: "button", "aria-label": textoRegion(res, r), "data-ambito": a.id, "data-clave": k.clave });
    if (estado.sel && estado.sel.ambito === a.id && estado.sel.clave === k.clave) p.classList.add("sel");
    p.addEventListener("click", () => seleccionar(a.id, k.clave));
    p.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); seleccionar(a.id, k.clave); }
      else if (e.key === "Escape") seleccionar(a.id, null);
    });
    p.addEventListener("mouseenter", () => mostrar(textoRegion(res, r)));
    p.addEventListener("mouseleave", () => mostrar(textoEstado()));
    lienzo.append(p);
  }
  return lienzo;
}

function mosaico(a, res) {
  const v = res.sin_asignar, activo = v.importe_centavos !== 0;
  const caja = crear("div", "geo-sin" + (activo ? "" : " vacio"));
  caja.setAttribute("role", "group");
  caja.setAttribute("aria-label", "Sin asignar: " + (activo ? fmtPesos(v.importe_centavos) : "sin facturas con este filtro"));
  const izq = crear("div"), der = crear("div");
  izq.append(crear("strong", null, "Sin asignar"), crear("span", null, a.sin));
  der.append(crear("strong", null, activo ? fmtPesos(v.importe_centavos) : "Sin facturas con este filtro"));
  if (activo) der.append(crear("span", null, (v.piezas === null ? "" : fmtPiezas(v.piezas) + " piezas · ") + fmtPct(v.importe_centavos, res.total_centavos) + " de lo que ves"));
  caja.append(izq, der);
  return caja;
}

function leyenda() {
  const l = crear("div", "geo-leyenda");
  for (let t = 1; t <= 5; t++) { const m = crear("span", "geo-muestra t" + t); m.setAttribute("aria-hidden", "true"); l.append(m); if (t === 1) l.append(crear("span", null, "Menos")); if (t === 5) l.append(crear("span", null, "Más")); }
  const g = crear("span", "geo-muestra t0"); g.setAttribute("aria-hidden", "true");
  l.append(g, crear("span", null, "Gris: sin facturas, o sin importe positivo, con este filtro."));
  return l;
}

function tabla(a, res) {
  const L = filasLista(res), completa = res.total_piezas !== null;
  const t = crear("table", "geo-lista"), cap = crear("caption", null, "Lo facturado, por " + (a.id === "mexico" ? "estado" : "país") + " (" + L.filas.length + " con facturas)");
  const cab = crear("tr");
  for (const [txt, num] of [["Región", false], ["Importe", true]].concat(completa ? [["Piezas", true]] : [], [["De lo que ves", true]])) { const th = crear("th", num ? "num" : null, txt); th.setAttribute("scope", "col"); cab.append(th); }
  const cuerpo = crear("tbody");
  for (const f of L.filas) {
    const tr = crear("tr"); tr.dataset.ambito = a.id; tr.dataset.clave = f.clave;
    if (estado.sel && estado.sel.ambito === a.id && estado.sel.clave === f.clave) tr.className = "sel";
    const td = crear("td"), b = crear("button", null, f.nombre); b.type = "button";
    b.setAttribute("aria-label", f.nombre + ": " + f.importe + ". Ver su cifra");
    b.addEventListener("click", () => seleccionar(a.id, f.clave));
    td.append(b); tr.append(td, crear("td", "num", f.importe));
    if (completa) tr.append(crear("td", "num", f.piezas));
    tr.append(crear("td", "num", f.pct));
    cuerpo.append(tr);
  }
  const pie = (nombre, imp, pz, pct) => { const tr = crear("tr"); tr.append(crear("td", null, nombre), crear("td", "num", imp)); if (completa) tr.append(crear("td", "num", pz)); tr.append(crear("td", "num", pct)); return tr; };
  cuerpo.append(pie("Sin asignar", L.sin_asignar.importe, L.sin_asignar.piezas, L.sin_asignar.pct), pie("Total", L.total.importe, L.total.piezas, fmtPct(res.total_centavos, res.total_centavos)));
  t.append(cap, crear("thead"), cuerpo); t.children[1].append(cab);
  const caja = crear("div", "tabla-caja"); caja.append(t);
  const partes = [caja];
  if (L.sin_facturas > 0 && a.id === "mexico") partes.push(crear("p", "geo-nota", L.sin_facturas + " " + (L.sin_facturas === 1 ? "estado sin facturas" : "estados sin facturas") + " con este filtro."));
  return partes;
}

function pintar() {
  const raiz = document.getElementById("mapa");
  const d = datos[estado.audiencia];
  const meses = [[ANIO, nombreMes(ANIO)]].concat(d.meses.map(m => [m, nombreMes(m)]));
  const barra = crear("div", "geo-barra");
  barra.append(campo("geo-mes", "Mes", meses, estado.mes, v => { estado.mes = v; estado.sel = null; pintar(); }),
    campo("geo-aud", "Quién la ve", AUDIENCIAS, estado.audiencia, v => { estado.audiencia = v; estado.sel = null; pintar(); }));
  const caja = crear("div", "geo-estado", textoEstado()); caja.id = "geo-estado"; caja.setAttribute("role", "status"); caja.setAttribute("aria-live", "polite");
  const partes = [crear("p", "geo-nota", "Datos de ejemplo inventados. Entre más intenso el tono, más se facturó (la leyenda de cada mapa lo muestra de Menos a Más); cada mapa tiene su propia escala. Lo que no se puede ubicar queda en Sin asignar, bajo cada mapa, y no entra en la escala."), barra, caja];
  for (const a of AMBITOS) {
    const res = agregar(d, a.id, estado.mes, nombresDe(contornos[a.id]));
    resultados[a.id] = res;
    const sec = crear("section", "geo-seccion"); sec.setAttribute("aria-label", a.titulo);
    sec.append(crear("h2", null, a.titulo));
    if (a.nota) sec.append(crear("p", "geo-nota", a.nota));
    sec.append(dibujo(a, res), mosaico(a, res), leyenda(), ...tabla(a, res));
    partes.push(sec);
  }
  raiz.replaceChildren(...partes);
  document.title = "Mapa de facturación · " + nombreMes(estado.mes) + " · SIT";
}

function error(problemas) {
  const raiz = document.getElementById("mapa"), a = crear("div", "aviso bad");
  a.setAttribute("role", "alert");
  a.append(crear("strong", null, "No se pudieron leer los datos del mapa."));
  const ul = crear("ul"); for (const p of problemas.slice(0, 8)) ul.append(crear("li", null, p));
  a.append(ul); raiz.replaceChildren(a);
}

async function cargarContorno(a) {
  try {
    const r = await fetch(a.archivo, { cache: "no-store" });
    if (!r.ok) throw new Error("estado " + r.status);
    const v = validarContornos(await r.json(), a.id);
    contornos[a.id] = v.ok ? v.datos : null;
  } catch (_) { contornos[a.id] = null; }
}

function iniciar() {
  aplicarTema(temaGuardado());
  for (const [id] of AUDIENCIAS) {
    const v = validarGeo(crearEjemplo(id), { audiencia: id });
    if (!v.ok) { error(v.problemas); return; }
    datos[id] = v.datos;
  }
  pintar();
  Promise.all(AMBITOS.map(cargarContorno)).then(pintar);
}

iniciar();
