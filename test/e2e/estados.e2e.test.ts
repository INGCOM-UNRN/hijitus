/**
 * Estados incompletos (SPEC §2.5, criterio de aceptación §6.3): una prueba de
 * interfaz automatizada por cada fila de la tabla de §2.5.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = async (t: string) => {
  await page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
  await page.waitForTimeout(400);
};
const synced = async () => {
  await page.waitForFunction(
    () => {
      const s = (window as any).__hijitus?.syncState?.();
      return s && s.texto === 'al-dia' && !s.reparseo && document.getElementById('status')!.textContent!.startsWith('Sincronizado');
    },
    null,
    { timeout: 30_000 },
  );
};
const waitText = (pred: (s: string) => boolean) =>
  page.waitForFunction((fnSrc) => new Function('s', `return (${fnSrc})(s)`)((window as any).__hijitus.view.state.doc.toString()), pred.toString(), { timeout: 10_000 });

beforeAll(async () => {
  server = await createServer({ server: { port: 0 } });
  await server.listen();
  browser = await launchBrowser();
  const ctx = await browser.newContext();
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await synced();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('estados incompletos (SPEC §2.5)', () => {
  it('fila 1: error de sintaxis atenúa bloques tras ventana de tolerancia y conserva el árbol previo', async () => {
    await setText('x = 1\n');
    await synced();
    const prevCount = await page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(false).length as number);
    expect(prevCount).toBeGreaterThan(0);

    await setText('if x\n    pass\n');
    await page.waitForFunction(() => document.getElementById('blocks')!.classList.contains('sync-error'), null, { timeout: 5_000 });
    expect(await page.locator('#sb-sync').innerText()).toBe('✖ Error en la línea 1');
    // El árbol previo de bloques se conserva.
    expect(await page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(false).length)).toBe(prevCount);

    await setText('x = 1\n');
    await synced();
    expect(await page.evaluate(() => document.getElementById('blocks')!.classList.contains('sync-error'))).toBe(false);
  });

  it('fila 2: hueco vacío emite ___, avisa si se escribe a mano y RUN se niega a ejecutar', async () => {
    await setText('x = 1\n');
    await synced();
    // Desconectar el valor desde bloques emite `___`.
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const assign = ws.getTopBlocks(true)[0];
      const val = assign.getInputTargetBlock('VALUE');
      val.dispose(false);
    });
    await waitText((s) => s.includes('x = ___'));
    expect(await text()).toContain('x = ___');

    // Escribir `___` a mano avisa identificador reservado y el bloque tiene hueco vacío.
    await setText('y = ___\n');
    await synced();
    expect(await page.locator('#status').innerText()).toContain('___');
    const hasChild = await page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true)[0]?.getInputTargetBlock('VALUE') !== null);
    expect(hasChild).toBe(false);

    // RUN se niega a ejecutar con hueco `___`.
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#console-clear');
    await page.click('#btn-run');
    await page.waitForFunction(
      () => document.getElementById('console-out')!.textContent!.includes('___') || document.getElementById('status')!.textContent!.includes('hueco'),
      null,
      { timeout: 5_000 },
    );
  }, 90_000);

  it('fila 3: cuerpo vacío emite ... y preserva el bloque pass explícito', async () => {
    await setText('if True:\n    ...\n');
    await synced();
    const emptyBody = await page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true)[0]?.getInputTargetBlock('DO0') === null);
    expect(emptyBody).toBe(true);

    // `pass` explícito sí produce un bloque `py_pass`.
    await setText('if True:\n    pass\n');
    await synced();
    const passType = await page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true)[0]?.getInputTargetBlock('DO0')?.type);
    expect(passType).toBe('py_pass');

    // Vaciar el cuerpo desde bloques emite `...`.
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      ws.getTopBlocks(true)[0].getInputTargetBlock('DO0').dispose(false);
    });
    await waitText((s) => s.includes('...'));
    expect(await text()).toContain('...');
  });

  it('fila 4: bloque de valor suelto se marca borrador (# [borrador] <expr>) y conserva su posición', async () => {
    await setText('# [borrador] 1 + 2\nx = 10\n');
    await synced();
    const state = await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const tops = ws.getTopBlocks(true);
      return tops.map((b: any) => ({ type: b.type, enabled: b.isEnabled() }));
    });
    expect(state[0]?.enabled).toBe(false);
    expect(await text()).toBe('# [borrador] 1 + 2\nx = 10\n');

    // Crear un bloque de valor suelto en el lienzo lo marca deshabilitado y lo emite como borrador.
    await setText('x = 10\n');
    await synced();
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const num = ws.newBlock('py_number');
      num.setFieldValue('42', 'RAW');
      num.initSvg();
      num.render();
      num.moveBy(250, 200);
    });
    await waitText((s) => s.includes('# [borrador] 42'));
    expect(await text()).toContain('# [borrador] 42');
  });

  it('fila 5: varias pilas de sentencias sueltas se reordenan en el texto según su orden vertical', async () => {
    await setText('a = 1\nb = 2\n');
    await synced();
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const first = ws.getTopBlocks(true)[0];
      const second = first.getNextBlock();
      // Separamos la segunda sentencia como pila aparte y la movemos por encima de la primera.
      second.unplug(false);
      const p1 = first.getRelativeToSurfaceXY();
      const p2 = second.getRelativeToSurfaceXY();
      second.moveBy(0, p1.y - p2.y - 80);
    });
    await waitText((s) => s.indexOf('b = 2') < s.indexOf('a = 1'));
    expect((await text()).indexOf('b = 2')).toBeLessThan((await text()).indexOf('a = 1'));
  });

  it('fila 6: pila deshabilitada a mano comenta con # [borrador] preservando sangría y no se ejecuta', async () => {
    await setText('if True:\n    print("no-ejecutar")\nprint("si-ejecutar")\n');
    await synced();
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const first = ws.getTopBlocks(true)[0];
      first.setDisabledReason(true, 'MANUALLY_DISABLED');
    });
    await waitText((s) => s.includes('# [borrador] if True:'));
    const t = await text();
    expect(t).toContain('# [borrador] if True:\n# [borrador]     print("no-ejecutar")');

    await page.click('#console-clear');
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    const out = await page.locator('#console-out').innerText();
    expect(out).toContain('si-ejecutar');
    expect(out).not.toContain('no-ejecutar');
    expect(errors).toEqual([]);
  }, 90_000);
});
