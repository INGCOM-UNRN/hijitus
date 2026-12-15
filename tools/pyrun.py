"""Corre programas en CPython y devuelve su salida (para comparar refactorizaciones, M67).

Lee de stdin un JSON con una lista de `{"src": ..., "stdin": ...}` y escribe
una lista de `{"out": ..., "error": ..., "ms": ...}`. Cada programa corre en este mismo
proceso (es mucho más rápido que uno por programa), con `random` sembrado,
su entrada en `sys.stdin` y a lo sumo 2 s. `error` es el tipo y el mensaje
de la excepción que lo terminó, o null.
"""

import contextlib
import io
import json
import random
import signal
import sys
import time


class Timeout(Exception):
    pass


def on_alarm(signum, frame):
    raise Timeout("más de 2 s")


def run(src: str, stdin: str) -> dict:
    out = io.StringIO()
    old_in = sys.stdin
    sys.stdin = io.StringIO(stdin)
    random.seed(0)
    error = None
    signal.signal(signal.SIGALRM, on_alarm)
    signal.alarm(2)
    t0 = time.perf_counter()
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(src, "<alumno>", "exec"), {"__name__": "__main__"})
    except BaseException as e:  # noqa: BLE001 (SystemExit, EOFError… también son salida)
        error = f"{type(e).__name__}: {e}"
    finally:
        signal.alarm(0)
        sys.stdin = old_in
    # Un bucle infinito que imprime llena megas: alcanza con el principio.
    return {"out": out.getvalue()[:20000], "error": error, "ms": round((time.perf_counter() - t0) * 1000)}


def main() -> None:
    sys.setrecursionlimit(3000)
    # Sin ventanas: el turtle de CPython abre Tk y puede bloquear donde la alarma no llega.
    # Importarlos falla enseguida, igual para el original y para el refactorizado.
    sys.modules["turtle"] = None  # type: ignore[assignment]
    sys.modules["tkinter"] = None  # type: ignore[assignment]
    jobs = json.load(sys.stdin)
    json.dump([run(j["src"], j.get("stdin", "")) for j in jobs], sys.stdout)


if __name__ == "__main__":
    main()
