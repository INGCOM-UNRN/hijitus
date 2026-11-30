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
 * texto resaltado y, entre corchetes, el tipo del bloque resaltado.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

type Command = 'over' | 'into' | 'out' | 'cont';

interface Case {
  name: string;
  src: string;
  /** Comando a enviar después de cada pausa; si se acaban, `over`. */
  cmds: Command[];
  breakpoints?: number[];
  expected: string[];
  /** Texto que tiene que quedar marcado como error al terminar (PEP 657). */
  errorMark?: string;
}

const CASES: Case[] = [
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
    name: 'try opaco: se resalta la línea que se ejecuta, y la excepción atrapada no pausa',
    src: 'try:\n    x = 1 / 0\nexcept ZeroDivisionError:\n    x = 0\nprint(x)\n',
    cmds: [],
    expected: [
      'S try: [py_opaque_stmt]',
      'S x = 1 / 0 [py_opaque_stmt]',
      'S except ZeroDivisionError: [py_opaque_stmt]',
      'S x = 0 [py_opaque_stmt]',
      'S print(x) [py_expr]',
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
];

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function trace(c: Case): Promise<{ pauses: string[]; errorMark: string[] }> {
  await page.evaluate((src) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: src } });
  }, c.src);
  await page.waitForTimeout(400);
  for (const l of c.breakpoints ?? []) await page.evaluate((n) => (window as any).__hijitus.setBreakpoint(n), l);
  await page.click('#btn-debug');
  const pauses: string[] = [];
  const cmds = [...c.cmds];
  for (let guard = 0; guard < 40; guard++) {
    await page.waitForFunction(() => ['paused', 'idle'].includes((window as any).__hijitus.runner().current), null, { timeout: 10_000 });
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
      return { seq: p.seq, reason: p.reason, active, type, ret: p.returnValue?.v ?? null, exc: p.exception?.type ?? null };
    });
    if (!st) break;
    const code = { step: 'S', breakpoint: 'B', return: 'R', exception: 'E' }[st.reason as string];
    pauses.push(`${code} ${st.active}${st.ret !== null ? ` → ${st.ret}` : ''}${st.exc ? ` ! ${st.exc}` : ''} [${st.type}]`);
    const cmd = cmds.shift() ?? 'over';
    const key = { over: 'F10', into: 'F11', out: 'Shift+F11', cont: 'F5' }[cmd];
    // Esperar a que el comando se procese antes de mirar el próximo estado.
    await page.keyboard.press(key);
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
  const errorMark = await page.locator('.cm-run-error').allInnerTexts();
  for (const l of c.breakpoints ?? []) await page.evaluate((n) => (window as any).__hijitus.setBreakpoint(n, false), l);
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
