/**
 * F0(b): pausa con Atomics.wait + sys.monitoring en Pyodide (SPEC §7.1, §4).
 * Maneja el runtime a través de `window.__hijitus.runtime` (solo en desarrollo).
 */
import { launchBrowser, } from './browser.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { readFileSync } from 'node:fs';
import { lineasEntrada, llamadaDe, veredicto, veredictoDe, type Modo } from '../../src/app/casos.js';
import { aCasos, desdeJson, normalizar } from '../../src/app/pruebas.js';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runtime);
  // Un runtime de prueba (sin reserva, salvo en el test de Stop) que registra todos los eventos.
  await page.evaluate(async () => {
    const { Runtime } = (window as any).__hijitus.runtime;
    const rt = new Runtime('/pyodide/', { reserve: true });
    const w = window as any;
    w.rt = rt;
    w.events = [];
    w.times = [];
    rt.on((e: any) => {
      w.events.push(e);
      w.times.push(performance.now());
    });
    w.ready = await rt.ready;
  });
}, 120_000);

// Cada test deja el runtime libre aunque falle a mitad de una ejecución.
afterEach(async () => {
  await page.evaluate(async () => {
    const w = window as any;
    if (w.rt.isRunning) w.rt.stop();
    await new Promise<void>((res) => {
      const t = setInterval(() => {
        if (!w.rt.isRunning) {
          clearInterval(t);
          res();
        }
      }, 20);
    });
    await w.rt.ready;
  });
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** Espera el próximo evento de tipo `type` a partir del índice `from`. */
async function waitEvent(type: string, from: number): Promise<{ e: any; i: number }> {
  const handle = await page.waitForFunction(
    ([t, f]) => {
      const ev = (window as any).events as any[];
      for (let i = f as number; i < ev.length; i++) if (ev[i].type === t) return { e: ev[i], i };
      return null;
    },
    [type, from],
    { timeout: 20_000 },
  );
  return (await handle.jsonValue()) as { e: any; i: number };
}
const count = () => page.evaluate(() => (window as any).events.length as number);
const start = (code: string, mode: 'run' | 'debug', bps: number[] = []) =>
  page.evaluate(([c, m, b]) => (window as any).rt.start(c, m, b), [code, mode, bps] as const);
const cmd = (name: string) => page.evaluate((n) => (window as any).rt.command((window as any).__hijitus.runtime.Cmd[n]), name);
const output = (from: number) =>
  page.evaluate((f) => ((window as any).events as any[]).slice(f).filter((e) => e.type === 'stdout').map((e) => e.text).join(''), from);

describe('runtime en Pyodide (Modo A)', () => {
  it('la página está aislada y Pyodide trae Python >= 3.12', async () => {
    expect(await page.evaluate(() => (window as any).__hijitus.runtime.modeAAvailable())).toBe(true);
    const ready = await page.evaluate(() => (window as any).ready);
    const [maj, min] = ready.python.split('.').map(Number);
    expect(maj * 100 + min).toBeGreaterThanOrEqual(312);
    console.log(`Pyodide listo en ${Math.round(ready.ms)} ms (Python ${ready.python})`);
  });

  it('RUN: salida y fin normal', async () => {
    const n = await count();
    await start('for i in range(3):\n    print(i, "ñ")\n', 'run');
    const f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
    expect(await output(n)).toBe('0 ñ\n1 ñ\n2 ñ\n');
  });

  it('input() síncrono con Atomics.wait', async () => {
    const n = await count();
    await start('nombre = input("¿Nombre? ")\nprint("hola", nombre)\n', 'run');
    const req = await waitEvent('input_request', n);
    expect(req.e.prompt).toBe('¿Nombre? ');
    await page.evaluate(() => (window as any).rt.provideInput('Ñandú 🐍'));
    await waitEvent('finished', req.i);
    expect(await output(n)).toBe('¿Nombre? hola Ñandú 🐍\n');
  });

  it('DEBUG: Step Into / Over / Out, pausa al retornar con el valor, y variables', async () => {
    const code = [
      'def doble(x):', //             1
      '    y = x * 2', //             2
      '    return y', //              3
      '', //                          4
      'a = [1, 2]', //                5
      'b = a', //                     6
      'c = doble(3)', //              7
      'print(c)', //                  8
    ].join('\n');
    const n = await count();
    await start(code, 'debug');
    const lines: [string, number][] = [];
    let at = n;
    const pauseAt = async () => {
      const p = await waitEvent('paused', at);
      at = p.i + 1;
      lines.push([p.e.reason, p.e.pos.line]);
      return p.e;
    };
    await pauseAt(); //                                  línea 1 (def)
    await cmd('STEP_OVER');
    await pauseAt(); //                                  línea 5
    await cmd('STEP_OVER');
    await pauseAt(); //                                  línea 6
    await cmd('STEP_OVER');
    const p7 = await pauseAt(); //                       línea 7: a y b son la misma lista
    const vars = Object.fromEntries(p7.stack[0].vars);
    expect(vars.a.t).toBe('list');
    expect(vars.b).toEqual({ t: 'ref', id: vars.a.id, of: 'list' });
    await cmd('STEP_INTO');
    const p2 = await pauseAt(); //                       línea 2, dentro de doble
    expect(p2.stack.map((f: any) => f.name)).toEqual(['doble', '<módulo>']);
    await cmd('STEP_OVER');
    await pauseAt(); //                                  línea 3
    await cmd('STEP_OVER');
    const ret = await pauseAt(); //                      retorno con valor 6
    expect(ret.reason).toBe('return');
    expect(ret.returnValue).toEqual({ t: 'int', v: '6' });
    await cmd('STEP_OVER');
    // CPython no emite otro LINE al volver a la mitad de la línea 7.
    await pauseAt(); //                                  línea 8
    await cmd('CONTINUE');
    const f = await waitEvent('finished', at);
    expect(f.e.status).toBe('ok');
    expect(lines).toEqual([
      ['step', 1], ['step', 5], ['step', 6], ['step', 7], ['step', 2], ['step', 3],
      ['return', 3], ['step', 8],
    ]);
  });

  it('Step Out sale de la función', async () => {
    const code = 'def f():\n    a = 1\n    b = 2\n    return a + b\n\nr = f()\nprint(r)\n';
    const n = await count();
    await start(code, 'debug', [2]);
    let p = await waitEvent('paused', n); // línea 1
    await cmd('CONTINUE');
    p = await waitEvent('paused', p.i + 1); // breakpoint en 2
    expect([p.e.reason, p.e.pos.line]).toEqual(['breakpoint', 2]);
    await cmd('STEP_OUT');
    p = await waitEvent('paused', p.i + 1); // retorno de f
    expect(p.e.reason).toBe('return');
    await cmd('STEP_OUT');
    p = await waitEvent('paused', p.i + 1); // siguiente línea del módulo (no hay otro LINE en la 6)
    expect(p.e.pos.line).toBe(7);
    await cmd('CONTINUE');
    await waitEvent('finished', p.i);
  });

  it('RUN con breakpoints pausa solo en ellos', async () => {
    const n = await count();
    await start('s = 0\nfor i in range(1000):\n    s += i\nprint(s)\n', 'run', [4]);
    const p = await waitEvent('paused', n);
    expect([p.e.reason, p.e.pos.line]).toEqual(['breakpoint', 4]);
    expect(Object.fromEntries(p.e.stack[0].vars).s).toEqual({ t: 'int', v: '499500' });
    await cmd('CONTINUE');
    await waitEvent('finished', p.i);
  });

  it('posiciones PEP 657 en bytes se convierten a UTF-16 con tildes y emojis', async () => {
    const line = 'señal = "🐍" + lista[ñ]';
    const n = await count();
    await start(`lista = [1]\nñ = 0\n${line}\n`, 'run');
    const f = await waitEvent('finished', n);
    expect(f.e.status).toBe('error');
    expect(f.e.error.type).toBe('TypeError');
    const { line: l, col, endCol } = f.e.error.pos;
    expect(l).toBe(3);
    const [from, to] = await page.evaluate(
      ([t, c, e]) => {
        const conv = (window as any).__hijitus.runtime.byteColToUtf16;
        return [conv(t, c), conv(t, e)];
      },
      [line, col, endCol] as const,
    );
    // La subexpresión que falló: `"🐍" + lista[ñ]`.
    expect(line.slice(from, to)).toBe('"🐍" + lista[ñ]');
  });

  it('error en tiempo de ejecución: último frame <alumno>, traceback sin el arnés', async () => {
    const n = await count();
    await start('def f(l):\n    return l[3]\n\nf([1, 2])\n', 'run');
    const f = await waitEvent('finished', n);
    expect(f.e.error.type).toBe('IndexError');
    expect(f.e.error.pos.line).toBe(2);
    expect(f.e.error.traceback).toContain('File "<alumno>", line 2');
    expect(f.e.error.traceback).not.toContain('hijitus');
  });

  it('recursión infinita da RecursionError y el intérprete sigue vivo', async () => {
    let n = await count();
    await start('def f(n):\n    return f(n + 1)\n\nf(0)\n', 'run');
    let f = await waitEvent('finished', n);
    expect(f.e.error.type).toBe('RecursionError');
    n = await count();
    await start('print("sigo")\n', 'run');
    f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
  });

  it('Stop en pausa, en input() y corriendo (interrupt buffer)', async () => {
    const stopAndWait = async (from: number) => {
      const t0 = Date.now();
      await page.evaluate(() => (window as any).rt.stop());
      const f = await waitEvent('finished', from);
      return { status: f.e.status, ms: Date.now() - t0 };
    };
    let n = await count();
    await start('x = 1\ny = 2\n', 'debug');
    let p = await waitEvent('paused', n);
    expect(await stopAndWait(p.i)).toMatchObject({ status: 'stopped' });

    n = await count();
    await start('input()\n', 'run');
    p = await waitEvent('input_request', n);
    expect(await stopAndWait(p.i)).toMatchObject({ status: 'stopped' });

    n = await count();
    await start('while True:\n    pass\n', 'run');
    await page.waitForTimeout(300);
    const r = await stopAndWait(n);
    expect(r.status).toBe('stopped');
    expect(r.ms).toBeLessThan(1500); // §6.1: Stop < 1,5 s en el peor caso
  });

  it('Stop con `except:` del alumno: terminate() y se promueve el Worker de reserva', async () => {
    // La reserva se precarga en segundo plano después del Worker activo (unos segundos).
    await page.waitForFunction(() => (window as any).rt.reserveState === 'ready', null, { timeout: 30_000 });
    const n = await count();
    // El bucle interno está dentro del try: atrapa el KeyboardInterrupt y sigue.
    await start('while True:\n    try:\n        while True:\n            pass\n    except BaseException:\n        pass\n', 'run');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const w = window as any;
      w.tStop = performance.now();
      w.rt.stop();
    });
    const r = await waitEvent('restarted', n);
    expect(r.e.reason).toContain('1 s');
    // El reemplazo ya estaba cargado: listo para ejecutar enseguida (§6.1: < 1,5 s).
    const { ready, preloaded } = await page.evaluate(async (i) => {
      const w = window as any;
      // ¿El reemplazo ya estaba cargado? (su `ready` resuelve sin esperar)
      const preloaded = await Promise.race([w.rt.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 0))]);
      return { ready: w.times[i] - w.tStop, preloaded };
    }, r.i);
    console.log(`Stop con terminate() + Worker de reserva: listo en ${Math.round(ready)} ms`);
    expect(preloaded).toBe(true);
    const m = await count();
    await start('print("de nuevo")\n', 'run');
    const f = await waitEvent('finished', m);
    expect(f.e.status).toBe('ok');
    expect(ready).toBeLessThan(1500);
  });

  it('DEBUG pausa ante una excepción que nadie atrapa, con las variables a la vista', async () => {
    const code = [
      'def promedio(notas):', //                1
      '    total = sum(notas)', //               2
      '    return total / len(notas)', //        3
      'try:', //                                 4
      '    promedio([])', //                     5 (atrapada: no pausa)
      'except ZeroDivisionError:', //            6
      '    pass', //                             7
      'vacia = []', //                           8
      'print(promedio(vacia))', //               9 (sin atrapar: pausa en la 3)
    ].join('\n');
    const n = await count();
    await start(code, 'debug');
    let p = await waitEvent('paused', n);
    await cmd('CONTINUE');
    p = await waitEvent('paused', p.i + 1);
    expect(p.e.reason).toBe('exception');
    expect(p.e.exception.type).toBe('ZeroDivisionError');
    expect(p.e.pos.line).toBe(3);
    expect(p.e.stack[0].name).toBe('promedio');
    expect(Object.fromEntries(p.e.stack[0].vars).total).toEqual({ t: 'int', v: '0' });
    await cmd('CONTINUE');
    const f = await waitEvent('finished', p.i);
    expect(f.e.status).toBe('error');
    expect(f.e.error.type).toBe('ZeroDivisionError');
  });

  it('una excepción dentro de una comprensión también pausa (su limpieza no es un try)', async () => {
    const n = await count();
    await start('x = [1 / i for i in range(3)]\n', 'debug');
    let p = await waitEvent('paused', n);
    await cmd('CONTINUE');
    p = await waitEvent('paused', p.i + 1);
    expect([p.e.reason, p.e.exception.type]).toEqual(['exception', 'ZeroDivisionError']);
    await cmd('CONTINUE');
    await waitEvent('finished', p.i);
  });

  it('lienzo (§3.3): operaciones de dibujo, esperar sin espera activa y Stop durante la espera', async () => {
    let n = await count();
    await start('import lienzo\nlienzo.circulo(50, 50, 20, "red", True)\nlienzo.linea(0, 0, 10, 10)\nlienzo.esperar(0.3)\nlienzo.texto(5, 20, "ñandú 🐍")\n', 'run');
    const t0 = Date.now();
    const f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    const ops = await page.evaluate((from) => ((window as any).events as any[]).slice(from).filter((e) => e.type === 'draw').flatMap((e) => e.ops.map((o: any) => o.op)), n);
    expect(ops).toEqual(['circulo', 'linea', 'texto']);

    // Tipos inválidos: error claro en español.
    n = await count();
    await start('import lienzo\nlienzo.rect("a", 0, 1, 1)\n', 'run');
    const g = await waitEvent('finished', n);
    expect(g.e.error.type).toBe('TypeError');
    expect(g.e.error.message).toContain('tiene que ser un número');

    // time.sleep también usa la espera del modo, y Stop la corta.
    n = await count();
    await start('import time\ntime.sleep(30)\nprint("no")\n', 'run');
    await page.waitForTimeout(300);
    const t1 = Date.now();
    await page.evaluate(() => (window as any).rt.stop());
    const h = await waitEvent('finished', n);
    expect(h.e.status).toBe('stopped');
    expect(Date.now() - t1).toBeLessThan(1500);
  });

  it('valores intermedios (v2): subexpresiones en orden, error previsto, llamadas pendientes y cortocircuito', async () => {
    const code = [
      'lista = [3, 4]', //                                   1
      'i = 1', //                                            2
      'total = 10', //                                       3
      'total = total + lista[i] * 2', //                     4
      'x = len(lista) + 1', //                               5
      'ok = i == 0 and 10 / i', //                           6
      'r = total / (i - 1)', //                              7
    ].join('\n');
    const n = await count();
    await start(code, 'debug');
    let at = n;
    const pauseAt = async (line: number) => {
      for (;;) {
        const p = await waitEvent('paused', at);
        at = p.i + 1;
        if (p.e.pos.line === line) return p.e;
        await cmd('STEP_OVER');
      }
    };
    const fmt = (s: any) => `${s.text} = ${s.error ?? (s.pending ? '…' : s.value?.v)}`;
    let p = await pauseAt(4);
    expect(p.subexprs.map(fmt)).toEqual(['total = 10', 'lista = undefined', 'i = 1', 'lista[i] = 4', 'lista[i] * 2 = 8', 'total + lista[i] * 2 = 18']);
    expect(p.subexprs[1].value.t).toBe('list');
    await cmd('STEP_OVER');
    p = await pauseAt(5);
    // len(...) es una llamada: no se evalúa por adelantado.
    expect(p.subexprs.map((x: any) => `${x.text}${x.pending ? ' …' : ''}`)).toEqual(['lista', 'len(lista) …', 'len(lista) + 1 …']);
    await cmd('STEP_OVER');
    p = await pauseAt(6);
    // Cortocircuito: `10 / i` no se evalúa por separado.
    expect(p.subexprs.map((s: any) => s.text)).toEqual(['i', 'i == 0', 'i == 0 and 10 / i']);
    await cmd('STEP_OVER');
    p = await pauseAt(7);
    // El error se ve antes de ejecutar la sentencia.
    expect(p.subexprs.map(fmt).at(-1)).toBe('total / (i - 1) = ZeroDivisionError: division by zero');
    await cmd('CONTINUE');
    // La división por cero no está atrapada: pausa ante la excepción y después termina.
    const ex = await waitEvent('paused', at);
    expect(ex.e.reason).toBe('exception');
    await cmd('CONTINUE');
    await waitEvent('finished', ex.i);
  });

  it('gancho de importación (§5): el programa no puede importar js ni pyodide', async () => {
    for (const code of ['import js\n', 'from js import fetch\n', 'import pyodide.ffi\n', 'import micropip\n', 'import _hijitus_js\n']) {
      const n = await count();
      await start(code, 'run');
      const f = await waitEvent('finished', n);
      expect(f.e.error?.type, code).toBe('ModuleNotFoundError');
      expect(f.e.error.message).toContain('no está disponible en hijitus');
    }
    // Los módulos permitidos siguen funcionando.
    const n = await count();
    await start('import math, random\nprint(math.floor(2.5))\n', 'run');
    const f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
  });

  it('watchdog de RUN (§5): corta un bucle sin fin, pero no cuenta la espera de input()', async () => {
    const r = await page.evaluate(async () => {
      const { Runtime } = (window as any).__hijitus.runtime;
      const rt = new Runtime('/pyodide/', { reserve: false, watchdogSeconds: 1, watchdogGraceMs: 0 });
      await rt.ready;
      const run = (code: string, onInput?: () => void) =>
        new Promise<string[]>((res) => {
          const seen: string[] = [];
          const off = rt.on((e: any) => {
            seen.push(e.type === 'finished' ? `finished:${e.status}` : e.type);
            if (e.type === 'input_request') onInput?.();
            if (e.type === 'finished') {
              off();
              res(seen);
            }
          });
          rt.start(code, 'run');
        });
      const t0 = performance.now();
      const loop = await run('while True:\n    pass\n');
      const loopMs = performance.now() - t0;
      // 1,5 s esperando input(): no debe disparar el watchdog de 1 s.
      const waited = await run('x = input()\nprint(x)\n', () => setTimeout(() => rt.provideInput('ok'), 1500));
      // 2 s dormido (time.sleep, animaciones): tampoco es CPU continua.
      const slept = await run('import time\nfor i in range(4):\n    time.sleep(0.5)\nprint("ok")\n');
      return { loop, loopMs, waited, slept };
    });
    expect(r.loop).toContain('watchdog');
    expect(r.loop.at(-1)).toBe('finished:stopped');
    expect(r.loopMs).toBeLessThan(2500);
    expect(r.waited).not.toContain('watchdog');
    expect(r.waited.at(-1)).toBe('finished:ok');
    expect(r.slept).not.toContain('watchdog');
    expect(r.slept.at(-1)).toBe('finished:ok');
  });

  it('expresiones vigiladas (M25): se evalúan en cada pausa, sin efectos, y se cambian sin salir de la pausa', async () => {
    let n = await count();
    await page.evaluate(
      ([c, w]) => (window as any).rt.start(c, 'debug', [], undefined, { watches: w }),
      ['xs = [1, 2]\nxs.append(3)\nprint(len(xs))\n', ['xs[-1] * 10', 'len(xs)', 'xs.pop()', 'nope', 'a b']] as const,
    );
    let p = await waitEvent('paused', n);
    const shown = (ws: any[]) => ws.map((w) => `${w.text} → ${w.value ? w.value.v : w.error}`);
    // Primera pausa, antes de xs: NameError. Las que tienen llamadas, rechazadas por el harness.
    expect(shown(p.e.watches)).toEqual([
      "xs[-1] * 10 → NameError: name 'xs' is not defined",
      expect.stringMatching(/^len\(xs\) → Tiene una llamada a una función/),
      expect.stringMatching(/^xs\.pop\(\) → Tiene una llamada a una función/),
      "nope → NameError: name 'nope' is not defined",
      'a b → No es una expresión de Python.',
    ]);
    await cmd('STEP_OVER');
    p = await waitEvent('paused', p.i + 1);
    expect(shown(p.e.watches)[0]).toBe('xs[-1] * 10 → 20');
    // Cambiar la lista en la pausa: otra pausa igual, con los valores nuevos.
    n = await count();
    await page.evaluate(() => (window as any).rt.rewatch(['xs[0]', 'xs']));
    const q = await waitEvent('paused', n);
    expect(q.e.pos).toEqual(p.e.pos);
    expect(q.e.stack).toEqual(p.e.stack);
    expect(q.e.watches.map((w: any) => w.text)).toEqual(['xs[0]', 'xs']);
    expect(q.e.watches[0].value.v).toBe('1');
    // xs.pop() nunca corrió: la lista sigue con sus dos elementos, y append le suma el tercero.
    await cmd('CONTINUE');
    const f = await waitEvent('finished', q.i);
    expect(f.e.status).toBe('ok');
    expect(await output(n)).toBe('3\n');
  });

  // Crea su propio Runtime (carga Pyodide otra vez): con la máquina cargada, pasa los 60 s por defecto.
  it('watchdog con «seguir esperando» (M78): duplica el límite, y sin respuesta corta', { timeout: 150_000 }, async () => {
    const r = await page.evaluate(async () => {
      const { Runtime } = (window as any).__hijitus.runtime;
      const rt = new Runtime('/pyodide/', { reserve: false, watchdogSeconds: 1, watchdogGraceMs: 600 });
      await rt.ready;
      const t0 = performance.now();
      const run = (code: string, keepFirst: boolean) =>
        new Promise<string[]>((res) => {
          const seen: string[] = [];
          let asks = 0;
          const off = rt.on((e: any) => {
            if (e.type === 'watchdog_ask') {
              seen.push(`ask:${e.seconds}`);
              if (keepFirst && asks++ === 0) setTimeout(() => rt.keepWaiting(), 200);
            } else if (e.type === 'watchdog') seen.push(`watchdog:${e.seconds}`);
            else if (e.type === 'finished') {
              seen.push(`finished:${e.status}`);
              off();
              res(seen);
            }
          });
          rt.start(code, 'run');
        });
      const loop = await run('while True:\n    pass\n', true);
      const loopMs = performance.now() - t0;
      // Termina solo mientras se pregunta: no se corta.
      const late = await run('import time\nt = time.time()\nwhile time.time() - t < 1.3:\n    pass\nprint("ok")\n', false);
      // La ejecución siguiente vuelve al límite de 1 s.
      const again = await run('while True:\n    pass\n', false);
      return { loop, loopMs, late, again, asking: rt.asking };
    });
    expect(r.loop).toEqual(['ask:1', 'ask:2', 'watchdog:2', 'finished:stopped']);
    // 1 s + 1 s más (el límite duplicado) + 0,6 s de la segunda pregunta.
    expect(r.loopMs).toBeGreaterThan(2400);
    expect(r.loopMs).toBeLessThan(4500);
    expect(r.late).toEqual(['ask:1', 'finished:ok']);
    expect(r.again).toEqual(['ask:1', 'watchdog:1', 'finished:stopped']);
    expect(r.asking).toBe(false);
  });

  it('heurística de memoria (§5): un crecimiento anómalo reinicia el intérprete; la medición real existe en Modo A', async () => {
    const r = await page.evaluate(async () => {
      const { Runtime } = (window as any).__hijitus.runtime;
      // Medición falsa: 100 MB al empezar, y después 100 MB más por medición.
      let mb = 0;
      const rt = new Runtime('/pyodide/', {
        reserve: false,
        memoryLimitBytes: 250 * 2 ** 20,
        memoryPollMs: 50,
        measureMemory: async () => {
          mb += 100;
          return mb * 2 ** 20;
        },
      });
      await rt.ready;
      const seen: string[] = [];
      await new Promise<void>((res) => {
        const off = rt.on((e: any) => {
          seen.push(e.type === 'restarted' ? `restarted:${e.reason}` : e.type === 'finished' ? `finished:${e.status}` : e.type);
          if (e.type === 'finished') {
            off();
            res();
          }
        });
        rt.start('while True:\n    pass\n', 'run');
      });
      // Y vuelve a ejecutar normalmente (con el Worker nuevo, una vez listo).
      await rt.ready;
      const again = await new Promise<string>((res) => {
        const off = rt.on((e: any) => {
          if (e.type === 'finished') {
            off();
            res(e.status);
          }
        });
        rt.start('print(1)\n', 'run');
      });
      return { seen, again, real: typeof (performance as any).measureUserAgentSpecificMemory === 'function' && crossOriginIsolated };
    });
    expect(r.seen.find((s) => s.startsWith('restarted:'))).toContain('demasiada memoria');
    expect(r.seen.at(-1)).toBe('finished:stopped');
    expect(r.again).toBe('ok');
    if (process.env.BROWSER === undefined || process.env.BROWSER === 'chromium') expect(r.real).toBe(true);
  });

  it('latencia de un paso del depurador (§6.1: < 100 ms en Modo A)', async () => {
    const code = Array.from({ length: 40 }, (_, i) => `v${i} = ${i}`).join('\n');
    const n = await count();
    await start(code, 'debug');
    let p = await waitEvent('paused', n);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      // Del comando a la llegada de la pausa, medido dentro de la página.
      await page.evaluate(() => {
        const w = window as any;
        w.t0 = performance.now();
        w.rt.command(w.__hijitus.runtime.Cmd.STEP_OVER);
      });
      p = await waitEvent('paused', p.i + 1);
      times.push(await page.evaluate((i0) => (window as any).times[i0] - (window as any).t0, p.i));
    }
    await page.evaluate(() => (window as any).rt.stop());
    const sorted = [...times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95) - 1]!;
    console.log(`paso del depurador (comando → pausa en la UI): p95 ${p95.toFixed(2)} ms`);
    expect(p95).toBeLessThan(100);
    expect(errors).toEqual([]);
  });
});

/** Probar casos (docs/banco-ejercicios.md §4.4): la conformidad compartida con deckard-python. */
describe('imports entre archivos del proyecto (M22)', () => {
  const util = { name: 'util.py', code: 'PI = 3\n\ndef doble(x):\n    y = x * 2\n    return y\n\ndef falla(l):\n    return l[5]\n' };
  const startWith = (code: string, mode: 'run' | 'debug', files: { name: string; code: string }[], bps: number[] = []) =>
    page.evaluate(([c, m, f, b]) => (window as any).rt.start(c, m, b, undefined, { files: f }), [code, mode, files, bps] as const);

  it('RUN importa otro archivo, de nuevo en cada ejecución', async () => {
    let n = await count();
    await startWith('import util\nfrom util import doble\nprint(util.PI, doble(4))\n', 'run', [util]);
    let f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
    expect(await output(n)).toBe('3 8\n');
    // La ejecución siguiente ve el archivo cambiado, no el módulo de antes.
    n = await count();
    await startWith('import util\nprint(util.PI)\n', 'run', [{ ...util, code: 'PI = 4\n' }]);
    f = await waitEvent('finished', n);
    expect(await output(n)).toBe('4\n');
    // Sin el archivo, no se importa.
    n = await count();
    await startWith('import util\n', 'run', []);
    f = await waitEvent('finished', n);
    expect(f.e.error.type).toBe('ModuleNotFoundError');
  });

  it('el error en otro archivo dice cuál y en qué línea; un error de sintaxis al importarlo también', async () => {
    let n = await count();
    await startWith('import util\n\nutil.falla([1])\n', 'run', [util]);
    let f = await waitEvent('finished', n);
    expect(f.e.error.type).toBe('IndexError');
    expect(f.e.error.pos).toMatchObject({ line: 8, file: 'util.py' });
    expect(f.e.error.traceback).toContain('File "<alumno>", line 3');
    expect(f.e.error.traceback).toContain('File "util.py", line 8');
    expect(f.e.error.traceback).toContain('return l[5]');
    expect(f.e.error.traceback).not.toContain('frozen');
    n = await count();
    await startWith('import util\n', 'run', [{ name: 'util.py', code: 'x = 1\nif x\n' }]);
    f = await waitEvent('finished', n);
    expect(f.e.error.type).toBe('SyntaxError');
    expect(f.e.error.pos).toMatchObject({ line: 2, file: 'util.py' });
  });

  it('DEBUG: Step Into entra al otro archivo, la pila lo nombra y los breakpoints de ese archivo pausan', async () => {
    let n = await count();
    await startWith('from util import doble\nc = doble(3)\nprint(c)\n', 'debug', [util]);
    let at = n;
    const pauseAt = async () => {
      const p = await waitEvent('paused', at);
      at = p.i + 1;
      return p.e;
    };
    expect((await pauseAt()).pos).toMatchObject({ line: 1 });
    await cmd('STEP_INTO'); // entra al módulo util.py mientras se importa
    let p = await pauseAt();
    expect(p.pos).toMatchObject({ line: 1, file: 'util.py' });
    await cmd('STEP_OUT');
    p = await pauseAt();
    expect(p.pos.file).toBeUndefined();
    expect(p.pos.line).toBe(2);
    await cmd('STEP_INTO');
    p = await pauseAt();
    expect(p.pos).toMatchObject({ line: 4, file: 'util.py' });
    expect(p.stack.map((s: any) => [s.name, s.file ?? null])).toEqual([
      ['doble', 'util.py'],
      ['<módulo>', null],
    ]);
    expect(p.stack[0].vars).toContainEqual(['x', { t: 'int', v: '3' }]);
    await cmd('CONTINUE');
    await waitEvent('finished', at);
    expect(await output(n)).toBe('6\n');
    // RUN con un breakpoint en util.py, línea 5 (archivo 1: 1 × 10⁶ + 5).
    n = await count();
    await startWith('from util import doble\nprint(doble(5))\n', 'run', [util], [1_000_005]);
    p = (await waitEvent('paused', n)).e;
    expect(p.reason).toBe('breakpoint');
    expect(p.pos).toMatchObject({ line: 5, file: 'util.py' });
    expect(p.stack[0].vars).toContainEqual(['y', { t: 'int', v: '10' }]);
    await cmd('CONTINUE');
    await waitEvent('finished', n);
  });

  it('Probar casos también importa los otros archivos, en cada caso de nuevo', async () => {
    for (const [entrada, esperado] of [
      ['3', '6\n'],
      ['5', '10\n'],
    ] as const) {
      const n = await count();
      await page.evaluate(
        ([f, e]) => (window as any).rt.start('from util import doble\nprint(doble(int(input())))\n', 'casos', [], undefined, { inputs: [e], files: f }),
        [[util], entrada] as const,
      );
      const f = await waitEvent('finished', n);
      expect(f.e.caso).toMatchObject({ veredicto: 'ok', salida: esperado });
    }
  });

  it('un archivo con el nombre de un módulo del harness no lo rompe', async () => {
    // `_analizar` importa `ast` después de que el programa importó: un `ast.py` del proyecto no lo tapa.
    const n = await count();
    await startWith('import util\nprint(util.doble(2))\n', 'run', [util, { name: 'ast.py', code: 'raise RuntimeError("no")\n' }]);
    const f = await waitEvent('finished', n);
    expect(f.e.status).toBe('ok');
    expect(await output(n)).toBe('4\n');
  });
});

describe('Probar casos: conformidad con deckard-python', () => {
  const casos = (
    JSON.parse(readFileSync(new URL('../fixtures/conformidad-casos.json', import.meta.url), 'utf8')) as {
      casos: { nombre: string; programa: string; entrada: string; esperada: string; comparar: Modo; veredicto: string }[];
    }
  ).casos;
  it.each(casos.map((c) => [c.nombre, c] as const))('%s', async (_n, c) => {
    const from = await count();
    await page.evaluate(([code, inputs]) => (window as any).rt.start(code, 'casos', [], undefined, { inputs }), [c.programa, lineasEntrada(c.entrada)] as const);
    const { e, i } = await waitEvent('finished', from);
    const timedOut = await page.evaluate(([f, t]) => ((window as any).events as any[]).slice(f, t).some((x) => x.type === 'watchdog'), [from, i] as const);
    // En Probar casos el tope es fijo: nunca se pregunta si seguir esperando (M78).
    expect(await page.evaluate(([f, t]) => ((window as any).events as any[]).slice(f, t).some((x) => x.type === 'watchdog_ask'), [from, i] as const)).toBe(false);
    // Nada de lo que imprime el programa va a la consola: la salida vuelve con el resultado.
    expect(await output(from)).toBe('');
    const v = timedOut ? 'tiempo' : e.caso ? veredicto({ nombre: c.nombre, entrada: c.entrada, salida: c.esperada }, e.caso, c.comparar) : 'error';
    expect(v).toBe(c.veredicto);
  }, 30_000);
});

/** Pruebas de función (deckard-python §3.5): la conformidad compartida, en Pyodide. */
describe('pruebas de función: conformidad con deckard-python', () => {
  const conf = JSON.parse(readFileSync(new URL('../fixtures/conformidad-pruebas.json', import.meta.url), 'utf8')) as {
    funciones: { nombre: string; programa: string; prueba: Record<string, unknown>; veredicto: string }[];
  };
  it.each(conf.funciones.map((c) => [c.nombre, c] as const))('%s', async (_n, c) => {
    // La prueba normalizada vuelve a pasar por la validación (como la ficha) y se convierte en caso.
    const { tipo: _t, ...datos } = c.prueba;
    void _t;
    const [caso] = aCasos(normalizar(desdeJson({ formato: 1, pruebas: [datos] })));
    const from = await count();
    await page.evaluate(
      ([code, inputs, llamada]) => (window as any).rt.start(code, 'casos', [], undefined, { inputs, llamada }),
      [c.programa, lineasEntrada(caso!.entrada), llamadaDe(caso!.funcion!)] as const,
    );
    const { e } = await waitEvent('finished', from);
    expect(await output(from)).toBe('');
    const v = e.caso ? await veredictoDe(caso!, e.caso, 'lineas') : 'error';
    expect(v).toBe(c.veredicto);
  }, 30_000);
});
