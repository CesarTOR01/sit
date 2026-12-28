// Descargas de un tablero embebido, del lado de la página de arriba (ver.html). El tablero no puede descargar por sí mismo (su sandbox lo
// bloquea): manda el archivo como mensaje, marco.html lo reenvía y aquí se valida otra vez. Nada se descarga solo: la página muestra un
// aviso con el nombre y el tamaño, y la descarga se lanza cuando la persona pulsa "Descargar".
// Sólo escucha a su marco (misma ventana y origen opaco "null"), contesta el saludo, aplica el limitador y no guarda nada en disco:
// a lo más un archivo pendiente en memoria.
import { validarDescarga, esPing, respuestaListo, respuestaDescarga, estadoInicial, permitirDescarga } from "./descarga.js";
import { h } from "./comun.js";

// marco.html corre en un sandbox sin allow-same-origin: sus mensajes llegan con origen "null".
export const ORIGEN_MARCO = "null";

// Tamaño de un archivo en texto: "1 B", "1,0 KB", "1,0 MB". Con lo que no sea un entero de 0 en adelante, texto vacío.
export function tamanoTexto(bytes) {
  if (!Number.isInteger(bytes) || bytes < 0) return "";
  if (bytes < 1024) return bytes + " B";
  const kb = (bytes / 1024).toFixed(1);
  if (Number(kb) < 1024) return kb.replace(".", ",") + " KB";
  return (bytes / 1048576).toFixed(1).replace(".", ",") + " MB";
}

// El aviso de un archivo pendiente. No mueve el foco; el nombre y el tamaño entran como texto.
export function armarAviso({ nombre, bytes }, alDescargar, alDescartar) {
  return h("div", { class: "aviso warn aviso-descarga", role: "status" },
    h("p", {}, "El tablero preparó un archivo: " + nombre + " (" + tamanoTexto(bytes) + ")"),
    h("button", { type: "button", onclick: () => alDescargar() }, "Descargar"), " ",
    h("button", { type: "button", onclick: () => alDescartar() }, "Descartar"));
}

// Devuelve el atendedor de mensajes. `ventanaMarco()` da la ventana del marco, `aMarco(msg)` le manda un mensaje, `ahora()` la hora en ms,
// `entregar(nombre, tipo, bytes)` lanza la descarga, `mostrar({ nombre, bytes })` pone el aviso (bytes: el tamaño) y `quitar()` lo quita.
// El atendedor nunca lanza; devuelve una palabra para las pruebas: "ajeno" (no viene del marco), "listo" (saludo contestado),
// "pendiente" (a la espera del clic), un motivo de descarga.js o "error".
// atender.confirmar() entrega una sola vez el archivo pendiente ("ok", "nada" o "error"); atender.descartar() lo suelta sin entregar.
export function crearAtendedor({ ventanaMarco, aMarco, ahora, entregar, mostrar = () => {}, quitar = () => {} }) {
  let limite = estadoInicial();
  let espera = null; // { nombre, tipo, bytes } ya validado

  function descartar() {
    espera = null;
    try { quitar(); } catch (_) { /* el aviso ya no está */ }
  }

  function confirmar() {
    const x = espera;
    if (!x) return "nada";
    descartar(); // antes de entregar: un segundo clic ya no encuentra nada
    try {
      entregar(x.nombre, x.tipo, x.bytes);
      aMarco(respuestaDescarga());
      return "ok";
    } catch (_) {
      return "error";
    }
  }

  function atender(e) {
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
      descartar(); // un solo aviso a la vez
      mostrar({ nombre: r.nombre, bytes: r.bytes.byteLength });
      espera = { nombre: r.nombre, tipo: r.tipo, bytes: r.bytes };
      return "pendiente";
    } catch (_) {
      return "error";
    }
  }

  atender.confirmar = confirmar;
  atender.descartar = descartar;
  return atender;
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

// Deja la escucha puesta en la página. `marco` es el iframe del tablero; `aMarco` le manda un mensaje. El aviso va antes del marco.
// Devuelve { soltar }: quita el aviso y olvida el archivo pendiente. Quien cambie de tablero o cierre la sesión la llama;
// al recargarse el marco se llama sola.
export function activarDescarga(marco, aMarco) {
  let caja = null;
  const atender = crearAtendedor({
    ventanaMarco: () => marco.contentWindow, aMarco, ahora: () => Date.now(),
    entregar: (nombre, tipo, bytes) => entregarArchivo(nombre, tipo, bytes),
    mostrar: aviso => {
      caja = armarAviso(aviso, () => atender.confirmar(), () => atender.descartar());
      marco.parentNode.insertBefore(caja, marco);
    },
    quitar: () => { if (caja) { const c = caja; caja = null; c.remove(); } },
  });
  addEventListener("message", atender);
  marco.addEventListener("load", atender.descartar);
  return { soltar: atender.descartar };
}
