/**
 * El lienzo solo con teclado (M43): una edición completa sin mouse, con la
 * navegación de Blockly 13, y el texto sincronizado en cada paso.
 */
import { createRequire } from 'node:module';
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

const require = createRequire(import.meta.url);
let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
/** Lo que tiene el foco: `bloque:<tipo>:<id>`, `campo:<valor>`, `texto` u otra cosa. */
const focused = () =>
  page.evaluate(() => {
    const { Blockly } = (window as any).__hijitus;
    if (document.activeElement?.closest('.cm-editor')) return 'texto';
    const n = Blockly.getFocusManager().getFocusedNode();
    if (n instanceof Blockly.BlockSvg) return `bloque:${n.type}:${n.id}`;
    if (n instanceof Blockly.Field) return `campo:${n.getValue()}`;
    return String(n?.constructor?.name ?? null);
  });
const key = async (k: string, ms = 120) => {
  await page.keyboard.press(k);
  await page.waitForTimeout(ms);
};
/** Espera a que el texto sea `t` (la sincronización desde los bloques es casi inmediata). */
const waitText = (t: string) => page.waitForFunction((x) => (window as any).__hijitus.view.state.doc.toString() === x, t, { timeout: 5000 });

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('lienzo con teclado (M43)', () => {
  it('una edición completa sin mouse: ir al bloque, mover, eliminar, editar un campo, insertar y volver al texto', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\nprint(x)\ny = 2\n' } });
      v.focus();
    });
    await page.waitForTimeout(600);

    // Del texto (línea 2) al bloque de esa línea.
    await key('Control+Home');
    await key('ArrowDown');
    await key('Control+Alt+b', 200);
    expect(await focused()).toMatch(/^bloque:py_expr:/);

    // Mover el print abajo de y = 2.
    await key('m');
    await key('ArrowDown');
    await key('Enter');
    await waitText('x = 1\ny = 2\nprint(x)\n');

    // Eliminar y = 2.
    await key('ArrowUp');
    expect(await focused()).toMatch(/^bloque:py_assign:/);
    await key('Delete');
    await waitText('x = 1\nprint(x)\n');

    // Editar el número de x = 1: del texto al bloque, y adentro hasta el campo.
    await key('Control+Alt+b', 200);
    expect(await focused()).toBe('texto');
    await key('Control+Home');
    await key('Control+Alt+b', 200);
    expect(await focused()).toMatch(/^bloque:py_assign:/);
    // Un bloque de un solo campo (el número) se edita con Enter sobre el bloque.
    for (let i = 0; i < 6 && !(await focused()).startsWith('bloque:py_number:'); i++) await key('ArrowRight');
    expect(await focused()).toMatch(/^bloque:py_number:/);
    await key('Enter');
    await key('Control+a');
    await page.keyboard.type('5');
    await key('Enter', 300);
    await waitText('x = 5\nprint(x)\n');

    // Insertar un bloque desde la caja de herramientas: la primera categoría es Recientes (vacía
    // todavía); en Control, el primero es el for preparado (M63) y el segundo, el `if`.
    await key('t', 200);
    await key('ArrowDown', 200);
    await key('ArrowRight', 200);
    await key('ArrowDown', 200);
    await key('Enter', 300);
    await key('Enter', 600);
    // Queda como una pila nueva, con su hueco y su cuerpo vacío.
    expect(await text()).toBe('if ___:\n    ...\nx = 5\nprint(x)\n');
    expect(await focused()).toMatch(/^bloque:py_if:/);

    // Ctrl+Z desde el lienzo deshace en el texto.
    await key('Control+z', 400);
    await waitText('x = 5\nprint(x)\n');

    // Y de vuelta al texto, en la línea del bloque.
    await key('Escape');
    await key('Control+Alt+b', 200);
    expect(await focused()).toBe('texto');
    expect(errors).toEqual([]);
  });

  // Lo hace Blockly 13: el bloque nuevo tiene el mismo ID. Si una versión cambia eso, quien usa el
  // teclado queda sin saber dónde está después de cada sincronización.
  it('si un redibujo recrea el bloque con el foco, el foco sigue en él', async () => {
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await key('Control+Home');
    await key('Control+Alt+b', 200);
    const before = await focused();
    expect(before).toMatch(/^bloque:py_assign:/);
    // Cambia la forma del valor: el bloque de la asignación se recrea con el mismo ID.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: 5, insert: 'x = 5 + 2' } });
    });
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => (window as any).__hijitus.stats().created)).toBeGreaterThan(0);
    expect(await focused()).toBe(before);
  });

  it('las etiquetas para lectores de pantalla están en español, y axe no encuentra problemas en el lienzo', async () => {
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll('#blocks [aria-label], #blocks [aria-roledescription]')].map(
        (e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('aria-roledescription') ?? ''}`,
      ),
    );
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l, l).not.toMatch(/\b(stack|has inputs?|Begin|Empty|Trash|Zoom|workspace|statement|value)\b/);
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const r = await page.evaluate(async () => {
      const res = await (window as any).axe.run('#blocks', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
      return res.violations.map((v: any) => `${v.id}: ${v.nodes.length}`);
    });
    expect(r).toEqual([]);
  });
});
