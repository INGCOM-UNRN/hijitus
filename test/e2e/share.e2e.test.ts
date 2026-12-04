/**
 * Enlaces con el programa y la consigna en la URL, y el visor de consignas.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { readShareHash, shareHash } from '../../src/app/share.js';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
let base: string;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const ready = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base);
  await ready();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('enlaces y consignas', () => {
  it('un enlace carga el programa (aislado) y la consigna, y se puede deshacer', async () => {
    const before = await text();
    const consigna = '# Doble\n\nPedí un número y mostrá **el doble**.\n\n```python\nn = int(input())\nprint(n * 2)\n```\n\n| Entrada | Salida |\n|--|--|\n| 3 | 6 |';
    const hash = await shareHash({ codigo: 'n = int(input("Número: "))\nprint(n * 2)\n', consigna });
    await page.goto(`${base}#${hash}`);
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString().startsWith('n = int'));
    expect(await text()).toBe('n = int(input("Número: "))\nprint(n * 2)\n');
    // Código de un tercero: se ejecuta aislado (§5).
    expect(await page.locator('#external').isVisible()).toBe(true);
    // La consigna se muestra en su pestaña.
    expect(await page.locator('#tab-consigna').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#consigna h2').innerText()).toBe('Doble');
    expect(await page.locator('#consigna strong').innerText()).toBe('el doble');
    expect(await page.locator('#consigna pre .hz-fn').first().innerText()).toBe('int');
    expect(await page.locator('#consigna td').allInnerTexts()).toEqual(['3', '6']);
    // El fragmento se limpia: recargar no pisa lo que se escriba después.
    expect(await page.evaluate(() => location.hash)).toBe('');
    // Ctrl+Z vuelve al programa anterior.
    await page.evaluate(() => {
      const { view } = (window as any).__hijitus;
      view.focus();
    });
    await page.keyboard.press('Control+z');
    expect(await text()).toBe(before);
    await page.click('#trust');
  });

  it('un enlace en texto plano, pegado en la misma pestaña', async () => {
    await page.evaluate(() => {
      location.hash = `codigo-texto=${encodeURIComponent('print("hola")\n')}`;
    });
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString() === 'print("hola")\n');
    await page.click('#trust');
  });

  it('una consigna maliciosa no ejecuta nada ni crea enlaces peligrosos', async () => {
    const consigna = '<img src=x onerror="window.__pwned=1"> [clic](javascript:window.__pwned=2) <script>window.__pwned=3</script>';
    await page.evaluate((h) => (location.hash = h), await shareHash({ consigna }));
    await page.waitForFunction(() => document.getElementById('consigna')!.textContent!.includes('onerror'));
    expect(await page.locator('#consigna img, #consigna script').count()).toBe(0);
    expect(await page.locator('#consigna a').count()).toBe(0);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  });

  it('Copiar enlace arma una URL que trae el programa y la consigna actuales', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\nprint(x)\n' } });
    });
    await page.click('#share');
    await page.locator('#share-url').waitFor({ state: 'visible' });
    const url = await page.inputValue('#share-url');
    const shared = await readShareHash(new URL(url).hash);
    expect(shared?.codigo).toBe('x = 1\nprint(x)\n');
    expect(shared?.consigna).toContain('onerror');
    await page.click('#help-dialog button[type="submit"]');
  });

  it('abrir un .md, verlo después de recargar y quitarlo desde el menú', async () => {
    await page.setInputFiles('#open-md', { name: 'consigna.md', mimeType: 'text/markdown', buffer: Buffer.from('## Tabla del 7\n\n1. Usá `for`\n2. Mostrá cada fila') });
    expect(await page.locator('#consigna h3').innerText()).toBe('Tabla del 7');
    expect(await page.locator('#consigna ol li').count()).toBe(2);
    await page.waitForTimeout(2500); // guardado automático
    await page.reload();
    await ready();
    expect(await page.locator('#tab-consigna').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#consigna h3').innerText()).toBe('Tabla del 7');
    await page.click('#menubar >> text=Archivo');
    await page.click('[role="menu"]:visible >> text=Quitar la consigna');
    expect(await page.locator('#consigna').innerText()).toContain('No hay consigna');
    expect(errors).toEqual([]);
  });
});
