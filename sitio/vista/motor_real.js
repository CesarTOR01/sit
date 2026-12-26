// Une la vista con el motor de consulta real: baja el Parquet de la audiencia del mismo origen que la página, crea el motor
// de visor2 y lo entrega a través del adaptador. En el SIT, bajar() será la lectura de SharePoint con la cuenta de cada
// persona; aquí es una lectura local del mismo origen. No guarda nada en el navegador.
import * as VISOR2 from "../visor2/visor2.js";
import * as ADAPTADOR from "./adaptador_motor.js";

// una ruta relativa se resuelve contra la página y tiene que quedar en su mismo origen
export function mismoOrigen(ruta, ubicacion) {
  const u = new URL(ruta, ubicacion.href);
  if (u.origin !== ubicacion.origin) throw new Error("La ruta no es del mismo origen que la página.");
  return u.href;
}
// la bajada del Parquet; globales.fetch y globales.location permiten probarla sin navegador
export function crearBajar(globales) {
  const g = globales || globalThis;
  return async ruta => {
    const r = await g.fetch(mismoOrigen(ruta, g.location), { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) throw new Error("La bajada respondió " + r.status + ".");
    return r.arrayBuffer();
  };
}
// opciones: { ruta, audiencia, base?, maxBytes?, bajar?, duckdb?, tiempoMax?, tiempoArranque? }
export function crearMotorRealPagina(opciones) {
  const o = opciones && typeof opciones === "object" ? opciones : {};
  const config = { bajar: o.bajar || crearBajar(), ruta: o.ruta, audiencia: o.audiencia };
  if (o.base != null) config.base = o.base;
  if (o.maxBytes != null) config.maxBytes = o.maxBytes;
  if (o.duckdb != null) config.duckdb = o.duckdb;
  return ADAPTADOR.crearMotorReal({ crear: VISOR2.crearVisor2, config, tiempoMax: o.tiempoMax, tiempoArranque: o.tiempoArranque });
}
