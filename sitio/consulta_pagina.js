// Página de un tablero de tipo 'consulta': baja el Parquet de SharePoint con la cuenta de la persona y monta la vista de consulta
// sobre el motor DuckDB-WASM del mismo origen. La lógica está en consulta_flujo.js (con dependencias por parámetros); aquí sólo se
// conecta con el DOM, la sesión y SharePoint. Nada se guarda en el navegador desde esta página.
import "./guardia.js";
import { h } from "./comun.js";
import { haySesion, puedeLeerArchivos, cerrarSesion, recordarDestino } from "./auth.js";
import { marcarSalida } from "./reentrada.js";
import { abrirCatalogo, fuenteHermana, fuenteRelativa, perfil, identidad, catalogoNoDisponible } from "./graph.js";
import { visiblesParaGerencia, esAdministrador } from "./gerencias.js";
import { sha256 } from "./fuente.js";
import { CONFIG } from "./config.js";
import { temaGuardado, temaActual, aplicarTema, alternarTema } from "./tema.js";
import { montarVista } from "./vista/vista.js";
import { crearMotorRealPagina } from "./vista/motor_real.js";
import { abrirConsulta, cambiarTema } from "./consulta_flujo.js";

const $ = id => document.getElementById(id);
const estado = (...hijos) => { $("estado").hidden = false; $("estado").replaceChildren(...hijos); };
let vista = null, motor = null, ocupada = false;

aplicarTema(temaGuardado());
// Si el navegador restaura la página desde su memoria de navegación (atrás/adelante), se vuelve a cargar: no se muestran copias.
addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
addEventListener("pagehide", () => { if (motor) motor.cerrar(); });
$("salir").addEventListener("click", () => { marcarSalida(); cerrarSesion(); location.replace("index.html"); });
$("tema").addEventListener("click", () => cambiarTema({ alternar: alternarTema, actual: temaActual, vista }));

const ui = {
  perfil: p => { if (p && p.nombre) { $("sub").textContent = "Sesión de " + p.nombre; $("sub").title = $("sub").textContent; } },
  abierto: () => { $("salir").hidden = false; },
  encontrado: t => { $("titulo").textContent = t.titulo || "SIT"; $("titulo").title = $("titulo").textContent; document.title = (t.titulo || "Consulta") + " · SIT"; },
  cargando: texto => estado(h("p", { class: "sub-tab" }, texto)),
  aviso: ({ texto, clase, reintentar }) => {
    const otra = h("button", { class: "pastilla", type: "button" }, "Reintentar");
    otra.addEventListener("click", iniciar);
    estado(h("div", { class: "aviso " + clase, role: "alert" }, texto), h("p", {}, h("a", { href: "index.html" }, "Volver a los tableros"), ...(reintentar ? [" ", otra] : [])));
  },
  listo: () => { $("estado").hidden = true; $("raiz").hidden = false; },
};

async function iniciar() {
  if (ocupada) return;
  ocupada = true;
  try {
    if (vista) { vista.destruir(); vista = null; }
    if (motor) { await motor.cerrar(); motor = null; }
    $("raiz").hidden = true;
    const r = await abrirConsulta({
      parametros: new URLSearchParams(location.search), url: location.href, haySesion, puedeLeerArchivos, recordarDestino, ir: u => location.replace(u),
      abrirCatalogo, fuenteRelativa, rutaCatalogo: CONFIG.catalogo, perfil, identidad, fuenteHermana, visiblesParaGerencia, esAdministrador,
      catalogoNoDisponible, sha256, crearMotor: crearMotorRealPagina, montar: m => montarVista($("raiz"), { motor: m, tema: temaActual() }), ui,
    });
    if (r.estado === "montada") { vista = r.vista; motor = r.motor; }
  } finally { ocupada = false; }
}
iniciar();
