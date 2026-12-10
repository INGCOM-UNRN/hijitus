#!/usr/bin/env python3
"""Arma la sección de CHANGELOG.md con los commits desde el último lanzamiento.

    python3 tools/changelog.py                # imprime la sección «Sin publicar»
    python3 tools/changelog.py --desde v0.1.0 # desde otro tag
    python3 tools/changelog.py --siguiente    # la versión que corresponde (SemVer)

Agrupa por tipo de commit semántico, con el formato que ya usa CHANGELOG.md
(Keep a Changelog): `- **alcance**: descripción (`abc1234`)`. La salida es un
borrador: al lanzar se revisa a mano (ver AGENTS.md, «Versiones y lanzamientos»).
"""

import argparse
import re
import subprocess
import sys

SECCIONES = [
    ("Incompatible", None),
    ("Agregado", {"feat"}),
    ("Cambiado", {"refactor", "perf", "style"}),
    ("Corregido", {"fix"}),
    ("Documentación", {"docs"}),
    ("Mantenimiento", {"chore", "ci", "test", "build"}),
]
COMMIT = re.compile(r"^(?P<tipo>\w+)(?:\((?P<alcance>[^)]+)\))?(?P<rompe>!)?: (?P<desc>.+)$")
SEMVER = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout


def ultimo_tag():
    """El último tag de versión SemVer (`vX.Y.Z`) alcanzable desde HEAD."""
    try:
        return git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*.[0-9]*.[0-9]*").strip()
    except subprocess.CalledProcessError:
        return None


def commits(desde):
    rango = f"{desde}..HEAD" if desde else "HEAD"
    out = git("log", "--no-merges", "--format=%h%x00%s%x00%b%x1e", rango)
    for reg in out.split("\x1e"):
        if not reg.strip():
            continue
        h, asunto, cuerpo = (reg.strip("\n").split("\x00") + ["", ""])[:3]
        m = COMMIT.match(asunto)
        if not m:
            yield h, "otro", None, asunto, False
            continue
        rompe = bool(m["rompe"]) or "BREAKING CHANGE" in cuerpo
        yield h, m["tipo"], m["alcance"], m["desc"], rompe


def siguiente(version, lista):
    """MAJOR si algo rompe, MINOR si hay feat, si no PATCH. En 0.y.z lo incompatible sube MINOR."""
    mayor, menor, parche = map(int, SEMVER.match(version).groups())
    rompe = any(c[4] for c in lista)
    nuevo = any(c[1] == "feat" for c in lista)
    if rompe and mayor > 0:
        return f"{mayor + 1}.0.0"
    if rompe or nuevo:
        return f"{mayor}.{menor + 1}.0"
    return f"{mayor}.{menor}.{parche + 1}"


def seccion(lista):
    lineas = []
    for titulo, tipos in SECCIONES:
        items = [c for c in lista if (c[4] if tipos is None else (c[1] in tipos and not c[4]))]
        if titulo == "Mantenimiento":
            items += [c for c in lista if c[1] == "otro"]
        if not items:
            continue
        lineas += [f"### {titulo}", ""]
        for h, _tipo, alcance, desc, _rompe in items:
            lineas.append(f"- {'**' + alcance + '**: ' if alcance else ''}{desc} (`{h}`)")
        lineas.append("")
    return "\n".join(lineas)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--desde", help="tag o commit de partida (por omisión, el último vX.Y.Z)")
    ap.add_argument("--siguiente", action="store_true", help="imprime la próxima versión según los commits")
    a = ap.parse_args()
    desde = a.desde or ultimo_tag()
    lista = list(commits(desde))
    if a.siguiente:
        import json

        version = json.load(open("package.json", encoding="utf-8"))["version"]
        print(siguiente(version, lista) if lista else version)
        return 0
    print(seccion(lista), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
