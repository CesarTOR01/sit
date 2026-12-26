#!/usr/bin/env python3
"""Baja a sitio/motor/ los dos archivos grandes del motor de consulta, que no se guardan en el repositorio.

Uso: python3 herramientas/bajar_motor.py sitio/motor

Las direcciones son fijas y llevan la versión. Cada archivo debe cuadrar con su renglón de sitio/motor/SHA256.txt.
Primero se bajan y se comprueban los dos; sólo si ambos cuadran se escriben. Ante cualquier falla sale con 1 y la
publicación se detiene.
"""
import gzip
import hashlib
import os
import sys
import urllib.request
from urllib.parse import urlsplit

VERSION_MOTOR = "1.29.0"      # paquete @duckdb/duckdb-wasm; su extension de Parquet es la de DuckDB v1.1.1
ORIGEN = {
    "duckdb-eh.wasm": "https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@%s/dist/duckdb-eh.wasm" % VERSION_MOTOR,
    "parquet.duckdb_extension.wasm": "https://extensions.duckdb.org/v1.1.1/wasm_eh/parquet.duckdb_extension.wasm",
}
TOPE = 64 * 1024 * 1024
ESPERA = 120


def esperadas(carpeta):
    """{nombre: SHA-256 en minúsculas} de sitio/motor/SHA256.txt (renglones `<huella>  <ruta>`)."""
    salida = {}
    with open(os.path.join(carpeta, "SHA256.txt"), encoding="utf-8") as f:
        for renglon in f:
            huella, _, nombre = renglon.rstrip("\r\n").partition("  ")
            if nombre:
                salida[nombre] = huella.lower()
    return salida


def bajar(url):
    """Los bytes de `url`. Sólo acepta respuesta del mismo servidor pedido, por https, y hasta TOPE bytes."""
    peticion = urllib.request.Request(url, headers={"User-Agent": "sit-publicacion"})
    with urllib.request.urlopen(peticion, timeout=ESPERA) as r:
        final = urlsplit(r.geturl())
        if final.scheme != "https" or final.hostname != urlsplit(url).hostname:
            raise ValueError("la respuesta vino de otra dirección")
        datos = r.read(TOPE + 1)
        if r.headers.get("Content-Encoding", "").lower() == "gzip":
            datos = gzip.decompress(datos)
    return datos


def principal(carpeta, bajar=bajar):
    try:
        huellas = esperadas(carpeta)
        listos = []
        for nombre, url in ORIGEN.items():
            if nombre not in huellas:
                raise ValueError(nombre + ": sin renglón en SHA256.txt")
            datos = bajar(url)
            if len(datos) > TOPE:
                raise ValueError(nombre + ": más grande de lo permitido")
            obtenida = hashlib.sha256(datos).hexdigest()
            if obtenida != huellas[nombre]:
                raise ValueError("%s: huella distinta (esperada %s, obtenida %s)" % (nombre, huellas[nombre], obtenida))
            listos.append((nombre, datos, url))
        for nombre, datos, url in listos:
            destino = os.path.join(carpeta, nombre)
            with open(destino + ".parcial", "wb") as f:
                f.write(datos)
            os.replace(destino + ".parcial", destino)
            print("%s: %d bytes, huella correcta, de %s" % (nombre, len(datos), url))
    except Exception as e:
        print("bajar_motor: " + str(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(principal(sys.argv[1]))
