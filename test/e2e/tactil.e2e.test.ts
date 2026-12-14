/**
 * El lienzo en una tablet (M44): arrastrar un bloque, el menú con pulsación
 * larga y el zoom con dos dedos. En Chromium los toques son reales (CDP,
 * `Input.dispatchTouchEvent`); en Firefox y WebKit, que Playwright no deja
 * tocar así, se simulan con `PointerEvent` de tipo `touch`, que es lo que
 * escucha Blockly.
 */
import { launchBrowser, BROWSER } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let ctx: BrowserContext;
let page: Page;
let cdp: CDPSession | null = null;
const errors: string[] = [];

type Pt = { x: number; y: number };
const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);

/** Un gesto: cada paso es la lista de dedos apoyados (vacía: se levantan todos). */
async function gesture(steps: Pt[][], holdMs = 0) {
  if (cdp) {
    const send = (type: string, pts: Pt[]) =>
      cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) } as never);
    await send('touchStart', steps[0]!);
    if (holdMs) await page.waitForTimeout(holdMs);
    for (const s of steps.slice(1)) await send('touchMove', s);
    await send('touchEnd', []);
    return;
  }
  await page.evaluate(
    async ([steps, holdMs]) => {
      const fire = (type: string, p: Pt, id: number) => {
        const el = document.elementFromPoint(p.x, p.y) ?? document.body;
        el.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 10 + id, pointerType: 'touch', isPrimary: id === 0, clientX: p.x, clientY: p.y, buttons: type === 'pointerup' ? 0 : 1 }),
        );
      };
      const first = steps[0]!;
      first.forEach((p, id) => fire('pointerdown', p, id));
      if (holdMs) await new Promise((r) => setTimeout(r, holdMs));
      let last = first;
      for (const s of steps.slice(1)) {
        s.forEach((p, id) => fire('pointermove', p, id));
        last = s;
        await new Promise((r) => setTimeout(r, 16));
      }
      last.forEach((p, id) => fire('pointerup', p, id));
    },
    [steps, holdMs] as const,
  );
}

/** Punto para tocar el bloque `i` de la primera pila (su borde izquierdo, lejos de los campos). */
const blockPoint = (i: number) =>
  page.evaluate((k) => {
    const { ws } = (window as any).__hijitus;
    let b = ws.getTopBlocks(true)[0];
    for (let j = 0; j < k; j++) b = b.getNextBlock();
    const r = b.getSvgRoot().querySelector(':scope > .blocklyPath').getBoundingClientRect();
    return { x: r.x + 8, y: r.y + 10 };
  }, i);

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  // Un iPad en horizontal.
  ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  if (BROWSER === 'chromium') cdp = await ctx.newCDPSession(page);
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe(`lienzo táctil (M44, ${BROWSER})`, () => {
  it('arrastrar un bloque con el dedo lo mueve en el texto', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\nprint(x)\ny = 2\n' } });
    });
    await page.waitForTimeout(700);
    const from = await blockPoint(2);
    const top = await blockPoint(0);
    const path = Array.from({ length: 16 }, (_, i) => [{ x: from.x + 3, y: from.y + ((top.y - 60 - from.y) * (i + 1)) / 16 }]);
    await gesture([[from], ...path]);
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString() === 'y = 2\nx = 1\nprint(x)\n', null, { timeout: 5000 });
  });

  it('la pulsación larga abre el menú del bloque', async () => {
    await gesture([[await blockPoint(1)]], 1000);
    await page.locator('.blocklyContextMenu').waitFor({ state: 'visible', timeout: 3000 });
    const items = await page.locator('.blocklyContextMenu .blocklyMenuItem').allInnerTexts();
    expect(items.join(' | ')).toContain('Duplicar');
    await page.keyboard.press('Escape');
    await page.locator('.blocklyContextMenu').waitFor({ state: 'hidden' });
    expect(await text()).toBe('y = 2\nx = 1\nprint(x)\n');
  });

  it('dos dedos que se separan acercan el lienzo, sin hacer zoom en la página', async () => {
    const scale = () => page.evaluate(() => (window as any).__hijitus.ws.scale as number);
    const s0 = await scale();
    const c = await page.evaluate(() => {
      const r = document.getElementById('blocks')!.getBoundingClientRect();
      return { x: r.x + r.width * 0.6, y: r.y + r.height * 0.7 };
    });
    const steps = Array.from({ length: 10 }, (_, i) => [
      { x: c.x - 40 - (i + 1) * 8, y: c.y },
      { x: c.x + 40 + (i + 1) * 8, y: c.y },
    ]);
    await gesture([[{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }], ...steps]);
    await page.waitForTimeout(200);
    expect(await scale()).toBeGreaterThan(s0);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY, visualViewport?.scale ?? 1])).toEqual([0, 0, 1]);
    expect(errors).toEqual([]);
  });
});
