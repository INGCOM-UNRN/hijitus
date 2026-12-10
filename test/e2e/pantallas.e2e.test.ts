/**
 * Pantallas chicas: la barra de herramientas pasa a solo íconos cuando no
 * entra con las etiquetas, y fluye en varias filas; nada de la barra de
 * menús, la de herramientas ni el pie queda fuera del viewport.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
  // Con Probar casos, el caso más ancho de la barra.
  await page.evaluate(() => ((document.getElementById('btn-casos') as HTMLButtonElement).hidden = false));
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

/** Lo de las barras y el pie que se sale del viewport por la derecha, y el ancho de la página. */
const fuera = () =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll('header *, footer *')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.right > vw + 0.5;
      })
      .map((e) => e.id || e.tagName);
    return { out, scroll: document.documentElement.scrollWidth, vw };
  });
/** ¿Se ve la etiqueta de Ejecutar? (oculta queda de 1 px, como .sr-only) */
const etiquetaVisible = () => page.evaluate(() => document.querySelector('#btn-run .lbl')!.getBoundingClientRect().width > 1);

describe('pantallas chicas', () => {
  it('en pantalla ancha la barra lleva las etiquetas, en una sola fila', async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    expect(await etiquetaVisible()).toBe(true);
    const filas = await page.evaluate(() => new Set([...document.querySelectorAll('.toolbar > :not([hidden])')].map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); })).size);
    expect(filas).toBe(1);
  });

  for (const width of [1024, 768, 600, 480, 390, 320]) {
    it(`a ${width} px: nada fuera del viewport`, async () => {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(100);
      const f = await fuera();
      expect(f.out).toEqual([]);
      expect(f.scroll).toBe(f.vw);
    });
  }

  it('angosta: solo íconos, con el nombre accesible y el tooltip intactos', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    expect(await etiquetaVisible()).toBe(false);
    for (const name of ['Ejecutar', 'Depurar', 'Probar casos']) expect(await page.getByRole('button', { name, exact: true }).count()).toBe(1);
    expect(await page.getByRole('combobox', { name: 'Límite' }).count()).toBe(1);
    expect(await page.locator('#btn-run').getAttribute('title')).toBe('Ejecutar (F5)');
  });

  it('el último menú se abre dentro de la pantalla', async () => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.click('#menubar >> text=Ayuda');
    const r = await page.locator('[role="menu"]:visible').boundingBox();
    expect(r!.x).toBeGreaterThanOrEqual(0);
    expect(r!.x + r!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');
  });

  it('al volver a ensanchar, vuelven las etiquetas', async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    expect(await etiquetaVisible()).toBe(true);
    expect(errors).toEqual([]);
  });
});
