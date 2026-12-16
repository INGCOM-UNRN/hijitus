/**
 * Errores explicados con friendly-traceback y trazas de snoop, en el Worker
 * real (las ruedas de vendor/wheels instaladas al arrancar).
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const idle = (timeout = 60_000) => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout });
const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
/** Ejecuta el programa y devuelve la consola: el texto y lo que tiene cada clase. */
async function run(code: string) {
  await setText(code);
  // Que la sincronización termine, también con un error de sintaxis (que no dice «Sincronizado»).
  await page.waitForFunction(() => ['al-dia', 'error'].includes((window as any).__hijitus.syncState().texto), null, { timeout: 60_000 });
  await page.click('#btn-run');
  await idle();
  return page.evaluate(() => {
    const out = document.getElementById('console-out')!;
    const de = (c: string) => [...out.querySelectorAll(`.${c}`)].map((e) => e.textContent).join('');
    // biome-ignore lint/performance/useDomNodeTextContent: el texto como se ve (`textContent` también junta lo oculto).
    return { text: out.innerText, explain: de('explain'), traza: de('traza'), err: de('err') };
  });
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await synced();
  await idle(180_000);
}, 240_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('errores con friendly-traceback', () => {
  it('un error en tiempo de ejecución trae la sugerencia y la causa en español', async () => {
    const c = await run('contador = 0\nprint(contadr)\n');
    expect(c.explain).toContain('¿Quieres decir `contador`?');
    expect(c.explain).toContain('no existe ningún objeto con el nombre `contadr`');
    // El mensaje original de Python sigue debajo, ahora con la línea.
    expect(c.err).toContain("NameError: name 'contadr' is not defined");
    expect(c.err).toContain('print(contadr)');
  });

  it('un error de sintaxis también', async () => {
    const c = await run('x = 1\nif x > 3\n    print(x)\n');
    expect(c.explain).toContain('¿Olvidaste los dos puntos `:`?');
  });

  it('en la terminal >>>', async () => {
    await page.fill('#repl-input', '[1, 2].push(3)');
    await page.press('#repl-input', 'Enter');
    await idle();
    const explain = await page.evaluate(() => [...document.querySelectorAll('#console-out .explain')].at(-1)!.textContent);
    expect(explain).toContain('¿Quieres decir `append`?');
  });

  it('si friendly-traceback no reconoce el error, queda el catálogo corto', async () => {
    const c = await run('print(len(5))\n');
    expect(c.explain).toContain('La operación no se puede hacer con estos tipos de datos');
    expect(c.explain).not.toContain('Friendly');
  });
});

describe('snoop', () => {
  it('@snoop muestra las líneas y las variables, sin hora, intercalado con los print', async () => {
    const c = await run(
      'import snoop\n\n\n@snoop\ndef factorial(n):\n    r = 1\n    for i in range(2, n + 1):\n        r = r * i\n    return r\n\n\nprint("antes")\nprint(factorial(3))\n',
    );
    expect(c.traza).toContain('>>> Call to factorial in File "<alumno>", line 5');
    expect(c.traza).toContain('r = r * i');
    expect(c.traza).toContain('<<< Return value from factorial: 6');
    expect(c.traza).not.toMatch(/\d\d:\d\d:\d\d/);
    expect(c.text.indexOf('antes')).toBeLessThan(c.text.indexOf('>>> Call to factorial'));
    expect(c.text.indexOf('Return value from factorial: 6')).toBeLessThan(c.text.lastIndexOf('\n6'));
    expect(c.err).toBe('');
  });

  it('en Probar casos la traza no cuenta como salida', async () => {
    await setText('import snoop\n\n\n@snoop\ndef doble(n):\n    return 2 * n\n\n\nprint(doble(int(input())))\n');
    await synced();
    const r = await page.evaluate(() => (window as any).__hijitus.runner().probarCasos([{ nombre: 'a', entrada: '4\n', salida: '8\n' }], 'lineas'));
    expect(r[0].veredicto).toBe('ok');
    expect(r[0].obtenida).toBe('8\n');
  });

  it('sin errores de página', () => {
    expect(errors).toEqual([]);
  });
});
