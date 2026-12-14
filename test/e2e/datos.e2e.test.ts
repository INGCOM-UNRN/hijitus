/**
 * Los datos del alumno en el navegador: almacenamiento persistente (M49) y
 * «Borrar todos mis datos» (M50). Cada prueba usa un contexto nuevo, sin
 * nada guardado.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let base: string;

const synced = (page: Page) =>
  page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const setText = (page: Page, t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const menu = async (page: Page, top: string, item: string) => {
  await page.click(`#menubar >> text="${top}"`);
  await page.click(`[role="menu"]:visible >> text=${item}`);
};

/** Contexto nuevo en el que `navigator.storage.persist` cuenta sus llamadas en `__persistCalls`. */
async function freshPage(): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => {
    (window as any).__persistCalls = 0;
    const s = navigator.storage as any;
    if (s?.persist) {
      const orig = s.persist.bind(s);
      s.persist = () => {
        (window as any).__persistCalls++;
        return orig();
      };
    }
  });
  const page = await ctx.newPage();
  await page.goto(base);
  await synced(page);
  return { ctx, page };
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
  browser = await launchBrowser();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('datos en el navegador', () => {
  it('pide el almacenamiento persistente una sola vez, después del primer guardado (M49)', async () => {
    const { ctx, page } = await freshPage();
    try {
      expect(await page.evaluate(() => (window as any).__persistCalls)).toBe(0);
      await setText(page, 'x = 1\n');
      // El guardado automático espera 2 s.
      await page.waitForFunction(() => (window as any).__persistCalls === 1, null, { timeout: 10_000 });
      await setText(page, 'x = 2\n');
      await page.waitForTimeout(2500);
      expect(await page.evaluate(() => (window as any).__persistCalls)).toBe(1);
      // Recargar no lo vuelve a pedir.
      await page.reload();
      await synced(page);
      await setText(page, 'x = 3\n');
      await page.waitForTimeout(2500);
      expect(await page.evaluate(() => (window as any).__persistCalls)).toBe(0);
      // La ayuda dice qué respondió el navegador.
      await menu(page, 'Ayuda', 'Tus datos en este navegador…');
      const body = await page.locator('#help-dialog[open] #help-body').innerText();
      expect(body).toMatch(/Almacenamiento persistente\s+(Sí|No|Este navegador no lo informa)/);
      expect(body).toContain('Espacio usado');
    } finally {
      await ctx.close();
    }
  });
});
