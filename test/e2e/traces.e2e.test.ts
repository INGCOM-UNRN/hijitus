/**
 * Trazas de referencia del depurador (SPEC §6.3): para cada programa, la
 * secuencia de pausas (motivo, sentencia resaltada en el texto y bloque
 * resaltado en el lienzo) bajo una secuencia de comandos tiene que coincidir
 * exactamente. Las expectativas están escritas a mano a partir de la
 * semántica de sys.monitoring (un evento LINE por línea al empezar a
 * ejecutarla, ninguno al volver a la mitad de una línea tras una llamada).
 *
 * Notación de cada pausa: `S` paso, `B` breakpoint, `R` retorno (con el
 * valor devuelto), `E` excepción sin atrapar (con su tipo); después, el
 * texto resaltado y, entre corchetes, el tipo del bloque resaltado. Si la
 * pausa es en otro archivo del proyecto (M22), el texto va precedido por su
 * nombre: es la pestaña que quedó a la vista.
 */
import { launchBrowser, } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

/** `cursor:N`: «Ejecutar hasta el cursor» (M24) con el cursor en la línea N. */
type Command = 'over' | 'into' | 'out' | 'cont' | `cursor:${number}`;

interface Case {
  name: string;
  src: string;
  /** Comando a enviar después de cada pausa; si se acaban, `over`. */
  cmds: Command[];
  breakpoints?: number[];
  /** M24: condición de algunos de esos breakpoints. */
  conditions?: Record<number, string>;
  /** Empezar con Ejecutar (RUN) en vez de Depurar. */
  run?: boolean;
  /** M24: empezar con «Ejecutar hasta el cursor» en esta línea. */
  startTo?: number;
  expected: string[];
  /** Texto que tiene que quedar marcado como error al terminar (PEP 657). */
  errorMark?: string;
  /** M22: otros archivos del proyecto (nombre → texto), que el programa puede importar. */
  files?: Record<string, string>;
  /** M22: breakpoints en esos archivos. */
  fileBreakpoints?: Record<string, number[]>;
}

const HOME = 'programa.py';
const UTIL = 'def doble(x):\n    y = x * 2\n    return y\n\n\ndef falla(l):\n    return l[5]\n';

const CASES: Case[] = [
  // ---- M22: imports entre archivos del proyecto
  {
    // Paso sobre el import: el módulo corre sin pausar. Entrar en la función la muestra en util.py.
    name: 'entrar en una función de otro archivo y volver',
    files: { 'util.py': UTIL },
    src: 'from util import doble\nc = doble(3)\nprint(c)\n',
    cmds: ['over', 'into', 'over', 'over', 'over'],
    expected: [
      'S from util import doble [py_opaque_stmt]',
      'S c = doble(3) [py_assign]',
      'S util.py: y = x * 2 [py_assign]',
      'S util.py: return y [py_return]',
      'R util.py: return y → 6 [py_return]',
      'S print(c) [py_expr]',
    ],
  },
  {
    // Entrar en el import ejecuta el módulo paso a paso; su fin no pausa (es un módulo).
    name: 'entrar en el import recorre el otro archivo, y Salir vuelve con el valor',
    files: { 'util.py': UTIL },
    src: 'import util\nprint(util.doble(2))\n',
    cmds: ['into', 'over', 'over', 'into', 'out'],
    expected: [
      'S import util [py_opaque_stmt]',
      'S util.py: def doble(x): [py_def]',
      'S util.py: def falla(l): [py_def]',
      'S print(util.doble(2)) [py_expr]',
      'S util.py: y = x * 2 [py_assign]',
      'R util.py: return y → 4 [py_return]',
    ],
  },
  {
    name: 'breakpoint en otro archivo, en RUN',
    files: { 'util.py': UTIL },
    fileBreakpoints: { 'util.py': [3] },
    src: 'from util import doble\nprint(doble(1) + doble(2))\n',
    run: true,
    cmds: ['cont', 'cont'],
    expected: ['B util.py: return y [py_return]', 'B util.py: return y [py_return]'],
  },
  {
    name: 'excepción sin atrapar en otro archivo: pausa ahí y lo marca',
    files: { 'util.py': UTIL },
    src: 'import util\nutil.falla([1])\n',
    cmds: ['cont', 'cont'],
    expected: ['S import util [py_opaque_stmt]', 'E util.py: return l[5] ! IndexError [py_return]'],
    errorMark: 'l[5]',
  },
  // ---- M24: breakpoints con condición y «ejecutar hasta el cursor»
  {
    name: 'breakpoint con condición: pausa solo cuando es verdadera',
    src: 's = 0\nfor i in range(5):\n    s += i\nprint(s)\n',
    breakpoints: [3],
    conditions: { 3: 'i % 2 == 1' },
    cmds: ['cont', 'cont', 'cont'],
    expected: ['S s = 0 [py_assign]', 'B s += i [py_aug_assign]', 'B s += i [py_aug_assign]'],
  },
  {
    // En RUN, una condición falsa no apaga la línea: sigue mirándola en cada vuelta.
    name: 'breakpoint con condición en RUN',
    src: 's = 0\nfor i in range(5):\n    s += i\nprint(s)\n',
    breakpoints: [3],
    conditions: { 3: 'i == 3' },
    run: true,
    cmds: ['cont'],
    expected: ['B s += i [py_aug_assign]'],
  },
  {
    name: 'una condición con error pausa y lo muestra, sin cortar el programa',
    src: 's = 0\nfor i in range(2):\n    s += i\nprint(s)\n',
    breakpoints: [3],
    conditions: { 3: 'j > 0' },
    cmds: ['cont', 'cont', 'cont'],
    expected: ['S s = 0 [py_assign]', 'B s += i ¿ NameError [py_aug_assign]', 'B s += i ¿ NameError [py_aug_assign]'],
  },
  {
    // El breakpoint de «hasta el cursor» es de un solo uso: la segunda llamada a f no pausa.
    name: 'ejecutar hasta el cursor desde el principio, y después hasta otra línea',
    src: 'def f(x):\n    y = x * 2\n    return y\na = f(1)\nb = f(2)\nprint(a + b)\n',
    startTo: 3,
    cmds: ['cursor:6'],
    expected: ['B return y [py_return]', 'B print(a + b) [py_expr]'],
  },
  {
    name: 'ejecutar hasta el cursor se detiene antes en un breakpoint',
    src: 'def f(x):\n    y = x * 2\n    return y\na = f(1)\nb = f(2)\nprint(a + b)\n',
    breakpoints: [2],
    cmds: ['cursor:6', 'cont', 'cont'],
    expected: ['S def f(x): [py_def]', 'B y = x * 2 [py_assign]', 'B y = x * 2 [py_assign]'],
  },
  {
    name: 'secuencia simple',
    src: 'a = 1\nb = a + 1\nprint(b)\n',
    cmds: [],
    expected: ['S a = 1 [py_assign]', 'S b = a + 1 [py_assign]', 'S print(b) [py_expr]'],
  },
  {
    name: 'entrar en una función y pausa de retorno',
    src: 'def f(x):\n    return x * 2\ny = f(3)\n',
    cmds: ['over', 'into', 'into', 'into'],
    expected: ['S def f(x): [py_def]', 'S y = f(3) [py_assign]', 'S return x * 2 [py_return]', 'R return x * 2 → 6 [py_return]'],
  },
  {
    name: 'paso por encima de una llamada',
    src: 'def g():\n    return 1\nx = g()\ny = x\n',
    cmds: [],
    expected: ['S def g(): [py_def]', 'S x = g() [py_assign]', 'S y = x [py_assign]'],
  },
  {
    name: 'cabecera de for en cada iteración',
    src: 'for i in range(2):\n    print(i)\n',
    cmds: [],
    expected: [
      'S for i in range(2): [py_for]',
      'S print(i) [py_expr]',
      'S for i in range(2): [py_for]',
      'S print(i) [py_expr]',
      'S for i in range(2): [py_for]',
    ],
  },
  {
    name: 'while',
    src: 'n = 0\nwhile n < 2:\n    n += 1\nprint(n)\n',
    cmds: [],
    expected: [
      'S n = 0 [py_assign]',
      'S while n < 2: [py_while]',
      'S n += 1 [py_aug_assign]',
      'S while n < 2: [py_while]',
      'S n += 1 [py_aug_assign]',
      'S while n < 2: [py_while]',
      'S print(n) [py_expr]',
    ],
  },
  {
    name: 'if/elif/else resalta la cláusula que se evalúa',
    src: 'x = 5\nif x > 10:\n    print("grande")\nelif x > 3:\n    print("medio")\nelse:\n    print("chico")\n',
    cmds: [],
    expected: ['S x = 5 [py_assign]', 'S if x > 10: [py_if]', 'S elif x > 3: [py_if]', 'S print("medio") [py_expr]'],
  },
  {
    name: 'salir de la función',
    src: 'def f():\n    a = 1\n    b = 2\n    return a + b\nr = f()\nprint(r)\n',
    cmds: ['over', 'into', 'out', 'out'],
    expected: ['S def f(): [py_def]', 'S r = f() [py_assign]', 'S a = 1 [py_assign]', 'R return a + b → 3 [py_return]', 'S print(r) [py_expr]'],
  },
  {
    name: 'recursión: pausas de retorno con cada valor',
    src: 'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nprint(fact(2))\n',
    cmds: ['over', 'into', 'into', 'into', 'into', 'into', 'into', 'into'],
    expected: [
      'S def fact(n): [py_def]',
      'S print(fact(2)) [py_expr]',
      'S if n <= 1: [py_if]',
      'S return n * fact(n - 1) [py_return]',
      'S if n <= 1: [py_if]',
      'S return 1 [py_return]',
      'R return 1 → 1 [py_return]',
      'R return n * fact(n - 1) → 2 [py_return]',
    ],
  },
  {
    name: 'breakpoint y continuar',
    src: 's = 0\nfor i in range(3):\n    s += i\nprint(s)\n',
    breakpoints: [3],
    cmds: ['cont', 'cont', 'cont', 'cont'],
    expected: ['S s = 0 [py_assign]', 'B s += i [py_aug_assign]', 'B s += i [py_aug_assign]', 'B s += i [py_aug_assign]'],
  },
  {
    name: 'excepción sin atrapar, con ñ y tildes antes de la subexpresión',
    src: 'def promedio(años):\n    return sum(años) / len(años)\nseñal = []\nprint(promedio(señal))\n',
    cmds: ['over', 'over', 'cont', 'cont'],
    expected: [
      'S def promedio(años): [py_def]',
      'S señal = [] [py_assign]',
      'S print(promedio(señal)) [py_expr]',
      'E return sum(años) / len(años) ! ZeroDivisionError [py_return]',
    ],
    errorMark: 'sum(años) / len(años)',
  },
  {
    name: 'emoji antes de la subexpresión que falla',
    src: 'mensaje = "🐍" + 1\n',
    cmds: ['cont', 'cont'],
    expected: ['S mensaje = "🐍" + 1 [py_assign]', 'E mensaje = "🐍" + 1 ! TypeError [py_assign]'],
    errorMark: '"🐍" + 1',
  },
  {
    name: 'dos sentencias en una línea: un solo evento LINE',
    src: 'a = 1; b = 2\nc = a + b\n',
    cmds: [],
    expected: ['S a = 1 [py_assign]', 'S c = a + b [py_assign]'],
  },
  {
    name: 'try: se resalta la cláusula que se ejecuta, y la excepción atrapada no pausa',
    src: 'try:\n    x = 1 / 0\nexcept ZeroDivisionError:\n    x = 0\nprint(x)\n',
    cmds: [],
    expected: [
      'S try: [py_try]',
      'S x = 1 / 0 [py_assign]',
      'S except ZeroDivisionError: [py_try]',
      'S x = 0 [py_assign]',
      'S print(x) [py_expr]',
    ],
  },
  {
    // Al salir del cuerpo, CPython ejecuta el __exit__ en la línea del with
    // (como pdb, se pausa ahí otra vez).
    name: 'opaco (with): se resalta la línea que se ejecuta, también al salir',
    src: 'with open("/dev/null") as f:\n    n = 1\nprint(n)\n',
    cmds: [],
    expected: [
      'S with open("/dev/null") as f: [py_opaque_stmt]',
      'S n = 1 [py_opaque_stmt]',
      'S with open("/dev/null") as f: [py_opaque_stmt]',
      'S print(n) [py_expr]',
    ],
  },
  {
    name: 'continue y break',
    src: 'for i in range(5):\n    if i == 0:\n        continue\n    break\nprint(i)\n',
    cmds: [],
    expected: [
      'S for i in range(5): [py_for]',
      'S if i == 0: [py_if]',
      'S continue [py_continue]',
      'S for i in range(5): [py_for]',
      'S if i == 0: [py_if]',
      'S break [py_break]',
      'S print(i) [py_expr]',
    ],
  },
  {
    name: 'excepción dentro de una comprensión',
    src: 'xs = [1 / i for i in range(2)]\n',
    cmds: ['cont', 'cont'],
    expected: ['S xs = [1 / i for i in range(2)] [py_assign]', 'E xs = [1 / i for i in range(2)] ! ZeroDivisionError [py_assign]'],
    errorMark: '1 / i',
  },
  {
    name: 'llamadas anidadas con entrar: retorno de cada nivel',
    src: 'def a():\n    return b() + 1\ndef b():\n    return 2\nprint(a())\n',
    cmds: ['over', 'over', 'into', 'into', 'into', 'into'],
    expected: [
      'S def a(): [py_def]',
      'S def b(): [py_def]',
      'S print(a()) [py_expr]',
      'S return b() + 1 [py_return]',
      'S return 2 [py_return]',
      'R return 2 → 2 [py_return]',
      'R return b() + 1 → 3 [py_return]',
    ],
  },
  {
    name: 'paso por encima de una llamada desde dentro de una función',
    src: 'def b():\n    return 2\ndef a():\n    x = b()\n    return x\na()\n',
    cmds: ['over', 'over', 'into', 'over', 'over'],
    expected: ['S def b(): [py_def]', 'S def a(): [py_def]', 'S a() [py_expr]', 'S x = b() [py_assign]', 'S return x [py_return]', 'R return x → 2 [py_return]'],
  },
  {
    name: 'salir desde dos niveles de profundidad',
    src: 'def c():\n    return 1\ndef d():\n    y = c()\n    return y\nz = d()\nprint(z)\n',
    cmds: ['over', 'over', 'into', 'into', 'out', 'out', 'out', 'out'],
    expected: [
      'S def c(): [py_def]',
      'S def d(): [py_def]',
      'S z = d() [py_assign]',
      'S y = c() [py_assign]',
      'S return 1 [py_return]',
      'R return 1 → 1 [py_return]',
      'S return y [py_return]',
      'R return y → 1 [py_return]',
      'S print(z) [py_expr]',
    ],
  },
  {
    // En CPython 3.14 el salto hacia atrás vuelve al NOP de la línea de
    // `while True:`, así que también hay un LINE ahí en cada iteración.
    name: 'while True con break',
    src: 'i = 0\nwhile True:\n    i += 1\n    if i == 2:\n        break\nprint(i)\n',
    cmds: [],
    expected: [
      'S i = 0 [py_assign]',
      'S while True: [py_while]',
      'S i += 1 [py_aug_assign]',
      'S if i == 2: [py_if]',
      'S while True: [py_while]',
      'S i += 1 [py_aug_assign]',
      'S if i == 2: [py_if]',
      'S break [py_break]',
      'S print(i) [py_expr]',
    ],
  },
  {
    name: 'bucles anidados',
    src: 'for i in range(2):\n    for j in range(1):\n        print(i, j)\n',
    cmds: [],
    expected: [
      'S for i in range(2): [py_for]',
      'S for j in range(1): [py_for]',
      'S print(i, j) [py_expr]',
      'S for j in range(1): [py_for]',
      'S for i in range(2): [py_for]',
      'S for j in range(1): [py_for]',
      'S print(i, j) [py_expr]',
      'S for j in range(1): [py_for]',
      'S for i in range(2): [py_for]',
    ],
  },
  {
    name: 'métodos de lista',
    src: 'l = []\nl.append(1)\nx = l.pop()\n',
    cmds: [],
    expected: ['S l = [] [py_assign]', 'S l.append(1) [py_expr]', 'S x = l.pop() [py_assign]'],
  },
  {
    name: 'recorrer un diccionario',
    src: 'd = {"a": 1}\nfor k, v in d.items():\n    print(k, v)\n',
    cmds: [],
    expected: ['S d = {"a": 1} [py_assign]', 'S for k, v in d.items(): [py_for]', 'S print(k, v) [py_expr]', 'S for k, v in d.items(): [py_for]'],
  },
  {
    name: 'breakpoint dentro de una función, en cada llamada',
    src: 'def f(n):\n    m = n + 1\n    return m\nf(1)\nf(2)\n',
    breakpoints: [2],
    cmds: ['cont', 'cont', 'cont'],
    expected: ['S def f(n): [py_def]', 'B m = n + 1 [py_assign]', 'B m = n + 1 [py_assign]'],
  },
  {
    name: 'breakpoint, pasos y continuar hasta el próximo',
    src: 'def f(n):\n    m = n + 1\n    return m\nf(1)\nf(2)\n',
    breakpoints: [2],
    cmds: ['cont', 'over', 'over', 'cont', 'cont'],
    expected: ['S def f(n): [py_def]', 'B m = n + 1 [py_assign]', 'S return m [py_return]', 'R return m → 2 [py_return]', 'B m = n + 1 [py_assign]'],
  },
  {
    name: 'excepción en una función llamada desde otra',
    src: 'def a(l):\n    return l[5]\ndef b():\n    return a([1])\nb()\n',
    cmds: ['cont', 'cont'],
    expected: ['S def a(l): [py_def]', 'E return l[5] ! IndexError [py_return]'],
    errorMark: 'l[5]',
  },
  {
    name: 'KeyError en un diccionario',
    src: 'precios = {"pan": 100}\ntotal = precios["pan"] + precios["leche"]\n',
    cmds: ['cont', 'cont'],
    expected: ['S precios = {"pan": 100} [py_assign]', 'E total = precios["pan"] + precios["leche"] ! KeyError [py_assign]'],
    errorMark: 'precios["leche"]',
  },
  {
    name: 'NameError',
    src: 'x = 1\nprint(y)\n',
    cmds: ['over', 'cont', 'cont'],
    expected: ['S x = 1 [py_assign]', 'S print(y) [py_expr]', 'E print(y) ! NameError [py_expr]'],
    errorMark: 'y',
  },
  {
    name: 'TypeError con ñ en el nombre',
    src: 'año = "2024"\nsiguiente = año + 1\n',
    cmds: ['cont', 'cont'],
    expected: ['S año = "2024" [py_assign]', 'E siguiente = año + 1 ! TypeError [py_assign]'],
    errorMark: 'año + 1',
  },
  {
    name: 'excepción atrapada por el try del llamador: no pausa',
    src: 'def f():\n    return 1 / 0\ntry:\n    f()\nexcept ZeroDivisionError:\n    pass\nprint("ok")\n',
    cmds: ['cont', 'cont'],
    expected: ['S def f(): [py_def]'],
  },
  {
    name: 'raise explícito sin atrapar',
    src: 'def validar(n):\n    if n < 0:\n        raise ValueError("negativo")\n    return n\nvalidar(-1)\n',
    cmds: ['cont', 'cont'],
    expected: ['S def validar(n): [py_def]', 'E raise ValueError("negativo") ! ValueError [py_opaque_stmt]'],
    errorMark: 'raise ValueError("negativo")',
  },
  {
    name: 'entrar en una función desde un for',
    src: 'def doble(x):\n    return 2 * x\nfor v in [1]:\n    print(doble(v))\n',
    cmds: ['over', 'over', 'into', 'into', 'into'],
    expected: [
      'S def doble(x): [py_def]',
      'S for v in [1]: [py_for]',
      'S print(doble(v)) [py_expr]',
      'S return 2 * x [py_return]',
      'R return 2 * x → 2 [py_return]',
      'S for v in [1]: [py_for]',
    ],
  },
  {
    name: 'paso por encima de una llamada recursiva',
    src: 'def suma(n):\n    if n == 0:\n        return 0\n    return n + suma(n - 1)\nr = suma(3)\n',
    cmds: [],
    expected: ['S def suma(n): [py_def]', 'S r = suma(3) [py_assign]'],
  },
  {
    name: 'varios return: se pausa en el que se ejecuta',
    src: 'def signo(n):\n    if n > 0:\n        return "+"\n    return "-"\ns = signo(-2)\n',
    cmds: ['over', 'into', 'into', 'into'],
    expected: ['S def signo(n): [py_def]', 'S s = signo(-2) [py_assign]', 'S if n > 0: [py_if]', 'S return "-" [py_return]', 'R return "-" → - [py_return]'],
  },
  {
    name: 'asignación aumentada sobre un subíndice',
    src: 'l = [0]\nl[0] += 5\nprint(l)\n',
    cmds: [],
    expected: ['S l = [0] [py_assign]', 'S l[0] += 5 [py_aug_assign]', 'S print(l) [py_expr]'],
  },
  {
    name: 'comentarios y líneas en blanco no pausan',
    src: '# inicio\na = 1\n\n# medio\nb = 2\n',
    cmds: [],
    expected: ['S a = 1 [py_assign]', 'S b = 2 [py_assign]'],
  },
  {
    name: 'docstring: no hay pausa en esa línea',
    src: 'def f():\n    """Doc."""\n    return 1\nf()\n',
    cmds: ['over', 'into', 'into'],
    expected: ['S def f(): [py_def]', 'S f() [py_expr]', 'S return 1 [py_return]', 'R return 1 → 1 [py_return]'],
  },
  {
    name: 'import y llamada a math',
    src: 'import math\nr = math.sqrt(16)\n',
    cmds: [],
    expected: ['S import math [py_import]', 'S r = math.sqrt(16) [py_assign]'],
  },
  {
    name: 'pass dentro de un for',
    src: 'for _ in range(1):\n    pass\n',
    cmds: [],
    expected: ['S for _ in range(1): [py_for]', 'S pass [py_pass]', 'S for _ in range(1): [py_for]'],
  },
  {
    name: 'if falso sin else',
    src: 'x = 0\nif x:\n    print("no")\nprint("fin")\n',
    cmds: [],
    expected: ['S x = 0 [py_assign]', 'S if x: [py_if]', 'S print("fin") [py_expr]'],
  },
  {
    name: 'while que no entra',
    src: 'n = 5\nwhile n < 0:\n    n -= 1\n',
    cmds: [],
    expected: ['S n = 5 [py_assign]', 'S while n < 0: [py_while]'],
  },
  {
    name: 'continue dentro de un while',
    src: 'n = 0\nwhile n < 2:\n    n += 1\n    continue\n',
    cmds: [],
    expected: [
      'S n = 0 [py_assign]',
      'S while n < 2: [py_while]',
      'S n += 1 [py_aug_assign]',
      'S continue [py_continue]',
      'S while n < 2: [py_while]',
      'S n += 1 [py_aug_assign]',
      'S continue [py_continue]',
      'S while n < 2: [py_while]',
    ],
  },
  {
    name: 'breakpoint en la cabecera de un for: una pausa por iteración',
    src: 'for i in range(2):\n    x = i\n',
    breakpoints: [1],
    cmds: ['cont', 'cont', 'cont'],
    expected: ['S for i in range(2): [py_for]', 'B for i in range(2): [py_for]', 'B for i in range(2): [py_for]'],
  },
  {
    name: 'emoji en el string antes de un índice fuera de rango',
    src: 's = "🐍🐍"\nc = s[5]\n',
    cmds: ['cont', 'cont'],
    expected: ['S s = "🐍🐍" [py_assign]', 'E c = s[5] ! IndexError [py_assign]'],
    errorMark: 's[5]',
  },
  {
    name: 'lambda: entrar y retornar en la misma sentencia',
    src: 'f = lambda x: x + 1\ny = f(1)\n',
    cmds: ['over', 'into', 'into', 'into'],
    expected: ['S f = lambda x: x + 1 [py_assign]', 'S y = f(1) [py_assign]', 'S f = lambda x: x + 1 [py_assign]', 'R f = lambda x: x + 1 → 2 [py_assign]'],
  },
  {
    name: 'métodos fuera del subconjunto dentro de un print',
    src: 'nombre = "Ana"\nsaludo = "Hola " + nombre\nprint(saludo.upper())\n',
    cmds: [],
    expected: ['S nombre = "Ana" [py_assign]', 'S saludo = "Hola " + nombre [py_assign]', 'S print(saludo.upper()) [py_expr]'],
  },
  {
    name: 'if/else con in sobre un diccionario',
    src: 'd = {}\nif "k" in d:\n    print(d["k"])\nelse:\n    d["k"] = 1\n',
    cmds: [],
    expected: ['S d = {} [py_assign]', 'S if "k" in d: [py_if]', 'S d["k"] = 1 [py_assign]'],
  },
  {
    name: 'return sin valor devuelve None',
    src: 'def f():\n    return\nf()\n',
    cmds: ['over', 'into', 'into'],
    expected: ['S def f(): [py_def]', 'S f() [py_expr]', 'S return [py_return]', 'R return → None [py_return]'],
  },
  {
    name: 'intercambio con tuplas',
    src: 'a, b = 1, 2\na, b = b, a\n',
    cmds: [],
    expected: ['S a, b = 1, 2 [py_assign]', 'S a, b = b, a [py_assign]'],
  },
  {
    // CPython emite LINE para las líneas 2, 3 y otra vez 2 de la misma
    // sentencia; la depuración es por sentencia (§4): una sola pausa.
    name: 'sentencia multilínea: una sola pausa',
    src: 'x = 2\ntotal = (1 +\n         x)\nprint(total)\n',
    cmds: [],
    expected: ['S x = 2 [py_assign]', 'S total = (1 +         x) [py_assign]', 'S print(total) [py_expr]'],
  },
  {
    // Limitación de CPython 3.14: un salto hacia atrás a la misma línea no
    // emite otro LINE, así que un bucle escrito en una sola línea pausa una
    // vez (pausar en cada iteración pediría eventos de salto). G nunca
    // escribe bucles en una línea.
    name: 'bucle de una sola línea: una pausa (limitación de CPython)',
    src: 'for i in range(2): print(i)\nfin = 1\n',
    cmds: [],
    expected: ['S for i in range(2): print(i) [py_for]', 'S fin = 1 [py_assign]'],
  },
  {
    name: 'cadena de elif hasta el else',
    src: 'x = 0\nif x > 0:\n    s = 1\nelif x < 0:\n    s = -1\nelse:\n    s = 0\n',
    cmds: [],
    expected: ['S x = 0 [py_assign]', 'S if x > 0: [py_if]', 'S elif x < 0: [py_if]', 'S s = 0 [py_assign]'],
  },
];

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** La pestaña de `name`, con su texto sincronizado. */
async function showTab(name: string) {
  const active = () => page.evaluate(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent);
  if ((await active()) !== name) await page.click(`#file-tabs [role="tab"]:text-is("${name}")`);
  await page.waitForFunction(
    (n) =>
      document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === n && (window as any).__hijitus.syncState().texto === 'al-dia',
    name,
    { timeout: 20_000 },
  );
}

/** M22: crea (o actualiza) los otros archivos del proyecto y vuelve al programa. */
async function setFiles(files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    const exists = await page.locator(`#file-tabs [role="tab"]:text-is("${name}")`).count();
    if (!exists) {
      await page.click('#explorer-new');
      await page.locator('#ask-dialog[open] #ask-field').waitFor();
      await page.fill('#ask-field', name);
      await page.click('#ask-ok');
    }
    await showTab(name);
    await page.evaluate((x) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
    }, text);
    await page.waitForFunction(() => (window as any).__hijitus.syncState().texto === 'al-dia');
  }
  await showTab(HOME);
}

/** M22: pone o saca los breakpoints de los otros archivos. */
async function setFileBreakpoints(bps: Record<string, number[]>, on: boolean) {
  for (const [name, lines] of Object.entries(bps)) {
    await showTab(name);
    for (const l of lines) await page.evaluate(([n, o]) => (window as any).__hijitus.setBreakpoint(n, o), [l, on] as const);
  }
  await showTab(HOME);
}

async function trace(c: Case): Promise<{ pauses: string[]; errorMark: string[] }> {
  await showTab(HOME);
  if (c.files) await setFiles(c.files);
  if (c.fileBreakpoints) await setFileBreakpoints(c.fileBreakpoints, true);
  await page.evaluate((src) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: src } });
  }, c.src);
  await page.waitForTimeout(400);
  for (const l of c.breakpoints ?? []) await page.evaluate(([n, cond]) => (window as any).__hijitus.setBreakpoint(n, true, cond), [l, c.conditions?.[l]] as const);
  const cursorTo = async (line: number) => {
    await page.evaluate((n) => {
      const v = (window as any).__hijitus.view;
      v.focus();
      v.dispatch({ selection: { anchor: v.state.doc.line(n).from } });
    }, line);
    await page.keyboard.press('Control+F10');
  };
  if (c.startTo) await cursorTo(c.startTo);
  else await page.click(c.run ? '#btn-run' : '#btn-debug');
  const pauses: string[] = [];
  const cmds = [...c.cmds];
  for (let guard = 0; guard < 40; guard++) {
    await page.waitForFunction(() => ['paused', 'idle'].includes((window as any).__hijitus.runner().current), null, { timeout: 10_000 });
    // M22: si la pausa es de otro archivo, se muestra ese; se espera a que esté marcada.
    await page.waitForFunction(
      (home) => {
        const r = (window as any).__hijitus.runner();
        if (r.current !== 'paused') return true;
        return document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === (r.lastPause.pos.file ?? home) && !!document.querySelector('.cm-run-active');
      },
      HOME,
      { timeout: 10_000 },
    );
    const st = await page.evaluate(() => {
      const h = (window as any).__hijitus;
      const r = h.runner();
      if (r.current !== 'paused') return null;
      const p = r.lastPause;
      const active = [...document.querySelectorAll('.cm-run-active')].map((e) => e.textContent).join('');
      const marked = document.querySelector('#blocks .hijitus-active-header, #blocks .blocklyHighlighted');
      const g = marked?.classList.contains('hijitus-active-header') ? marked.parentNode : marked;
      const id = (g as Element | null)?.getAttribute('data-id');
      const type = id ? h.ws.getBlockById(id)?.type : null;
      const cond = /: (\w+Error)/.exec(p.conditionError ?? '')?.[1] ?? null;
      return { seq: p.seq, reason: p.reason, active, type, ret: p.returnValue?.v ?? null, exc: p.exception?.type ?? null, cond, file: p.pos.file ?? null };
    });
    if (!st) break;
    const code = { step: 'S', breakpoint: 'B', return: 'R', exception: 'E' }[st.reason as string];
    pauses.push(`${code} ${st.file ? `${st.file}: ` : ''}${st.active}${st.ret !== null ? ` → ${st.ret}` : ''}${st.exc ? ` ! ${st.exc}` : ''}${st.cond ? ` ¿ ${st.cond}` : ''} [${st.type}]`);
    const cmd = cmds.shift() ?? 'over';
    // Esperar a que el comando se procese antes de mirar el próximo estado.
    if (cmd.startsWith('cursor:')) await cursorTo(Number(cmd.slice(7)));
    else await page.keyboard.press({ over: 'F10', into: 'F11', out: 'Shift+F11', cont: 'F5' }[cmd as 'over']);
    await page.waitForFunction(
      (prev) => {
        const r = (window as any).__hijitus.runner();
        return r.current === 'idle' || (r.current === 'paused' && r.lastPause?.seq !== prev);
      },
      st.seq,
      { timeout: 10_000 },
    );
  }
  await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 10_000 });
  // M22: el error de otro archivo se marca después de mostrarlo.
  if (c.errorMark) await page.waitForFunction(() => !!document.querySelector('.cm-run-error'), null, { timeout: 10_000 });
  const errorMark = await page.locator('.cm-run-error').allInnerTexts();
  await showTab(HOME);
  for (const l of c.breakpoints ?? []) await page.evaluate((n) => (window as any).__hijitus.setBreakpoint(n, false), l);
  if (c.fileBreakpoints) await setFileBreakpoints(c.fileBreakpoints, false);
  return { pauses, errorMark };
}

describe('trazas de referencia del depurador (SPEC §6.3)', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const r = await trace(c);
      expect(r.pauses).toEqual(c.expected);
      if (c.errorMark) expect(r.errorMark).toEqual([c.errorMark]);
    });
  }
});
