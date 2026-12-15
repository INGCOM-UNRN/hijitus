/**
 * Hosting estático (SPEC §3.1): el build servido por un servidor que NO
 * envía COOP/COEP (como GitHub Pages). El Service Worker agrega los headers
 * y, tras una recarga, la página queda aislada en Modo A; además cachea
 * Pyodide para las visitas siguientes (§6.1). Se publica bajo una ruta
 * (`/hijitus/`), como en GitHub Pages.
 */
import { launchBrowser, BROWSER } from './browser.js';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser } from 'playwright-core';
import { build } from 'vite';

// En un directorio propio: con la base de GitHub Pages, este build pisaría el `dist/` que sirve
// `uv run hijitus-serve` (en la raíz) y la página local dejaría de cargar.
const DIST = mkdtempSync(path.join(os.tmpdir(), 'hijitus-static-'));
const BASE = '/hijitus/';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};

let server: Server;
let browser: Browser;
let url: string;

beforeAll(async () => {
  // Vitest define NODE_ENV=test, y Vite deriva de ahí `import.meta.env.DEV`.
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ logLevel: 'silent', mode: 'production', base: BASE, build: { outDir: DIST, emptyOutDir: true } });
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
  // Servidor estático mínimo, sin ningún header de aislamiento.
  server = createServer((req, res) => {
    const full = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    if (!full.startsWith(BASE)) {
      res.writeHead(404);
      res.end();
      return;
    }
    const p = full.slice(BASE.length - 1);
    let file = path.join(DIST, p === '/' ? 'index.html' : p);
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) file = path.join(DIST, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address() as { port: number };
  url = `http://127.0.0.1:${addr.port}${BASE}`;
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
  rmSync(DIST, { recursive: true, force: true });
});

describe('hosting estático sin COOP/COEP', () => {
  it('el Service Worker aísla la página (Modo A) y cachea Pyodide', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors: string[] = [];
    // En la primera carga, el Service Worker toma la página mientras baja la
    // gramática de Tree-sitter; WebKit corta esa descarga («access control
    // checks») y la informa como error de la página aunque la app lo atrapa.
    // Esa página se descarta: se recarga enseguida, ya aislada.
    let loads = 0;
    page.on('framenavigated', (f) => f === page.mainFrame() && loads++);
    page.on('pageerror', (e) => {
      if (loads === 1 && String(e).includes('access control checks')) return;
      errors.push(String(e));
    });
    await page.goto(url);
    // Primera visita: registra el Service Worker y se recarga una vez.
    await page.waitForFunction(() => crossOriginIsolated === true, null, { timeout: 30_000 });
    const t0 = Date.now();
    await page.waitForFunction(
      () => document.getElementById('run-mode')?.textContent === 'Modo A' && !(document.getElementById('btn-run') as HTMLButtonElement).disabled,
      null,
      { timeout: 60_000 },
    );
    console.log(`primera visita: Python listo ${Date.now() - t0} ms después de la recarga`);

    // Se puede ejecutar con input() síncrono (requiere memoria compartida).
    const hasHook = await page.evaluate(() => Boolean((window as any).__hijitus));
    expect(hasHook).toBe(false); // en el build no hay gancho de desarrollo
    await page.locator('#editor-panel .cm-content').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('print(input() * 2)\n');
    await page.waitForTimeout(500);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', 'ja');
    await page.press('#console-input input', 'Enter');
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('jaja'));

    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys.find((k) => k.startsWith('hijitus-'))!);
      return Boolean(await c.match('/hijitus/pyodide/pyodide.asm.wasm'));
    });
    expect(cached).toBe(true);

    // Visita con caché (§6.1: Pyodide listo < 4 s).
    const t1 = Date.now();
    await page.reload();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 30_000 });
    const warm = Date.now() - t1;
    console.log(`visita con caché: navegación → Ejecutar habilitado en ${warm} ms`);
    expect(warm).toBeLessThan(4000);

    // Un programa de un enlace (como un ejercicio del banco) corre en el iframe aislado (§5).
    await page.goto(`${url}#codigo-texto=${encodeURIComponent('print(6 * 7)\n')}`);
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'compartido.py', null, { timeout: 30_000 });
    expect(await page.locator('#external').isVisible()).toBe(true);
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('42'), null, { timeout: 60_000 });
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
