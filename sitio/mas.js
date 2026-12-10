// Menú Más del encabezado y cierre del menú lateral cuando se abre en pantalla angosta.
// Sólo maneja el estado de la página: el atributo `open` de details#mas y la clase `abierto` del menú lateral. No usa red ni almacenamiento.
// En pantalla de 761 px o más la lista de botones queda abierta y en línea (como antes); en angosta se abre a pedido.
// Los botones de la lista (Tema, Cerrar sesión y demás) son los mismos elementos de siempre, con los mismos id.
export const CONSULTA_ANCHA = "(min-width: 761px)";

// Abre (pantalla ancha) o cierra (angosta) el details.
export function sincronizar(det, ancha) {
  if (det) det.open = !!ancha;
}

// Cierra el details si estaba abierto; devuelve si cerró algo.
export function cerrar(det) {
  if (!det || !det.open) return false;
  det.open = false;
  return true;
}

const dentro = (nodos, objetivo) => !!objetivo && nodos.some(n => !!n && n.contains(objetivo));

// Escape o un toque fuera cierran Más y el menú lateral, sólo en pantalla angosta.
export function iniciar({ doc = document, mq = matchMedia(CONSULTA_ANCHA) } = {}) {
  const det = doc.getElementById("mas");
  const lateral = doc.getElementById("lateral");
  const boton = doc.getElementById("menu-btn");
  if (det) {
    sincronizar(det, mq.matches);
    const alCambiar = e => sincronizar(det, e.matches);
    if (mq.addEventListener) mq.addEventListener("change", alCambiar); else if (mq.addListener) mq.addListener(alCambiar);
  }
  const cerrarTodo = () => {
    if (mq.matches) return;
    const tenia = det && det.contains(doc.activeElement);
    if (cerrar(det) && tenia) { const r = det.querySelector("summary"); if (r) r.focus(); }
    if (lateral && lateral.classList.contains("abierto")) {
      lateral.classList.remove("abierto");
      if (boton) { boton.setAttribute("aria-expanded", "false"); if (lateral.contains(doc.activeElement)) boton.focus(); }
    }
  };
  doc.addEventListener("keydown", e => { if (e.key === "Escape") cerrarTodo(); });
  doc.addEventListener("click", e => { if (!dentro([det, lateral, boton], e.target)) cerrarTodo(); });
  return { cerrarTodo };
}

if (typeof document !== "undefined" && typeof matchMedia === "function") iniciar();
