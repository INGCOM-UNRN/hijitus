/**
 * Perfiles de disposición de ventanas en el menú «Ver» y atajos Alt+1–Alt+5.
 */
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './browser.js';

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => Boolean((window as any).__hijitus?.layoutProfile), null, { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('perfiles de layout de ventanas', () => {
  it('arranca con el perfil inicial marcado en el menú Ver', async () => {
    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('inicial');
    await page.locator('#menubar [role="menuitem"]', { hasText: /^Ver$/ }).click();
    const item = page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: /Perfil: Inicial/ });
    expect(await item.getAttribute('aria-checked')).toBe('true');
    await page.keyboard.press('Escape');
  });

  it('cambia de perfil desde el menú Ver y persiste tras recargar', async () => {
    await page.locator('#menubar [role="menuitem"]', { hasText: /^Ver$/ }).click();
    await page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: /Perfil: Practicar ejercicios/ }).click();

    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('practicar');
    expect(await page.locator('#panel-consigna').isVisible()).toBe(true);
    expect(await page.locator('#panel-casos').isVisible()).toBe(true);

    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).__hijitus?.layoutProfile), null, { timeout: 60_000 });
    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('practicar');
  });

  it('alterna rápido entre perfiles con Alt+4, Alt+5 y Alt+1', async () => {
    await page.keyboard.press('Alt+Digit4');
    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('depurar');
    expect(await page.locator('#panel-vars').isVisible()).toBe(true);

    await page.keyboard.press('Alt+Digit5');
    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('solo-codigo');
    expect(await page.locator('#panel-editor').isVisible()).toBe(true);
    expect(await page.locator('#panel-bloques').isVisible()).toBe(false);

    await page.keyboard.press('Alt+Digit1');
    expect(await page.evaluate(() => (window as any).__hijitus.layoutProfile())).toBe('inicial');
    expect(await page.locator('#panel-bloques').isVisible()).toBe(true);
  });
});
