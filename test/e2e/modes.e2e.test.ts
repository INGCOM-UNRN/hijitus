/**
 * F0(c): Modos B y C, sin aislamiento entre orígenes (SPEC §3.2, §7.1).
 * El servidor de Vite corre con HIJITUS_NO_COI=1 (sin COOP/COEP).
 */
import { launchBrowser, } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let url: string;

beforeAll(async () => {
  process.env.HIJITUS_NO_COI = '1';
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
  browser = await launchBrowser();
}, 120_000);

afterAll(async () => {
  delete process.env.HIJITUS_NO_COI;
  await browser?.close();
  await server?.close();
});

async function open(ctx: BrowserContext, query = ''): Promise<{ page: Page; errors: string[] }> {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1400, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url + query);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
  return { page, errors };
}

const setText = (page: Page, t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
/**
 * M24: un breakpoint con condición pausa solo cuando es verdadera, y una
 * condición cambiada en la pausa rige desde el próximo Continuar.
 */
async function conditional(page: Page) {
  await setText(page, 's = 0\nfor i in range(6):\n    s += i\nprint(s)\n');
  await page.waitForTimeout(400);
  await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true, 'i == 2'));
  const iNow = () => page.evaluate(() => [...document.querySelectorAll('#vars .var')].map((e) => e.textContent!).find((t) => t.startsWith('i = '))?.split(' ')[2]);
  await page.click('#btn-run');
  await state(page, 'paused');
  expect(await iNow()).toBe('2');
  await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true, 'i == 5'));
  await page.keyboard.press('F5');
  await state(page, 'paused');
  expect(await iNow()).toBe('5');
  await page.keyboard.press('F5');
  await state(page, 'idle');
  expect(await page.locator('#console-out').innerText()).toContain('15');
  await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
}

/**
 * M22: un breakpoint en otro archivo del proyecto viaja con los demás por el
 * canal del modo; la pausa muestra ese archivo, y Continuar termina.
 */
async function imports(page: Page) {
  const tab = (n: string) => `#file-tabs [role="tab"]:text-is("${n}")`;
  const active = () => page.evaluate(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent);
  const showTab = async (n: string) => {
    if ((await active()) !== n) await page.click(tab(n));
    await page.waitForFunction((x) => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === x && (window as any).__hijitus.syncState().texto === 'al-dia', n);
  };
  const home = await active();
  if (!(await page.locator(tab('util.py')).count())) {
    await page.click('#explorer-new');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'util.py');
    await page.click('#ask-ok');
  }
  await showTab('util.py');
  await setText(page, 'def doble(x):\n    y = x * 2\n    return y\n');
  await page.waitForFunction(() => (window as any).__hijitus.syncState().texto === 'al-dia');
  await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true));
  await showTab(home!);
  await setText(page, 'from util import doble\nprint(doble(4))\n');
  await page.waitForTimeout(400);
  await page.click('#console-clear');
  await page.click('#btn-run');
  await state(page, 'paused');
  await page.waitForFunction(
    () => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'util.py' && document.querySelector('.cm-run-active')?.textContent?.trim() === 'return y',
    null,
    { timeout: 15_000 },
  );
  await page.keyboard.press('F5');
  await state(page, 'idle');
  expect(await page.locator('#console-out').innerText()).toContain('8');
  await showTab('util.py');
  await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
  await showTab(home!);
}

/** M25: agrega una expresión vigilada en la pausa, espera su valor y la quita. */
async function watchNow(page: Page, expr: string, shown: string) {
  await page.fill('#watch-input', expr);
  await page.press('#watch-input', 'Enter');
  await page.waitForFunction((s) => document.getElementById('watch-list')!.textContent!.includes(s), shown, { timeout: 10_000 });
  expect(await page.evaluate(() => (window as any).__hijitus.runner().current)).toBe('paused');
  await page.locator('#watch-list .watch-del').first().click();
}

const state = (page: Page, s: string, timeout = 15_000) =>
  page.waitForFunction((x) => (window as any).__hijitus.runner().current === x, s, { timeout });


async function sleepProbe(page: Page, env: string): Promise<{ ms: number; status: string }> {
  return page.evaluate(async (e) => {
    const { Runtime } = (window as any).__hijitus.runtime;
    const rt = new Runtime('/pyodide/', { reserve: false, env: e });
    await rt.ready;
    const t0 = performance.now();
    const status = await new Promise<string>((res) => {
      rt.on((ev: any) => ev.type === 'finished' && res(ev.status));
      rt.start('import lienzo\nlienzo.esperar(0.3)\nlienzo.circulo(1, 1, 1)\n', 'run');
    });
    return { ms: performance.now() - t0, status };
  }, env);
}

describe('Modo B: XHR síncrono por Service Worker', () => {
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    const ctx = await browser.newContext();
    ({ page, errors } = await open(ctx, '?coi=0'));
  }, 120_000);

  it('sin aislamiento, con Service Worker, el IDE elige el Modo B', async () => {
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
    expect(await page.evaluate(() => (window as any).__hijitus.runner().env)).toBe('B');
    expect(await page.locator('#run-mode').innerText()).toContain('Modo B');
  });

  it('input() síncrono y depuración paso a paso', async () => {
    await setText(page, 'n = input("¿n? ")\ndef f(x):\n    return x + "!"\nprint(f(n))\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    expect(await page.locator('#tab-terminal.waiting').count()).toBe(1);
    expect(await page.locator('#status').innerText()).toContain('Esperando entrada');
    await page.fill('#console-input input', 'ñandú 🐍');
    await page.press('#console-input input', 'Enter');
    await state(page, 'idle');
    expect(await page.locator('#tab-terminal.waiting').count()).toBe(0);
    expect(await page.locator('#console-out').innerText()).toBe('¿n? ñandú 🐍\nñandú 🐍!\n');

    await setText(page, 'a = 1\nb = a + 1\nprint(b)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await state(page, 'paused');
    expect(await page.locator('.cm-run-active').allInnerTexts()).toEqual(['a = 1']);
    await page.keyboard.press('F10');
    await state(page, 'paused');
    expect(await page.locator('.cm-run-active').allInnerTexts()).toEqual(['b = a + 1']);
    expect(await page.locator('#vars').innerText()).toContain('a = 1');
    // M25: una expresión vigilada agregada en la pausa se evalúa por el canal del Modo B.
    await watchNow(page, 'a * 10', 'a * 10 = 10');
    await page.keyboard.press('F5');
    await state(page, 'idle');
    expect(await page.locator('#console-out').innerText()).toBe('2\n');
  });

  it('breakpoint en otro archivo del proyecto (M22)', async () => {
    await imports(page);
  });

  it('breakpoint con condición (M24)', async () => {
    await conditional(page);
  });

  it('latencia de un paso (§6.1: < 250 ms en Modo B)', async () => {
    const times = await page.evaluate(async () => {
      const { Runtime, Cmd } = (window as any).__hijitus.runtime;
      const rt = new Runtime('/pyodide/', { reserve: false, env: 'B' });
      await rt.ready;
      const out: number[] = [];
      let t0 = 0;
      let resolveNext: () => void = () => {};
      rt.on((e: any) => {
        if (e.type === 'paused') {
          out.push(performance.now() - t0);
          resolveNext();
        }
      });
      const next = () => new Promise<void>((r) => (resolveNext = r));
      let p = next();
      rt.start(Array.from({ length: 30 }, (_, i) => `v${i} = ${i}`).join('\n'), 'debug');
      await p;
      for (let i = 0; i < 20; i++) {
        p = next();
        t0 = performance.now();
        rt.command(Cmd.STEP_OVER);
        await p;
      }
      rt.stop();
      return out.slice(1);
    });
    const sorted = [...times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95) - 1]!;
    console.log(`Modo B, paso del depurador: p95 ${p95.toFixed(1)} ms`);
    expect(p95).toBeLessThan(250);
  });

  it('long-polling: si el tramo vence, el Worker vuelve a preguntar', async () => {
    const out = await page.evaluate(async () => {
      const { Runtime } = (window as any).__hijitus.runtime;
      // Tramos de 200 ms: la respuesta llega recién después de varios.
      const rt = new Runtime('/pyodide/', { reserve: false, env: 'B', segmentMs: 200 });
      await rt.ready;
      let text = '';
      const done = new Promise<void>((res) =>
        rt.on((e: any) => {
          if (e.type === 'stdout') text += e.text;
          if (e.type === 'input_request') setTimeout(() => rt.provideInput('tarde'), 1100);
          if (e.type === 'finished') res();
        }),
      );
      rt.start('print("llegó", input())\n', 'run');
      await done;
      return text;
    });
    expect(out).toBe('llegó tarde\n');
  });

  it('esperar() del lienzo bloquea sin espera activa (tramo del Service Worker)', async () => {
    const r = await sleepProbe(page, 'B');
    expect(r.status).toBe('ok');
    expect(r.ms).toBeGreaterThanOrEqual(280);
  });

  it('Stop: en pausa por el canal; corriendo, terminate() directo', async () => {
    await setText(page, 'x = 1\ny = 2\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await state(page, 'paused');
    await page.click('#btn-stop');
    await state(page, 'idle');
    expect(await page.locator('#console-out').innerText()).toContain('Ejecución detenida');

    await setText(page, 'while True:\n    pass\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.waitForTimeout(300);
    const t0 = Date.now();
    await page.click('#btn-stop');
    await state(page, 'idle', 30_000);
    expect(await page.locator('#console-out').innerText()).toContain('Se reinició el intérprete');
    console.log(`Modo B, Stop corriendo (terminate): ${Date.now() - t0} ms`);
    expect(errors).toEqual([]);
  });

  it('el botón Entrada precargada la activa también con input() interactivo', async () => {
    const toggle = page.locator('#preload-toggle');
    expect(await toggle.getAttribute('aria-pressed')).toBe('false');
    expect(await page.locator('#preload-row').isVisible()).toBe(false);
    await setText(page, 'a = input("a: ")\nb = input("b: ")\nprint(a + b)\n');
    await page.waitForTimeout(400);
    await toggle.click();
    expect(await toggle.getAttribute('aria-pressed')).toBe('true');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('preload');
    await page.fill('#preload', 'uno\ndos\n');
    await page.click('#btn-run');
    await state(page, 'idle');
    expect(await page.locator('#console-out').innerText()).toBe('a: b: unodos\n');
    expect(await page.locator('#console-input').isHidden()).toBe(true);

    // Se recuerda al recargar; apagado, input() vuelve a preguntar en la terminal.
    await page.reload();
    await state(page, 'idle', 60_000);
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('true');
    await page.click('#preload-toggle');
    expect(await page.locator('#preload-row').isVisible()).toBe(false);
    await setText(page, 'a = input("a: ")\nprint(a)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.click('#btn-stop');
    await state(page, 'idle');
    expect(errors).toEqual([]);
  });
});

describe('Modo C: sin Service Worker', () => {
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    ({ page, errors } = await open(ctx));
  }, 120_000);

  it('sin Service Worker, el IDE elige el Modo C y deshabilita la depuración', async () => {
    expect(await page.evaluate(() => (window as any).__hijitus.runner().env)).toBe('C');
    expect(await page.locator('#btn-debug').isDisabled()).toBe(true);
    expect(await page.locator('#preload-row').isVisible()).toBe(true);
    // En este modo es la única forma de dar entrada: el botón queda prendido y no se apaga.
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('true');
    // Sin `disabled`, para que el tooltip se vea: pide recargar para pasar al Modo A.
    expect(await page.locator('#preload-toggle').getAttribute('aria-disabled')).toBe('true');
    expect(await page.locator('#preload-toggle').getAttribute('title')).toContain('Recargá la página');
    expect(await page.locator('#run-mode').getAttribute('title')).toContain('Modo A');
    await page.locator('#preload-toggle').dispatchEvent('click'); // Playwright no hace clic con aria-disabled
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('la entrada precargada alimenta input(); si se agota, EOFError en español', async () => {
    await setText(page, 'a = input("a: ")\nb = input("b: ")\nprint(a + b)\n');
    await page.waitForTimeout(400);
    await page.fill('#preload', 'uno\ndos\n');
    await page.click('#btn-run');
    await state(page, 'idle');
    expect(await page.locator('#console-out').innerText()).toBe('a: b: unodos\n');

    await page.fill('#preload', 'solo una');
    await page.click('#btn-run');
    await state(page, 'idle');
    const out = await page.locator('#console-out').innerText();
    expect(out).toContain('más datos con input()');
    expect(out).toContain('EOFError');
    expect(errors).toEqual([]);
  });
});

describe('Modo J: JS Promise Integration (en evaluación)', () => {
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    // Sin Service Worker ni memoria compartida: J no depende de ninguno.
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    ({ page, errors } = await open(ctx, '?jspi=1'));
  }, 120_000);

  it('con ?jspi=1 y soporte del motor, el IDE usa el modo J', async () => {
    expect(await page.evaluate(() => (window as any).__hijitus.runner().env)).toBe('J');
    expect(await page.locator('#btn-debug').isDisabled()).toBe(false);
  });

  it('input() interactivo y paso a paso con la pila suspendida', async () => {
    await setText(page, 'n = input("¿n? ")\ndef f(x):\n    return x * 2\nprint(f(int(n)))\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', '21');
    await page.press('#console-input input', 'Enter');
    await state(page, 'idle');
    expect(await page.locator('#console-out').innerText()).toBe('¿n? 21\n42\n');

    await page.click('#btn-debug');
    await state(page, 'paused'); // línea 1
    await page.keyboard.press('F10'); // ejecuta input(): pide la entrada
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', '5');
    await page.press('#console-input input', 'Enter');
    await state(page, 'paused'); // línea 2 (def)
    await page.keyboard.press('F10');
    await state(page, 'paused'); // línea 4
    await page.keyboard.press('F11'); // entra en f
    await state(page, 'paused');
    expect(await page.locator('.cm-run-active').allInnerTexts()).toEqual(['return x * 2']);
    expect(await page.locator('#vars').innerText()).toContain('x = 5');
    // M25: con la pila suspendida, la lista nueva llega con la respuesta del modo J.
    await watchNow(page, 'x + 1', 'x + 1 = 6');
    await page.keyboard.press('F5');
    await state(page, 'idle');
  });

  it('breakpoint en otro archivo del proyecto con la pila suspendida (M22)', async () => {
    await imports(page);
  });

  it('breakpoint con condición con la pila suspendida (M24)', async () => {
    await conditional(page);
  });

  it('esperar() del lienzo con la pila suspendida', async () => {
    const r = await sleepProbe(page, 'J');
    expect(r.status).toBe('ok');
    expect(r.ms).toBeGreaterThanOrEqual(280);
  });

  it('latencia de un paso, recursión infinita y Stop', async () => {
    const r = await page.evaluate(async () => {
      const { Runtime, Cmd } = (window as any).__hijitus.runtime;
      const rt = new Runtime('/pyodide/', { reserve: false, env: 'J' });
      await rt.ready;
      const times: number[] = [];
      let t0 = 0;
      let wake: (e: any) => void = () => {};
      rt.on((e: any) => {
        if (e.type === 'paused') times.push(performance.now() - t0);
        if (e.type === 'paused' || e.type === 'finished') wake(e);
      });
      const next = () => new Promise<any>((res) => (wake = res));
      let p = next();
      rt.start(Array.from({ length: 30 }, (_, i) => `v${i} = ${i}`).join('\n'), 'debug');
      await p;
      for (let i = 0; i < 20; i++) {
        p = next();
        t0 = performance.now();
        rt.command(Cmd.STEP_OVER);
        await p;
      }
      p = next();
      rt.stop();
      const stopped = (await p).status;
      p = next();
      rt.start('def f(n):\n    return f(n + 1)\nf(0)\n', 'run');
      const rec = (await p).error?.type;
      return { times: times.slice(1), stopped, rec };
    });
    const sorted = [...r.times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95) - 1]!;
    console.log(`Modo J, paso del depurador: p95 ${p95.toFixed(2)} ms`);
    expect(p95).toBeLessThan(250);
    expect(r.stopped).toBe('stopped');
    expect(r.rec).toBe('RecursionError');
    expect(errors).toEqual([]);
  });
});
