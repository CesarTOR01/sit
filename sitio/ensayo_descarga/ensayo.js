// Ensayo de descarga: la misma cadena de dos marcos que ver.html (esta página, marco.html y un tablero de ensayo), sin sesión ni datos.
// Usa la escucha de descarga_ver.js; sólo muestra en pantalla cada descarga que lanza.
import { crearAtendedor, entregarArchivo } from "../descarga_ver.js";

const marco = document.getElementById("marco"), reg = document.getElementById("reg");
const aMarco = msg => { try { marco.contentWindow.postMessage(msg, "*"); } catch (_) { /* el marco aún no está listo */ } };
let html = null, lanzadas = [];
const atender = crearAtendedor({
  ventanaMarco: () => marco.contentWindow, aMarco, ahora: () => Date.now(),
  entregar: (nombre, tipo, bytes) => {
    entregarArchivo(nombre, tipo, bytes);
    lanzadas.push(nombre + " (" + bytes.byteLength + " bytes)");
    reg.textContent = "Descargas lanzadas por esta página: " + lanzadas.length + ". Última: " + lanzadas[lanzadas.length - 1] + ".";
  },
});
addEventListener("message", atender);
marco.addEventListener("load", () => { if (html !== null) aMarco({ sit: "tablero", html }); });
html = await (await fetch("tablero.html", { cache: "no-store" })).text();
marco.src = "marco.html";
