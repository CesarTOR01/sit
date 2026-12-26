"""Pruebas de herramientas/bajar_motor.py sin red: la función de bajada se sustituye. Uso: py pruebas/bajar_motor.prueba.py"""
import hashlib
import importlib.util
import os
import sys
import tempfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("bm", os.path.join(RAIZ, "herramientas", "bajar_motor.py"))
bm = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(bm)

total = fallas = 0


def comprobar(condicion, nombre):
    global total, fallas
    total += 1
    if not condicion:
        fallas += 1
        print("FALLA: " + nombre)


A, B = "duckdb-eh.wasm", "parquet.duckdb_extension.wasm"
BUENOS = {A: b"\x00asm motor", B: b"\x00asm extension"}


def carpeta(renglones=None):
    d = tempfile.mkdtemp()
    renglones = BUENOS if renglones is None else renglones
    with open(os.path.join(d, "SHA256.txt"), "w", encoding="utf-8", newline="\n") as f:
        for n, datos in renglones.items():
            f.write("%s  %s\n" % (hashlib.sha256(datos).hexdigest(), n))
    return d


def falso(cambios=None):
    pedidos = []

    def f(url):
        pedidos.append(url)
        nombre = url.rsplit("/", 1)[-1]
        r = (cambios or {}).get(nombre, BUENOS[nombre])
        if isinstance(r, Exception):
            raise r
        return r
    return f, pedidos


def escritos(d):
    return sorted(x for x in os.listdir(d) if x != "SHA256.txt")


d = carpeta()
f, pedidos = falso()
comprobar(bm.principal(d, f) == 0, "bytes correctos: termina en 0")
comprobar(escritos(d) == [A, B], "bytes correctos: escribe los dos y no deja parciales")
comprobar(open(os.path.join(d, A), "rb").read() == BUENOS[A], "bytes correctos: contenido")
comprobar(sorted(pedidos) == sorted(bm.ORIGEN.values()), "sólo pide las dos direcciones fijas")

for nombre, cambios in (("primer archivo distinto", {A: b"otro"}), ("segundo archivo distinto", {B: b"otro"}),
                        ("un byte de más", {A: BUENOS[A] + b"!"}), ("sin red", {B: OSError("sin red")}),
                        ("respuesta vacía", {A: b""})):
    d = carpeta()
    f, _ = falso(cambios)
    comprobar(bm.principal(d, f) == 1, nombre + ": termina en 1")
    comprobar(escritos(d) == [], nombre + ": no escribe ninguno")

d = carpeta({A: BUENOS[A]})
f, _ = falso()
comprobar(bm.principal(d, f) == 1 and escritos(d) == [], "sin renglón en SHA256.txt: termina en 1 y no escribe")
comprobar(bm.principal(tempfile.mkdtemp(), falso()[0]) == 1, "sin SHA256.txt: termina en 1")

tope = bm.TOPE
bm.TOPE = 4
d = carpeta()
comprobar(bm.principal(d, falso()[0]) == 1 and escritos(d) == [], "más grande que el tope: termina en 1")
bm.TOPE = tope

comprobar(set(bm.ORIGEN) == {A, B}, "la lista es de dos archivos")
comprobar(all(u.startswith("https://") for u in bm.ORIGEN.values()), "las direcciones son https")
comprobar("@1.29.0/" in bm.ORIGEN[A] and "/v1.1.1/" in bm.ORIGEN[B], "las direcciones llevan la versión")
comprobar(all(n in bm.esperadas(os.path.join(RAIZ, "sitio", "motor")) for n in bm.ORIGEN), "el SHA256.txt del sitio declara los dos")

flujo = open(os.path.join(RAIZ, ".github", "workflows", "pages.yml"), encoding="utf-8").read()
paso = flujo.find("python3 herramientas/bajar_motor.py sitio/motor")
comprobar(0 < paso < flujo.find("actions/upload-pages-artifact"), "pages.yml baja el motor antes de armar el sitio")
comprobar('"herramientas/bajar_motor.py"' in flujo, "pages.yml se dispara si cambia la herramienta")
comprobar("continue-on-error" not in flujo, "ningún paso ignora fallas")
ignorados = open(os.path.join(RAIZ, ".gitignore"), encoding="utf-8").read().split()
comprobar(all("sitio/motor/" + n in ignorados for n in bm.ORIGEN), ".gitignore deja fuera los dos archivos")

print("bajar_motor: %d comprobaciones, %d fallas" % (total, fallas))
sys.exit(1 if fallas else 0)
