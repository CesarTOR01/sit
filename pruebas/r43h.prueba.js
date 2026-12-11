// Pruebas de la vista del mapa (r43h), sin navegador ni red: node pruebas/r43h.prueba.js
// Contrato geo/1, agregación por mes y por año, escala de cinco tonos, lista equivalente, contornos, la herramienta que los simplifica
// y la estática de la página. Datos inventados. Sólo biblioteca estándar.
import { readFileSync } from "node:fs";
import { ESTADOS_MX, ANIO, TONOS, claveMx, nombreMx, nombrePais, validarGeo, tonosPorCuantiles, agregar, filasLista, textoAlternativo, validarContornos, fmtPesos, fmtPiezas, fmtPct, nombreMes } from "../sitio/mapa.js";
import { crearEjemplo, MESES_EJEMPLO } from "../sitio/ejemplo_geo1.js";
import { simplificarLinea, simplificarAnillo, areaAnillo, trazo, generar, ajustar, estadosDeMexico, estadosDeMexicoConConteo, paisesDelMundo, proyectarMundo, proyectarMexico } from "../herramientas/simplificar_mapas.js";

let ok = 0, mal = 0;
const igual = (a, b, nombre) => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A === B) ok++; else { mal++; console.log("FALLA:", nombre, "\n  obtenido:", A, "\n  esperado:", B); }
};
const leer = r => readFileSync(new URL(r, import.meta.url), "utf8");
const copia = x => JSON.parse(JSON.stringify(x));
const lanza = f => { try { f(); return null; } catch (e) { return e instanceof Error ? e.message : "no es Error"; } };

const MESES = ["2026-01", "2026-02", "2026-03"];
const base = () => ({
  contrato: "geo/1", audiencia: "completa", meses: MESES.slice(),
  mexico: [{ clave: "MX-BCN", mes: "2026-01", importe_centavos: 12500000, piezas: 340 }, { clave: "MX-JAL", mes: "2026-01", importe_centavos: 8300050, piezas: 210 }, { clave: "MX-NLE", mes: "2026-02", importe_centavos: 9100000, piezas: 255 }],
  mundo: [{ clave: "USA", mes: "2026-01", importe_centavos: 4400000, piezas: 120 }, { clave: "GTM", mes: "2026-02", importe_centavos: 1750000, piezas: 40 }],
  sin_asignar: [{ ambito: "mexico", mes: "2026-01", importe_centavos: 300000, piezas: 9 }, { ambito: "mundo", mes: "2026-02", importe_centavos: 120000, piezas: 3 }]
});
const sinPiezas = o => { o.audiencia = "agregada"; for (const l of [o.mexico, o.mundo, o.sin_asignar]) for (const f of l) delete f.piezas; return o; };
const prob = (cambia, op) => { const o = base(); cambia(o); return validarGeo(o, op).problemas; };
const datos = () => validarGeo(base()).datos;
const tonosDe = items => Object.fromEntries([...tonosPorCuantiles(items)]);
const it = (clave, importe_centavos) => ({ clave, importe_centavos });

/* ---- contrato válido ---- */
{
  const r = validarGeo(base());
  igual([r.ok, r.problemas, r.datos.audiencia, r.datos.mexico.length, r.datos.mundo.length, r.datos.sin_asignar.length], [true, [], "completa", 3, 2, 2], "geo/1 completa de ejemplo: válido");
  const a = validarGeo(sinPiezas(base()));
  igual([a.ok, a.datos.audiencia, a.datos.mexico[0].piezas, a.datos.sin_asignar[0].piezas], [true, "agregada", null, null], "geo/1 agregada sin piezas: válido y las piezas quedan en null");
  igual(validarGeo(base(), { audiencia: "completa" }).ok, true, "la audiencia pedida coincide con la del archivo");
  const alias = base(); alias.mexico[1].clave = "MX-CMX";
  igual([validarGeo(alias).ok, validarGeo(alias).datos.mexico[1].clave], [true, "MX-DIF"], "MX-CMX se acepta como alias y se guarda como MX-DIF");
  const dif = base(); dif.mexico[1].clave = "MX-DIF";
  igual([validarGeo(dif).ok, validarGeo(dif).datos.mexico[1].clave], [true, "MX-DIF"], "MX-DIF es la clave canónica de la Ciudad de México");
  igual(validarGeo(Object.assign(base(), { mexico: [], mundo: [], sin_asignar: [] })).ok, true, "sin renglones: válido");
}

/* ---- contrato inválido ---- */
igual(prob(o => { o.contrato = "geo/2"; }), ["el contrato no es geo/1"], "contrato distinto");
igual(prob(o => { o.audiencia = "vendedor"; }), ["audiencia no permitida"], "audiencia que no es completa ni agregada");
igual(prob(o => { o.audiencia = "agregada"; }).includes("la audiencia agregada no trae piezas (mexico[0])"), true, "agregada con piezas: no pasa");
igual(prob(o => { delete o.mexico[0].piezas; }), ["piezas de mexico[0] no es un entero de 0 o más"], "completa sin piezas: no pasa");
igual(prob(() => {}, { audiencia: "agregada" }), ["el archivo es de otra audiencia"], "el archivo es de otra audiencia que la pedida");
igual(prob(o => { o.meses = []; }), ["meses no es una lista con elementos"], "meses vacío");
igual(prob(o => { o.meses = ["2026-13"]; o.mexico = []; o.mundo = []; o.sin_asignar = []; }), ["meses trae valores que no son AAAA-MM"], "mes fuera de rango (13)");
igual(prob(o => { o.meses = ["2026-02", "2026-01"]; o.mexico = []; o.mundo = []; o.sin_asignar = []; }), ["meses no está en orden ni sin repetir"], "meses en desorden");
igual(prob(o => { o.meses = ["2026-01", "2026-01"]; o.mexico = []; o.mundo = []; o.sin_asignar = []; }), ["meses no está en orden ni sin repetir"], "meses repetidos");
igual(prob(o => { o.meses = "2026-01"; o.mexico = []; o.mundo = []; o.sin_asignar = []; }), ["meses no es una lista con elementos"], "meses que no es lista");
igual(prob(o => { o.mexico[0].mes = "2026-04"; }), ["mes de mexico[0] fuera de meses"], "renglón con un mes que no está en meses");
igual(prob(o => { o.mexico[0].mes = "2026/01"; }), ["mes de mexico[0] no es AAAA-MM"], "renglón con mes mal escrito");
for (const [n, v] of [["decimal", 1.5], ["texto", "100"], ["NaN", NaN], ["fuera de rango seguro", 1e21], ["nulo", null]]) {
  igual(prob(o => { o.mexico[0].importe_centavos = v; }), ["importe_centavos de mexico[0] no es un entero de centavos"], "importe inválido: " + n);
}
igual([prob(o => { o.mexico[0].importe_centavos = -5; o.sin_asignar[0].importe_centavos = -1; }), validarGeo(Object.assign(base(), {})).ok], [[], true], "los importes negativos (notas de crédito) son enteros válidos");
igual(prob(o => { o.mexico[0].piezas = 3.5; }), ["piezas de mexico[0] no es un entero de 0 o más"], "piezas decimales");
igual(prob(o => { o.mexico[0].clave = "MX-XXX"; }), ["mexico[0]: clave de estado desconocida"], "clave de estado desconocida");
igual(prob(o => { o.mexico[0].clave = "BCN"; }), ["mexico[0]: clave de estado desconocida"], "clave de estado sin el prefijo MX-");
for (const c of ["usa", "US", "USAA", "U5A", ""]) igual(prob(o => { o.mundo[0].clave = c; }), ["mundo[0]: clave de país desconocida"], "clave de país inválida: " + JSON.stringify(c));
igual(prob(o => { o.mundo[0].clave = "MX-JAL"; }), ["mundo[0]: clave de país desconocida"], "una clave de estado no es un país");
igual(prob(o => { o.mexico[0].clave = "USA"; }), ["mexico[0]: clave de estado desconocida"], "un país no es un estado");
igual(prob(o => { o.mexico.push(copia(o.mexico[0])); }), ["mexico[3]: renglón repetido para esa clave y mes"], "renglón repetido para la misma clave y mes");
igual(prob(o => { o.sin_asignar[0].ambito = "otro"; }), ["sin_asignar[0]: ambito debe ser mexico o mundo"], "sin_asignar con ámbito desconocido");
igual(prob(o => { o.sin_asignar.push(copia(o.sin_asignar[0])); }), ["sin_asignar[2]: renglón repetido para ese ámbito y mes"], "sin_asignar repetido");
igual(prob(o => { o.mexico = "x"; }), ["mexico no es lista"], "mexico que no es lista");
igual(prob(o => { o.sin_asignar = {}; }), ["sin_asignar no es lista"], "sin_asignar que no es lista");
igual([null, [], "x", 5, undefined].map(x => validarGeo(x).problemas), Array(5).fill(["la entrada no es un objeto"]), "entradas que no son objeto");
igual(prob(o => { o.mexico[1] = 5; }), ["mexico[1] no es un objeto"], "un renglón que no es objeto");
{
  const o = base(); o.mexico = Array.from({ length: 25 }, () => ({ clave: "MX-XXX", mes: "2026-01", importe_centavos: 1, piezas: 1 })).map((f, i) => Object.assign(f, { clave: "MX-X" + String(i).padStart(2, "0") }));
  const p = validarGeo(o).problemas;
  igual([p.length, p[20]], [21, "y 5 problemas más"], "los problemas se cortan en 20 con aviso");
}
igual(prob(o => { o.mexico = Array.from({ length: 20001 }, () => ({ clave: "MX-JAL", mes: "2026-01", importe_centavos: 1, piezas: 1 })); }), ["mexico pasa de 20000 renglones"], "más de 20,000 renglones");

/* ---- campos que identifican a una persona, un cliente, un pedido o un código postal ---- */
for (const k of ["cliente", "nombre_cliente", "persona", "pedido", "factura", "codigo_postal", "cp", "CP", "rfc", "vendedor", "correo", "folio", "telefono", "direccion", "usuario", "nombre"]) {
  const p = prob(o => { o.mexico[0][k] = "dato"; });
  igual([p.length, /identifica persona, cliente, pedido o código postal/.test(p[0])], [1, true], "campo prohibido en un renglón: " + k);
}
igual(/identifica persona/.test(prob(o => { o.cliente = "x"; })[0]), true, "campo prohibido en la raíz");
igual(/identifica persona/.test(prob(o => { o.sin_asignar[0].pedido = 1; })[0]), true, "campo prohibido en sin_asignar");
for (const k of ["color", "extra", "x1"]) igual(prob(o => { o.mundo[0][k] = 1; }), ["campo no permitido en mundo: " + k], "campo desconocido que no identifica a nadie: " + k);
{
  const p = prob(o => { o.mexico[0]["cliente ACME SA"] = "ACME SA"; o.mexico[1].nombre_cliente = "ACME SA"; });
  igual([JSON.stringify(p).includes("ACME"), p.length], [false, 2], "el valor del campo prohibido nunca se repite en el mensaje");
}
igual(/identifica persona/.test(validarGeo(Object.assign(base(), { cliente_id: 5 })).problemas[0]), true, "una llave que contiene cliente también se rechaza");

/* ---- agregación por mes y por año ---- */
{
  const d = datos(), e = agregar(d, "mexico", "2026-01");
  const por = Object.fromEntries(e.regiones.filter(r => r.importe_centavos > 0).map(r => [r.clave, [r.importe_centavos, r.piezas, r.tono]]));
  igual(por, { "MX-BCN": [12500000, 340, 3], "MX-JAL": [8300050, 210, 1] }, "enero de México: sumas por estado y sus tonos");
  igual([e.total_centavos, e.total_piezas, e.sin_asignar], [21100050, 559, { importe_centavos: 300000, piezas: 9 }], "enero de México: el total incluye sin asignar");
  const f = agregar(d, "mexico", "2026-02");
  igual([f.regiones.filter(r => r.importe_centavos > 0).map(r => r.clave), f.total_centavos, f.sin_asignar.importe_centavos], [["MX-NLE"], 9100000, 0], "febrero de México: sólo lo de febrero");
  const a = agregar(d, "mexico", ANIO);
  igual([a.regiones.filter(r => r.importe_centavos > 0).map(r => r.clave + ":" + r.importe_centavos), a.total_centavos, a.total_piezas], [["MX-BCN:12500000", "MX-JAL:8300050", "MX-NLE:9100000"], 30200050, 814], "todo el año de México: suma de todos los meses");
  igual(a.regiones.filter(r => r.tono > 0).map(r => r.clave + ":" + r.tono), ["MX-BCN:4", "MX-JAL:1", "MX-NLE:2"], "todo el año de México: tonos por cuantiles");
  igual(a.conteo_tonos, [29, 1, 1, 0, 1, 0], "conteo por tono (el tono 0 son los 29 estados sin facturas)");
  igual(a.regiones.length, 32, "México siempre trae los 32 estados");
  const m = agregar(d, "mundo", ANIO);
  igual([m.regiones.map(r => r.clave + ":" + r.importe_centavos + ":" + r.tono), m.total_centavos, m.total_piezas], [["GTM:1750000:1", "USA:4400000:3"], 6270000, 163], "todo el año del mundo: sólo los países con renglones, en orden de clave");
  igual([agregar(d, "mundo", "2026-02").total_centavos, agregar(d, "mundo", "2026-01").sin_asignar.importe_centavos], [1870000, 0], "mundo por mes: el sin asignar es del ámbito y del mes");
  igual(agregar(d, "mundo", "2026-03").regiones, [], "un mes sin renglones: ninguna región");
}
{
  const d = validarGeo(sinPiezas(base())).datos, e = agregar(d, "mexico", ANIO);
  igual([e.total_piezas, e.sin_asignar.piezas, e.regiones.every(r => r.piezas === null), e.total_centavos], [null, null, true, 30200050], "agregada: sin piezas en ninguna parte y mismos importes");
}
{
  const d = datos(), r1 = agregar(d, "mexico", ANIO), d2 = copia(d); d2.mexico.reverse(); d2.sin_asignar.reverse();
  igual(agregar(d2, "mexico", ANIO), r1, "el orden de los renglones de entrada no cambia nada");
}
igual([lanza(() => agregar(datos(), "mexico", "2026-04")), lanza(() => agregar(datos(), "europa", ANIO)), lanza(() => agregar(null, "mexico", ANIO)), lanza(() => agregar({}, "mexico", ANIO))],
  ["Mes fuera del archivo.", "Ámbito desconocido.", "Datos geo/1 no válidos.", "Datos geo/1 no válidos."], "agregar rechaza mes, ámbito y datos que no son del contrato");
igual(lanza(() => agregar({ audiencia: "completa", meses: ["2026-01", "2026-02"], mexico: [{ clave: "MX-JAL", mes: "2026-01", importe_centavos: Number.MAX_SAFE_INTEGER, piezas: 1 }, { clave: "MX-JAL", mes: "2026-02", importe_centavos: 1, piezas: 1 }], mundo: [], sin_asignar: [] }, "mexico", ANIO)),
  "La suma de importes se sale del rango.", "una suma que pasa del entero seguro lanza Error");
igual(nombrePais("USA"), "Estados Unidos", "nombre de respaldo de un país");
igual([nombrePais("FRA"), nombrePais("FRA", { FRA: "Francia" }), nombrePais("toString", {}), nombreMx("MX-DIF"), nombreMx("MX-ZZZ")], ["FRA", "Francia", "toString", "Ciudad de México", null], "nombres: el de los contornos manda, sin ellos se muestra la clave");
igual([ESTADOS_MX.length, new Set(ESTADOS_MX.map(e => e[0])).size, new Set(ESTADOS_MX.map(e => e[1])).size, ESTADOS_MX.every(e => /^MX-[A-Z]{3}$/.test(e[0]))], [32, 32, 32, true], "32 estados con clave y nombre únicos");
igual([claveMx("MX-DIF"), claveMx("MX-CMX"), claveMx("mx-jal"), claveMx(5), claveMx("constructor")], ["MX-DIF", "MX-DIF", null, null, null], "claveMx: alias MX-CMX, minúsculas y nombres de objeto");

/* ---- escala de tonos ---- */
igual(Object.values(tonosDe(Array.from({ length: 10 }, (_, i) => it("R" + String(i).padStart(2, "0"), (i + 1) * 100)))), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5], "10 importes distintos: dos por tono");
igual(Object.values(tonosDe(Array.from({ length: 5 }, (_, i) => it("R" + i, (i + 1) * 7)))), [1, 2, 3, 4, 5], "5 importes distintos: uno por tono");
igual(Object.values(tonosDe([it("A", 10), it("B", 20), it("C", 30)])), [1, 2, 4], "3 importes: tonos 1, 2 y 4");
igual(Object.values(tonosDe([it("A", 10), it("B", 20)])), [1, 3], "2 importes: tonos 1 y 3");
igual(tonosDe([it("A", 10), it("B", 20), it("C", 20), it("D", 20), it("E", 30), it("F", 40), it("G", 50), it("H", 60), it("I", 70), it("J", 80)]),
  { A: 1, B: 1, C: 1, D: 1, E: 3, F: 3, G: 4, H: 4, I: 5, J: 5 }, "empates: comparten el tono de la primera posición del grupo");
igual(tonosDe([it("A", 5), it("B", 5), it("C", 5)]), { A: 5, B: 5, C: 5 }, "todos iguales: tono 5");
igual(tonosDe([it("A", 5)]), { A: 5 }, "una sola región: tono 5");
igual([tonosDe([]), tonosDe(null), tonosDe([it("A", 0), it("B", -3)]), tonosDe([{ clave: "A" }, null, 5])], [{}, {}, {}, {}], "sin importes positivos no hay tonos");
igual(tonosDe([it("A", 0), it("B", 10), it("C", 20)]), { B: 1, C: 3 }, "el importe cero queda fuera de la escala");
{
  const lista = [it("A", 30), it("B", 10), it("C", 20), it("D", 20), it("E", 50), it("F", 40), it("G", 5), it("H", 70)];
  const a = tonosDe(lista), b = tonosDe(lista.slice().reverse()), c = tonosDe(lista.slice().sort((x, y) => (x.clave < y.clave ? 1 : -1)));
  igual([a, a], [b, c], "el orden de entrada no cambia los tonos (empates estables)");
}
igual(TONOS, 5, "cinco tonos");
{
  const t = tonosPorCuantiles([it("A", 1), it("B", 2), it("C", 3), it("D", 4), it("E", 5), it("F", 6), it("G", 7), it("H", 8), it("I", 9), it("J", 10)]);
  igual([...t.values()].filter(v => v === 1).length, 2, "un tono de 10 importes distintos: dos regiones");
}

/* ---- sin asignar fuera de la escala ---- */
{
  const o = base(); o.sin_asignar[0].importe_centavos = 999999999999;
  const e = agregar(validarGeo(o).datos, "mexico", "2026-01"), e0 = agregar(datos(), "mexico", "2026-01");
  igual([e.regiones.map(r => r.tono), e.conteo_tonos], [e0.regiones.map(r => r.tono), e0.conteo_tonos], "un sin asignar enorme no mueve ningún tono");
  igual([e.regiones.some(r => /asignar/i.test(r.nombre + r.clave)), e.total_centavos, e.sin_asignar.importe_centavos], [false, 12500000 + 8300050 + 999999999999, 999999999999], "sin asignar no es una región, pero cuenta en el total");
}

/* ---- importes negativos (notas de crédito) ---- */
{
  const o = base(); o.mexico[1].importe_centavos = -500000;  // MX-JAL de enero
  const v = validarGeo(o), e = agregar(v.datos, "mexico", "2026-01");
  const por = c => e.regiones.find(r => r.clave === c);
  igual([v.ok, por("MX-JAL").tono, por("MX-BCN").tono, e.total_centavos, e.conteo_tonos], [true, 0, 5, 12300000, [31, 0, 0, 0, 0, 1]], "un importe negativo queda fuera de la escala (tono 0), cuenta con su signo en el total y no mueve los demás tonos");
  const L = filasLista(e);
  igual([L.filas.map(f => f.clave + ":" + f.importe), L.sin_facturas, L.total.importe], [["MX-BCN:$125,000.00", "MX-JAL:-$5,000.00"], 30, "$123,000.00"], "la lista muestra la cifra real con su signo, de más a menos");
  igual(textoAlternativo(e).endsWith("sin importe positivo: 31 estados."), true, "el texto alternativo cuenta los estados sin importe positivo");
  igual([fmtPesos(-1250), fmtPesos(-5), fmtPesos(0), fmtPct(-1, 4), fmtPct(-1, 100000), fmtPct(0, 4)], ["-$12.50", "-$0.05", "$0.00", "-25.0 %", "0.0 %", "0.0 %"], "formato con signo: pesos y porcentajes");
  const n = base(); n.mexico = [{ clave: "MX-JAL", mes: "2026-01", importe_centavos: -10, piezas: 1 }, { clave: "MX-BCN", mes: "2026-01", importe_centavos: -20, piezas: 1 }];
  igual([agregar(validarGeo(n).datos, "mexico", "2026-01").conteo_tonos, agregar(validarGeo(n).datos, "mexico", ANIO).total_centavos], [[32, 0, 0, 0, 0, 0], 299970], "con sólo importes negativos no hay tonos y el total los incluye (-30 + 300,000 de sin asignar)");
}

/* ---- lista equivalente = mapa ---- */
for (const aud of ["completa", "agregada"]) {
  const d = validarGeo(crearEjemplo(aud)).datos;
  for (const [ambito, mes] of [["mexico", ANIO], ["mexico", "2026-03"], ["mundo", ANIO], ["mundo", "2026-05"]]) {
    const res = agregar(d, ambito, mes), L = filasLista(res), con = res.regiones.filter(r => r.importe_centavos !== 0);
    const mismas = L.filas.length === con.length && L.filas.every(f => { const r = res.regiones.find(x => x.clave === f.clave); return r && r.importe_centavos === f.importe_centavos && f.importe === fmtPesos(r.importe_centavos) && f.tono === r.tono && f.nombre === r.nombre; });
    const suma = L.filas.reduce((s, f) => s + f.importe_centavos, 0) + L.sin_asignar.importe_centavos;
    igual([mismas, suma === res.total_centavos, L.sin_facturas === res.regiones.length - con.length, L.total.importe === fmtPesos(res.total_centavos)], [true, true, true, true], "lista equivalente = mapa (" + aud + ", " + ambito + ", " + mes + ")");
  }
}
{
  const L = filasLista(agregar(validarGeo(crearEjemplo("completa")).datos, "mexico", ANIO));
  igual([L.filas.every((f, i) => i === 0 || L.filas[i - 1].importe_centavos >= f.importe_centavos), L.filas.every(f => typeof f.piezas === "string"), typeof L.total.piezas], [true, true, "string"], "la lista va de más a menos y la completa trae piezas");
  const A = filasLista(agregar(validarGeo(crearEjemplo("agregada")).datos, "mexico", ANIO));
  igual([A.filas.every(f => f.piezas === null), A.total.piezas, A.sin_asignar.piezas], [true, null, null], "la agregada no trae piezas en la lista");
}
{
  const c = validarGeo(crearEjemplo("completa")).datos, a = validarGeo(crearEjemplo("agregada")).datos;
  igual(agregar(c, "mundo", ANIO).regiones.map(r => [r.clave, r.importe_centavos, r.tono]), agregar(a, "mundo", ANIO).regiones.map(r => [r.clave, r.importe_centavos, r.tono]), "las dos audiencias del ejemplo traen las mismas cifras de importe");
}

/* ---- formato ---- */
igual([fmtPesos(0), fmtPesos(5), fmtPesos(100), fmtPesos(1234567), fmtPesos(999)], ["$0.00", "$0.05", "$1.00", "$12,345.67", "$9.99"], "importes en pesos desde centavos enteros");
igual([fmtPiezas(0), fmtPiezas(999), fmtPiezas(1000), fmtPiezas(1234567)], ["0", "999", "1,000", "1,234,567"], "piezas con miles");
igual([fmtPct(1, 3), fmtPct(2, 3), fmtPct(1, 2), fmtPct(0, 5), fmtPct(5, 0), fmtPct(5, 5), fmtPct(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), fmtPct(1, 8)], ["33.3 %", "66.7 %", "50.0 %", "0.0 %", "0.0 %", "100.0 %", "100.0 %", "12.5 %"], "porcentajes con un decimal, sin flotantes");
igual([nombreMes(ANIO), nombreMes("2026-01"), nombreMes("2026-11"), nombreMes("x")], ["Todo el año", "Enero 2026", "Noviembre 2026", "x"], "nombres de mes");
{
  const d = base(); d.mexico = [];
  ["MX-AGU", "MX-BCN", "MX-BCS", "MX-CAM", "MX-CHP"].forEach((c, i) => d.mexico.push({ clave: c, mes: "2026-01", importe_centavos: (i + 1) * 1000, piezas: 1 }));
  const res = agregar(validarGeo(d).datos, "mexico", ANIO);
  igual(textoAlternativo(res), "Mapa de México por estado, pintado según lo facturado en todo el año. tono 5 (más): 1 estado; tono 4: 1 estado; tono 3: 1 estado; tono 2: 1 estado; tono 1 (menos): 1 estado; sin importe positivo: 27 estados.", "texto alternativo con el conteo exacto por tono");
  const res2 = agregar(validarGeo(d).datos, "mexico", "2026-01");
  igual(textoAlternativo(res2).startsWith("Mapa de México por estado, pintado según lo facturado en enero 2026. "), true, "el texto alternativo nombra el mes");
  igual(res.conteo_tonos.reduce((s, x) => s + x, 0), 32, "el conteo por tono suma los 32 estados");
}
{
  const res = agregar(datos(), "mundo", ANIO);
  igual(textoAlternativo(res), "Mapa del mundo por país, pintado según lo facturado en todo el año. tono 5 (más): 0 países; tono 4: 0 países; tono 3: 1 país; tono 2: 0 países; tono 1 (menos): 1 país.", "texto alternativo del mundo: sin renglón de sin facturas cuando no hay");
}

/* ---- datos de ejemplo ---- */
for (const aud of ["completa", "agregada"]) {
  const r = validarGeo(crearEjemplo(aud), { audiencia: aud });
  igual([r.ok, r.problemas, r.datos.meses.length], [true, [], MESES_EJEMPLO.length], "ejemplo " + aud + ": cumple geo/1");
}
igual(JSON.stringify(crearEjemplo("completa")) === JSON.stringify(crearEjemplo("completa")), true, "el ejemplo es determinista");
{
  const d = validarGeo(crearEjemplo("completa")).datos, e = agregar(d, "mexico", ANIO);
  igual([e.regiones.filter(r => r.importe_centavos === 0).length > 0, e.regiones.filter(r => r.tono === 5).length > 0, e.sin_asignar.importe_centavos > 0, e.total_centavos === d.mexico.reduce((s, f) => s + f.importe_centavos, 0) + d.sin_asignar.filter(f => f.ambito === "mexico").reduce((s, f) => s + f.importe_centavos, 0)], [true, true, true, true], "el ejemplo tiene estados en gris, un tono más alto, sin asignar y totales que cuadran");
}

/* ---- contornos ---- */
const contorno = (ambito, cambia) => { const c = { w: 1000, h: 500, regiones: ambito === "mexico" ? [{ clave: "MX-JAL", nombre: "Jalisco", d: "M0 0L10 0L10 10Z" }] : [{ clave: "USA", nombre: "Estados Unidos", d: "M0 0L10.5 0L10 -10Z" }] }; if (cambia) cambia(c); return validarContornos(c, ambito); };
igual([contorno("mexico").ok, contorno("mundo").ok], [true, true], "contornos válidos de México y del mundo");
igual(contorno("mexico", c => { c.regiones[0].clave = "MX-CMX"; }).datos.regiones[0].clave, "MX-DIF", "contornos: MX-CMX se normaliza a MX-DIF");
for (const [n, f] of [["w fuera de rango", c => { c.w = 50; }], ["h fuera de rango", c => { c.h = 9000; }], ["sin regiones", c => { c.regiones = []; }], ["regiones que no es lista", c => { c.regiones = {}; }],
  ["región sin d", c => { delete c.regiones[0].d; }], ["clave de estado desconocida", c => { c.regiones[0].clave = "MX-XXX"; }], ["trazo con curvas", c => { c.regiones[0].d = "M0 0C1 1 2 2 3 3Z"; }],
  ["trazo con etiqueta", c => { c.regiones[0].d = "M0 0L1 1Z<script>"; }], ["trazo enorme", c => { c.regiones[0].d = "M" + "1 ".repeat(40000) + "Z"; }], ["clave repetida", c => { c.regiones.push(copia(c.regiones[0])); }]]) {
  igual(contorno("mexico", f).ok, false, "contornos inválidos: " + n);
}
igual(contorno("mundo", c => { c.regiones[0].clave = "usa"; }).ok, false, "contornos del mundo: clave que no es ISO de 3 letras mayúsculas");
igual([validarContornos(null, "mexico").ok, validarContornos([], "mundo").ok, validarContornos("x", "mexico").ok], [false, false, false], "contornos que no son objeto");
igual(validarContornos({ w: 1000, h: 500, regiones: Array.from({ length: 401 }, (_, i) => ({ clave: "A" + i, nombre: "x", d: "M0 0Z" })) }, "mundo").ok, false, "contornos con más de 400 regiones");

/* ---- la herramienta que simplifica los contornos ---- */
{
  const recta = Array.from({ length: 11 }, (_, i) => [i, 0]);
  igual(simplificarLinea(recta, 0.1), [[0, 0], [10, 0]], "simplificar: una recta queda en sus dos extremos");
  igual(simplificarLinea([[0, 0], [5, 3], [10, 0]], 0.1).length, 3, "simplificar: una esquina que pasa de la tolerancia se conserva");
  igual(simplificarLinea([[0, 0], [5, 0.2], [10, 0]], 0.5).length, 2, "simplificar: una desviación menor que la tolerancia se descarta");
  igual(simplificarLinea([[0, 0], [1, 1]], 5), [[0, 0], [1, 1]], "simplificar: dos puntos se quedan");
  const cuadro = [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10], [5, 10], [0, 10], [0, 5], [0, 0]];
  const s = simplificarAnillo(cuadro, 0.1);
  igual([s.length, s[0], s[s.length - 1], areaAnillo(s)], [5, [0, 0], [0, 0], 100], "simplificar un anillo: un cuadrado con puntos de más queda en sus 4 esquinas y cerrado");
  igual(areaAnillo([[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]]), 12, "área de un anillo");
  igual(trazo([[[0, 0], [10.04, 0], [10.06, 10], [0, 0]]]), "M0 0L10 0L10.1 10Z", "el trazo redondea a un decimal y cierra");
  const grande = [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]], chico = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4], [0.1, 0.1]];
  const r = generar({ regiones: [{ clave: "A", nombre: "A", anillos: [grande[0], chico] }] }, 0.01, 1);
  igual([r.length, (r[0].d.match(/M/g) || []).length], [1, 1], "generar descarta los islotes que no llegan al área mínima y conserva el mayor");
  const solo = generar({ regiones: [{ clave: "B", nombre: "B", anillos: [chico] }] }, 0.01, 1);
  igual([solo.length, (solo[0].d.match(/M/g) || []).length], [1, 1], "generar conserva el anillo más grande aunque sea menor que el área mínima");
}
const cuadroGeo = (lon, lat, p) => ({ type: "Feature", properties: p, geometry: { type: "Polygon", coordinates: [[[lon, lat], [lon + 1, lat], [lon + 1, lat + 1], [lon, lat + 1], [lon, lat]]] } });
const estadosGeo = (quitar = 0, cambia) => ({ type: "FeatureCollection", features: ESTADOS_MX.slice(quitar).map((e, i) => cuadroGeo(-110 + (i % 8) * 2, 15 + Math.floor(i / 8) * 2, Object.assign({ adm0_a3: "MEX", iso_a2: "MX", iso_3166_2: e[0], name: e[1] }, cambia ? cambia(e, i) : {}))) });
{
  const e = estadosDeMexico(estadosGeo());
  igual([e.length, e.map(x => x.clave)], [32, ESTADOS_MX.map(x => x[0])], "estadosDeMexico: los 32 estados en el orden de la lista");
  igual(estadosDeMexico(estadosGeo(0, x => (x[0] === "MX-DIF" ? { iso_3166_2: "MX-CMX" } : {}))).filter(x => x.clave === "MX-DIF").length, 1, "estadosDeMexico: MX-CMX se reconoce como MX-DIF");
  igual(estadosDeMexicoConConteo(estadosGeo()).ignoradas, 0, "estadosDeMexico: con los 32 estados no se ignora nada");
  {
    const g = estadosGeo(); g.features.push(cuadroGeo(-100, 30, { adm0_a3: "MEX", iso_a2: "MX", iso_3166_2: "MX-X01~", name: "Entidad que no es estado" }));
    const r = estadosDeMexicoConConteo(g);
    igual([r.estados.length, r.ignoradas, r.estados.map(x => x.clave).includes("MX-X01~")], [32, 1, false], "estadosDeMexico: una entidad con clave que no cumple MX-AAA se ignora, se cuenta y no entra al mapa");
    g.features.push(cuadroGeo(-100, 32, { adm0_a3: "MEX", iso_a2: "MX", iso_3166_2: "MX-ab", name: "Otra" }), cuadroGeo(-98, 32, { adm0_a3: "MEX", iso_a2: "MX", iso_3166_2: null, name: "Nada", name_es: "Nada" }));
    igual(estadosDeMexicoConConteo(g).ignoradas, 3, "estadosDeMexico: también se ignoran la clave en minúsculas y la entidad sin clave ni nombre conocido");
  }
  igual(estadosDeMexico(estadosGeo(0, x => ({ iso_3166_2: null, name: x[0] === "MX-MEX" ? "México" : x[1], name_es: undefined }))).length, 32, "estadosDeMexico: sin iso_3166_2 se reconoce por el nombre");
  igual(/32 estados.*10m/.test(lanza(() => estadosDeMexico(estadosGeo(1)))), true, "estadosDeMexico: con 31 estados lanza Error y dice dónde están (escala 10m)");
  igual(/32 estados/.test(lanza(() => estadosDeMexico({ type: "FeatureCollection", features: [cuadroGeo(0, 0, { adm0_a3: "USA", iso_a2: "US", iso_3166_2: "US-CA", name: "California" })] }))), true, "estadosDeMexico: un archivo sin estados de México (como el de 50m) lanza Error");
  igual(/32 estados.*1 entidades ignoradas/.test(lanza(() => estadosDeMexico(estadosGeo(0, (x, i) => (i === 3 ? { iso_3166_2: null, name: "Nada", name_es: "Nada" } : {}))))), true, "estadosDeMexico: un estado que no se reconoce se ignora y, al faltar uno, lanza Error con la cuenta");
}
{
  const mundo = { type: "FeatureCollection", features: [cuadroGeo(0, 0, { ISO_A3: "FRA", NAME: "France", NAME_ES: "Francia" }), cuadroGeo(2, 0, { ISO_A3: "-99", ISO_A3_EH: "NOR", NAME: "Norway" }), cuadroGeo(4, 0, { ISO_A3: "-99", ISO_A3_EH: "-99", ADM0_A3: "XKX", NAME: "Kosovo" }),
    cuadroGeo(6, 0, { ISO_A3: "ATA", NAME: "Antarctica" }), cuadroGeo(8, 0, { ISO_A3: "-99", ISO_A3_EH: "-99", ADM0_A3: "-99", NAME: "Nada" })] };
  const p = paisesDelMundo(mundo);
  igual(p.map(x => [x.clave, x.nombre]), [["FRA", "Francia"], ["NOR", "Norway"], ["XKX", "Kosovo"]], "paisesDelMundo: ISO_A3 y, si no sirve, ISO_A3_EH o ADM0_A3; sin Antártida ni sin clave");
  const m = proyectarMundo(p);
  igual([m.w, m.h, m.regiones[0].anillos[0][0].map(Math.round)], [1000, 395, [500, 233]], "proyectarMundo: 1000 de ancho, alto de 58°S a 84°N");
  const x = proyectarMexico(estadosDeMexico(estadosGeo()));
  igual([x.w, x.h > 100, x.regiones.every(r => r.anillos.every(a => a.every(q => q[0] >= -0.001 && q[0] <= 1000.001 && q[1] >= -0.001 && q[1] <= x.h + 0.001)))], [1000, true, true], "proyectarMexico: todo cae dentro del lienzo de 1000 de ancho");
}
{
  // un polígono con miles de puntos: la tolerancia sube hasta caber en el tope
  const anillo = Array.from({ length: 3000 }, (_, i) => [Math.cos(i / 3000 * 2 * Math.PI) * 100 + 200 + Math.sin(i * 7) * 0.05, Math.sin(i / 3000 * 2 * Math.PI) * 100 + 200]);
  anillo.push(anillo[0]);
  const proy = { w: 1000, h: 500, regiones: [{ clave: "USA", nombre: "Estados Unidos", anillos: [anillo] }] };
  const r = ajustar(proy, 300);
  igual([r.bytes < 300, r.salida.tolerancia > 0.2, r.salida.regiones.length, validarContornos(r.salida, "mundo").ok], [true, true, 1, true], "ajustar: baja del tope subiendo la tolerancia y el resultado pasa la validación de contornos");
  const suelto = ajustar(proy, 1000000);
  igual([suelto.salida.tolerancia, suelto.salida.fuente, suelto.salida.licencia], [0.2, "Natural Earth (naturalearthdata.com)", "Dominio público"], "ajustar: con tope holgado se queda en la tolerancia inicial y declara fuente y licencia");
  igual(/tope/.test(lanza(() => ajustar(proy, 10))), true, "ajustar: un tope imposible lanza Error");
  const mx = proyectarMexico(estadosDeMexico(estadosGeo()));
  igual(validarContornos(ajustar(mx, 20000).salida, "mexico").ok, true, "los 32 estados simplificados pasan la validación de contornos");
}

/* ---- estática de la página ---- */
const html = leer("../sitio/mapa.html"), mapa = leer("../sitio/mapa.js"), pag = leer("../sitio/mapa_pagina.js"), ej = leer("../sitio/ejemplo_geo1.js"), css = leer("../sitio/estilo.css"), herr = leer("../herramientas/simplificar_mapas.js");
const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html) || [])[1] || "";
const directiva = nombre => { const d = csp.split(";").map(s => s.trim()).find(s => s.startsWith(nombre + " ")); return d ? d.slice(nombre.length + 1).split(/\s+/) : null; };
igual([directiva("default-src"), directiva("script-src"), directiva("style-src"), directiva("connect-src"), directiva("img-src"), directiva("base-uri"), directiva("form-action")], [["'self'"], ["'self'"], ["'self'"], ["'self'"], ["'self'", "data:"], ["'none'"], ["'none'"]], "CSP: todo del propio sitio, como las demás páginas");
igual(/unsafe-inline|unsafe-eval/.test(csp), false, "CSP: ni 'unsafe-inline' ni 'unsafe-eval'");
igual(/<script(?![^>]*\bsrc=)[^>]*>/.test(html) || /\son[a-z]+\s*=|\sstyle\s*=|<style[\s>]/.test(html), false, "la página: sin script, manejador ni style en línea");
igual([...html.matchAll(/<script[^>]*>/g)].map(m => m[0]), ['<script type="module" src="mapa_pagina.js">'], "un solo script, de módulo y del propio sitio");
const sinNs = t => t.replace("http://www.w3.org/2000/svg", "");
igual(/https?:\/\//.test(sinNs(html + mapa + pag + ej + herr)), false, "ninguna dirección absoluta (salvo el espacio de nombres del dibujo)");
igual(/innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write|window\.open|XMLHttpRequest|WebSocket|sendBeacon|blob:/.test(mapa + pag + ej), false, "sin HTML crudo, eval, ventanas, blob ni otras salidas de red");
igual(/localStorage|sessionStorage|document\.cookie|indexedDB/.test(mapa + pag + ej + html), false, "la página y sus módulos no guardan nada en el navegador");
igual([(pag.match(/fetch\(/g) || []).length, /fetch\(a\.archivo, \{ cache: "no-store" \}\)/.test(pag), AMBITOS_ARCHIVOS()], [1, true, ["mapas/mapa_mexico.json", "mapas/mapa_mundo.json"]], "una sola lectura de red, de archivos propios y sin caché");
function AMBITOS_ARCHIVOS() { return [...pag.matchAll(/archivo: "([^"]*)"/g)].map(m => m[1]); }
igual(pag.match(/^import .* from "(.*)";$/gm).map(l => /from "(.*)"/.exec(l)[1]), ["./mapa.js", "./ejemplo_geo1.js", "./tema.js"], "la página sólo importa mapa.js, ejemplo_geo1.js y tema.js");
igual([mapa.includes("import "), /^import .* from "(.*)";$/m.exec(ej)[1]], [false, "./mapa.js"], "mapa.js no importa nada y el ejemplo sólo importa mapa.js");
igual(/\bdocument\b|\bwindow\b|\bnavigator\b|\blocation\b/.test(mapa), false, "mapa.js no toca el DOM");
igual(/password|secret|token|apikey|bearer|@[A-Za-z0-9.-]+\.[a-z]{2,}|sharepoint|microsoft/i.test(html + mapa + pag + ej + herr), false, "sin credenciales, correos, rutas ni dominios de la empresa");
igual([/tabindex: "0"/.test(pag), /role: "button"/.test(pag), /e\.key === "Enter" \|\| e\.key === " "/.test(pag), /e\.key === "Escape"/.test(pag), /"aria-label": textoRegion\(res, r\)/.test(pag), /"aria-label": textoAlternativo\(res\)/.test(pag)],
  [true, true, true, true, true, true], "teclado y lector de pantalla: cada región se enfoca, Enter y espacio la abren, Escape la suelta, y lleva su texto");
igual([/aria-live", "polite"/.test(pag), /setAttribute\("role", "status"\)/.test(pag), /setAttribute\("role", "alert"\)/.test(pag)], [true, true, true], "región viva para la cifra y alerta si los contornos no cargan");
igual(/No se pudo cargar el dibujo del mapa\. La lista de abajo sigue funcionando\./.test(pag), true, "si los contornos fallan la lista sigue funcionando y se avisa");
igual([/replaceChildren/.test(pag), /textContent/.test(pag) || /crear = /.test(pag)], [true, true], "la página dibuja con createElement y textContent");
igual(/<h1>Mapa de facturación<\/h1>/.test(html) && /<noscript>/.test(html) && /<html lang="es">/.test(html) && /name="viewport"/.test(html), true, "título, aviso sin JavaScript, idioma y ancho para el teléfono");
igual([...html.matchAll(/(?:src|href)="([^"]*)"/g)].map(m => m[1]).filter(u => !/^(marca\/|estilo\.css$|mapa_pagina\.js$)/.test(u)), [], "la página sólo referencia sus propios archivos");
{
  const bloque = css.slice(css.indexOf("/* mapa de facturación"));
  igual(bloque.length > 1500 && !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(bloque), true, "estilo.css: el mapa usa sólo los tokens del tema");
  igual(/gradient\(|box-shadow|text-shadow|backdrop|blur\(|@keyframes|animation:|transition:/i.test(bloque), false, "estilo.css: el mapa no lleva degradados, sombras, desenfoques ni animaciones");
  igual(/\.geo-campo select \{[^}]*min-height: 44px/.test(bloque) && /\.geo-lista button \{[^}]*min-height: 44px/.test(bloque) && /\.geo-sin \{[^}]*min-height: 56px/.test(bloque), true, "estilo.css: selectores, botones de la lista y mosaico con zona de toque de 44 px o más");
  igual(/\.geo-reg:focus-visible, \.geo-reg\.sel \{/.test(bloque) && /\.geo-reg\.t5 \{ fill: var\(--mapa-t5\); \}/.test(bloque.replace(/\n/g, " ")), true, "estilo.css: foco visible, selección y cinco tonos");
  igual(/@media \(max-width: 480px\)/.test(bloque), true, "estilo.css: regla para 375 px");
  const raiz = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  const oscuro = css.slice(css.indexOf(':root[data-theme="dark"]'), css.indexOf("}", css.indexOf(':root[data-theme="dark"]')));
  const sistema = css.slice(css.indexOf(':root:not([data-theme="light"])'), css.indexOf("}", css.indexOf(':root:not([data-theme="light"])')));
  const tokens = ["t1", "t2", "t3", "t4", "t5", "sin", "borde", "borde-sin"];
  const valor = (b, t) => { const m = new RegExp("--mapa-" + t + ":\\s*(#[0-9a-fA-F]{6})").exec(b); return m ? m[1].toLowerCase() : null; };
  igual([raiz, oscuro, sistema].map(b => tokens.map(t => valor(b, t) !== null).every(Boolean)), [true, true, true], "estilo.css: los ocho tokens del mapa están en el tema claro y en los dos bloques oscuros");
  igual(tokens.map(t => valor(oscuro, t)), tokens.map(t => valor(sistema, t)), "estilo.css: el tema oscuro por elección y por sistema traen los mismos tonos");
  igual(tokens.map(t => valor(raiz, t) !== valor(oscuro, t)).every(Boolean), true, "estilo.css: el tema oscuro cambia cada tono del claro");
  const usados = [...new Set([...bloque.matchAll(/var\(--mapa-([a-z0-9-]+)\)/g)].map(m => m[1]))].sort();
  igual(usados.every(t => tokens.includes(t)), true, "estilo.css: todo token del mapa que se usa está definido");
}
igual([/process\.exit|console\.error/.test(herr), /readFileSync|writeFileSync|mkdirSync/.test(herr), /\bfetch\(|http|child_process|eval\(/.test(herr.replace(/naturalearthdata\.com/g, ""))], [true, true, false], "la herramienta sólo lee y escribe archivos locales, sin red ni procesos");
igual(/--tope/.test(herr) && /150000/.test(herr) && /Dominio público/.test(herr), true, "la herramienta declara el tope de 150 KB, la fuente y la licencia");

console.log(ok + " de " + (ok + mal) + " casos correctos");
if (mal) process.exitCode = 1;
