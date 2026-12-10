"""Explicación de un error en español con friendly-traceback (SPEC §4.8).

Se carga en el Worker como `_hijitus_amigable` y también corre en CPython,
así se prueba sin el navegador (`test/amigable.test.ts`). friendly-traceback
se importa recién con el primer error, porque tarda en cargar; si no está
instalado, `explicar` devuelve None y la UI usa el catálogo corto de
`errors.ts`.

Solo se toman las partes que hablan del error del alumno: la sugerencia, la
explicación general y la causa. Las que muestran código o variables no
hacen falta (el editor marca la posición y el inspector muestra las
variables), y algunas, como los avisos, no están traducidas.
"""

import textwrap

_ft = None
_listo = False


def _cargar():
    global _ft, _listo
    if _listo:
        return _ft
    _listo = True
    try:
        import friendly_traceback
        from friendly_traceback import core, source_cache

        friendly_traceback.set_lang("es")
        _ft = (core, source_cache)
    except Exception:  # noqa: BLE001 — sin friendly-traceback, el catálogo corto
        _ft = None
    return _ft


def _texto(t, tope=2000):
    """Sin la sangría de friendly-traceback y con los párrafos en una línea."""
    if not isinstance(t, str):
        return None
    parrafos = []
    for p in textwrap.dedent(t).strip().split("\n\n"):
        lineas = p.split("\n")
        # Un bloque con sangría es código: queda como está.
        if any(l.startswith("    ") for l in lineas):
            parrafos.append(p.rstrip())
        else:
            parrafos.append(" ".join(l.strip() for l in lineas if l.strip()))
    t = "\n\n".join(x for x in parrafos if x)
    return t[:tope] or None


def explicar(e, fuentes):
    """{sugerencia, general, causa} para la excepción `e`, o None.

    `fuentes` es {nombre de archivo: código}, para que friendly-traceback
    lea las líneas de `<alumno>` (no son archivos). El traceback empieza en
    el primer frame de esos archivos: lo de antes es del harness.
    """
    ft = _cargar()
    if ft is None:
        return None
    core, source_cache = ft
    try:
        for nombre, codigo in fuentes.items():
            source_cache.cache.add(nombre, codigo)
        tb = e.__traceback__
        while tb is not None and tb.tb_frame.f_code.co_filename not in fuentes:
            tb = tb.tb_next
        fr = core.FriendlyTraceback(type(e), e, tb)
        fr.compile_info()
        info = fr.info
    except Exception:  # noqa: BLE001 — una falla de friendly-traceback no tapa el error
        return None
    out = {k: _texto(info.get(c)) for k, c in (("sugerencia", "suggest"), ("general", "generic"), ("causa", "cause"))}
    # Cuando no reconoce el error, lo dice y pide reportarlo: eso no le sirve al alumno.
    out = {k: v for k, v in out.items() if v and not _es_desconocido(v)}
    return out or None


def _es_desconocido(t):
    t = t.lower()
    return "friendly" in t or "www(" in t
