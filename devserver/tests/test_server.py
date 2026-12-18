"""Pruebas del servidor local (`uv run pytest`)."""

from __future__ import annotations

import threading
import urllib.request
from pathlib import Path

import pytest

from hijitus_devserver.server import make_server


@pytest.fixture
def site(tmp_path: Path) -> Path:
    (tmp_path / "index.html").write_text("<!doctype html><title>hijitus</title>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "pyodide").mkdir()
    (tmp_path / "pyodide" / "pyodide.asm.wasm").write_bytes(b"\0asm\1\0\0\0")
    (tmp_path / "hijitus-sw.js").write_text("// sw", encoding="utf-8")
    return tmp_path


def serve(directory: Path, isolate: bool = True):
    srv = make_server(directory, "127.0.0.1", 0, isolate=isolate, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


#: Sin proxy: si el entorno define http_proxy, los pedidos a 127.0.0.1 no deben pasar por él.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def get(url: str):
    with _opener.open(url) as r:
        return r.status, r.headers, r.read()


def test_aislamiento_y_cors(site: Path):
    srv, base = serve(site)
    try:
        status, h, _ = get(base + "/")
        assert status == 200
        assert h["Cross-Origin-Opener-Policy"] == "same-origin"
        assert h["Cross-Origin-Embedder-Policy"] == "require-corp"
        assert h["Access-Control-Allow-Origin"] == "*"
        assert h["Cache-Control"] == "no-cache"
        assert "script-src 'self'" in h["Content-Security-Policy"]
        assert "'unsafe-inline'" not in h["Content-Security-Policy"].split("script-src", 1)[1].split(";", 1)[0]
    finally:
        srv.shutdown()


def test_sin_aislamiento(site: Path):
    srv, base = serve(site, isolate=False)
    try:
        _, h, _ = get(base + "/")
        assert "Cross-Origin-Embedder-Policy" not in h
        # CORS sigue: el iframe aislado lo necesita en cualquier modo.
        assert h["Access-Control-Allow-Origin"] == "*"
    finally:
        srv.shutdown()


def test_wasm_y_cache_inmutable(site: Path):
    srv, base = serve(site)
    try:
        _, h, body = get(base + "/pyodide/pyodide.asm.wasm")
        assert h["Content-Type"] == "application/wasm"
        assert "immutable" in h["Cache-Control"]
        assert body.startswith(b"\0asm")
        _, h, _ = get(base + "/assets/app-abc123.js")
        assert h["Content-Type"] == "text/javascript"
        assert "immutable" in h["Cache-Control"]
        _, h, _ = get(base + "/hijitus-sw.js")
        assert h["Cache-Control"] == "no-cache"
    finally:
        srv.shutdown()


def test_limite_de_ancho_de_banda(site: Path):
    (site / "pyodide" / "grande.bin").write_bytes(b"x" * 250_000)  # 2 Mbit
    srv = make_server(site, "127.0.0.1", 0, quiet=True, limit_mbps=10)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        import time

        t0 = time.monotonic()
        _, _, body = get(f"http://127.0.0.1:{srv.server_address[1]}/pyodide/grande.bin")
        elapsed = time.monotonic() - t0
        assert len(body) == 250_000
        # 2 Mbit a 10 Mbps ≈ 0,2 s.
        assert 0.15 <= elapsed < 1.0
    finally:
        srv.shutdown()


def test_gzip(site: Path):
    import gzip as gz

    srv, base = serve(site)
    try:
        req = urllib.request.Request(base + "/assets/app-abc123.js", headers={"Accept-Encoding": "gzip"})
        with _opener.open(req) as r:
            assert r.headers["Content-Encoding"] == "gzip"
            assert gz.decompress(r.read()) == b"console.log(1)"
        # Sin Accept-Encoding: sin comprimir.
        _, h, body = get(base + "/assets/app-abc123.js")
        assert h.get("Content-Encoding") is None and body == b"console.log(1)"
    finally:
        srv.shutdown()
