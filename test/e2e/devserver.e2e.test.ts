/**
 * Servidor local gestionado con uv (`uv run hijitus-serve`): el build servido
 * con COOP/COEP y CORS queda en Modo A y puede ejecutar archivos externos en
 * el iframe aislado (SPEC §3.2, §5).
 */
import { launchBrowser, BROWSER } from './browser.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser } from 'playwright-core';
import { build } from 'vite';

let proc: ChildProcess;
let browser: Browser;
let url: string;

beforeAll(async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ logLevel: 'silent', mode: 'production' });
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
  proc = spawn('uv', ['run', 'hijitus-serve', '--port', '0', '--quiet'], { stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise<string>((res, rej) => {
    let out = '';
    proc.stdout!.on('data', (d: Buffer) => {
      out += d.toString();
      const m = /http:\/\/[\d.]+:\d+\//.exec(out);
      if (m) res(m[0]);
    });
    proc.on('exit', (c) => rej(new Error(`hijitus-serve terminó (${c}): ${out}`)));
  });
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  proc?.kill();
});

describe('uv run hijitus-serve', () => {
  it('sirve el build en Modo A y ejecuta un archivo externo aislado', async () => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
    await page.waitForFunction(() => document.getElementById('run-mode')?.textContent === 'Modo A', null, { timeout: 60_000 });

    // Un archivo abierto desde afuera corre en el iframe aislado (necesita CORS).
    await page.setInputFiles('#open', { name: 'entrega.py', mimeType: 'text/x-python', buffer: Buffer.from('print(input() + "!")\n') });
    await page.locator('#external').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    // WebKit no deja aislado un iframe de origen opaco: ahí corre en el Modo C,
    // con la entrada precargada (ver security.e2e).
    const modeC = (await page.locator('#run-mode').textContent())!.startsWith('Modo C');
    if (modeC) {
      await page.fill('#preload', 'hola');
      await page.click('#btn-run');
    } else {
      await page.click('#btn-run');
      await page.locator('#console-input input').waitFor({ state: 'visible' });
      await page.fill('#console-input input', 'hola');
      await page.press('#console-input input', 'Enter');
    }
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('hola!'));
    expect(await page.locator('iframe[sandbox="allow-scripts"]').count()).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
  });
});
