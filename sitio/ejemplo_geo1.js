// Datos inventados con la forma del contrato geo/1 (contrato_geo1_ejemplo), sólo para probar la vista del mapa sin datos reales.
// Deterministas: la misma semilla da siempre las mismas cifras, y las dos audiencias traen las mismas cifras (la agregada sin piezas).
import { ESTADOS_MX, CONTRATO } from "./mapa.js";

export const MESES_EJEMPLO = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const PAISES_EJEMPLO = ["USA", "CAN", "GTM", "HND", "SLV", "NIC", "CRI", "PAN", "CUB", "DOM", "COL", "VEN", "ECU", "PER", "BOL", "CHL", "ARG", "URY", "PRY", "BRA", "ESP"];

export function crearEjemplo(audiencia = "completa") {
  let s = 20261201;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const completa = audiencia !== "agregada";
  const fila = (extra, base) => {
    const importe = Math.round(base * r() * r()) + 50000;
    const o = Object.assign({}, extra, { importe_centavos: importe });
    const piezas = Math.round(importe / 2500) + 1;
    if (completa) o.piezas = piezas;
    return o;
  };
  const mexico = [], mundo = [], sin = [];
  MESES_EJEMPLO.forEach((mes, m) => {
    ESTADOS_MX.forEach((e, i) => { if (i % 6 !== 5 && (i + m) % 9 !== 0) mexico.push(fila({ clave: e[0], mes }, 12000000)); });
    PAISES_EJEMPLO.forEach((c, i) => { if (i % 4 !== 3 || m % 3 === 0) mundo.push(fila({ clave: c, mes }, 6000000)); });
    if (m % 4 !== 0) sin.push(fila({ ambito: "mexico", mes }, 900000));
    if (m % 3 !== 1) sin.push(fila({ ambito: "mundo", mes }, 600000));
  });
  return { contrato: CONTRATO, audiencia: completa ? "completa" : "agregada", meses: MESES_EJEMPLO.slice(), mexico, mundo, sin_asignar: sin };
}
