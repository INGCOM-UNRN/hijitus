/**
 * M22: imports entre archivos del proyecto, desde la interfaz: ejecutar,
 * depurar (Step Into entra al otro archivo y cambia de pestaña), breakpoints
 * en el archivo importado y errores con el archivo correcto.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const activeTab = () => page.locator('#file-tabs [aria-selected="true"]').innerText();
const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const idle = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
const paused = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 20_000 });
const out = () => page.locator('#console-out').innerText();
/** Espera la pestaña `name` con la línea activa `line` (texto de la línea resaltada). */
const pausedIn = (name: string, line: string) =>
  page.waitForFunction(
    ([n, l]) =>
      (window as any).__hijitus.runner().current === 'paused' &&
      document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === n &&
      document.querySelector('.cm-run-active')?.textContent?.trim() === l,
    [name, line] as const,
    { timeout: 20_000 },
  );

async function clickTab(name: string) {
  // Si ya es la activa no hay sincronización nueva (y la barra de estado puede decir otra cosa).
  if ((await activeTab()) === name) return;
  await page.click(`#file-tabs [role="tab"]:text-is("${name}")`);
  await page.waitForFunction((n) => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === n, name);
  await synced();
}

const UTIL = 'def doble(x):\n    y = x * 2\n    return y\n';
const MAIN = 'from util import doble\nc = doble(3)\nprint(c)\n';

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 180_000 });
  // Un proyecto con programa.py y util.py.
  await page.click('#explorer-new');
  await page.locator('#ask-dialog[open] #ask-field').waitFor();
  await page.fill('#ask-field', 'util.py');
  await page.click('#ask-ok');
  await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'util.py');
  await synced();
  await setText(UTIL);
  await synced();
  await clickTab('programa.py');
  await setText(MAIN);
  await synced();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('imports entre archivos del proyecto (M22)', () => {
  it('ejecutar importa el otro archivo, con su texto de ahora', async () => {
    await page.click('#console-clear');
    await page.click('#btn-run');
    await idle();
    expect(await out()).toContain('6');
    expect(errors).toEqual([]);
  });

  it('Step Into entra a util.py y cambia de pestaña; la pila lo nombra; un breakpoint de util.py pausa', async () => {
    await page.click('#console-clear');
    await page.click('#btn-debug');
    await pausedIn('programa.py', 'from util import doble');
    // Entrar: el módulo util.py se ejecuta al importarlo.
    await page.click('#btn-into');
    await pausedIn('util.py', 'def doble(x):');
    expect(await page.locator('#vars .frame-link').first().innerText()).toBe('Variables globales de util.py');
    // Salir: de vuelta en programa.py.
    await page.click('#btn-out');
    await pausedIn('programa.py', 'c = doble(3)');
    await page.click('#btn-into');
    await pausedIn('util.py', 'y = x * 2');
    expect(await page.locator('#vars .frame-link').allInnerTexts()).toEqual(['En doble() · util.py, línea 2', 'Variables globales']);
    // El bloque de la sentencia pausada, en el lienzo de util.py.
    await page.waitForFunction(() => !!document.querySelector('#blocks .blocklyHighlighted'));
    // La cabecera de la pila de afuera lleva a la llamada, en programa.py.
    await page.locator('#vars .frame-link').nth(1).click();
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'programa.py');
    await synced();
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.lineAt((window as any).__hijitus.view.state.selection.main.head).number)).toBe(2);
    // Un breakpoint en util.py, puesto durante la pausa: Continuar para ahí.
    await clickTab('util.py');
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true));
    await page.click('#btn-run');
    await pausedIn('util.py', 'return y');
    await page.click('#btn-run');
    await idle();
    expect(await out()).toContain('6');
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
    expect(errors).toEqual([]);
  });

  it('un error en util.py muestra ese archivo, marca la línea y el traceback lo enlaza', async () => {
    await clickTab('util.py');
    await setText('def doble(x):\n    return x[5]\n');
    await synced();
    await clickTab('programa.py');
    await page.click('#console-clear');
    await page.click('#btn-run');
    await idle();
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'util.py');
    await page.waitForFunction(() => document.querySelector('.cm-run-error')?.textContent === 'x[5]');
    expect(await out()).toContain('File "util.py", line 2');
    // La depuración anterior dejó al frente las variables: la terminal, para hacer clic.
    await page.click('.dock-tab:has-text("Terminal")');
    // El enlace del traceback a programa.py vuelve a ese archivo.
    await page.click('#console-out .console-link:text-is(\'File "<alumno>", line 2\')');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'programa.py');
    await synced();
    expect(await activeTab()).toBe('programa.py');
    // Y el de util.py, a util.py.
    await page.click('#console-out .console-link:text-is(\'File "util.py", line 2\')');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'util.py');
    expect(await text()).toBe('def doble(x):\n    return x[5]\n');
    await setText(UTIL);
    await synced();
    expect(errors).toEqual([]);
  });

  it('en una pausa se puede ir a los archivos que puede importar, y al volver se ve la pausa; corriendo, no', async () => {
    await clickTab('programa.py');
    await page.click('#btn-debug');
    await paused();
    await clickTab('util.py');
    // Volver muestra otra vez la pausa en programa.py.
    await clickTab('programa.py');
    await page.waitForFunction(() => document.querySelector('.cm-run-active')?.textContent === 'from util import doble');
    await page.click('#btn-stop');
    await idle();
    // Esperando un input(), la pestaña de util.py está deshabilitada.
    await setText('n = input()\n');
    await synced();
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    expect(await page.locator('#file-tabs [role="tab"]:text-is("util.py")').getAttribute('aria-disabled')).toBe('true');
    await page.fill('#console-input input', 'x');
    await page.press('#console-input input', 'Enter');
    await idle();
    await setText(MAIN);
    await synced();
    expect(errors).toEqual([]);
  });
});
