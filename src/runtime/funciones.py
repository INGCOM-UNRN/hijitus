"""Valores de las pruebas de funciones (especificación §3.5): conversión a tipos básicos,
igualdad con tolerancia y huella.

Solo usa la biblioteca estándar y no importa nada del paquete: hijitus lo carga tal cual en
Pyodide (`src/runtime/funciones.py`) y deckard lo copia para la ficha. Un cambio acá va con un
caso nuevo en `tests/conformidad/pruebas.json` y se copia a los dos.
"""

from __future__ import annotations

import ast
import hashlib
import math
import re
from typing import Any

TOL_REL = 1e-9
TOL_ABS = 1e-12
CIFRAS = 9
#: Profundidad máxima de un valor (una lista que se contiene a sí misma no termina).
PROFUNDIDAD = 50
#: Largo máximo del `repr` de un valor de otro tipo.
LARGO_REPR = 200


class Otro:
    """Un valor de un tipo que las pruebas no comparan: no es igual a nada."""

    def __init__(self, r: str) -> None:
        self.r = r

    def __repr__(self) -> str:
        return self.r


def a_json(v: Any, prof: int = 0) -> Any:
    """El valor como estructura JSON etiquetada, leyendo los tipos básicos por su clase base: una
    subclase no puede cambiar cómo se compara ni cómo se recorre."""
    if prof > PROFUNDIDAD:
        return {"t": "otro", "r": "…"}
    if v is None:
        return {"t": "none"}
    if isinstance(v, bool):
        return {"t": "bool", "v": bool(int.__int__(v))}
    if isinstance(v, int):
        try:
            return {"t": "int", "v": int.__repr__(v)}
        except ValueError:  # más dígitos que el tope de conversión de CPython
            return {"t": "otro", "r": "<int enorme>"}
    if isinstance(v, float):
        return {"t": "float", "v": float.__repr__(v)}
    if isinstance(v, str):
        return {"t": "str", "v": str.__str__(v)}
    if isinstance(v, list):
        return {"t": "list", "v": [a_json(x, prof + 1) for x in list.__iter__(v)]}
    if isinstance(v, tuple):
        return {"t": "tuple", "v": [a_json(x, prof + 1) for x in tuple.__iter__(v)]}
    if isinstance(v, dict):
        return {"t": "dict", "v": [[a_json(k, prof + 1), a_json(x, prof + 1)] for k, x in dict.items(v)]}
    if isinstance(v, frozenset):
        return {"t": "frozenset", "v": [a_json(x, prof + 1) for x in frozenset.__iter__(v)]}
    if isinstance(v, set):
        return {"t": "set", "v": [a_json(x, prof + 1) for x in set.__iter__(v)]}
    try:
        r = repr(v)
    except Exception:  # noqa: BLE001 - el repr es código del alumno
        r = f"<{type(v).__name__}>"
    return {"t": "otro", "r": r[:LARGO_REPR]}


def de_json(d: Any) -> Any:
    """La inversa de `a_json`, con tipos básicos."""
    t = d.get("t") if isinstance(d, dict) else None
    if t == "none":
        return None
    if t == "bool":
        return bool(d["v"])
    if t == "int":
        return int(d["v"])
    if t == "float":
        return float(d["v"])
    if t == "str":
        return str(d["v"])
    if t == "list":
        return [de_json(x) for x in d["v"]]
    if t == "tuple":
        return tuple(de_json(x) for x in d["v"])
    if t in ("set", "frozenset"):
        try:
            s = {de_json(x) for x in d["v"]}
        except TypeError:
            return Otro("<conjunto>")
        return s if t == "set" else frozenset(s)
    if t == "dict":
        try:
            return {de_json(k): de_json(x) for k, x in d["v"]}
        except TypeError:
            return Otro("<diccionario>")
    return Otro(str(d.get("r", "?")) if isinstance(d, dict) else "?")


def basico(v: Any) -> Any:
    """El valor con tipos básicos (ida y vuelta por `a_json`)."""
    return de_json(a_json(v))


def desde_yaml(v: Any) -> Any:
    """Un valor YAML (como JSON: null, bool, número, texto, lista, mapa con claves de texto)."""
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, list):
        return [desde_yaml(x) for x in v]
    if isinstance(v, dict):
        return {str(k): desde_yaml(x) for k, x in v.items()}
    raise ValueError(f"valor no admitido: {type(v).__name__}")


def desde_literal(texto: str) -> Any:
    """Un literal de Python (`ast.literal_eval`), con tipos básicos."""
    return basico(ast.literal_eval(texto))


def _es_numero(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def iguales(a: Any, b: Any) -> bool:
    """La igualdad de §3.5: sin mezclar tipos, con tolerancia en los números."""
    if isinstance(a, Otro) or isinstance(b, Otro):
        return False
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if _es_numero(a) or _es_numero(b):
        if not (_es_numero(a) and _es_numero(b)):
            return False
        fa, fb = float(a), float(b)
        if math.isnan(fa) or math.isnan(fb):
            return math.isnan(fa) and math.isnan(fb)
        if isinstance(a, int) and isinstance(b, int):
            return a == b
        return math.isclose(fa, fb, rel_tol=TOL_REL, abs_tol=TOL_ABS)
    if isinstance(a, str) or isinstance(b, str):
        return isinstance(a, str) and isinstance(b, str) and a == b
    if type(a) is not type(b):
        return False
    if isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(iguales(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(iguales(a[k], b[k]) for k in a)
    if isinstance(a, (set, frozenset)):
        return a == b
    return False


# ------------------------------------------------------------------ huella

_NUM = re.compile(r"^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$")


def _redondeado(texto: str) -> str:
    """Un número (su repr) con CIFRAS cifras significativas, mitad al par, sobre sus dígitos.
    El mismo algoritmo que `comparar._redondeado`."""
    m = _NUM.match(texto)
    if not m:
        return texto
    signo, entero, frac, exp = m.group(1), m.group(2), m.group(3) or "", int(m.group(4) or 0)
    digitos = entero + frac
    exp += len(entero)
    sin_ceros = digitos.lstrip("0")
    exp -= len(digitos) - len(sin_ceros)
    digitos = sin_ceros.rstrip("0") or "0"
    if digitos == "0":
        return "0"
    if len(digitos) > CIFRAS:
        resto = digitos[CIFRAS:]
        digitos = digitos[:CIFRAS]
        mitad = "5" + "0" * (len(resto) - 1)
        if resto > mitad or (resto == mitad and int(digitos[-1]) % 2 == 1):
            n = str(int(digitos) + 1)
            if len(n) > CIFRAS:
                exp += 1
            digitos = n[:CIFRAS]
        digitos = digitos.rstrip("0") or "0"
    mantisa = digitos[0] + ("." + digitos[1:] if len(digitos) > 1 else "")
    return f"{signo}{mantisa}e{exp - 1}"


def _numero(x: Any) -> str:
    if isinstance(x, float):
        if math.isnan(x):
            return "nan"
        if math.isinf(x):
            return "inf" if x > 0 else "-inf"
        if abs(x) < TOL_ABS:
            return "0"
        return _redondeado(repr(x))
    return _redondeado(str(x))


def canon(v: Any) -> str:
    """El valor escrito de una sola forma: números con 9 cifras, conjuntos y claves ordenados."""
    if isinstance(v, Otro):
        return f"<otro {v.r}>"
    if v is None or isinstance(v, bool):
        return repr(v)
    if _es_numero(v):
        return _numero(v)
    if isinstance(v, str):
        return repr(v)
    if isinstance(v, list):
        return "[" + ", ".join(canon(x) for x in v) + "]"
    if isinstance(v, tuple):
        return "(" + ", ".join(canon(x) for x in v) + ",)"
    if isinstance(v, dict):
        return "{" + ", ".join(sorted(f"{canon(k)}: {canon(x)}" for k, x in v.items())) + "}"
    if isinstance(v, frozenset):
        return "frozenset{" + ", ".join(sorted(canon(x) for x in v)) + "}"
    if isinstance(v, set):
        return "set{" + ", ".join(sorted(canon(x) for x in v)) + "}"
    return f"<otro {v!r}>"


def huella_valor(v: Any) -> str:
    """La huella de un resultado (§3.5): lo que se publica de una prueba de función opaca."""
    return hashlib.sha256(f"hijitus-funcion\0{canon(basico(v))}".encode("utf-8")).hexdigest()


def mostrar(v: Any) -> str:
    """El valor para el alumno, como lo escribiría Python, acortado."""
    r = repr(v)
    return r if len(r) <= LARGO_REPR else r[: LARGO_REPR - 1] + "…"
