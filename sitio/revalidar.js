// Lectura condicional de un archivo con copia en memoria, sin DOM ni red propia: recibe la función de petición (`pedir`) y decide si
// se usa la copia o se baja el archivo de nuevo. Sólo se usa para los renglones del catálogo que dicen `cache: "revalidar"`.
// Reglas (condiciones 1 a 5 del dictamen):
//   1) sin ese campo (o con otro valor) no hay copia ni petición condicional: lo decide `esRevalidable`;
//   2) la copia de este módulo vive en memoria de la pestaña (`crearCopias`) y no usa el almacenamiento del navegador; pero un renglón marcado
//      permite que el navegador guarde el archivo en su caché HTTP de disco (se pide con cache: "no-cache"), así que la marca no va en tableros
//      con clientes, personas o costos, ni en facturación, ventas o inventario de producto terminado;
//   3) la copia sólo se devuelve después de que la petición condicional (con el token de la persona) contestó 304; un error de la
//      petición (401, 403, 404 u otro) se lanza tal cual y nunca devuelve la copia;
//   4) antes de devolver una copia se vuelve a calcular su sha256 y se compara con el del renglón actual; si no cuadra, se descarta
//      y se baja el archivo completo; sin sha256 en el renglón no se usa copia;
//   5) el contador (`crearContador`) cuenta peticiones, bytes pedidos y bytes bajados.

export const VALOR_CACHE = "revalidar";
export const MAX_COPIA = 8 * 1024 * 1024; // bytes: de un archivo mayor no se guarda copia
export const MAX_COPIAS = 16;             // copias en memoria a la vez (la más vieja sale primero)

// ¿Marca el renglón la caché? Sólo el texto exacto "revalidar"; cualquier otro valor (true, 1, "Revalidar", texto largo) o su ausencia, no.
export const esRevalidable = t => !!t && typeof t === "object" && t.cache === VALOR_CACHE;

// Un ETag válido (fuerte o débil, entre comillas, sin caracteres de control): es lo único que se manda de vuelta en If-None-Match.
const ETAG = /^(?:W\/)?"[\x21\x23-\x7E]{0,250}"$/;
export const etagValido = e => typeof e === "string" && ETAG.test(e);

// Las copias de una pestaña: { etag, sello, buf } por clave. Cada llamada crea un almacén nuevo; no hay estado global.
// `forzar(k, true)` marca un archivo cuya última descarga no cuadró con su sello: mientras la marca siga, se pide sin pasar por la caché
// HTTP del navegador (que podría devolver la misma copia dañada). `forzada(k)` la consulta; se quita al guardar una copia buena.
export function crearCopias() {
  const m = new Map(), f = new Set();
  return {
    obtener: k => m.get(k) || null,
    guardar(k, copia) {
      m.delete(k); m.set(k, copia); f.delete(k);
      while (m.size > MAX_COPIAS) m.delete(m.keys().next().value);
    },
    olvidar: k => { m.delete(k); },
    forzar(k, si) { if (si) f.add(k); else f.delete(k); },
    forzada: k => f.has(k),
    vaciar: () => { m.clear(); f.clear(); },
    get tamano() { return m.size; },
  };
}

// bytesPedidos: lo que habría bajado una lectura sin copia (lo que se bajó más lo que se tomó de la copia);
// bytesBajados: lo que de verdad llegó por la red.
export const crearContador = () => ({ peticiones: 0, bytesPedidos: 0, bytesBajados: 0, copiasUsadas: 0, copiasDescartadas: 0 });

const SIN_PERMISO = [401, 403, 404];
const igual = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// pedir(etag, directa): petición con el token de la persona; con `etag` manda If-None-Match (y se pide sin la caché HTTP, para ver el 304).
// Sin `etag` y con `directa` false, quien pide deja que el navegador revalide su propia copia en disco (cache: "no-cache"); con `directa`
// true no se usa la caché HTTP (se pide como siempre). Devuelve { status, headers: { get }, arrayBuffer() } (200 o 304) o lanza el
// error de la petición (con `estado`). clave: identifica el archivo en las copias. esperado: sha256 del renglón.
// sha256(buf): hex. Devuelve { buf, desdeCopia }; el buffer es siempre una copia propia de quien llama.
export async function leerRevalidando({ pedir, clave, copias, esperado, sha256, contador }) {
  const c = contador || crearContador();
  const sello = esperado ? String(esperado).toLowerCase() : null;
  let copia = copias.obtener(clave);
  // la copia sólo vale con un renglón que trae sello y es el de la copia
  if (copia && (!sello || !igual(copia.sello, sello))) { copias.olvidar(clave); copia = null; }
  const bajar = async (etag, directa) => {
    c.peticiones++;
    try { return await pedir(etag, !!directa); }
    catch (e) { if (e && SIN_PERMISO.includes(e.estado)) copias.olvidar(clave); throw e; }
  };
  let r = await bajar(copia ? copia.etag : null, copias.forzada(clave));
  if (r.status === 304) {
    if (copia && igual(await sha256(copia.buf), sello)) {
      c.copiasUsadas++; c.bytesPedidos += copia.buf.byteLength;
      return { buf: copia.buf.slice(0), desdeCopia: true };
    }
    if (copia) c.copiasDescartadas++;
    copias.olvidar(clave);
    r = await bajar(null, true); // sin condición y sin la caché HTTP: el archivo completo
  }
  if (r.status !== 200) {
    const e = new Error("La respuesta no es la esperada (" + r.status + ").");
    e.estado = r.status;
    if (SIN_PERMISO.includes(r.status)) copias.olvidar(clave);
    throw e;
  }
  const buf = await r.arrayBuffer();
  c.bytesBajados += buf.byteLength; c.bytesPedidos += buf.byteLength;
  const etag = r.headers && typeof r.headers.get === "function" ? r.headers.get("ETag") : null;
  // sólo se guarda lo que cuadra con el sello del renglón y trae un ETag usable; si el cuerpo no cuadra, la próxima lectura se pide
  // sin la caché HTTP del navegador (para no recibir otra vez la misma copia dañada)
  const cuadra = !!sello && igual(await sha256(buf), sello);
  if (cuadra && etagValido(etag) && buf.byteLength <= MAX_COPIA) copias.guardar(clave, { etag, sello, buf: buf.slice(0) });
  else copias.olvidar(clave);
  if (sello) copias.forzar(clave, !cuadra);
  return { buf, desdeCopia: false };
}
