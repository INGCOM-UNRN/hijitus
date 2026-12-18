"""Servidor local de hijitus (`uv run hijitus-serve`).

Sirve el build estático (`dist/`) con lo que el IDE necesita para correr en
todos sus modos (SPEC §3.2, §5):

- COOP/COEP, para que la página quede `crossOriginIsolated` (Modo A). Con
  `--no-coi` se sirve sin aislamiento, para probar los Modos B y C.
- CORS abierto, porque el iframe aislado de entregas de terceros tiene origen
  opaco (`null`) e importa el Worker y Pyodide desde este origen.
- Tipos MIME correctos (en particular `application/wasm`).
- Caché larga para los assets con hash del build y para Pyodide.

Solo usa la biblioteca estándar.
"""

from __future__ import annotations

import argparse
import gzip
import io
import mimetypes
import os
import shutil
import subprocess
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ISOLATION = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
}
CORS = {"Access-Control-Allow-Origin": "*"}
PAGE_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https:; "
    "font-src 'self' data:; "
    "media-src 'self' data:; "
    "worker-src 'self' blob:; "
    "connect-src 'self' https: http://127.0.0.1:* http://localhost:* data: blob:; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)

TYPES = {
    ".wasm": "application/wasm",
    ".mjs": "text/javascript",
    ".js": "text/javascript",
    ".json": "application/json",
    ".zip": "application/zip",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".cur": "image/x-icon",
    ".py": "text/x-python; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
}

#: Tipos que se comprimen con gzip (como haría cualquier hosting estático real).
COMPRESSIBLE = {".js", ".mjs", ".css", ".html", ".json", ".svg", ".wasm", ".py", ".txt", ".map"}

#: Archivos ya comprimidos, por (ruta, mtime, tamaño).
_gzip_cache: dict[tuple[str, float, int], bytes] = {}


def _gzipped(path: str) -> bytes:
    st = os.stat(path)
    key = (path, st.st_mtime, st.st_size)
    data = _gzip_cache.get(key)
    if data is None:
        with open(path, "rb") as f:
            data = gzip.compress(f.read(), compresslevel=6)
        _gzip_cache[key] = data
    return data


#: Rutas cuyo contenido no cambia sin cambiar de nombre (o de versión).
IMMUTABLE_PREFIXES = ("/assets/", "/pyodide/")


def project_root() -> Path:
    """Raíz del repositorio (donde está package.json)."""
    here = Path(__file__).resolve()
    for p in [Path.cwd(), *here.parents]:
        if (p / "package.json").exists() and (p / "pyproject.toml").exists():
            return p
    return Path.cwd()


class HijitusHandler(SimpleHTTPRequestHandler):
    """Archivos estáticos con los headers del IDE."""

    isolate = True
    quiet = False
    #: Ancho de banda simulado (bytes/s; 0 = sin límite) y latencia por pedido (s).
    rate = 0.0
    latency = 0.0

    def guess_type(self, path):  # noqa: ANN001 — firma de la clase base
        ext = Path(str(path)).suffix.lower()
        return TYPES.get(ext) or mimetypes.guess_type(str(path))[0] or "application/octet-stream"

    def end_headers(self) -> None:
        headers = {**CORS, **(ISOLATION if self.isolate else {})}
        for k, v in headers.items():
            self.send_header(k, v)
        path = self.path.split("?", 1)[0]
        if path.startswith(IMMUTABLE_PREFIXES):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        elif path == "/hijitus-sw.js" or path.endswith(".html") or path == "/":
            # El Service Worker y la página siempre se revalidan.
            self.send_header("Cache-Control", "no-cache")
            if path.endswith(".html") or path == "/":
                self.send_header("Content-Security-Policy", PAGE_CSP)
        super().end_headers()

    def copyfile(self, source, outputfile) -> None:  # noqa: ANN001 — firma de la clase base
        """Con --limit-mbps, envía el archivo a la velocidad pedida (para medir
        la primera visita con 10 Mbps, SPEC §6.1, también en los pedidos del
        Worker, que la emulación de red del navegador no alcanza)."""
        if not self.rate:
            return super().copyfile(source, outputfile)
        chunk = 64 * 1024
        while block := source.read(chunk):
            start = time.monotonic()
            outputfile.write(block)
            wait = len(block) / self.rate - (time.monotonic() - start)
            if wait > 0:
                time.sleep(wait)

    def send_head(self):  # noqa: ANN201 — firma de la clase base
        if self.latency:
            time.sleep(self.latency)
        path = self.translate_path(self.path)
        accepts = "gzip" in (self.headers.get("Accept-Encoding") or "")
        if accepts and os.path.isfile(path) and Path(path).suffix.lower() in COMPRESSIBLE:
            data = _gzipped(path)
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return io.BytesIO(data)
        return super().send_head()

    def do_OPTIONS(self) -> None:  # noqa: N802 — nombre de http.server
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002 — firma de la clase base
        if not self.quiet:
            super().log_message(format, *args)


def make_server(
    directory: Path,
    host: str,
    port: int,
    isolate: bool = True,
    quiet: bool = False,
    limit_mbps: float = 0.0,
    latency_ms: float = 0.0,
) -> ThreadingHTTPServer:
    attrs = {"isolate": isolate, "quiet": quiet, "rate": limit_mbps * 1e6 / 8, "latency": latency_ms / 1000}
    handler = type("Handler", (HijitusHandler,), attrs)
    return ThreadingHTTPServer((host, port), partial(handler, directory=str(directory)))


def build(root: Path) -> None:
    npm = shutil.which("npm")
    if npm is None:
        sys.exit("No encontré npm: hace falta Node.js para compilar el build (npm run build).")
    print("Compilando el build (npm run build)…", flush=True)
    subprocess.run([npm, "run", "build"], cwd=root, check=True)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="hijitus-serve", description=__doc__.splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1", help="interfaz (por defecto: 127.0.0.1)")
    ap.add_argument("--port", type=int, default=8000, help="puerto (por defecto: 8000)")
    ap.add_argument("--dir", type=Path, default=None, help="carpeta a servir (por defecto: dist/ del proyecto)")
    ap.add_argument("--build", action="store_true", help="compilar con `npm run build` antes de servir")
    ap.add_argument("--no-coi", action="store_true", help="sin COOP/COEP (para probar los Modos B y C)")
    ap.add_argument("--quiet", action="store_true", help="no registrar cada pedido")
    ap.add_argument("--limit-mbps", type=float, default=0.0, help="simular un ancho de banda (p. ej. 10, para SPEC §6.1)")
    ap.add_argument("--latency-ms", type=float, default=0.0, help="simular latencia por pedido")
    args = ap.parse_args(argv)

    root = project_root()
    directory = (args.dir or root / "dist").resolve()
    if args.build:
        build(root)
    if not (directory / "index.html").exists():
        sys.exit(f"No hay un build en {directory}. Corré `uv run hijitus-serve --build` (o `npm run build`).")

    server = make_server(
        directory, args.host, args.port, isolate=not args.no_coi, quiet=args.quiet, limit_mbps=args.limit_mbps, latency_ms=args.latency_ms
    )
    mode = "sin aislamiento (Modos B/C)" if args.no_coi else "con COOP/COEP (Modo A)"
    if args.limit_mbps:
        mode += f", red simulada de {args.limit_mbps:g} Mbps"
    host, port = server.server_address[:2]
    print(f"hijitus en http://{host}:{port}/ — {mode}, sirviendo {directory}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
