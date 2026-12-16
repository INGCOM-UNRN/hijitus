"""Arnés de ejecución y depuración de hijitus (SPEC §4).

Corre dentro del Worker de Pyodide. El código del alumno se compila con el
nombre de archivo `<alumno>` y todo filtro de frames usa ese nombre (§4.1).

- RUN sin breakpoints: no se activa ningún evento de `sys.monitoring`.
- RUN con breakpoints: solo `LINE`; cada línea sin breakpoint devuelve
  `DISABLE` la primera vez, así que el costo es casi nulo después.
- DEBUG: `LINE`, `PY_START` y `PY_RETURN` en el código del alumno.

- REPL (la terminal `>>>`): cada entrada se compila con `codeop` en modo
  `single`, sin eventos. Si está incompleta, se devuelve `incomplete` y la UI
  pide la línea siguiente (`...`). Corre en el espacio de nombres de la última
  ejecución del programa, como en IDLE.

Los breakpoints pueden cambiar durante la ejecución: llegan con cada comando
de la UI y, en el Modo A, también mientras el programa corre, con la señal
`BP_SIGNAL` por el interrupt buffer de Pyodide.

La pausa la implementa `_hijitus_js.pause`, que bloquea el Worker en
`Atomics.wait` hasta que la UI escribe un comando en memoria compartida.
"""

import builtins
import json
import linecache
import signal
import sys
import traceback
import types

import _hijitus_js as host
import _hijitus_amigable as _amigable

try:
    from pyodide.ffi import run_sync as _run_sync
except ImportError:  # fuera de Pyodide (pruebas)
    _run_sync = None


def _wait(v):
    """Modo J (JSPI): el host devuelve una promesa y se espera suspendiendo
    la pila de Python. En los otros modos el host ya devolvió el valor."""
    if _run_sync is not None and hasattr(v, "then"):
        return _run_sync(v)
    return v

FILENAME = "<alumno>"
CONSOLE = "<consola>"

# M22: los archivos del proyecto. `_files` va de nombre de archivo a índice: el
# que se ejecuta es FILENAME (el 0); los que puede importar se compilan con su
# nombre (`util.py`) y siguen en el orden de `StartMsg.files`. `_modulos` va de
# nombre de módulo a (archivo, código), y `_cargados` son los que están en
# sys.modules, que se quitan antes de la ejecución siguiente.
_files = {FILENAME: 0}
_modulos = {}
_cargados = set()
# Los breakpoints de otros archivos: índice × BP_FILE_STRIDE + línea (protocol.ts).
BP_FILE_STRIDE = 1_000_000
_MAX_ARCHIVOS = 64


def _is_student(filename):
    """¿Es código del alumno? El programa y los archivos del proyecto que importa."""
    return filename in _files


def _bp_key(filename, line):
    return _files.get(filename, 0) * BP_FILE_STRIDE + line
mon = sys.monitoring
TOOL = mon.DEBUGGER_ID
E = mon.events

# Comandos (ver protocol.ts)
STEP_INTO, STEP_OVER, STEP_OUT, CONTINUE, STOP = 1, 2, 3, 4, 5
# M25: volver a evaluar las expresiones vigiladas sin salir de la pausa.
WATCH = 7
# M24: las condiciones de los breakpoints cambiaron en la pausa.
CONDITIONS = 8
EOF_MARK = "\x00EOF"
# Aviso de breakpoints cambiados (ver BP_SIGNAL en protocol.ts).
BP_SIGNAL = 10


class Detenido(BaseException):
    """Corte limpio pedido por la UI (§4.6). Hereda de BaseException para que
    un `except Exception:` del alumno no lo atrape."""


class _State:
    def __init__(self, mode, breakpoints, limits):
        self.mode = mode
        self.breakpoints = set(breakpoints)
        self.limits = limits
        self.cmd = STEP_INTO if mode == "debug" else CONTINUE
        self.depth = 0
        self.seq = 0
        # Depuración por sentencia (§4): para cada archivo (M22), su código,
        # su árbol y el mapa línea → primera línea de su sentencia; y la
        # última (sentencia, línea) vista en cada frame.
        self.fuentes = {}
        self.last_in_frame = {}
        # Eventos de sys.monitoring activos (0: ninguno, la herramienta está libre).
        self.events = 0
        # Probar casos: los mensajes de input(), aparte de la salida.
        self.mensajes = []
        # M25: expresiones vigiladas, como (texto, código o None, motivo o None).
        self.watches = []
        # M24: condición de cada breakpoint que la tiene: línea → (texto, código o None, motivo o None).
        self.conditions = {}


def _statement_lines(tree):
    """Para cada línea que pertenece a una sentencia, la primera línea de
    esa sentencia. En una sentencia compuesta solo cuenta la cabecera (las
    líneas hasta su primer cuerpo); el cuerpo se mapea a sus propias
    sentencias."""
    out = {}
    import ast

    for node in ast.walk(tree):
        if not isinstance(node, ast.stmt):
            continue
        end = node.end_lineno or node.lineno
        for field in ("body", "orelse", "finalbody", "handlers", "cases"):
            children = getattr(node, field, None)
            if children:
                end = min(end, children[0].lineno - 1)
        for line in range(node.lineno, max(end, node.lineno) + 1):
            out.setdefault(line, node.lineno)
    return out


_state = None


def _analizar(src, filename):
    """Guarda el código de un archivo del alumno para depurarlo por sentencia."""
    import ast

    try:
        tree = ast.parse(src)
        info = (src, tree, _statement_lines(tree))
    except SyntaxError:
        info = (src, None, {})
    if _state is not None:
        _state.fuentes[filename] = info


def _stmt_of(filename):
    info = _state.fuentes.get(filename)
    return info[2] if info else {}


# ------------------------------------------------------------------ frames y posiciones


def _student_frames(frame):
    out = []
    while frame is not None:
        if _is_student(frame.f_code.co_filename):
            out.append(frame)
        frame = frame.f_back
    return out


def _position(code, lasti, line):
    """Posición PEP 657 de la instrucción `lasti` (columnas en bytes UTF-8), con
    el archivo si no es el que se ejecuta (M22)."""
    pos = {"line": line, "endLine": line, "col": None, "endCol": None}
    try:
        positions = list(code.co_positions())
        p = positions[lasti // 2]
        if p[0] is not None:
            pos = {"line": p[0], "endLine": p[1], "col": p[2], "endCol": p[3]}
    except Exception:
        pass
    if code.co_filename != FILENAME:
        pos["file"] = code.co_filename
    return pos


# ------------------------------------------------------------------ inspector (§4.7)


class _Snapshot:
    def __init__(self, limits):
        self.depth = limits["depth"]
        self.items = limits["items"]
        self.chars = limits["chars"]
        self.budget = limits["totalBytes"]
        self.seen = set()
        self.truncated = False

    def _spend(self, n):
        self.budget -= n
        if self.budget < 0:
            self.truncated = True
        return self.budget >= 0

    def value(self, v, depth=0):
        if v is None:
            return {"t": "none", "v": "None"}
        if isinstance(v, bool):
            return {"t": "bool", "v": repr(v)}
        if isinstance(v, int):
            s = repr(v) if v.bit_length() < 4000 else "<entero muy grande>"
            self._spend(len(s))
            return {"t": "int", "v": s}
        if isinstance(v, float):
            return {"t": "float", "v": repr(v)}
        if isinstance(v, str):
            cut = len(v) > self.chars
            s = v[: self.chars]
            self._spend(len(s) + 8)
            out = {"t": "str", "v": s}
            if cut:
                out["cut"] = True
                self.truncated = True
            return out
        if isinstance(v, (list, tuple, dict, set, frozenset)):
            kind = {list: "list", tuple: "tuple", dict: "dict"}.get(type(v), "set")
            oid = id(v)
            # Segunda aparición (alias o ciclo): solo la referencia.
            if oid in self.seen:
                return {"t": "ref", "id": oid, "of": kind}
            self.seen.add(oid)
            if depth >= self.depth or not self._spend(16):
                self.truncated = True
                return {"t": kind, "id": oid, "items": [], "cut": len(v)}
            items = []
            source = v.items() if isinstance(v, dict) else v
            for i, x in enumerate(source):
                if i >= self.items or self.budget < 0:
                    self.truncated = True
                    break
                if isinstance(v, dict):
                    items.append([self.value(x[0], depth + 1), self.value(x[1], depth + 1)])
                else:
                    items.append(self.value(x, depth + 1))
            out = {"t": kind, "id": oid, "items": items}
            if len(items) < len(v):
                out["cut"] = len(v) - len(items)
            return out
        if isinstance(v, types.FunctionType):
            return {"t": "func", "v": f"función {v.__name__}"}
        if isinstance(v, types.ModuleType):
            return {"t": "module", "v": f"módulo {v.__name__}"}
        try:
            r = repr(v)
        except Exception:
            r = f"<{type(v).__name__}>"
        return {"t": "other", "v": r[: self.chars]}


def _visible_vars(frame, is_module):
    ns = frame.f_globals if is_module else frame.f_locals
    out = []
    for name, v in ns.items():
        # Se ocultan módulos, builtins, dunders y objetos del arnés (§4.7).
        if name.startswith("__") or isinstance(v, types.ModuleType) or v is builtins:
            continue
        out.append((name, v))
    return out


def _stack(frame, limits):
    snap = _Snapshot(limits)
    frames = []
    for f in _student_frames(frame):
        is_module = f.f_code.co_name == "<module>"
        entry = {
            "name": "<módulo>" if is_module else f.f_code.co_name,
            "line": f.f_lineno,
            "vars": [[n, snap.value(v)] for n, v in _visible_vars(f, is_module)],
        }
        if f.f_code.co_filename != FILENAME:
            entry["file"] = f.f_code.co_filename
        frames.append(entry)
    return frames, snap


# ------------------------------------------------------------------ subexpresiones (v2)

import ast as _ast

# Nodos que no se evalúan por adelantado: pueden tener efectos (llamadas,
# input(), append...) o introducen su propio ámbito.
_NO_EVAL = (_ast.Call, _ast.Await, _ast.Yield, _ast.YieldFrom, _ast.NamedExpr, _ast.Lambda, _ast.ListComp, _ast.SetComp, _ast.DictComp, _ast.GeneratorExp)
_MAX_SUBEXPRS = 25


def _has_effects(node):
    return any(isinstance(n, _NO_EVAL) for n in _ast.walk(node))


def _expr_roots(stmt):
    """Expresiones de la sentencia que se van a evaluar al ejecutarla (no los
    destinos de una asignación ni los cuerpos de una compuesta)."""
    if isinstance(stmt, (_ast.If, _ast.While)):
        return [stmt.test]
    if isinstance(stmt, _ast.For):
        return [stmt.iter]
    if isinstance(stmt, (_ast.Return, _ast.Expr)):
        return [stmt.value] if stmt.value is not None else []
    if isinstance(stmt, _ast.Assign):
        return [stmt.value]
    if isinstance(stmt, _ast.AugAssign):
        return [stmt.target, stmt.value] if isinstance(stmt.target, _ast.Name) else [stmt.value]
    return []


def _postorder(node, out):
    """Subexpresiones en orden de evaluación. En `and`/`or` y en el ternario
    solo se baja al primer operando: los demás pueden no evaluarse."""
    if isinstance(node, _ast.Constant):
        return
    if isinstance(node, _ast.BoolOp):
        _postorder(node.values[0], out)
    elif isinstance(node, _ast.IfExp):
        _postorder(node.test, out)
    elif isinstance(node, _ast.JoinedStr):
        pass
    elif isinstance(node, _ast.Call):
        # El nombre de la función no aporta (sería `<built-in function len>`):
        # solo los argumentos.
        for a in [*node.args, *(k.value for k in node.keywords)]:
            _postorder(a, out)
    else:
        for child in _ast.iter_child_nodes(node):
            if isinstance(child, _ast.expr):
                _postorder(child, out)
    out.append(node)


def _subexprs(frame, pos, snap):
    filename = frame.f_code.co_filename
    src, tree, stmt_of = _state.fuentes.get(filename, ("", None, {}))
    if tree is None:
        return []
    line = stmt_of.get(pos["line"], pos["line"])
    candidates = [n for n in _ast.walk(tree) if isinstance(n, _ast.stmt) and n.lineno == line]
    if not candidates:
        return []
    col = pos.get("col")
    stmt = next((n for n in candidates if col is not None and n.col_offset <= col <= (n.end_col_offset or 1 << 30)), candidates[0])
    nodes = []
    for root in _expr_roots(stmt):
        _postorder(root, nodes)
    out, seen = [], set()
    for node in nodes:
        text = _ast.get_source_segment(src, node)
        if not text or text in seen:
            continue
        seen.add(text)
        entry = {
            "text": text,
            "pos": {"line": node.lineno, "endLine": node.end_lineno, "col": node.col_offset, "endCol": node.end_col_offset},
        }
        if _has_effects(node):
            entry["pending"] = True
        else:
            try:
                value = eval(compile(_ast.Expression(node), filename, "eval"), frame.f_globals, frame.f_locals)
                entry["value"] = snap.value(value)
            except Exception as e:  # noqa: BLE001 — se muestra el error previsto
                entry["error"] = f"{type(e).__name__}: {e}"
        out.append(entry)
        if len(out) >= _MAX_SUBEXPRS:
            break
    return out


# ------------------------------------------------------------------ expresiones vigiladas (M25)

# Los mismos topes que MAX_WATCHES y MAX_WATCH_CHARS de protocol.ts.
_MAX_WATCHES = 20
_MAX_WATCH_CHARS = 200
WATCH_FILE = "<vigilada>"


def _compile_watch(text):
    """(código, None), o (None, por qué no se evalúa). La regla es la de
    `_subexprs`: nada que pueda tener efectos, porque cambiaría el programa."""
    try:
        node = _ast.parse(text.strip(), mode="eval")
    except SyntaxError:
        return None, "No es una expresión de Python."
    if _has_effects(node):
        return None, "Tiene una llamada a una función (u otra cosa que puede cambiar el programa): las expresiones vigiladas no se evalúan si podrían tener efectos."
    return compile(node, WATCH_FILE, "eval"), None


def _set_watches(raw):
    """La lista nueva de la UI (JSON), o `None` si no cambió."""
    if raw is None:
        return
    try:
        texts = json.loads(raw)
    except ValueError:
        return
    if not isinstance(texts, list):
        return
    out = []
    for t in texts[:_MAX_WATCHES]:
        if isinstance(t, str) and t.strip():
            t = t[:_MAX_WATCH_CHARS]
            code, why = _compile_watch(t)
            out.append((t, code, why))
    _state.watches = out


def _set_conditions(raw):
    """M24: las condiciones nuevas de la UI (JSON `{línea: texto}`), o `None` si no cambiaron."""
    if raw is None:
        return
    try:
        conds = json.loads(raw)
    except ValueError:
        return
    if not isinstance(conds, dict):
        return
    out = {}
    for k, t in list(conds.items())[:4096]:
        try:
            line = int(k)
        except ValueError:
            continue
        if isinstance(t, str) and t.strip():
            t = t[:_MAX_WATCH_CHARS]
            code, why = _compile_watch(t)
            out[line] = (t, code, why)
    _state.conditions = out


def _check_condition(line, frame):
    """M24: (pausar, error). Sin condición, o verdadera: se pausa. Si la
    condición falla, también, para mostrar el error sin cortar el programa."""
    c = _state.conditions.get(line)
    if c is None:
        return True, None
    text, code, why = c
    if code is None:
        return True, f"La condición «{text}» no se puede evaluar: {why}"
    try:
        return bool(eval(code, frame.f_globals, frame.f_locals)), None
    except Exception as e:  # noqa: BLE001 — se muestra el error
        return True, f"La condición «{text}» dio un error: {type(e).__name__}: {e}"


def _eval_watches(frame, snap):
    out = []
    for text, code, why in _state.watches:
        if code is None:
            out.append({"text": text, "error": why})
            continue
        try:
            out.append({"text": text, "value": snap.value(eval(code, frame.f_globals, frame.f_locals))})
        except Exception as e:  # noqa: BLE001 — se muestra el error
            out.append({"text": text, "error": f"{type(e).__name__}: {e}"})
    return out


def _add_watches(msg, frame):
    try:
        msg["watches"] = _eval_watches(frame, _Snapshot(_state.limits))
    except Exception:  # noqa: BLE001 — nunca debe romper la pausa
        msg["watches"] = []


# ------------------------------------------------------------------ pausa


def _pause(reason, frame, pos, return_value=None, exception=None, condition_error=None):
    st = _state
    st.seq += 1
    frames, snap = _stack(frame, st.limits)
    msg = {"type": "paused", "seq": st.seq, "reason": reason, "pos": pos, "stack": frames, "truncated": snap.truncated}
    if condition_error is not None:
        msg["conditionError"] = condition_error
    if return_value is not None:
        msg["returnValue"] = snap.value(return_value[0])
    if exception is not None:
        msg["exception"] = exception
    if reason in ("step", "breakpoint"):
        # Valores intermedios de la sentencia que está por ejecutarse (v2).
        try:
            subs = _subexprs(frame, pos, _Snapshot(st.limits))
        except Exception:  # noqa: BLE001 — nunca debe romper la pausa
            subs = []
        if subs:
            msg["subexprs"] = subs
    _add_watches(msg, frame)
    cmd = _wait(host.pause(json.dumps(msg), st.seq))
    # M25: la lista cambió en la pausa: se vuelve a publicar la misma pausa con sus valores.
    while cmd in (WATCH, CONDITIONS):
        if cmd == WATCH:
            _set_watches(host.take_watches())
        else:
            _set_conditions(host.take_conditions())
        _add_watches(msg, frame)
        cmd = _wait(host.pause(json.dumps(msg), st.seq))
    if cmd == STOP:
        raise Detenido()
    _update_breakpoints(host.take_breakpoints())
    st.cmd = cmd
    st.depth = len(_student_frames(frame))


def _update_breakpoints(raw):
    """Breakpoints cambiados durante la sesión (`None`: no cambiaron)."""
    if raw is None:
        return
    st = _state
    new = set(json.loads(raw))
    if new == st.breakpoints:
        return
    st.breakpoints = new
    if st.mode != "run":
        return
    if not st.events:
        # RUN que empezó sin breakpoints: todavía no había eventos.
        if new:
            _set_events(E.LINE)
    else:
        # Cada línea sin breakpoint devolvió DISABLE: hay que reactivarlas
        # para que un breakpoint nuevo en una línea que ya corrió se vea.
        mon.restart_events()


def _on_bp_signal(signum, frame):
    """La UI cambió los breakpoints con el programa corriendo (Modo A)."""
    if _state is not None:
        _update_breakpoints(host.take_breakpoints())


def _set_events(events):
    _state.events = events
    mon.use_tool_id(TOOL, "hijitus")
    mon.register_callback(TOOL, E.LINE, _on_line)
    mon.register_callback(TOOL, E.PY_RETURN, _on_return)
    mon.register_callback(TOOL, E.PY_START, _on_start)
    mon.register_callback(TOOL, E.RAISE, _on_raise)
    mon.set_events(TOOL, events)


def _on_line(code, line):
    if not _is_student(code.co_filename):
        return mon.DISABLE
    st = _state
    frame = sys._getframe(1)
    # Por sentencia, no por línea (§4): dentro de una sentencia multilínea,
    # CPython emite LINE en cada cambio de línea (p. ej. 2, 3 y otra vez 2).
    # Se omiten si la línea actual o la anterior es de continuación; así un
    # bucle de una sola línea sigue pausando en cada iteración.
    stmt = _stmt_of(code.co_filename).get(line, line)
    prev = st.last_in_frame.get(id(frame))
    st.last_in_frame[id(frame)] = (stmt, line)
    if prev is not None and prev[0] == stmt and (line != stmt or prev[1] != stmt):
        return None
    key = _bp_key(code.co_filename, line)
    is_bp = key in st.breakpoints
    cond_error = None
    if is_bp and key in st.conditions:
        # M24: con la condición falsa no se pausa, pero en RUN la línea se
        # sigue escuchando (DISABLE la apagaría para siempre).
        is_bp, cond_error = _check_condition(key, frame)
        if not is_bp and st.mode == "run":
            return None
    if st.mode == "run" and not is_bp:
        return mon.DISABLE
    depth = len(_student_frames(frame))
    cmd = st.cmd
    if is_bp and cmd == CONTINUE:
        reason = "breakpoint"
    elif cmd == STEP_INTO or (cmd == STEP_OVER and depth <= st.depth) or (cmd == STEP_OUT and depth < st.depth):
        reason = "step"
    elif is_bp:
        reason = "breakpoint"
    else:
        return None
    _pause(reason, frame, _position(code, frame.f_lasti, line), condition_error=cond_error if reason == "breakpoint" else None)
    return None


def _on_return(code, offset, retval):
    if not _is_student(code.co_filename):
        return mon.DISABLE
    st = _state
    frame = sys._getframe(1)
    st.last_in_frame.pop(id(frame), None)
    if code.co_name == "<module>":
        return None
    depth = len(_student_frames(frame))
    cmd = st.cmd
    # Pausa extra al retornar, mostrando el valor devuelto (§4.2).
    if cmd == STEP_INTO or (cmd in (STEP_OVER, STEP_OUT) and depth <= st.depth):
        _pause("return", frame, _position(code, offset, frame.f_lineno), (retval,))
    return None


# ------------------------------------------------------------------ excepciones


_handlers_cache = {}


def _real_handlers(code):
    """Rangos de la tabla de excepciones cubiertos por un try (o with) del
    código. Se descartan los manejadores que solo limpian y vuelven a lanzar
    (comprensiones, cierre de bloques): esos empiezan sin PUSH_EXC_INFO."""
    r = _handlers_cache.get(code)
    if r is None:
        import dis

        first = {}
        for ins in dis.get_instructions(code):
            first.setdefault(ins.offset, ins.opname)
        r = [(e.start, e.end) for e in dis.Bytecode(code).exception_entries if first.get(e.target) == "PUSH_EXC_INFO"]
        _handlers_cache[code] = r
    return r


def _will_be_caught(frame, offset):
    """¿Algún try del alumno en la pila atrapará la excepción?"""
    f, off = frame, offset
    while f is not None:
        if _is_student(f.f_code.co_filename) and any(a <= off < b for a, b in _real_handlers(f.f_code)):
            return True
        f = f.f_back
        off = f.f_lasti if f is not None else 0
    return False


def _on_raise(code, offset, exc):
    """DEBUG: pausa donde se lanza una excepción que nadie va a atrapar (§4.2:
    Continue corre hasta el próximo breakpoint, excepción o fin), para poder
    ver las variables en ese momento."""
    if not _is_student(code.co_filename) or isinstance(exc, (Detenido, KeyboardInterrupt, StopIteration, GeneratorExit)):
        return None
    st = _state
    if getattr(st, "last_exc", None) is exc:
        return None
    frame = sys._getframe(1)
    if _will_be_caught(frame, offset):
        return None
    st.last_exc = exc
    _pause("exception", frame, _position(code, offset, frame.f_lineno), exception={"type": type(exc).__name__, "message": str(exc)})
    return None


def _on_start(code, offset):
    if not _is_student(code.co_filename):
        return mon.DISABLE
    return None


# ------------------------------------------------------------------ entrada


class _SinEntrada(BaseException):
    """Probar casos: el programa pidió más líneas de las que tiene el caso."""


def _input(prompt=""):
    prompt = str(prompt)
    if _casos():
        # Probar casos (deckard-python §3.2): el mensaje no cuenta en la salida.
        _state.mensajes.append(prompt)
        text = _wait(host.read_input(prompt))
        if text is None:
            raise Detenido()
        if text == EOF_MARK:
            raise _SinEntrada()
        return text
    sys.stdout.write(prompt)
    sys.stdout.flush()
    text = _wait(host.read_input(prompt))
    if text is None:
        raise Detenido()
    if text == EOF_MARK:
        # Entrada precargada (Modo C, o pedida desde la terminal): se agotaron las líneas (§3.2).
        sys.stdout.write("\n")
        raise EOFError("no quedan líneas de entrada precargadas (la entrada se escribe antes de ejecutar)")
    return text


# ------------------------------------------------------------------ lienzo (§3.3)


def _make_lienzo():
    """Módulo `lienzo`: dibujo imperativo mínimo sobre un lienzo de 400 × 300."""
    m = types.ModuleType("lienzo")
    m.__doc__ = "Dibujo simple: linea, rect, circulo, texto, limpiar y esperar."
    m.ANCHO, m.ALTO = 400, 300

    def _num(v, nombre):
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise TypeError(f"{nombre} tiene que ser un número, no {type(v).__name__}")
        return v

    def _draw(**op):
        _dibujar(op)

    def linea(x1, y1, x2, y2, color="black", grosor=1):
        """Línea de (x1, y1) a (x2, y2)."""
        _draw(op="linea", x1=_num(x1, "x1"), y1=_num(y1, "y1"), x2=_num(x2, "x2"), y2=_num(y2, "y2"), color=str(color), grosor=_num(grosor, "grosor"))

    def rect(x, y, ancho, alto, color="black", relleno=False):
        """Rectángulo con esquina superior izquierda en (x, y)."""
        _draw(op="rect", x=_num(x, "x"), y=_num(y, "y"), ancho=_num(ancho, "ancho"), alto=_num(alto, "alto"), color=str(color), relleno=bool(relleno))

    def circulo(x, y, radio, color="black", relleno=False):
        """Círculo con centro en (x, y)."""
        _draw(op="circulo", x=_num(x, "x"), y=_num(y, "y"), radio=_num(radio, "radio"), color=str(color), relleno=bool(relleno))

    def texto(x, y, cadena, color="black", tamaño=16):
        """Escribe `cadena` con la línea base en (x, y)."""
        _draw(op="texto", x=_num(x, "x"), y=_num(y, "y"), texto=str(cadena), color=str(color), **{"tamaño": _num(tamaño, "tamaño")})

    def limpiar():
        """Borra todo el lienzo."""
        _draw(op="limpiar")

    def esperar(segundos):
        """Pausa el programa (sin espera activa)."""
        _sleep(_num(segundos, "segundos"))

    for f in (linea, rect, circulo, texto, limpiar, esperar):
        setattr(m, f.__name__, f)
    return m


def _casos():
    return _state is not None and _state.mode == "casos"


def _dibujar(op):
    # Al probar casos no se dibuja: solo cuenta la salida.
    if not _casos():
        host.draw(json.dumps(op))


def _sleep(segundos, quiet=False):
    if segundos < 0:
        raise ValueError("no se puede esperar un tiempo negativo")
    if _casos():
        return
    if _wait(host.sleep(float(segundos) * 1000, quiet)):
        raise Detenido()


def _make_turtle():
    """Módulo `turtle` (subconjunto compatible) sobre el lienzo; ver tortuga.py."""
    import _hijitus_tortuga

    # La animación de la tortuga no avisa en Modo C (ahí simplemente no se anima).
    return _hijitus_tortuga.make(_dibujar, lambda s: _sleep(s, True))


# ------------------------------------------------------------------ gancho de importación (§5)

# Módulos que dan acceso al ámbito de JS del Worker (fetch, IndexedDB,
# postMessage) o instalan paquetes. Es defensa en profundidad contra acceso
# trivial, no un sandbox: el aislamiento real de entregas de terceros es el
# iframe con origen opaco.
BLOCKED = {"js", "pyodide", "pyodide_js", "micropip", "_pyodide", "_pyodide_core", "pyodide_http", "_hijitus_js", "_hijitus"}

_real_import = builtins.__import__


# M22: > 0 mientras corre un import pedido por el alumno (o la terminal).
_desde_alumno = 0


def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    global _desde_alumno
    root = name.split(".")[0]
    caller = sys._getframe(1).f_code.co_filename
    if level == 0 and root in BLOCKED and _is_student(caller):
        raise ModuleNotFoundError(f"No se puede importar {root!r} desde el programa: no está disponible en hijitus", name=root)
    suyo = _desde_alumno > 0 or _is_student(caller) or caller == CONSOLE
    if suyo:
        _desde_alumno += 1
    try:
        mod = _real_import(name, globals, locals, fromlist, level)
    finally:
        if suyo:
            _desde_alumno -= 1
    if level == 0 and root == "snoop" and not _snoop_listo:
        _configurar_snoop()
    return mod


# ------------------------------------------------------------------ snoop

_snoop_listo = False


def _traza(texto):
    """La salida de snoop: a la consola, con su propio estilo; en Probar casos, a ningún lado."""
    if _state is not None and _state.mode == "casos":
        return
    sys.stdout.flush()
    sys.stderr.flush()
    host.traza(texto)


def _configurar_snoop():
    """Sin la hora ni colores ANSI, y a la traza. Se hace al terminar de importarlo: mientras
    se inicializa, `sys.modules["snoop"]` todavía es el módulo (después, un objeto que se llama)."""
    global _snoop_listo
    s = sys.modules.get("snoop")
    if s is None or isinstance(s, types.ModuleType):
        return
    try:
        s.install(builtins=False, columns="", color=False, out=_traza)
        _snoop_listo = True
    except Exception:  # noqa: BLE001 — snoop sigue andando con su configuración
        pass


def _explicar(e, fuente, nombre):
    """La explicación en español de friendly-traceback (amigable.py), o None."""
    if fuente is None:
        return None
    # M22: también las líneas de los archivos del proyecto que importó.
    fuentes = {fn: code for fn, code in _modulos.values()}
    fuentes[nombre] = fuente
    return _amigable.explicar(e, fuentes)


def _fuente(src, nombre):
    """El código en linecache: los tracebacks muestran la línea, y snoop y friendly-traceback la leen."""
    linecache.cache[nombre] = (len(src), None, src.splitlines(True), nombre)


# ------------------------------------------------------------------ archivos del proyecto (M22)

import importlib.abc as _iabc
import importlib.util as _iutil
import keyword as _keyword


class _Proyecto(_iabc.MetaPathFinder, _iabc.Loader):
    """`import util` carga `util.py` del proyecto, compilado con su nombre: el
    depurador lo sigue y el traceback lo nombra. Va primero en sys.meta_path,
    como la carpeta del programa en CPython."""

    def find_spec(self, name, path=None, target=None):
        # Solo para imports del alumno (y lo que importan a su vez): el harness importa
        # ast, dis, etc. dentro de funciones, y un `ast.py` del proyecto no lo debe tapar.
        if not _desde_alumno or path is not None or name not in _modulos:
            return None
        return _iutil.spec_from_loader(name, self, origin=_modulos[name][0])

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        filename, src = _modulos[module.__name__]
        module.__file__ = filename
        _cargados.add(module.__name__)
        _fuente(src, filename)
        _analizar(src, filename)
        exec(compile(src, filename, "exec"), module.__dict__)


sys.meta_path.insert(0, _Proyecto())


def _preparar_proyecto(raw):
    """Los archivos que el programa puede importar en esta ejecución; los
    módulos de la anterior se olvidan (cada ejecución los carga de nuevo)."""
    for name in _cargados:
        sys.modules.pop(name, None)
    _cargados.clear()
    _files.clear()
    _files[FILENAME] = 0
    _modulos.clear()
    try:
        files = json.loads(raw)
    except ValueError:
        files = []
    if not isinstance(files, list):
        files = []
    for i, f in enumerate(files[:_MAX_ARCHIVOS], 1):
        if not isinstance(f, dict):
            continue
        name, code = f.get("name"), f.get("code")
        if not isinstance(name, str) or not isinstance(code, str) or not name.endswith(".py"):
            continue
        mod = name[:-3]
        if not mod.isidentifier() or _keyword.iskeyword(mod) or mod in BLOCKED:
            continue
        # Uno con el nombre de un módulo ya cargado (p. ej. `random.py`) no lo tapa: sys.modules
        # gana. En CPython sí lo taparía, pero sacarlo de sys.modules rompería al harness.
        _files[name] = i
        _modulos[mod] = (name, code)


# ------------------------------------------------------------------ ejecución


def _error_info(e):
    """Último frame del alumno en el traceback y la subexpresión que falló (§4.8).
    M22: puede estar en otro archivo del proyecto; un error de sintaxis al
    importarlo apunta a su línea."""
    tb = e.__traceback__
    last = None
    while tb is not None:
        if _is_student(tb.tb_frame.f_code.co_filename):
            last = tb
        tb = tb.tb_next
    pos = _position(last.tb_frame.f_code, last.tb_lasti, last.tb_lineno) if last else None
    if isinstance(e, SyntaxError) and e.filename in _files and e.filename != FILENAME and e.lineno:
        pos = {"line": e.lineno, "endLine": e.end_lineno or e.lineno, "col": None, "endCol": None, "file": e.filename}
    suyos = ['File "<consola>"'] + [f'File "{fn}"' for fn in _files]
    lines = [ln for ln in traceback.format_exception(type(e), e, e.__traceback__) if not ln.startswith("  File ") or any(x in ln for x in suyos)]
    return {"type": type(e).__name__, "message": str(e), "pos": pos, "traceback": "".join(lines)}


def _teardown():
    """Apaga el monitoreo; es idempotente."""
    try:
        mon.set_events(TOOL, 0)
        for ev in (E.LINE, E.PY_RETURN, E.PY_START, E.RAISE):
            mon.register_callback(TOOL, ev, None)
        mon.restart_events()
        mon.free_tool_id(TOOL)
    except ValueError:
        pass  # la herramienta no estaba en uso


def run(src, mode, breakpoints_json, limits_json, llamada_json="null", files_json="[]"):
    """Corre el programa. Un KeyboardInterrupt que llegue tarde (durante la
    limpieza, fuera del código del alumno) también cuenta como detenido."""
    try:
        if mode != "repl":
            _preparar_proyecto(files_json)
        return _run(src, mode, breakpoints_json, limits_json, json.loads(llamada_json))
    except KeyboardInterrupt:
        _teardown()
        signal.signal(BP_SIGNAL, signal.SIG_DFL)
        builtins.input = _real_input
        builtins.__import__ = _real_import
        return json.dumps({"status": "stopped"})


_real_input = builtins.input

# Tope de la salida de un caso: un programa que imprime sin parar no llena la memoria.
MAX_SALIDA = 1 << 20


class _Salida:
    """stdout de un caso: guarda lo que se imprime, hasta MAX_SALIDA caracteres."""

    encoding = "utf-8"

    def __init__(self):
        self.partes = []
        self.largo = 0
        self.cortada = False

    def write(self, s):
        s = str(s)
        if self.largo < MAX_SALIDA:
            self.partes.append(s[: MAX_SALIDA - self.largo])
            self.cortada = self.cortada or self.largo + len(s) > MAX_SALIDA
        else:
            self.cortada = True
        self.largo += len(s)
        return len(s)

    def flush(self):
        pass

    def isatty(self):
        return False

    def texto(self):
        return "".join(self.partes)


def _fresh_ns():
    return {"__name__": "__main__", "__builtins__": builtins}


# Espacio de nombres de la terminal: el de la última ejecución del programa.
_repl_ns = _fresh_ns()


def _syntax_error(e, src=None, nombre=FILENAME):
    pos = {"line": e.lineno or 1, "endLine": e.end_lineno or e.lineno or 1, "col": None, "endCol": None}
    error = {"type": type(e).__name__, "message": getattr(e, "msg", str(e)), "pos": pos, "traceback": "".join(traceback.format_exception_only(e))}
    explicacion = _explicar(e, src, nombre)
    if explicacion:
        error["amigable"] = explicacion
    return json.dumps({"status": "error", "error": error})


def _run(src, mode, breakpoints_json, limits_json, llamada=None):
    global _state, _repl_ns
    if mode == "repl":
        import codeop

        _state = _State("repl", [], json.loads(limits_json))
        try:
            code = codeop.compile_command(src, CONSOLE, "single")
        except (SyntaxError, OverflowError, ValueError) as e:
            return _syntax_error(e, src, CONSOLE)
        if code is None:
            return json.dumps({"status": "incomplete"})
        _fuente(src, CONSOLE)
        ns = _repl_ns
    else:
        _state = _State(mode, json.loads(breakpoints_json), json.loads(limits_json))
        try:
            code = compile(src, FILENAME, "exec")
        except SyntaxError as e:
            return _syntax_error(e, None if mode == "casos" else src)
        _fuente(src, FILENAME)
        _analizar(src, FILENAME)
        # Después, la terminal ve las variables y funciones del programa (no las de un caso).
        if mode == "casos":
            ns = _fresh_ns()
        else:
            ns = _repl_ns = _fresh_ns()
    if mode == "casos":
        return _run_caso(code, ns, llamada)
    if mode == "debug":
        _set_events(E.LINE | E.PY_START | E.PY_RETURN | E.RAISE)
    elif _state.breakpoints:
        _set_events(E.LINE)
    # Los que cambiaron entre que se pidió la ejecución y ahora.
    _update_breakpoints(host.take_breakpoints())
    _set_watches(host.take_watches())
    _set_conditions(host.take_conditions())
    if mode == "debug" and host.continue_first():
        # M24: «ejecutar hasta el cursor» desde el principio: corre hasta un breakpoint.
        _state.cmd = CONTINUE
    old_bp_handler = signal.signal(BP_SIGNAL, _on_bp_signal)
    old_input = builtins.input
    builtins.input = _input
    builtins.__import__ = _guarded_import
    # La terminal sigue con los del programa (la tortuga no vuelve al centro
    # en cada línea); una ejecución del programa empieza con módulos nuevos.
    if mode != "repl" or "lienzo" not in sys.modules:
        sys.modules["lienzo"] = _make_lienzo()
    if mode != "repl" or "turtle" not in sys.modules:
        sys.modules["turtle"] = _make_turtle()
    import time as _time

    old_sleep = _time.sleep
    _time.sleep = _sleep
    fallo = None
    try:
        exec(code, ns)
        result = {"status": "ok"}
    except (Detenido, KeyboardInterrupt):
        result = {"status": "stopped"}
    except BaseException as e:  # noqa: BLE001 — se reporta cualquier error del alumno
        result = {"status": "error", "error": _error_info(e)}
        fallo = e
    finally:
        builtins.input = old_input
        builtins.__import__ = _real_import
        _time.sleep = old_sleep
        signal.signal(BP_SIGNAL, old_bp_handler)
        if _state.events:
            _teardown()
        sys.stdout.flush()
        sys.stderr.flush()
    if fallo is not None:
        # Después de apagar el monitoreo y de devolver input e __import__: friendly-traceback
        # corre como código del harness.
        explicacion = _explicar(fallo, src, CONSOLE if mode == "repl" else FILENAME)
        if explicacion:
            result["error"]["amigable"] = explicacion
        fallo = None
    return json.dumps(result)


def _llamar(ns, llamada, salida):
    """Prueba de función (deckard-python §3.5): llama la función con lo que imprime aparte, y
    compara el valor con `funciones.py` (la copia de deckard-python)."""
    import ast

    import _hijitus_funciones as F

    nombre = llamada["funcion"]
    funcion = ns.get(nombre)
    if not callable(funcion):
        raise NameError(f"el programa no define la función {nombre!r}")
    if "argumentos_py" in llamada:
        a = ast.literal_eval(llamada["argumentos_py"])
        args = a if isinstance(a, tuple) else (a,)
    else:
        args = tuple(F.de_json(llamada.get("argumentos", {"t": "list", "v": []})))
    if "nombrados_py" in llamada:
        kw = ast.literal_eval(llamada["nombrados_py"])
        if not isinstance(kw, dict) or not all(isinstance(k, str) for k in kw):
            raise TypeError("«nombrados_py» tiene que ser un diccionario con claves de texto")
    else:
        kw = F.de_json(llamada["nombrados"]) if "nombrados" in llamada else {}
    impresa = _Salida()
    sys.stdout = impresa
    try:
        r = funcion(*args, **kw)
    finally:
        sys.stdout = salida
    obtenido = F.basico(r)
    res = {"ok": True, "obtenido": F.mostrar(obtenido), "impresa": impresa.texto()}
    if "resultado" in llamada or "resultado_py" in llamada:
        try:
            esperado = F.de_json(llamada["resultado"]) if "resultado" in llamada else F.desde_literal(llamada["resultado_py"])
        except (ValueError, SyntaxError, TypeError):
            raise ErrorDeLaPrueba("«resultado_py» no es un literal de Python válido (es un error de la prueba)") from None
        res["esperado"] = F.mostrar(esperado)
        res["ok"] = F.iguales(esperado, obtenido)
    elif "huella" in llamada:
        res["ok"] = not isinstance(obtenido, F.Otro) and F.huella_valor(obtenido) == llamada["huella"]
    return res


class ErrorDeLaPrueba(Exception):
    """La prueba está mal escrita (no el programa)."""


def _run_caso(code, ns, llamada=None):
    """Probar casos (deckard-python §3): sin eventos ni breakpoints, con la entrada del caso
    precargada y la salida capturada sin los mensajes de input(). El veredicto `distinto` lo
    decide la UI al comparar; `tiempo` lo pone el watchdog. Con `llamada`, es una prueba de
    función (§3.5): el programa se carga como módulo (`__name__ == "programa"`) y se llama la
    función."""
    salida = _Salida()
    old_stdout, old_input = sys.stdout, builtins.input
    sys.stdout = salida
    builtins.input = _input
    builtins.__import__ = _guarded_import
    sys.modules["lienzo"] = _make_lienzo()
    sys.modules["turtle"] = _make_turtle()
    import time as _time

    old_sleep = _time.sleep
    _time.sleep = _sleep
    error = None
    funcion = None
    if llamada is not None:
        ns["__name__"] = "programa"
    try:
        exec(code, ns)
        if llamada is not None:
            funcion = _llamar(ns, llamada, salida)
        veredicto = "ok"
    except _SinEntrada:
        veredicto = "entrada"
    except SystemExit as e:
        # En una prueba de función, sys.exit() corta la carga o la llamada: no hay valor.
        veredicto = "ok" if e.code in (None, 0) and llamada is None else "error"
        if veredicto == "error":
            error = {"type": "SystemExit", "message": str(e.code), "pos": None, "traceback": f"SystemExit: {e.code}\n"}
    except (Detenido, KeyboardInterrupt):
        return json.dumps({"status": "stopped"})
    except BaseException as e:  # noqa: BLE001 — se reporta cualquier error del alumno
        veredicto = "error"
        error = _error_info(e)
    finally:
        sys.stdout = old_stdout
        builtins.input = old_input
        builtins.__import__ = _real_import
        _time.sleep = old_sleep
    caso = {"veredicto": veredicto, "salida": salida.texto(), "mensajes": _state.mensajes[:200], "cortada": salida.cortada}
    if funcion is not None:
        caso["funcion"] = funcion
    result = {"status": "error" if error else "ok", "caso": caso}
    if error:
        result["error"] = error
    return json.dumps(result)
