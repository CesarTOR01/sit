// Flujo de la página de consulta: sesión, ubicación del tablero, validación del renglón, bajada del Parquet y montaje de la vista.
// Sin DOM, red ni almacenamiento propios: todo llega por parámetros (sesión, catálogo, motor, vista y las funciones de pantalla en
// `ui`), para probarlo con una fuente simulada, un motor falso y un Parquet falso. consulta_pagina.js sólo conecta esto con el DOM.
// Los avisos llevan texto de la página: nunca el mensaje crudo de SharePoint, de la sesión ni del motor.
import { ubicarTablero, FORMAS_CONSULTA } from "./carga_tablero.js";
import { crearBajar, codigoDe, AVISOS, REINTENTABLES, TOPE_BYTES } from "./consulta_bajar.js";

const sinHacer = () => {};

export const TEXTOS = Object.freeze({
  falta: "Falta indicar el tablero.",
  sinArchivos: "Tu sesión no tiene autorizada la lectura de archivos para SIT, así que no se puede abrir este tablero.",
  noDisponible: "Ese tablero no está disponible.",
  catalogo: "El catálogo no está disponible; pide un enlace nuevo.",
  buscando: "Buscando el tablero…",
  preparando: "Preparando la consulta…",
  motor: "No se pudo arrancar el motor de consulta.",
  vista: "No se pudo mostrar la consulta.",
});

// Un renglón de consulta se abre sólo con una `forma` conocida y un `archivo` que termina en .parquet.
export const renglonValido = t => !!t && FORMAS_CONSULTA.includes(t.forma) && typeof t.archivo === "string" && /\.parquet$/i.test(t.archivo);

// Parámetros:
//   parametros (get), url, haySesion(), puedeLeerArchivos(), recordarDestino(url), ir(url),
//   abrirCatalogo(), fuenteRelativa(fuente, v), rutaCatalogo, perfil, identidad, fuenteHermana, visiblesParaGerencia,
//   esAdministrador, catalogoNoDisponible, sha256, tope (opcional),
//   crearMotor(opciones) (el motor real o uno falso), montar(motor) → la vista,
//   ui (opcional): perfil(p), abierto(), encontrado(t), cargando(texto), aviso({ texto, clase, reintentar }), listo().
// Resultado: { estado: "montada", vista, motor, t } | { estado: "aviso", codigo } | { estado: "sesion" }
export async function abrirConsulta(a) {
  const ui = a.ui || {};
  const aviso = (texto, extra = {}) => {
    (ui.aviso || sinHacer)({ texto, clase: extra.clase || "bad", reintentar: !!extra.reintentar });
    return { estado: "aviso", codigo: extra.codigo || null };
  };
  const avisoDeError = e => {
    const c = codigoDe(e);
    return aviso(AVISOS[c], { codigo: c, reintentar: REINTENTABLES.includes(c) });
  };

  const id = a.parametros.get("t");
  if (!id) return aviso(TEXTOS.falta, { codigo: "falta" });
  if (!a.haySesion()) { a.recordarDestino(a.url); a.ir("index.html"); return { estado: "sesion" }; }
  if (!a.puedeLeerArchivos()) return aviso(TEXTOS.sinArchivos, { codigo: "sin-archivos" });
  (ui.cargando || sinHacer)(TEXTOS.buscando);

  let fallo = null; // el error de la última bajada: el motor lo sustituye por uno suyo, y aquí se necesita el de la bajada
  let motor = null;
  try {
    const fuente = await a.abrirCatalogo();
    (ui.abierto || sinHacer)();
    // `v`: la carpeta principal de una vista simulada ("Ver como"); sólo la admite quien es Administrador (lo comprueba ubicarTablero)
    const v = a.parametros.get("v"), base = v === null || v === undefined ? null : a.fuenteRelativa(fuente, v);
    if (v !== null && v !== undefined && !base) return aviso(TEXTOS.noDisponible, { codigo: "no-disponible" });
    const u = await ubicarTablero({
      tipo: "consulta", id, o: a.parametros.get("o"), fuente, base, rutaCatalogo: a.rutaCatalogo,
      perfil: a.perfil, identidad: a.identidad, fuenteHermana: a.fuenteHermana, visiblesParaGerencia: a.visiblesParaGerencia,
      esAdministrador: a.esAdministrador, catalogoNoDisponible: a.catalogoNoDisponible,
      ui: { perfil: ui.perfil },
    });
    if (u.estado === "catalogo") return aviso(TEXTOS.catalogo, { clase: "warn", codigo: "catalogo" });
    if (u.estado !== "ok" || !renglonValido(u.t)) return aviso(TEXTOS.noDisponible, { codigo: "no-disponible" });
    const t = u.t, tope = a.tope || TOPE_BYTES;
    (ui.encontrado || sinHacer)(t);
    (ui.cargando || sinHacer)(TEXTOS.preparando);
    const bajarPlano = crearBajar({ origen: u.origen, t, sha256: a.sha256, tope });
    const bajar = async ruta => { try { return await bajarPlano(ruta); } catch (e) { fallo = e; throw e; } };
    try {
      motor = await a.crearMotor({ ruta: t.archivo, audiencia: t.forma, base: "motor/", maxBytes: tope, bajar });
    } catch (e) {
      return fallo ? avisoDeError(fallo) : aviso(TEXTOS.motor, { codigo: "motor", reintentar: true });
    }
    let vista;
    try { vista = a.montar(motor); } catch (e) {
      try { await motor.cerrar(); } catch (_) { /* el motor ya no se usa */ }
      return aviso(TEXTOS.vista, { codigo: "vista", reintentar: true });
    }
    (ui.listo || sinHacer)();
    return { estado: "montada", vista, motor, t };
  } catch (e) {
    return avisoDeError(e);
  }
}

// El botón de tema: cambia el tema de la página y se lo pasa a la vista, si ya está montada.
export function cambiarTema({ alternar, actual, vista }) {
  alternar();
  if (vista && typeof vista.ponerTema === "function") vista.ponerTema(actual());
}
