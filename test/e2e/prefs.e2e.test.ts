/**
 * Preferencias en un diálogo (M99): migración de las claves viejas, el
 * diálogo con Ctrl+, y exportar e importar. Cada prueba usa un contexto
 * nuevo, sin nada guardado.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let base: string;

const synced = (page: Page) =>
  page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const setText = (page: Page, t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x }, selection: { anchor: x.length } });
    v.focus();
  }, t);
const text = (page: Page) => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const idle = (page: Page) => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('hijitus-preferencias'));
const pressed = (page: Page, sel: string) => page.locator(sel).getAttribute('aria-pressed');

/** Contexto nuevo; `init` corre en la página antes de su primera carga (y solo esa vez). */
async function freshPage(init?: Record<string, string>): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light' });
  if (init)
    await ctx.addInitScript((kv) => {
      if (sessionStorage.getItem('e2e-init')) return;
      sessionStorage.setItem('e2e-init', '1');
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, init);
  const page = await ctx.newPage();
  await page.goto(base);
  await synced(page);
  return { ctx, page };
}

/**
 * «Guardar» y esperar que se aplique: el diálogo avisa que se cerró en una
 * tarea aparte, así que lo guardado cambia después del clic.
 */
async function save(page: Page) {
  const before = await stored(page);
  await page.click('#ask-ok');
  await page.waitForFunction((b) => localStorage.getItem('hijitus-preferencias') !== b, before);
}

async function openPrefs(page: Page) {
  await page.evaluate(() => (window as any).__hijitus.view.focus());
  await page.keyboard.press('Control+Comma');
  await page.waitForSelector('#ask-dialog[open] #pref-tema');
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

describe('preferencias (M99)', () => {
  it('migra las claves sueltas de antes sin perder valores', async () => {
    const { ctx, page } = await freshPage({ 'hijitus-theme': 'dark', 'hijitus-precargada': '1', 'hijitus-memory-view': '1' });
    try {
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      expect(await pressed(page, '#preload-toggle')).toBe('true');
      expect(await pressed(page, '#mem-toggle')).toBe('true');
      expect(JSON.parse((await stored(page))!)).toMatchObject({ tema: 'oscuro', entradaPrecargada: true, vistaMemoria: true });
      const left = await page.evaluate(() => ['hijitus-theme', 'hijitus-precargada', 'hijitus-memory-view'].map((k) => localStorage.getItem(k)));
      expect(left).toEqual([null, null, null]);
      // El diálogo muestra lo migrado.
      await openPrefs(page);
      expect(await page.locator('#pref-tema').inputValue()).toBe('oscuro');
      expect(await page.locator('#pref-precargada').isChecked()).toBe(true);
      expect(await page.locator('#pref-memoria').isChecked()).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  it('Ctrl+, abre el diálogo; lo guardado se aplica y se recuerda', async () => {
    const { ctx, page } = await freshPage();
    try {
      expect(await stored(page)).toBeNull();
      await openPrefs(page);
      await page.selectOption('#pref-tema', 'oscuro');
      await page.selectOption('#pref-sangria', 'tab');
      await page.selectOption('#pref-limite', '30');
      await page.uncheck('#pref-limpiar');
      await page.check('#pref-memoria');
      await save(page);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      expect(await pressed(page, '#mem-toggle')).toBe('true');
      expect(await page.evaluate(() => sessionStorage.getItem('hijitus-watchdog'))).toBe('30');

      // La sangría preferida rige en un archivo sin bloques sangrados, en el texto y en los bloques.
      await setText(page, 'if x:');
      await page.keyboard.press('Enter');
      expect(await text(page)).toBe('if x:\n\t');
      await setText(page, 'def f():\n    return 1\n\nif x:');
      await page.keyboard.press('Enter');
      expect(await text(page)).toBe('def f():\n    return 1\n\nif x:\n    ');

      // Sin limpiar la terminal, la salida anterior queda arriba de una raya.
      await setText(page, 'print("hola")\n');
      await synced(page);
      for (let i = 0; i < 2; i++) {
        await idle(page);
        await page.click('#btn-run');
        await page.waitForFunction((n) => document.getElementById('console-out')!.textContent!.split('hola').length - 1 === n, i + 1, { timeout: 60_000 });
      }
      // La raya es la de M73: «Ejecución N · HH:MM».
      expect(await page.locator('#console-out').textContent()).toMatch(/hola\nEjecución \d+ · \d\d:\d\dhola\n/);
      expect(await page.locator('#console-out .run-sep').count()).toBe(1);

      // Al recargar, todo sigue igual. El límite de tiempo también: es de la sesión (§5), y recargar no la termina.
      await page.reload();
      await synced(page);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      await openPrefs(page);
      expect(await page.locator('#pref-sangria').inputValue()).toBe('tab');
      expect(await page.locator('#pref-limpiar').isChecked()).toBe(false);
      expect(await page.locator('#pref-limite').inputValue()).toBe('30');
      // Cancelar no cambia nada.
      await page.selectOption('#pref-tema', 'claro');
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      expect(JSON.parse((await stored(page))!).tema).toBe('oscuro');
    } finally {
      await ctx.close();
    }
  });

  it('exporta y vuelve a importar; un archivo inválido se rechaza sin tocar nada', async () => {
    const { ctx, page } = await freshPage();
    try {
      await openPrefs(page);
      await page.selectOption('#pref-sangria', '2');
      await page.check('#pref-precargada');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pref-exportar')]);
      expect(dl.suggestedFilename()).toBe('hijitus-preferencias.json');
      const exported = readFileSync((await dl.path())!, 'utf8');
      expect(JSON.parse(exported)).toMatchObject({ hijitus: 'preferencias', formato: 1, sangria: '2', entradaPrecargada: true });
      await page.keyboard.press('Escape');
      // Exportar no guarda: lo del formulario se descartó al cancelar.
      expect(await stored(page)).toBeNull();

      await openPrefs(page);
      const bad = JSON.stringify({ hijitus: 'preferencias', formato: 1, sangria: '8' });
      await page.setInputFiles('#pref-importar-archivo', { name: 'malo.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
      await page.waitForFunction(() => document.querySelector('.pref-msg')!.textContent!.includes('malo.json'));
      expect(await page.locator('.pref-msg').textContent()).toMatch(/No se importó malo\.json: «sangria» no puede valer "8"/);
      expect(await page.locator('#pref-sangria').inputValue()).toBe('4');
      await page.setInputFiles('#pref-importar-archivo', { name: 'mias.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
      await page.waitForFunction(() => document.querySelector('.pref-msg')!.textContent!.includes('mias.json'));
      expect(await page.locator('#pref-sangria').inputValue()).toBe('2');
      expect(await page.locator('#pref-precargada').isChecked()).toBe(true);
      // Importar llena el formulario; se aplica al guardar.
      expect(await stored(page)).toBeNull();
      await save(page);
      expect(await pressed(page, '#preload-toggle')).toBe('true');
      expect(JSON.parse((await stored(page))!)).toMatchObject({ sangria: '2', entradaPrecargada: true });
    } finally {
      await ctx.close();
    }
  });

  it('cerrar el diálogo y abrirlo enseguida: cuenta lo del segundo, no lo del primero', async () => {
    const { ctx, page } = await freshPage();
    try {
      await openPrefs(page);
      await page.check('#pref-precargada');
      // Como Escape seguido de Ctrl+, en la misma tarea: el aviso de cierre del primero llega con el segundo abierto.
      await page.evaluate(() => {
        (document.getElementById('ask-dialog') as HTMLDialogElement).close();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
      });
      await page.waitForSelector('#ask-dialog[open] #pref-tema');
      expect(await page.locator('#pref-precargada').isChecked()).toBe(false);
      await page.selectOption('#pref-sangria', '2');
      await save(page);
      expect(JSON.parse((await stored(page))!)).toMatchObject({ sangria: '2', entradaPrecargada: false });
      expect(await pressed(page, '#preload-toggle')).toBe('false');
    } finally {
      await ctx.close();
    }
  });
});
