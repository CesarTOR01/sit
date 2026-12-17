// DOM de juguete minimo para recorrer las vistas del visor sin navegador ni red.
// Cubre lo que usan comun.js (h, s) y las vistas: crear elementos y texto, atributos, hijos, eventos y unas propiedades simples.
// No es un DOM completo: no calcula estilos, no mide, no ejecuta eventos por si solo.
export const NS_HTML = "http://www.w3.org/1999/xhtml";
export const NS_SVG = "http://www.w3.org/2000/svg";

export class Texto {
  constructor(t) { this.nodeType = 3; this.data = String(t); this.parentNode = null; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

function aNodo(doc, n) {
  if (n && n.nodeType) return n;
  return new Texto(n);
}

export class Elemento {
  constructor(nombre, ns, doc) {
    this.nodeType = 1;
    this.localName = String(nombre);
    this.namespaceURI = ns;
    this.tagName = ns === NS_HTML ? String(nombre).toUpperCase() : String(nombre);
    this.attributes = Object.create(null);
    this.childNodes = [];
    this.parentNode = null;
    this.ownerDocument = doc;
    this.escuchas = [];
    this.style = {};
    this.value = "";
    this.offsetWidth = 0;
    this.offsetHeight = 0;
    this.reemplazado = false;
  }

  get children() { return this.childNodes.filter(n => n.nodeType === 1); }

  get className() { const v = this.attributes.class; return v === undefined ? "" : v; }
  set className(v) { this.setAttribute("class", v); }

  get classList() {
    const clases = this.className.split(/\s+/).filter(Boolean);
    return { contains: c => clases.includes(c) };
  }

  get textContent() { return this.childNodes.map(n => n.textContent).join(""); }
  set textContent(v) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    if (String(v) !== "") this.append(String(v));
  }

  get hidden() { return "hidden" in this.attributes; }
  set hidden(v) { if (v) this.setAttribute("hidden", ""); else this.removeAttribute("hidden"); }

  get open() { return "open" in this.attributes; }
  set open(v) { if (v) this.setAttribute("open", ""); else this.removeAttribute("open"); }

  setAttribute(n, v) { this.attributes[String(n)] = String(v); }
  getAttribute(n) { return String(n) in this.attributes ? this.attributes[String(n)] : null; }
  hasAttribute(n) { return String(n) in this.attributes; }
  removeAttribute(n) { delete this.attributes[String(n)]; }

  append(...nodos) {
    for (const crudo of nodos) {
      const n = aNodo(this.ownerDocument, crudo);
      if (n.parentNode) n.parentNode.quitar(n);
      n.parentNode = this;
      this.childNodes.push(n);
    }
  }

  quitar(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
  }

  replaceChildren(...nodos) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    this.reemplazado = true;
    this.append(...nodos);
  }

  contains(otro) {
    for (let n = otro; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  addEventListener(tipo, fn) { this.escuchas.push({ tipo, fn }); }
  removeEventListener(tipo, fn) { this.escuchas = this.escuchas.filter(e => e.tipo !== tipo || e.fn !== fn); }

  // Solo selectores de una clase (.x) o de una etiqueta (x).
  querySelectorAll(sel) {
    const esClase = sel.startsWith(".");
    const clave = esClase ? sel.slice(1) : sel;
    const hallados = [];
    const bajar = e => {
      for (const n of e.childNodes) {
        if (n.nodeType !== 1) continue;
        if (esClase ? n.classList.contains(clave) : n.localName === clave) hallados.push(n);
        bajar(n);
      }
    };
    bajar(this);
    return hallados;
  }
}

export function crearDocumento() {
  const doc = {
    nodeType: 9,
    escuchas: [],
    createElement(t) { return new Elemento(String(t).toLowerCase(), NS_HTML, doc); },
    createElementNS(ns, t) { return new Elemento(String(t), ns, doc); },
    createTextNode(t) { return new Texto(t); },
    addEventListener(tipo, fn) { doc.escuchas.push({ tipo, fn }); },
    removeEventListener(tipo, fn) { doc.escuchas = doc.escuchas.filter(e => e.tipo !== tipo || e.fn !== fn); },
  };
  return doc;
}

// Deja `document` y `ResizeObserver` como globales (lo que comun.js y graficas.js esperan).
// El observador de juguete avisa una sola vez, al observar, con un ancho fijo.
export function instalar(anchoObservado = 600) {
  const doc = crearDocumento();
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    constructor(fn) { this.fn = fn; }
    observe() { this.fn([{ contentRect: { width: anchoObservado } }]); }
    disconnect() {}
  };
  return doc;
}

// Convierte texto HTML en un arbol de juguete (para las paginas .html del sitio). Ignora comentarios, doctype y el
// contenido de script y style. Las etiquetas sin cierre (img, input, meta, link, br, hr) no tienen hijos.
const VACIAS = new Set(["img", "input", "meta", "link", "br", "hr", "source", "area", "base", "col", "wbr"]);

export function analizarHtml(texto, doc) {
  const raiz = new Elemento("raiz", NS_HTML, doc);
  const pila = [raiz];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</gi;
  let m;
  while ((m = re.exec(texto)) !== null) {
    const cima = pila[pila.length - 1];
    if (m[1]) {
      const nombre = m[1].toLowerCase();
      for (let i = pila.length - 1; i > 0; i--) {
        if (pila[i].localName === nombre) { pila.length = i; break; }
      }
    } else if (m[2]) {
      const nombre = m[2].toLowerCase();
      const e = new Elemento(nombre, NS_HTML, doc);
      const ar = /([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let a;
      while ((a = ar.exec(m[3])) !== null) {
        const v = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : "";
        e.setAttribute(a[1].toLowerCase(), v);
      }
      cima.append(e);
      if (nombre === "script" || nombre === "style") {
        const cierre = texto.indexOf("</" + nombre, re.lastIndex);
        re.lastIndex = cierre < 0 ? texto.length : cierre;
      } else if (!VACIAS.has(nombre) && !/\/\s*$/.test(m[3])) {
        pila.push(e);
      }
    } else if (m[4] !== undefined) {
      if (m[4].trim() !== "") cima.append(m[4]);
    }
  }
  return raiz;
}
