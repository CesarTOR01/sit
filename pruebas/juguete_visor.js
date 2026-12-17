// Datos inventados de visor/1 y fragmentos dañados a proposito para la suite de accesibilidad (a11y.prueba.js).
// Todo es de juguete: nombres, cifras y textos no corresponden a nada real.
export const GENERADO = "2026-01-15T12:00:00Z";

// Bloques bien formados: tarjetas (con un valor sin dato), tabla de 50 renglones, grafica de linea, de barras,
// grafica sin datos, texto y un tipo de bloque que el visor no conoce (el visor lo avisa).
export function bloquesBuenos() {
  const filas = [];
  for (let i = 1; i <= 50; i++) filas.push(["C" + String(i).padStart(3, "0"), "Zona " + (i % 5), i * 100.5, ["ok", "warn", "bad"][i % 3]]);
  const meses = ["Ene", "Feb", "Mar", "Abr", "May", "Jun"];
  return [
    {
      tipo: "kpis", titulo: "Resumen", texto: "Texto de apoyo inventado.",
      total: { etiqueta: "Avance", valor: 60, max: 100, formato: "entero", franjas: [{ hasta: 50, estado: "bad", etiqueta: "Bajo" }, { hasta: 80, estado: "warn", etiqueta: "Medio" }, { hasta: 100, estado: "ok", etiqueta: "Alto" }] },
      items: [
        { etiqueta: "Indicador uno", valor: 1250000, meta: 1000000, formato: "moneda_abrev", comparacion: { valor: 1100000, etiqueta: "mes anterior" }, detalle: [{ etiqueta: "Zona A", valor: 700000 }, { etiqueta: "Zona B", valor: 550000, meta: 500000 }] },
        { etiqueta: "Indicador dos", valor: 0.04, meta: 0.03, aceptable: 0.05, sentido: "menor", formato: "pct" },
        { etiqueta: "Indicador tres", valor: null, formato: "entero" },
        { etiqueta: "Indicador cuatro", valor: 90, meta: 100, formato: "entero", nota: "Dato inventado" },
      ],
    },
    { tipo: "linea", titulo: "Tendencia", x: meses, formato: "entero", series: [{ nombre: "Serie A", valores: [1, 2, 3, 2, 4, 5] }, { nombre: "Serie B", valores: [2, 2, 3, 3, 3, 4] }] },
    { tipo: "barras", titulo: "Comparacion", ancho: "completo", x: meses, formato: "entero", series: [{ nombre: "Serie A", valores: [3, 1, 4, 1, 5, 9] }, { nombre: "Serie B", valores: [2, 7, 1, 8, 2, 8] }] },
    { tipo: "linea", titulo: "Sin datos", x: [], series: [] },
    {
      tipo: "tabla", titulo: "Renglones",
      columnas: [{ id: "clave", titulo: "Clave" }, { id: "zona", titulo: "Zona" }, { id: "monto", titulo: "Monto", formato: "moneda" }, { id: "estado", titulo: "Estado", formato: "estado" }],
      filas,
    },
    { tipo: "texto", titulo: "Notas", texto: "Primer parrafo inventado.\n\nSegundo parrafo inventado." },
    { tipo: "mapa-raro", titulo: "Bloque desconocido" },
  ];
}

export const tableroBueno = () => ({ titulo: "Tablero de prueba", subtitulo: "Datos inventados", generado: GENERADO, fuente: "Fuente inventada", sello: "ok", bloques: bloquesBuenos() });
export const tableroVacio = () => ({ titulo: "Tablero vacio", generado: "no es fecha", sello: "no", bloques: [] });

// Catalogo: cuatro tableros de grupos distintos; el ultimo trae un kpi para el mini indicador de la tarjeta.
export const catalogo = () => [
  { id: "ventas-demo", titulo: "Ventas demo", grupo: "Comercial", descripcion: "Descripcion inventada", actualizado: GENERADO },
  { id: "calidad-demo", titulo: "Calidad demo", grupo: "Calidad", actualizado: GENERADO },
  { id: "general-demo", titulo: "General demo", actualizado: GENERADO },
  { id: "finanzas-demo", titulo: "Finanzas demo", grupo: "Finanzas", tipo: "embebido", actualizado: GENERADO, kpi: { etiqueta: "Meta mensual", valor: 80, meta: 100, formato: "entero" } },
];
export const hrefDe = t => "#/t/" + t.id;
export const portal = () => ({ generado: GENERADO, titulo: "Portal inventado", subtitulo: "Datos inventados" });

// CSS de juguete. Cada elemento del arreglo es una linea: los numeros de linea de los hallazgos se cuentan desde 1.
export const CSS_BUENO = [
  ":root { --linea: #ccc; }",
  ".tarjeta { width: 320px; padding: 8px; }",
  ".tabla { min-width: 200px; }",
  ".boton { min-height: 44px; }",
  "a.enlace { min-height: 48px; }",
  ".suave { transition: opacity .2s; }",
  "@media (min-width: 900px) {",
  "  .ancho { width: 800px; }",
  "}",
  "@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }",
].join("\n");

// Siembra: A07 en las lineas 3 y 4; A08 en las lineas 2 y 7 (la 6 esta dentro de un @media con min-width y no cuenta);
// A09 en las lineas 8 y 9 (la 9 queda cubierta por la regla de la linea 11).
export const CSS_DANADO = [
  ":root { --linea: #ccc; }",
  ".panel { width: 480px; max-width: 100%; }",
  ".suave { transition: opacity .2s; }",
  ".parpadea { animation: parpadeo 1s infinite; }",
  "@keyframes parpadeo { from { opacity: 1; } to { opacity: 0; } }",
  "@media (min-width: 900px) { .ancho { width: 800px; } }",
  "@media (max-width: 600px) { .estrecho { min-width: 420px; } }",
  "button.chico { height: 30px; }",
  "a.icono { min-height: 24px; }",
  ".panel p { line-height: 20px; }",
  "@media (pointer: coarse) { a.icono { min-height: 44px; } }",
].join("\n");

// Bloques de visor/1 con un titulo que son solo espacios: el visor lo pinta como encabezado vacio.
export const tableroConTituloVacio = () => ({
  titulo: "Tablero danado", generado: GENERADO, sello: "ok",
  bloques: [{ tipo: "kpis", titulo: "   ", items: [{ etiqueta: "Indicador", valor: 1, meta: 1, formato: "entero" }] }],
});

// Fragmentos de DOM con una falla cada uno. `h` y `s` son las ayudas de comun.js.
export function fragmentosDanados(h, s) {
  const icono = () => h("span", { class: "ico", "aria-hidden": "true" }, s("svg", { viewBox: "0 0 24 24" }, s("path", { d: "M3 3h8v8H3z" })));
  return [
    h("button", { class: "boton", id: "d-boton-icono" }, icono()),
    h("img", { src: "x.png", id: "d-img-sin-alt" }),
    h("img", { src: "y.png", alt: "", id: "d-img-alt-vacio" }),
    h("a", { href: "#/vacio", id: "d-enlace-sin-texto" }, icono()),
    h("button", { class: "boton", tabindex: 3, id: "d-tabindex" }, "Ir"),
    h("div", { role: "grafico", id: "d-rol" }, "Rol inexistente"),
  ];
}

// Lo que la suite debe encontrar en el tablero con titulo vacio mas los fragmentos: una falla de A01, dos de A02, una de A03, A04, A05 y A06.
export const SEMBRADAS = "A01:1,A02:2,A03:1,A04:1,A05:1,A06:1";
