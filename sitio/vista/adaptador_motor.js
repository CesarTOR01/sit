// Adaptador del motor de consulta real (visor2) a la interfaz Motor que consume la vista (contrato R-32). Sin DOM, sin red
// y sin almacenamiento propios: recibe la función que crea el motor real (crear) y su configuración, y devuelve un objeto
// con los mismos once métodos que el motor simulado, con las mismas formas de fila y el mismo orden.
// - Un motor que no contesta (ni arranca ni consulta) dentro del tiempo máximo rechaza con un mensaje en español: la vista lo
//   muestra como aviso y no pinta cifras anteriores.
// - Los mensajes del motor real que no son propios no se muestran (pueden traer texto del motor): se sustituyen por uno genérico.
// - capacidades().columnas no incluye las columnas del reparto entre ramas (importe_centavos_rama, piezas_rama): la vista
//   ve `parte` y las sumas ya salen con la parte de la rama.

export const METODOS = ["capacidades", "totales", "porMes", "mercadoMes", "porVendedor", "porSku", "topClientes", "facturas", "factura", "exportarCSV", "cerrar"];
export const COLUMNAS_OCULTAS = ["importe_centavos_rama", "piezas_rama"];
export const TIEMPO_CONSULTA_MS = 60000;
export const TIEMPO_ARRANQUE_MS = 120000;
export const TOPE_TIEMPO_MS = 600000;
export const MENSAJE_SIN_RESPUESTA = "El motor de consulta no respondió a tiempo.";
export const MENSAJE_FALLA = "El motor de consulta no pudo contestar.";
export const MENSAJE_ARRANQUE = "No se pudo arrancar el motor de consulta.";
export const MENSAJE_CERRADO = "El motor está cerrado.";
// mensajes del motor que son de validación (no traen datos) y se dejan pasar tal cual
const RE_VALIDACION = /^(Filtro inválido|Esta audiencia)/;

function falla(mensaje, causa) {
  const e = new Error(mensaje);
  e.propio = true;
  if (causa !== undefined) e.cause = causa;
  return e;
}
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// opciones: { crear, config, tiempoMax?, tiempoArranque? } → opciones limpias o Error
export function validarOpciones(opciones) {
  const o = opciones && typeof opciones === "object" ? opciones : null;
  if (!o) throw falla("Falta la configuración del adaptador.");
  if (typeof o.crear !== "function") throw falla("El adaptador necesita la función que crea el motor.");
  if (!o.config || typeof o.config !== "object") throw falla("El adaptador necesita la configuración del motor.");
  const tiempoMax = o.tiempoMax == null ? TIEMPO_CONSULTA_MS : o.tiempoMax;
  const tiempoArranque = o.tiempoArranque == null ? TIEMPO_ARRANQUE_MS : o.tiempoArranque;
  if (!entero(tiempoMax, 1, TOPE_TIEMPO_MS)) throw falla("El tiempo máximo de consulta no es válido.");
  if (!entero(tiempoArranque, 1, TOPE_TIEMPO_MS)) throw falla("El tiempo máximo de arranque no es válido.");
  return { crear: o.crear, config: o.config, tiempoMax, tiempoArranque };
}

// el error que ve la vista: propio y de validación pasan; lo demás, un texto genérico
export function errorParaVista(e, generico) {
  if (e && e.propio === true && typeof e.message === "string") return e;
  if (e && typeof e.message === "string" && RE_VALIDACION.test(e.message)) return e;
  return falla(generico || MENSAJE_FALLA, e);
}

// la promesa, o un rechazo si pasa el tiempo
function conTiempo(promesa, ms) {
  return new Promise((resolver, rechazar) => {
    const reloj = setTimeout(() => rechazar(falla(MENSAJE_SIN_RESPUESTA)), ms);
    Promise.resolve(promesa).then(v => { clearTimeout(reloj); resolver(v); }, e => { clearTimeout(reloj); rechazar(e); });
  });
}

export async function crearMotorReal(opciones) {
  const o = validarOpciones(opciones);
  let motor;
  const creacion = Promise.resolve().then(() => o.crear(o.config));
  try {
    motor = await conTiempo(creacion, o.tiempoArranque);
  } catch (e) {
    // si el motor termina de arrancar después del tiempo, se cierra para no dejarlo abierto
    creacion.then(m => { if (m && typeof m.cerrar === "function") return m.cerrar(); return null; }).catch(() => {});
    throw errorParaVista(e, MENSAJE_ARRANQUE);
  }
  if (!motor || METODOS.some(m => typeof motor[m] !== "function")) {
    if (motor && typeof motor.cerrar === "function") { try { await motor.cerrar(); } catch (e) { /* sin efecto */ } }
    throw falla(MENSAJE_ARRANQUE);
  }
  let cerrado = false;
  const llamar = async (nombre, args) => {
    if (cerrado) throw falla(MENSAJE_CERRADO);
    try { return await conTiempo(motor[nombre](...args), o.tiempoMax); } catch (e) { throw errorParaVista(e); }
  };
  const visibles = cols => (Array.isArray(cols) ? cols.filter(c => COLUMNAS_OCULTAS.indexOf(c) < 0) : cols);
  return Object.freeze({
    capacidades: async () => { const c = await llamar("capacidades", []); return Object.assign({}, c, { columnas: visibles(c.columnas) }); },
    totales: (filtros) => llamar("totales", [filtros]),
    porMes: (filtros) => llamar("porMes", [filtros]),
    mercadoMes: (filtros) => llamar("mercadoMes", [filtros]),
    porVendedor: (filtros) => llamar("porVendedor", [filtros]),
    porSku: (filtros) => llamar("porSku", [filtros]),
    topClientes: (filtros) => llamar("topClientes", [filtros]),
    facturas: (filtros, pagina) => llamar("facturas", [filtros, pagina]),
    factura: (id) => llamar("factura", [id]),
    exportarCSV: (filtros, opcionesCSV) => llamar("exportarCSV", [filtros, opcionesCSV]),
    cerrar: async () => {
      if (cerrado) return;
      cerrado = true;
      try { await motor.cerrar(); } catch (e) { /* el motor ya no se usa */ }
    }
  });
}
