"""Juez de equivalencia de SPEC §1.2: AST de CPython sin posiciones + comentarios.

Lee de stdin un JSON con una lista de fuentes y escribe en stdout, para cada
una, {"ok": bool, "ast": str | null, "comments": [str], "error": str | null}.
"""

import ast
import io
import json
import sys
import tokenize


def judge(src: str) -> dict:
    try:
        tree = ast.parse(src)
    except SyntaxError as e:
        return {"ok": False, "ast": None, "comments": [], "error": f"{e.msg} (línea {e.lineno})"}
    comments = [
        tok.string.rstrip()
        for tok in tokenize.generate_tokens(io.StringIO(src).readline)
        if tok.type == tokenize.COMMENT
    ]
    return {"ok": True, "ast": ast.dump(tree), "comments": comments, "error": None}


def main() -> None:
    sources = json.load(sys.stdin)
    json.dump([judge(s) for s in sources], sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
