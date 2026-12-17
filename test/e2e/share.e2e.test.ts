/**
 * Enlaces con el programa y la consigna en la URL, y el visor de consignas.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { readShareHash, shareHash } from '../../src/app/share.js';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
let base: string;
/** Servidor de otro origen con consignas: con CORS en /con-cors.md, sin CORS en /sin-cors.md. */
let other: Server;
let otherBase: string;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const ready = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
  other = createHttpServer((req, res) => {
    const body = '# Desde otro servidor\n\nConsigna con *CORS*.\n';
    if (req.url === '/con-cors.md') res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    else if (req.url === '/sin-cors.md') res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8' });
    else {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
      res.end();
      return;
    }
    res.end(body);
  });
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  otherBase = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => {
    // La consigna sin CORS falla a propósito: WebKit además informa el bloqueo
    // como error de la página (la app lo atrapa y lo explica en la terminal).
    if (String(e).includes('sin-cors.md') && String(e).includes('access control checks')) return;
    errors.push(String(e));
  });
  await page.goto(base);
  await ready();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
  other?.close();
});

describe('enlaces y consignas', () => {
  it('un enlace abre el programa en un archivo nuevo (aislado), con la consigna', async () => {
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
    // Sin un bloque ```entrada, no hay botón de entrada precargada (M94).
    expect(await page.locator('#consigna .md-entrada-usar').count()).toBe(0);
    // El fragmento se limpia: recargar no pisa lo que se escriba después.
    expect(await page.evaluate(() => location.hash)).toBe('');
    // El programa va en un archivo nuevo del proyecto: lo que había sigue en su pestaña.
    expect(await page.locator('#file-tabs [aria-selected="true"]').innerText()).toBe('compartido.py');
    expect(await page.locator('#console-out').innerText()).toContain('se abrió en «compartido.py»');
    await page.click('#trust');
    await page.click('#file-tabs [role="tab"]:text-is("programa.py")');
    await page.waitForFunction((b) => (window as any).__hijitus.view.state.doc.toString() === b, before);
    // La consigna es del archivo: programa.py no tiene.
    expect(await page.locator('#consigna').innerText()).toContain('No hay consigna');
    await page.click('#file-tabs [role="tab"]:text-is("compartido.py")');
    await page.waitForFunction(() => document.querySelector('#consigna h2')?.textContent === 'Doble');
  });

  it('el ejemplo de entrada de la consigna se usa como entrada precargada (M94)', { timeout: 120_000 }, async () => {
    const consigna = '# Suma\n\nLeé dos números y mostrá la suma.\n\n```entrada\n3\n4\n```\n\nSalida: `7`.';
    await page.evaluate((h) => (location.hash = h), await shareHash({ codigo: 'a = int(input())\nb = int(input())\nprint(a + b)\n', consigna }));
    await page.waitForFunction(() => document.querySelector('#consigna h2')?.textContent === 'Suma');
    await page.click('#trust');
    expect(await page.locator('#consigna .md-entrada-fig figcaption').innerText()).toBe('Entrada del ejemplo');
    expect(await page.locator('#consigna .md-entrada-fig pre').innerText()).toBe('3\n4');
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('false');
    await page.click('#consigna .md-entrada-usar');
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('#preload').inputValue()).toBe('3\n4');
    expect(await page.locator('#preload-row').isVisible()).toBe(true);
    // Ejecutar lee la entrada precargada.
    await page.waitForFunction(() => (window as any).__hijitus.runner().state === 'idle', null, { timeout: 90_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('7\n'), null, { timeout: 30_000 });
    await page.waitForFunction(() => (window as any).__hijitus.runner().state === 'idle');
    // Se deja como estaba, para las pruebas que siguen.
    await page.click('#preload-toggle');
    expect(await page.locator('#preload-toggle').getAttribute('aria-pressed')).toBe('false');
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
    await page.locator('#help-dialog[open] #share-url').waitFor();
    const url = await page.inputValue('#share-url');
    const shared = await readShareHash(new URL(url).hash);
    expect(shared?.codigo).toBe('x = 1\nprint(x)\n');
    expect(shared?.consigna).toContain('onerror');
    await page.click('#help-dialog button[type="submit"]');
  });

  it('consigna por dirección: relativa al IDE, codificada en el enlace', async () => {
    const hash = await shareHash({ consignaUrl: 'test/e2e/fixtures/consigna.md' });
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForFunction(() => document.querySelector('#consigna h2')?.textContent === 'Consigna de prueba');
    expect(await page.locator('#consigna-source').isVisible()).toBe(true);
    expect(await page.locator('#consigna-link').innerText()).toBe('test/e2e/fixtures/consigna.md');
    // Copiar enlace lleva la dirección, no el texto.
    await page.click('#share');
    await page.locator('#help-dialog[open] #share-url').waitFor();
    const shared = await readShareHash(new URL(await page.inputValue('#share-url')).hash);
    expect(shared?.consignaUrl).toBe('test/e2e/fixtures/consigna.md');
    expect(shared?.consigna).toBeUndefined();
    await page.click('#help-dialog button[type="submit"]');
  });

  it('consigna de otro origen: con CORS se descarga; sin CORS se explica por qué no', async () => {
    await page.evaluate((u) => (location.hash = `consigna-url-texto=${encodeURIComponent(u)}`), `${otherBase}/con-cors.md`);
    await page.waitForFunction(() => document.querySelector('#consigna h2')?.textContent === 'Desde otro servidor');
    expect(await page.locator('#consigna em').innerText()).toBe('CORS');

    // Sin CORS falla, avisa en la terminal y conserva la consigna que había.
    await page.click('#menubar >> text=Archivo');
    await page.click('[role="menu"]:visible >> text=Abrir consigna desde una dirección');
    await page.fill('#consigna-url-field', `${otherBase}/sin-cors.md`);
    await page.press('#consigna-url-field', 'Enter');
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('No se pudo cargar la consigna'));
    expect(await page.locator('#console-out').innerText()).toContain('CORS');
    expect(await page.locator('#consigna h2').innerText()).toBe('Desde otro servidor');

    // http a otro servidor que no es localhost: no se intenta.
    await page.evaluate(() => (location.hash = `consigna-url-texto=${encodeURIComponent('http://example.org/a.md')}`));
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('tiene que estar en una dirección https'));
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
