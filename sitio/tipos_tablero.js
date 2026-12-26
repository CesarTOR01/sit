// Tipos de tablero del catálogo (visor/1) y a qué página abre cada uno. Módulo sin DOM, red ni almacenamiento.
//   datos     se pinta en la portada (index.html)
//   embebido  se abre en ver.html, en un marco aislado
//   consulta  se abre en consulta.html
// Un tipo ausente o desconocido no abre página: nunca se trata como embebido.

export const TIPOS = ["datos", "embebido", "consulta"];

const PAGINAS = { embebido: "ver.html", consulta: "consulta.html" };

// La página que abre un tablero de ese tipo, o null si no abre página propia.
export const paginaDe = tipo => typeof tipo === "string" && Object.prototype.hasOwnProperty.call(PAGINAS, tipo) ? PAGINAS[tipo] : null;

// Verdadero si un tablero de ese tipo se abre en una página propia en vez de pintarse en la portada.
export const abreEnPagina = tipo => paginaDe(tipo) !== null;
