// Descargas de un tablero embebido, del lado de la página de arriba (ver.html). El tablero no puede descargar por sí mismo (su sandbox lo
// bloquea): manda el archivo como mensaje, marco.html lo reenvía y aquí se valida otra vez, se arma el Blob y se lanza la descarga.
// Sólo escucha a su marco (misma ventana y origen opaco "null"), contesta el saludo, aplica el limitador y no guarda nada.
import { validarDescarga, esPing, respuestaListo, respuestaDescarga, estadoInicial, permitirDescarga } from "./descarga.js";

// marco.html corre en un sandbox sin allow-same-origin: sus mensajes llegan con origen "null".
export const ORIGEN_MARCO = "null";

// Devuelve el atendedor de mensajes. `ventanaMarco()` da la ventana del marco, `aMarco(msg)` le manda un mensaje, `ahora()` la hora en ms
// y `entregar(nombre, tipo, bytes)` lanza la descarga. El atendedor nunca lanza; devuelve una palabra para las pruebas:
// "ajeno" (no viene del marco), "listo" (saludo contestado), "ok" (descarga lanzada), un motivo de descarga.js o "error".
export function crearAtendedor({ ventanaMarco, aMarco, ahora, entregar }) {
  let limite = estadoInicial();
  return function atender(e) {
    try {
      const w = ventanaMarco();
      if (!w || !e || e.source !== w || e.origin !== ORIGEN_MARCO) return "ajeno";
      const op = { delMarco: true };
      if (esPing(e.data, op)) { aMarco(respuestaListo()); return "listo"; }
      const r = validarDescarga(e.data, op);
      if (!r.ok) return r.motivo;
      const p = permitirDescarga(limite, ahora());
      if (!p.ok) return p.motivo;
      limite = p.estado;
      entregar(r.nombre, r.tipo, r.bytes);
      aMarco(respuestaDescarga());
      return "ok";
    } catch (_) {
      return "error";
    }
  };
}

// Blob y enlace con `download` que se pulsa sin insertarlo en la página; la dirección se revoca pasado un rato
// (en iPad la descarga puede tardar en arrancar).
export function entregarArchivo(nombre, tipo, bytes, ventana = window, documento = document) {
  const url = ventana.URL.createObjectURL(new ventana.Blob([bytes], { type: tipo }));
  const a = documento.createElement("a");
  a.href = url;
  a.download = nombre;
  a.rel = "noopener";
  a.click();
  ventana.setTimeout(() => ventana.URL.revokeObjectURL(url), 30000);
}

// Deja la escucha puesta en la página. `marco` es el iframe del tablero; `aMarco` le manda un mensaje.
export function activarDescarga(marco, aMarco) {
  addEventListener("message", crearAtendedor({
    ventanaMarco: () => marco.contentWindow, aMarco, ahora: () => Date.now(),
    entregar: (nombre, tipo, bytes) => entregarArchivo(nombre, tipo, bytes),
  }));
}
