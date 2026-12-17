/**
 * Ejercicios de un banco de deckard (docs/banco-ejercicios.md §4.3): el
 * enlace «Abrir en hijitus» del sitio, el proyecto de práctica, el front
 * matter de la consigna, las pistas progresivas y volver al código inicial.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { encodeText } from '../../src/app/share.js';
import { huella } from '../../src/app/casos.js';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
let base: string;
/** El sitio del banco, en otro origen y con CORS (como GitHub Pages). */
let banco: Server;
let bancoBase: string;
const errors: string[] = [];

const STARTER = 'numero = int(input("Ingrese un número: "))\nif ___:\n    print("Es par")\n';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#09c"/></svg>';

function consigna(id: string, titulo: string): string {
  return [
    '---',
    'banco: enunciados-python',
    `id: ${id}`,
    `titulo: ${titulo}`,
    `pagina: https://ingcom-unrn.github.io/enunciados-python/consignas/condicionales/${id}.html`,
    `repositorio: https://github.com/INGCOM-UNRN/enunciados-python/tree/main/banco/condicionales/${id}`,
    'entrega: https://campus.example/mod/assign/view.php?id=1',
    '---',
    '',
    `# ${titulo}`,
    '',
    'Pedir un número y decir si es par o impar.',
    '',
    '![El flujo](../../assets/diagramas/flujo.svg)',
    '',
    '<details>',
    '<summary>Pista 1</summary>',
    '',
    'Usá el resto: `numero % 2`.',
    '',
    '</details>',
    '',
    '<details>',
    '<summary>Pista 2</summary>',
    '',
    'Si el resto es 0, es par.',
    '',
    '</details>',
    '',
  ].join('\n');
}

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const project = () =>
  page.evaluate(
    () =>
      (window as any).__hijitus.project() as {
        id: string;
        nombre: string;
        archivos: { nombre: string; ejercicio?: { banco: string; id: string; inicial: string; pistas: number } }[];
      },
  );
const visiblePistas = () => page.locator('#consigna details.pista:visible summary').allInnerTexts();

async function link(id: string, codigo = STARTER): Promise<string> {
  const url = `${bancoBase}/consignas/condicionales/${id}.hijitus.md`;
  return `${base}#consigna-url-texto=${encodeURIComponent(url)}&codigo=${await encodeText(codigo)}`;
}

let HUELLA_IMPAR = '';

beforeAll(async () => {
  HUELLA_IMPAR = await huella('Es impar\n', 'lineas');
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
  banco = createHttpServer((req, res) => {
    const m = /^\/consignas\/condicionales\/([\w-]+)\.hijitus\.md$/.exec(req.url ?? '');
    if (m) {
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(consigna(m[1]!, m[1] === 'par-o-impar' ? 'Par o impar' : 'Mayoría de edad'));
    } else if (req.url === '/consignas/condicionales/par-o-impar.json') {
      // La ficha del ejercicio: deckard la publica al lado del .hijitus.md, con los casos públicos.
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(
        JSON.stringify({
          id: 'par-o-impar',
          comparar: 'lineas',
          casos: [
            { nombre: 'par', entrada: '4\n', salida: 'Es par\n' },
            { nombre: 'impar', entrada: '7\n', salida: 'Es impar\n' },
          ],
          // Un caso de verificación: la entrada en base64 y solo la huella de la salida.
          verificacion: [{ nombre: 'negativo', entrada_b64: Buffer.from('-13\n').toString('base64'), huella: HUELLA_IMPAR }],
        }),
      );
    } else if (req.url === '/assets/diagramas/flujo.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*' });
      res.end(SVG);
    } else {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
      res.end();
    }
  });
  await new Promise<void>((ok) => banco.listen(0, '127.0.0.1', ok));
  bancoBase = `http://127.0.0.1:${(banco.address() as AddressInfo).port}`;
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base);
  await synced();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
  banco?.close();
});

describe('ejercicios de un banco', () => {
  it('«Abrir en hijitus» crea el proyecto de práctica con el archivo del ejercicio', async () => {
    await page.goto(await link('par-o-impar'));
    await page.waitForFunction(() => (window as any).__hijitus.project().id === 'practica:enunciados-python');
    await synced();
    expect(await text()).toBe(STARTER);
    const p = await project();
    expect(p.nombre).toBe('Práctica — enunciados-python');
    expect(p.archivos).toEqual([
      { nombre: 'par-o-impar.py', clave: expect.any(String), ejercicio: { banco: 'enunciados-python', id: 'par-o-impar', inicial: STARTER, pistas: 0 } },
    ]);
    expect(await page.locator('#project-name').innerText()).toBe('Práctica — enunciados-python');
    // El código llegó por un enlace: se ejecuta aislado (§5).
    expect(await page.locator('#external').isVisible()).toBe(true);
    // El aviso es una sola vez: «Entendido» lo cierra y sigue aislado.
    await page.click('#external-ok');
    expect(await page.locator('#external').isVisible()).toBe(false);
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(true);
    // La consigna: el front matter no se muestra; da los enlaces del ejercicio.
    expect(await page.locator('#tab-consigna').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#consigna h2').innerText()).toBe('Par o impar');
    expect(await page.locator('#consigna').innerText()).not.toContain('banco:');
    expect(await page.locator('#consigna-links a').allInnerTexts()).toEqual(['Ver en el sitio', 'Ver en el repositorio', 'Ir a la entrega']);
    expect(await page.locator('#consigna-repositorio').getAttribute('href')).toBe(
      'https://github.com/INGCOM-UNRN/enunciados-python/tree/main/banco/condicionales/par-o-impar',
    );
    // La imagen se resuelve contra la dirección de la consigna y se carga con CORS.
    const img = page.locator('#consigna img');
    expect(await img.getAttribute('src')).toBe(`${bancoBase}/assets/diagramas/flujo.svg`);
    await page.waitForFunction(() => (document.querySelector('#consigna img') as HTMLImageElement).naturalWidth > 0);
    expect(await img.getAttribute('alt')).toBe('El flujo');
  });

  it('las pistas se abren de a una y se cuentan', async () => {
    expect(await visiblePistas()).toEqual(['Pista 1']);
    await page.click('#consigna summary:text-is("Pista 1")');
    await page.waitForFunction(() => document.querySelectorAll('#consigna details.pista:not([hidden])').length === 2);
    expect(await visiblePistas()).toEqual(['Pista 1', 'Pista 2']);
    expect((await project()).archivos[0]!.ejercicio!.pistas).toBe(1);
  });

  it('volver a abrir desde el sitio conserva el código (y las pistas vistas)', async () => {
    await setText('numero = int(input("Ingrese un número: "))\nif numero % 2 == 0:\n    print("Es par")\n');
    await page.waitForTimeout(2600); // guardado automático
    await page.goto(await link('par-o-impar'));
    await page.waitForFunction(() => document.getElementById('console-out')!.textContent!.includes('Se abrió tu código'));
    await synced();
    expect(await text()).toContain('numero % 2 == 0');
    expect((await project()).archivos).toHaveLength(1);
    expect(await visiblePistas()).toEqual(['Pista 1', 'Pista 2']);
  });

  it('Archivo › Volver al código inicial, y se puede deshacer', async () => {
    await page.click('#menubar >> text=Archivo');
    await page.click('[role="menu"]:visible >> text=Volver al código inicial');
    await page.waitForFunction((s) => (window as any).__hijitus.view.state.doc.toString() === s, STARTER);
    await page.click('#undo');
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString().includes('numero % 2 == 0'));
  });

  it('otro ejercicio del mismo banco va al mismo proyecto, en otro archivo', async () => {
    await page.goto(await link('mayoria-de-edad', 'edad = ___\n'));
    await page.waitForFunction(() => (window as any).__hijitus.project().archivos.length === 2);
    await synced();
    expect(await text()).toBe('edad = ___\n');
    expect(await page.locator('#file-tabs [role="tab"]').allInnerTexts()).toEqual(['par-o-impar.py', 'mayoria-de-edad.py']);
    expect(await page.locator('#consigna h2').innerText()).toBe('Mayoría de edad');
    // Las pistas vistas son de cada ejercicio.
    expect(await visiblePistas()).toEqual(['Pista 1']);
    // La consigna sigue al archivo.
    await page.click('#file-tabs [role="tab"]:text-is("par-o-impar.py")');
    await page.waitForFunction(() => document.querySelector('#consigna h2')?.textContent === 'Par o impar');
    expect(await visiblePistas()).toEqual(['Pista 1', 'Pista 2']);
  });

  it('Probar casos: corre los casos de la ficha y muestra la salida esperada al lado de la obtenida', async () => {
    await page.click('#file-tabs [role="tab"]:text-is("par-o-impar.py")');
    await synced();
    await setText('numero = int(input("Ingrese un número: "))\nif numero % 2 == 0:\n    print("Es par")\n');
    await synced();
    expect(await page.locator('#btn-casos').isVisible()).toBe(true);
    await page.waitForFunction(() => !(document.getElementById('btn-casos') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 3 pruebas bien', null, { timeout: 60_000 });
    expect(await page.locator('#tab-casos').getAttribute('aria-selected')).toBe('true');
    // El que falla queda abierto, con la salida vacía marcada (el mensaje de input() no cuenta).
    const impar = page.locator('#casos .caso-distinto');
    expect(await impar.locator('summary').innerText()).toContain('Caso 2: impar');
    // Con los espacios y los fines de línea visibles (M92).
    expect(await impar.locator('figure').allInnerTexts()).toEqual(['Entrada\n7\n', 'Salida esperada\nEs·impar↵\n', 'Salida de tu programa\n(nada)']);
    // La verificación dice que falla, sin la entrada ni la salida esperada.
    const v = page.locator('#casos .verificacion .caso');
    expect(await v.innerText()).toBe('✘negativo — salida distinta');
    expect(await page.locator('#casos').innerText()).not.toContain('-13');
    let e = (await project()).archivos[0]!.ejercicio as any;
    expect(e.probado).toMatchObject({ bien: 1, total: 3 });
    expect(e.casos.lista).toHaveLength(3);

    await setText('numero = int(input("Ingrese un número: "))\nif numero % 2 == 0:\n    print("Es par")\nelse:\n    print("Es impar")\n');
    await page.waitForFunction(() => document.querySelector('#casos .casos-aviso') !== null, null, { timeout: 10_000 });
    await synced();
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '3 de 3 pruebas bien', null, { timeout: 60_000 });
    e = (await project()).archivos[0]!.ejercicio as any;
    expect(e.probado.veredictos).toEqual([
      { nombre: 'par', veredicto: 'ok' },
      { nombre: 'impar', veredicto: 'ok' },
      { nombre: 'negativo', veredicto: 'ok', verificacion: true },
    ]);
    // Nada del programa fue a la consola.
    expect(await page.locator('#console-out').innerText()).not.toContain('Es par');
  });

  it('Probar casos avisa si el ejercicio no tiene ficha', async () => {
    await page.click('#file-tabs [role="tab"]:text-is("mayoria-de-edad.py")');
    await synced();
    // El sitio de prueba no publica la ficha de mayoria-de-edad.
    expect(await page.locator('#btn-casos').isVisible()).toBe(true);
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-error')?.textContent?.startsWith('No se pudieron bajar los casos'), null, { timeout: 20_000 });
  });

  it('sin errores de página', () => {
    expect(errors).toEqual([]);
  });
});
