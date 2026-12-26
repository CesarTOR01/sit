"""Servidor local de solo lectura para el modo local del SIT (local.html).

Sirve la carpeta del sitio y la carpeta de datos en 127.0.0.1 (nunca en otra interfaz). Solo biblioteca estandar.

Uso:
    py servir_local.py --datos RUTA_DE_DATOS [--sitio RUTA_DEL_SITIO] [--puerto 8000]

Argumentos:
    --datos   carpeta con sit-catalogo.json y los archivos de los tableros (obligatorio). Se entrega bajo /datos/.
              Debe estar fuera de cualquier repositorio y fuera de la carpeta del sitio.
    --sitio   carpeta con local.html y los demas archivos del sitio (por omision, la carpeta "sitio" junto a "herramientas").
    --puerto  puerto de 1024 a 65535 (por omision 8000).

Comportamiento:
    - Escucha solo en 127.0.0.1. Acepta solo GET y HEAD. No lista directorios.
    - Del sitio entrega unicamente .html, .js, .css y .svg; de datos, unicamente .json, .gz y .html.
    - Rechaza rutas con "..", contrabarras, caracteres de control u ocultas (que empiecen con punto).
    - Rechaza peticiones cuyo encabezado Host no sea localhost, 127.0.0.1 o [::1] con este puerto.
    - Termina con Ctrl+C.
"""
import argparse
import os
import posixpath
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

DIRECCION = "127.0.0.1"
EXT_SITIO = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
             ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
EXT_DATOS = {".json": "application/json; charset=utf-8", ".gz": "application/gzip",
             ".html": "text/html; charset=utf-8"}
CABECERAS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
}
# Lo que sale de /datos/ se entrega en un sandbox sin permisos: abrir un .html de datos directo en el navegador no ejecuta sus scripts en el origen del servidor.
CABECERAS_DATOS = {"Content-Security-Policy": "sandbox"}


def ruta_segura(url_path):
    """Las partes de una ruta de la direccion, o None si no vale (.., contrabarra, control, oculta, vacia)."""
    crudo = unquote(urlsplit(url_path).path)
    if not crudo.startswith("/") or "\\" in crudo or any(ord(c) < 32 or ord(c) == 127 for c in crudo):
        return None
    partes = [p for p in crudo.split("/")[1:]]
    if partes and partes[-1] == "":
        return None  # un directorio: no se lista
    if not partes or any(p in ("", ".", "..") or p.startswith(".") or p.endswith((".", " ")) for p in partes):
        return None
    return partes


def dentro_de(raiz, ruta):
    raiz = os.path.realpath(raiz)
    ruta = os.path.realpath(ruta)
    try:
        return os.path.commonpath([raiz, ruta]) == raiz
    except ValueError:
        return False


def hosts_validos(puerto):
    return {f"localhost:{puerto}", f"{DIRECCION}:{puerto}", f"[::1]:{puerto}"}


def hay_repositorio_arriba(carpeta):
    actual = os.path.realpath(carpeta)
    while True:
        if os.path.exists(os.path.join(actual, ".git")):
            return True
        padre = os.path.dirname(actual)
        if padre == actual:
            return False
        actual = padre


def crear_manejador(sitio, datos, puerto):
    validos = hosts_validos(puerto)

    class Manejador(BaseHTTPRequestHandler):
        server_version = "SitLocal"
        sys_version = ""

        def log_message(self, *args):
            pass  # no se registran rutas ni nombres de archivos

        def _responder(self, codigo, tipo=None, cuerpo=b"", enviar_cuerpo=True, extra=None):
            self.send_response(codigo)
            for k, v in {**CABECERAS, **(extra or {})}.items():
                self.send_header(k, v)
            if tipo:
                self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            if enviar_cuerpo and cuerpo:
                self.wfile.write(cuerpo)

        def _error(self, codigo, enviar_cuerpo=True):
            self._responder(codigo, "text/plain; charset=utf-8", codigo.phrase.encode("utf-8"), enviar_cuerpo)

        def _servir(self, enviar_cuerpo):
            if self.headers.get("Host", "") not in validos:
                return self._error(HTTPStatus.FORBIDDEN, enviar_cuerpo)
            if urlsplit(self.path).path == "/":
                self.send_response(HTTPStatus.FOUND)
                for k, v in CABECERAS.items():
                    self.send_header(k, v)
                self.send_header("Location", "/local.html")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            partes = ruta_segura(self.path)
            if partes is None:
                return self._error(HTTPStatus.NOT_FOUND, enviar_cuerpo)
            if partes[0] == "datos":
                raiz, resto, permitidas = datos, partes[1:], EXT_DATOS
            else:
                raiz, resto, permitidas = sitio, partes, EXT_SITIO
            if not resto:
                return self._error(HTTPStatus.NOT_FOUND, enviar_cuerpo)
            ruta = os.path.join(raiz, *resto)
            tipo = permitidas.get(posixpath.splitext(resto[-1])[1].lower())
            if tipo is None or not dentro_de(raiz, ruta) or not os.path.isfile(ruta):
                return self._error(HTTPStatus.NOT_FOUND, enviar_cuerpo)
            try:
                with open(ruta, "rb") as f:
                    cuerpo = f.read()
            except OSError:
                return self._error(HTTPStatus.NOT_FOUND, enviar_cuerpo)
            self._responder(HTTPStatus.OK, tipo, cuerpo, enviar_cuerpo, CABECERAS_DATOS if partes[0] == "datos" else None)

        def do_GET(self):
            self._servir(True)

        def do_HEAD(self):
            self._servir(False)

        def _no_permitido(self):
            self.send_response(HTTPStatus.METHOD_NOT_ALLOWED)
            for k, v in CABECERAS.items():
                self.send_header(k, v)
            self.send_header("Allow", "GET, HEAD")
            self.send_header("Content-Length", "0")
            self.end_headers()

        do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = _no_permitido

    return Manejador


def main(argv=None):
    aqui = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="Servidor local de solo lectura del modo local del SIT.")
    ap.add_argument("--datos", required=True, help="carpeta con sit-catalogo.json y los tableros")
    ap.add_argument("--sitio", default=os.path.join(os.path.dirname(aqui), "sitio"), help="carpeta con local.html")
    ap.add_argument("--puerto", type=int, default=8000, help="puerto de 1024 a 65535")
    a = ap.parse_args(argv)
    sitio, datos = os.path.realpath(a.sitio), os.path.realpath(a.datos)
    if not 1024 <= a.puerto <= 65535:
        sys.exit("El puerto debe estar entre 1024 y 65535.")
    if not os.path.isfile(os.path.join(sitio, "local.html")):
        sys.exit("La carpeta del sitio no tiene local.html.")
    if not os.path.isfile(os.path.join(datos, "sit-catalogo.json")):
        sys.exit("La carpeta de datos no tiene sit-catalogo.json.")
    if dentro_de(sitio, datos) or dentro_de(datos, sitio):
        sys.exit("La carpeta de datos no puede estar dentro de la del sitio, ni al reves.")
    if hay_repositorio_arriba(datos):
        sys.exit("La carpeta de datos esta dentro de un repositorio: ponla fuera de cualquier repositorio.")
    servidor = ThreadingHTTPServer((DIRECCION, a.puerto), crear_manejador(sitio, datos, a.puerto))
    print(f"Modo local en http://localhost:{a.puerto}/local.html  (solo esta laptop; Ctrl+C para terminar)")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.server_close()


if __name__ == "__main__":
    main()
