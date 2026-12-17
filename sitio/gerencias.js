// Identidad por gerencia: una ilustración y un color de acento para el frente de cada persona.
// La gerencia sale del campo "departamento" del perfil de la cuenta (Graph /me); no se guarda y, si falta o no se
// reconoce, se usa la imagen general. Las ilustraciones son SVG propios que toman sus colores del tema (claro y oscuro).
import { h, s } from "./comun.js";

// Cada gerencia: texto con el que se reconoce el departamento (sin acentos, en minúsculas), nombre y lema.
const GERENCIAS = [
  { id: "comercial", nombre: "Comercial", lema: "Venta, clientes y mercados", claves: ["comercial", "ventas", "mercadotecnia", "marketing", "exportacion"] },
  { id: "operaciones", nombre: "Operaciones", lema: "Producción y planta", claves: ["operaciones", "produccion", "planta", "manufactura", "mantenimiento"] },
  { id: "regulatorios", nombre: "Asuntos Regulatorios", lema: "Registros y cumplimiento regulatorio", claves: ["asuntos regulatorios", "regulatorio", "registros sanitarios"] },
  { id: "control", nombre: "Control y SGE", lema: "Control, cumplimiento y gestión", claves: ["control y sge", "sge", "control y cumplimiento"] },
  { id: "calidad", nombre: "Calidad", lema: "Liberación y cumplimiento", claves: ["calidad", "aseguramiento", "validacion", "laboratorio"] },
  { id: "finanzas", nombre: "Finanzas", lema: "Resultados, costos y cartera", claves: ["finanzas", "contabilidad", "tesoreria", "costos", "administracion", "cobranza"] },
  { id: "compras", nombre: "Compras", lema: "Abasto y proveedores", claves: ["compras", "abasto", "abastecimiento", "logistica", "almacen"] },
  { id: "planeacion", nombre: "Planeación", lema: "Plan, demanda y cobertura", claves: ["planeacion", "planificacion", "cadena de suministro", "supply", "demanda"] },
  { id: "servicios", nombre: "Servicios Corporativos", lema: "Personas, datos y plataformas", claves: ["servicios corporativos", "subdireccion de servicios", "recursos humanos", "capital humano", "rrhh", "talento", "personal", "nomina", "sistemas", "tecnologia", "informatica", "datos", "ti"] },
  { id: "direccion", nombre: "Dirección", lema: "La empresa completa", claves: ["direccion", "director", "gerencia general", "ejecutivo", "presidencia"] },
];
export const GENERAL = { id: "general", nombre: "SIT", lema: "Los tableros de tu cuenta" };
// Identidad de quien administra: ve todas las gerencias y todos los tableros que su cuenta puede leer. Sólo existe como etiqueta del catálogo de acceso.
export const ADMIN = { id: "administrador", nombre: "Administrador", lema: "Todas las gerencias y todos los tableros" };

const sinAcentos = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Nombres e ids anteriores que siguen valiendo como etiqueta del catálogo de acceso y como id de ilustración:
// Recursos Humanos y Sistemas forman ahora Servicios Corporativos. Un alias no crea una tarjeta propia.
const ALIAS = { "recursos humanos": "servicios", rrhh: "servicios", sistemas: "servicios" };
const deAlias = k => Object.prototype.hasOwnProperty.call(ALIAS, k) ? ALIAS[k] : k;

export function gerenciaDe(departamento) {
  const t = " " + sinAcentos(departamento) + " ";
  if (t.trim() === "") return GENERAL;
  return GERENCIAS.find(g => g.claves.some(c => t.includes(c.length <= 2 ? " " + c + " " : c))) || GENERAL;
}
// un grupo del catálogo es de la gerencia de la persona si su nombre se reconoce como esa gerencia
// (Compras y Planeación no se evalúan aparte: sus tableros son los de Operaciones y CDS)
export const esGrupoDe = (grupo, g) => {
  const de = gerenciaDe(grupo).id;
  return g !== GENERAL && (de === g.id || (de === "operaciones" && (g.id === "compras" || g.id === "planeacion")));
};

// Una etiqueta del catálogo de acceso es el nombre exacto de una gerencia (o su id, o uno de sus alias) o "General"; otra cosa no es una gerencia.
const gerenciaDeEtiqueta = e => {
  const k = deAlias(sinAcentos(e));
  return k === "general" ? GENERAL : [ADMIN, ...GERENCIAS].find(g => k === sinAcentos(g.nombre) || k === g.id) || null;
};
// La persona del catálogo de acceso es administradora si trae la etiqueta Administrador.
export const esAdministrador = etiquetas => (etiquetas || []).some(e => gerenciaDeEtiqueta(e) === ADMIN);
const esGeneral = t => !t.grupo || sinAcentos(t.grupo) === "general";

// La identidad de quien está en el catálogo de acceso: Administrador si la trae; si no, Dirección; si no, la primera gerencia que reconoce; si no, general.
export function gerenciaDeEtiquetas(etiquetas) {
  const gs = (etiquetas || []).map(gerenciaDeEtiqueta).filter(Boolean);
  return gs.find(g => g === ADMIN) || gs.find(g => g.id === "direccion") || gs.find(g => g !== GENERAL) || GENERAL;
}

// Lo que la persona ve: sólo los tableros de su gerencia. Dirección ve todos los que su cuenta puede leer; sin gerencia
// reconocida sólo se ven los tableros sin grupo o del grupo "General". Es la presentación: el acceso real a cada archivo
// lo decide SharePoint con los permisos de la cuenta.
// Con `etiquetas` (la entrada de la persona en el catálogo de acceso) se usan ellas en lugar del departamento: un tablero se ve si
// su grupo es de alguna gerencia de las etiquetas, si su grupo es exactamente una etiqueta o si alguna de sus `audiencias` lo es.
// "Dirección" y "Administrador" sólo valen como etiqueta; un tablero no se las puede dar a nadie.
export function visiblesParaGerencia(tableros, g, etiquetas = null) {
  if (!etiquetas) {
    if (g.id === "direccion" || g === ADMIN) return [...tableros];
    if (g === GENERAL) return tableros.filter(esGeneral);
    return tableros.filter(t => esGrupoDe(t.grupo, g));
  }
  const gs = etiquetas.map(gerenciaDeEtiqueta).filter(Boolean);
  if (gs.some(x => x.id === "direccion" || x === ADMIN)) return [...tableros];
  return tableros.filter(t =>
    (typeof t.grupo === "string" && etiquetas.includes(t.grupo)) ||
    (Array.isArray(t.audiencias) && t.audiencias.some(a => typeof a === "string" && etiquetas.includes(a))) ||
    gs.some(x => x === GENERAL ? esGeneral(t) : esGrupoDe(t.grupo, x)));
}
export const todasLasGerencias = () => [...GERENCIAS, ADMIN, GENERAL];

// Planeación y Compras pertenecen a Operaciones: en el mapa de Administrador no tienen tarjeta propia y sus tableros salen en la de Operaciones.
const EN_OPERACIONES = ["planeacion", "compras"];

// Los ids de las gerencias que tienen tarjeta en el mapa (sin Administrador, General, Planeación ni Compras), para leer el emblema de cada una.
export const idsDeGerencias = () => GERENCIAS.filter(g => !EN_OPERACIONES.includes(g.id)).map(g => g.id);

// Reparto para la portada de Administrador: cada tablero va a UNA gerencia según su grupo (o a General si su grupo no es de ninguna).
// Planeación y Compras se juntan con Operaciones. Las demás gerencias salen siempre, con sus tableros o vacías; General sólo si le tocó algo.
// Devuelve [{ gerencia, tableros, lema }].
export function repartoPorGerencia(tableros) {
  const en = g => EN_OPERACIONES.includes(g.id) ? GERENCIAS.find(x => x.id === "operaciones") : g;
  const lista = [...GERENCIAS.filter(g => !EN_OPERACIONES.includes(g.id)), GENERAL];
  const por = new Map(lista.map(g => [g.id, []]));
  for (const t of tableros || []) if (t && typeof t === "object") por.get(en(gerenciaDe(t.grupo)).id).push(t);
  return lista.map(g => ({ gerencia: g, tableros: por.get(g.id), lema: g.id === "operaciones" ? "Producción, planta, planeación y compras" : g === GENERAL ? "Tableros sin gerencia" : g.lema }))
    .filter(x => x.gerencia !== GENERAL || x.tableros.length);
}

/* ---- ilustraciones (viewBox 0 0 320 180) ---- */
const r = (x, y, w, hh, cl, rx = 4) => s("rect", { x, y, width: w, height: hh, rx, class: cl });
const c = (cx, cy, rad, cl) => s("circle", { cx, cy, r: rad, class: cl });
const p = (d, cl) => s("path", { d, class: cl });
const l = (x1, y1, x2, y2, cl) => s("line", { x1, y1, x2, y2, class: cl });

const ARTE = {
  comercial: () => [
    ...[30, 52, 70, 96, 124].map((alto, i) => r(40 + i * 42, 152 - alto, 28, alto, i === 4 ? "g-acento" : "g-suave", 5)),
    p("M24 70 C80 22 130 96 190 52 S280 34 296 22", "g-ruta"),
    c(24, 70, 6, "g-nodo"), c(132, 70, 6, "g-nodo"), c(296, 22, 9, "g-acento"), c(296, 22, 3.5, "g-fondo"),
    l(16, 156, 304, 156, "g-base")],
  operaciones: () => [
    r(16, 128, 288, 14, "g-tenue", 7), ...[40, 100, 160, 220, 280].map(x => c(x, 150, 6, "g-tenue")),
    ...[0, 1, 2, 3, 4].map(i => [r(34 + i * 52, 84, 28, 44, i === 2 ? "g-acento" : "g-suave", 8), r(39 + i * 52, 74, 18, 12, "g-tenue", 3), r(34 + i * 52, 104, 28, 24, i === 2 ? "g-acento" : "g-suave", 8)]).flat(),
    c(262, 46, 26, "g-suave"), c(262, 46, 34, "g-engrane"), c(262, 46, 10, "g-fondo")],
  regulatorios: () => [
    r(96, 20, 120, 142, "g-contorno", 8), r(112, 42, 64, 8, "g-suave", 4), r(112, 60, 88, 8, "g-suave", 4), r(112, 78, 76, 8, "g-suave", 4), r(112, 96, 88, 8, "g-suave", 4),
    c(206, 126, 30, "g-acento"), c(206, 126, 22, "g-fondo"), p("M194 126 l9 10 l17 -20", "g-palomita"),
    p("M190 150 l-8 22 l16 -8 l8 10 l4 -24 z", "g-acento"), p("M222 150 l8 22 l-16 -8 l-8 10 l-4 -24 z", "g-suave")],
  control: () => [
    c(110, 104, 62, "g-contorno"), p("M56 104 A54 54 0 0 1 164 104", "g-ruta"), l(110, 104, 142, 64, "g-mango"), c(110, 104, 9, "g-acento"),
    ...[0, 1, 2].map(i => [r(196, 40 + i * 40, 22, 22, "g-acento", 5), p(`M${201} ${51 + i * 40} l5 6 l9 -11`, "g-palomita-b"), r(226, 46 + i * 40, 76, 10, "g-suave", 5)]).flat()],
  calidad: () => [
    p("M96 24 h44 v40 l40 76 a10 10 0 0 1 -9 15 h-106 a10 10 0 0 1 -9 -15 l40 -76 z", "g-contorno"),
    p("M66 120 l16 -30 h74 l16 30 l8 20 a8 8 0 0 1 -7 11 h-108 a8 8 0 0 1 -7 -11 z", "g-acento"),
    c(110, 108, 5, "g-fondo"), c(136, 96, 3.5, "g-fondo"), c(124, 122, 4, "g-fondo"),
    c(240, 74, 38, "g-lupa"), l(268, 102, 296, 130, "g-mango"), p("M222 76 l13 14 l25 -28", "g-palomita")],
  finanzas: () => [
    ...[0, 1, 2, 3].map(i => s("ellipse", { cx: 64, cy: 146 - i * 13, rx: 32, ry: 9, class: "g-moneda" })),
    ...[0, 1, 2].map(i => s("ellipse", { cx: 126, cy: 146 - i * 13, rx: 32, ry: 9, class: "g-moneda g-moneda-b" })),
    ...[40, 62, 84, 110].map((alto, i) => r(176 + i * 28, 152 - alto, 18, alto, "g-suave", 3)),
    p("M170 132 C200 122 222 92 252 70 S292 40 306 26", "g-ruta"), p("M306 26 l-14 2 l8 10 z", "g-flecha"), l(16, 156, 304, 156, "g-base")],
  compras: () => [
    r(40, 104, 62, 46, "g-acento", 5), l(71, 104, 71, 150, "g-cinta"), r(106, 118, 52, 32, "g-suave", 5),
    r(56, 62, 56, 42, "g-suave", 5), l(84, 62, 84, 104, "g-cinta"),
    r(186, 96, 82, 50, "g-acento", 6), r(270, 110, 34, 36, "g-tenue", 6), c(212, 150, 11, "g-tenue"), c(286, 150, 11, "g-tenue"),
    c(212, 150, 4, "g-fondo"), c(286, 150, 4, "g-fondo"), l(170, 104, 150, 104, "g-viento"), l(176, 120, 150, 120, "g-viento"), l(16, 162, 304, 162, "g-base")],
  planeacion: () => [
    ...[[24, 34, 110], [70, 62, 130], [122, 90, 92], [170, 118, 120]].map(([x, y, w], i) => r(x, y, w, 18, i % 2 ? "g-suave" : "g-acento", 9)),
    l(176, 18, 176, 150, "g-hoy"), p("M296 118 l12 12 l-12 12 l-12 -12 z", "g-hito"), ...[0, 1, 2, 3, 4, 5].map(i => l(24 + i * 50, 150, 24 + i * 50, 158, "g-base"))],
  // personas conectadas por una red: tres figuras unidas entre sí y con nodos de la red alrededor
  servicios: () => [
    l(84, 80, 160, 62, "g-enlace"), l(160, 62, 236, 80, "g-enlace"), l(84, 80, 34, 34, "g-enlace"), l(160, 62, 160, 16, "g-enlace"), l(236, 80, 286, 34, "g-enlace"),
    l(84, 80, 26, 118, "g-enlace"), l(236, 80, 294, 118, "g-enlace"), l(34, 34, 160, 16, "g-enlace"), l(160, 16, 286, 34, "g-enlace"),
    ...[[84, 80, 0], [236, 80, 0], [160, 62, 1]].map(([x, y, grande]) => [c(x, y, grande ? 22 : 17, grande ? "g-acento" : "g-suave"), p(`M${x - (grande ? 40 : 32)} ${y + (grande ? 78 : 60)} a${grande ? 40 : 32} ${grande ? 40 : 32} 0 0 1 ${grande ? 80 : 64} 0 z`, grande ? "g-acento" : "g-suave")]).flat(),
    c(34, 34, 8, "g-nodo"), c(160, 16, 7, "g-nodo"), c(286, 34, 8, "g-nodo"), c(26, 118, 6, "g-nodo"), c(294, 118, 6, "g-nodo"),
    p("M84 152 C120 176 200 176 236 152", "g-ruta")],
  direccion: () => [
    c(262, 46, 24, "g-acento"),
    ...[[22, 70], [58, 104], [94, 56], [130, 88], [166, 112], [202, 74], [238, 100], [274, 84]].map(([x, alto], i) => r(x, 152 - alto, 30, alto, i === 2 ? "g-acento" : "g-suave", 3)),
    l(8, 152, 312, 152, "g-base")],
};
ARTE.general = ARTE.direccion;
ARTE.administrador = ARTE.direccion;

// Un id anterior (rrhh, sistemas) se dibuja con la ilustración de la gerencia que lo absorbió.
export function ilustracion(id) {
  const k = deAlias(id);
  const arte = Object.prototype.hasOwnProperty.call(ARTE, k) ? ARTE[k] : ARTE.general;
  return s("svg", { class: "g-arte", viewBox: "0 0 320 180", role: "img", "aria-label": "Ilustración de " + (k || "SIT") }, c(160, 90, 100, "g-anillo"), c(176, 82, 86, "g-anillo"), ...arte());
}

// El emblema oficial de la gerencia ({claro, oscuro} como direcciones data:, ver emblemas.js): positivo en tema claro y negativo en oscuro;
// sin negativo, el positivo va en un recuadro claro. Sólo se fija el ancho máximo; nunca se estira.
export const emblemaImg = (e, g, clase = "hero-emblema") => h("div", { class: clase },
  h("img", { class: "emblema marca-claro", src: e.claro, alt: "Emblema de " + g.nombre }),
  h("img", { class: "emblema marca-oscuro" + (e.oscuro ? "" : " en-chip"), src: e.oscuro || e.claro, alt: "", "aria-hidden": "true" }));

// El encabezado del frente de la persona: su gerencia, su lema y el emblema (o, sin él, la ilustración).
export function heroGerencia(g, nombre, emblema = null) {
  const primer = String(nombre || "").trim().split(/\s+/)[0];
  return h("section", { class: "hero-gerencia", "data-gerencia": g.id },
    h("div", { class: "hero-texto" },
      h("h2", { class: "hero-nombre" }, g.nombre),
      h("p", { class: "hero-lema" }, g.lema),
      primer ? h("p", { class: "hero-sesion" }, "Sesión de " + nombre) : null),
    emblema ? emblemaImg(emblema, g) : ilustracion(g.id));
}
