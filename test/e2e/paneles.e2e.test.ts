/**
 * Paneles reorganizables (dock.ts): arrastrar una pestaña a otro grupo (se
 * superponen), a un lado (divide) o al borde; el teclado; los divisores; y la
 * disposición guardada.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });

/** La disposición como texto: grupos 'a|b*' (* el que se ve), divisiones [dir, ...]. */
function shape(n: any): unknown {
  if (n.kind === 'group') return n.panels.map((p: string) => (p === n.active ? `${p}*` : p)).join('|');
  return [n.dir, ...n.children.map(shape)];
}
const layout = async () => shape(JSON.parse((await page.evaluate(() => localStorage.getItem('hijitus-paneles'))) ?? 'null'));
/** Las pestañas visibles de cada grupo, en orden. */
const groups = () =>
  page.locator('.dock-group:visible').evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll<HTMLElement>('.dock-tab')].filter((t) => !t.hidden).map((t) => t.textContent)));
const box = async (sel: string) => (await page.locator(sel).boundingBox())!;

async function drag(tab: string, x: number, y: number) {
  const b = await box(`#tab-${tab}`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 20, b.y + b.height / 2 + 20, { steps: 4 });
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await synced();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('paneles reorganizables', () => {
  it('la disposición por omisión: código y bloques arriba, terminal y lo demás abajo', async () => {
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
    expect(await page.locator('#tab-vars').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#vars').isVisible()).toBe(true);
    expect(await page.locator('#lienzo').isVisible()).toBe(false);
  });

  it('arrastrar el lienzo sobre los bloques lo superpone como pestaña', async () => {
    const b = await box('#blocks');
    await drag('lienzo', b.x + b.width / 2, b.y + b.height / 2);
    expect(await groups()).toEqual([['Código'], ['Bloques', 'Lienzo'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Esquema', 'Historial']]);
    expect(await page.locator('#lienzo').isVisible()).toBe(true);
    expect(await page.locator('#blocks').isVisible()).toBe(false);
    // Clic en la pestaña: vuelven los bloques, con su espacio de trabajo intacto.
    await page.click('#tab-bloques');
    expect(await page.locator('#blocks .blocklySvg').isVisible()).toBe(true);
    expect(await page.locator('#lienzo').isVisible()).toBe(false);
  });

  it('soltar en el borde de un grupo lo divide; la terminal al lado del código', async () => {
    const t = await box('#text');
    await drag('terminal', t.x + t.width - 10, t.y + t.height / 2);
    expect(await layout()).toEqual(['col', ['row', 'editor*', 'terminal*', 'bloques*|lienzo'], 'apunte|guia|consigna|casos|vars*|esquema|historial']);
    // Los dos se ven a la vez, uno al lado del otro.
    const a = await box('#text');
    const c = await box('#console');
    expect(Math.abs(a.y - c.y)).toBeLessThan(2);
    expect(c.x).toBeGreaterThan(a.x + a.width - 2);
    // El código sigue editable después de moverse.
    await page.click('#editor-panel .cm-line >> nth=0', { position: { x: 4, y: 4 } });
    await page.keyboard.press('Control+Home');
    await page.keyboard.type('# hola\n');
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString().includes('# hola'));
  });

  it('al borde de toda la disposición', async () => {
    const d = await box('#dock');
    await drag('consigna', d.x + d.width - 4, d.y + d.height / 2);
    const s = (await layout()) as any[];
    expect(s[0]).toBe('row');
    expect(s[s.length - 1]).toBe('consigna*');
  });

  it('con el teclado: flechas entre pestañas y Alt+Mayús+flecha mueve el panel', async () => {
    await page.focus('#tab-bloques');
    await page.keyboard.press('ArrowRight');
    expect(await page.locator('#tab-lienzo').getAttribute('aria-selected')).toBe('true');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('tab-lienzo');
    // El lienzo pasa al grupo de abajo (Variables).
    await page.keyboard.press('Alt+Shift+ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('tab-lienzo');
    expect((await groups()).find((g) => g.includes('Lienzo'))).toEqual(['Apunte', 'Pruebas', 'Variables', 'Esquema', 'Historial', 'Lienzo']);
  });

  it('los divisores cambian el tamaño, con el mouse y con el teclado', async () => {
    const sep = page.locator('.dock-splitter[aria-orientation="vertical"]').first();
    const before = (await box('#text')).width;
    const s = (await sep.boundingBox())!;
    await page.mouse.move(s.x + 2, s.y + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.x + 120, s.y + s.height / 2, { steps: 6 });
    await page.mouse.up();
    const after = (await box('#text')).width;
    expect(after - before).toBeGreaterThan(80);
    await sep.focus();
    await page.keyboard.press('ArrowLeft');
    expect((await box('#text')).width).toBeLessThan(after);
    // Blockly se acomoda a su panel.
    await page.waitForFunction(() => {
      const svg = document.querySelector('#blocks .blocklySvg')!.getBoundingClientRect();
      const host = document.getElementById('blocks')!.getBoundingClientRect();
      return Math.abs(svg.width - host.width) < 2;
    });
  });

  it('la disposición se recuerda al recargar, y Ayuda › Restablecer los paneles vuelve a la de siempre', async () => {
    const saved = await layout();
    await page.reload();
    await synced();
    expect(await layout()).toEqual(saved);
    expect((await groups()).find((g) => g.includes('Lienzo'))).toEqual(['Apunte', 'Pruebas', 'Variables', 'Esquema', 'Historial', 'Lienzo']);
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
  });

  it('Ejecutar un dibujo trae el lienzo al frente, esté donde esté', async () => {
    const b = await box('#blocks');
    await drag('lienzo', b.x + b.width / 2, b.y + b.height / 2);
    await page.click('#tab-bloques');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'import lienzo\nlienzo.rect(10, 10, 50, 50)\n' } });
    });
    await synced();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('tab-lienzo')!.getAttribute('aria-selected') === 'true', null, { timeout: 60_000 });
    expect(await page.locator('#lienzo').isVisible()).toBe(true);
  });

  it('si se mueven todos los paneles de abajo, los de arriba ocupan su lugar', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    // Los de abajo, uno por uno hacia arriba con el teclado (los que no están disponibles quedan, ocultos).
    for (const id of ['terminal', 'apunte', 'guia', 'consigna', 'casos', 'vars', 'lienzo', 'esquema', 'historial']) {
      const tab = page.locator(`#tab-${id}`);
      if (!(await tab.isVisible())) continue;
      await tab.focus();
      await page.keyboard.press('Alt+Shift+ArrowUp');
    }
    // Ya no queda nada visible abajo: lo de arriba llega hasta el pie.
    const dock = await box('.dock');
    const visibles = await page.evaluate(() =>
      [...document.querySelectorAll('.dock-group')].filter((g) => (g as HTMLElement).offsetParent !== null).map((g) => g.getBoundingClientRect().bottom),
    );
    expect(Math.max(...visibles)).toBeGreaterThan(dock.y + dock.height - 2);
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
  });

  it('sin errores de página', () => {
    expect(errors).toEqual([]);
  });
});
