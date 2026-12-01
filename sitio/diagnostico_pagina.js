// Pinta el diagnóstico del navegador (diagnostico.js) en diagnostico.html. No guarda nada, no manda nada y no pide inicio de sesión.
import { medir, veredicto, versionDe, AYUDA_NO } from "./diagnostico.js";

const crear = (etiqueta, clase, texto) => { const e = document.createElement(etiqueta); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };

async function pintar() {
  const raiz = document.getElementById("diagnostico");
  const version = versionDe(navigator.userAgent);
  const resultados = await medir(globalThis, "diagnostico.html");
  const v = veredicto(resultados);
  const lista = crear("ul", "diag-lista");
  for (const r of resultados) {
    const item = crear("li", "diag-item " + (r.ok ? "ok" : "bad"));
    item.append(crear("strong", "diag-marca", r.ok ? "Sí" : "No"), crear("span", "diag-nombre", r.titulo));
    if (!r.ok) item.append(crear("span", "diag-detalle", r.detalle));
    lista.append(item);
  }
  const partes = [crear("h2", "diag-veredicto " + (v.ok ? "ok" : "bad"), v.titulo)];
  if (!v.ok) partes.push(crear("p", "diag-ayuda", AYUDA_NO));
  partes.push(lista);
  if (version) partes.push(crear("p", "diag-nota", "Este navegador: " + version + "."));
  partes.push(crear("p", "diag-nota", "Esta página no pide datos, no inicia sesión y no envía ni guarda nada: sólo revisa lo que tu navegador puede hacer."));
  raiz.replaceChildren(...partes);
  document.title = (v.ok ? "Sí" : "No") + " · Diagnóstico · SIT";
}

pintar();
