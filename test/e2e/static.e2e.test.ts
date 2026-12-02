/**
 * Hosting estático (SPEC §3.1): el build servido por un servidor que NO
 * envía COOP/COEP (como GitHub Pages). El Service Worker agrega los headers
 * y, tras una recarga, la página queda aislada en Modo A; además cachea
 * Pyodide para las visitas siguientes (§6.1).
 */
import { launchBrowser, BROWSER } from './browser.js';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser } from 'playwright-core';
import { build } from 'vite';

const DIST = path.resolve('dist');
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
    await build({ logLevel: 'silent', mode: 'production' });
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
  // Servidor estático mínimo, sin ningún header de aislamiento.
  server = createServer((req, res) => {
    const p = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    let file = path.join(DIST, p === '/' ? 'index.html' : p);
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) file = path.join(DIST, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address() as { port: number };
  url = `http://127.0.0.1:${addr.port}/`;
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

describe('hosting estático sin COOP/COEP', () => {
  it('el Service Worker aísla la página (Modo A) y cachea Pyodide', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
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
    await page.locator('.cm-content').click();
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
      return Boolean(await c.match('/pyodide/pyodide.asm.wasm'));
    });
    expect(cached).toBe(true);

    // Visita con caché (§6.1: Pyodide listo < 4 s).
    const t1 = Date.now();
    await page.reload();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 30_000 });
    const warm = Date.now() - t1;
    console.log(`visita con caché: navegación → Ejecutar habilitado en ${warm} ms`);
    expect(warm).toBeLessThan(4000);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
