/**
 * Guías de un banco (docs/banco-ejercicios.md §4.1): «Trabajar en hijitus»
 * desde la página de una guía, la pestaña Guía con el estado de cada
 * ejercicio, «Siguiente ejercicio», «Todos los ejercicios» y Archivo › Guías.
 * El banco es el catálogo real del piloto (test/fixtures), servido desde otro
 * origen y bajo una ruta, como en GitHub Pages.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
let base: string;
let banco: Server;
let raiz: string;
const errors: string[] = [];
const CATALOGO = readFileSync(new URL('../fixtures/catalogo-enunciados-python.json', import.meta.url), 'utf8');
const TITULOS = Object.fromEntries((JSON.parse(CATALOGO) as { ejercicios: { id: string; titulo: string }[] }).ejercicios.map((e) => [e.id, e.titulo]));

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const project = () => page.evaluate(() => (window as any).__hijitus.project() as { id: string; nombre: string; archivos: { nombre: string }[] });
const activeTab = () => page.locator('#file-tabs [aria-selected="true"]').innerText();
/** Filas de la lista: marca + título. */
const rows = () => page.locator('#guia .guia-ej').evaluateAll((bs) => bs.map((b) => `${b.querySelector('.marca')!.textContent} ${b.querySelector('.titulo')!.textContent}`));
/**
 * La pestaña Guía al frente, con la guía dibujada. Se espera, no se lee una vez: «Sincronizado» y las
 * filas pueden ser de antes, y en un navegador lento `openGuide` todavía no terminó.
 */
const guideShown = (titulo: string) =>
  page.waitForFunction(
    (t) => document.getElementById('tab-guia')!.getAttribute('aria-selected') === 'true' && document.querySelector('#guia h2')?.textContent === t && !!document.querySelector('#guia .guia-ej'),
    titulo,
    { timeout: 30_000 },
  );
const current = () => page.locator('#guia .guia-ej[aria-current="true"] .titulo').innerText();

async function openTab(name: string) {
  await page.waitForFunction((n) => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === n, name, { timeout: 30_000 });
  await synced();
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
  banco = createHttpServer((req, res) => {
    const p = req.url ?? '';
    const send = (type: string, body: string) => {
      res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
      res.end(body);
    };
    let m: RegExpExecArray | null;
    if (p === '/enunciados-python/paquetes/catalogo.json') send('application/json', CATALOGO);
    else if ((m = /^\/enunciados-python\/consignas\/[\w-]+\/([\w-]+)\.hijitus\.md$/.exec(p)))
      send(
        'text/markdown; charset=utf-8',
        `---\nbanco: enunciados-python\nsitio: ${raiz}\nid: ${m[1]}\ntitulo: ${TITULOS[m[1]!]}\nentrega: https://campus.example/mod/assign/view.php?id=7\n---\n\n# ${TITULOS[m[1]!]}\n\nConsigna de ${m[1]}.\n`,
      );
    else if ((m = /^\/enunciados-python\/consignas\/[\w-]+\/([\w-]+)\.json$/.exec(p))) send(
        'application/json',
        JSON.stringify({ archivos_starter: { 'starter.py': `# ${m[1]}\n` }, comparar: 'lineas', casos: [{ nombre: '01', entrada: '2\n3\n', salida: '5\n' }] }),
      );
    else {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
      res.end();
    }
  });
  await new Promise<void>((ok) => banco.listen(0, '127.0.0.1', ok));
  raiz = `http://127.0.0.1:${(banco.address() as AddressInfo).port}/enunciados-python/`;
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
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

describe('guías de un banco', () => {
  it('«Trabajar en hijitus» abre la guía en su proyecto, con el primer ejercicio', async () => {
    expect(await page.locator('#tab-guia').isHidden()).toBe(true);
    await page.goto(`${base}#banco=${encodeURIComponent(raiz)}&guia=primeros-programas`);
    await page.waitForFunction(() => (window as any).__hijitus.project().id === 'guia:enunciados-python:primeros-programas', null, { timeout: 30_000 });
    await openTab('suma-dos-numeros.py');
    expect((await project()).nombre).toBe('Primeros programas');
    expect(await text()).toBe('# suma-dos-numeros\n');
    await guideShown('Primeros programas');
    expect(await page.locator('#guia .guia-info').innerText()).toBe('8 ejercicios · ~95 min');
    expect(await page.locator('#guia-sitio').getAttribute('href')).toBe(`${raiz}guias/primeros-programas.html`);
    expect((await rows()).slice(0, 3)).toEqual(['○ Suma de dos números', '○ Precio final con IVA', '○ Par o impar']);
    expect(await current()).toBe('Suma de dos números');
  });

  it('el código guardado marca el ejercicio (◐)', async () => {
    await setText('num1 = int(input())\n');
    await page.waitForFunction(() => document.querySelector('#guia .guia-ej .marca')?.textContent === '◐', null, { timeout: 10_000 });
    expect(await page.locator('#guia .guia-ej').first().innerText()).toContain('con código guardado');
  });

  it('elegir un ejercicio lo abre con su consigna; «Siguiente ejercicio» sigue la guía', async () => {
    await page.click('#guia .guia-ej:has-text("Par o impar")');
    await openTab('par-o-impar.py');
    expect(await text()).toBe('# par-o-impar\n');
    expect(await page.locator('#tab-consigna').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#consigna h2').innerText()).toBe('Par o impar');
    await page.locator('#siguiente-ejercicio').waitFor();
    expect(await page.locator('#siguiente-ejercicio').innerText()).toBe('Siguiente ejercicio: Multiplicar dos números →');
    await page.click('#siguiente-ejercicio');
    await openTab('multiplicar-dos-numeros.py');
    expect((await project()).archivos.map((f) => f.nombre)).toEqual(['suma-dos-numeros.py', 'par-o-impar.py', 'multiplicar-dos-numeros.py']);
    // Volver a uno ya abierto no crea otro archivo.
    await page.click('#tab-guia');
    await page.click('#guia .guia-ej:has-text("Suma de dos números")');
    await openTab('suma-dos-numeros.py');
    expect(await text()).toBe('num1 = int(input())\n');
    expect((await project()).archivos).toHaveLength(3);
  });

  it('el estado sobrevive a recargar', async () => {
    await page.waitForTimeout(2600); // guardado automático
    await page.reload();
    await synced();
    expect((await project()).id).toBe('guia:enunciados-python:primeros-programas');
    expect(await page.locator('#tab-guia').isVisible()).toBe(true);
    await page.click('#tab-guia');
    await page.locator('#guia .guia-ej').first().waitFor();
    expect((await rows()).slice(0, 4)).toEqual(['◐ Suma de dos números', '○ Precio final con IVA', '○ Par o impar', '○ Multiplicar dos números']);
    expect(await current()).toBe('Suma de dos números');
  });

  it('pasar todos los casos marca el ejercicio (✔); cambiar el código lo vuelve a ◐', async () => {
    await page.click('#file-tabs [role="tab"]:text-is("suma-dos-numeros.py")');
    await synced();
    await setText('a = int(input())\nb = int(input())\nprint(a + b)\n');
    await synced();
    await page.waitForFunction(() => !(document.getElementById('btn-casos') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 1 prueba bien', null, { timeout: 60_000 });
    await page.click('#tab-guia');
    await page.waitForFunction(() => document.querySelector('#guia .guia-ej .marca')?.textContent === '✔', null, { timeout: 10_000 });
    expect(await page.locator('#guia .guia-ej').first().innerText()).toContain('pasa todos los casos');
    await setText('a = int(input())\nb = int(input())\nprint(a - b)\n');
    await page.waitForFunction(() => document.querySelector('#guia .guia-ej .marca')?.textContent === '◐', null, { timeout: 10_000 });
  });

  it('Entregar la guía: el diálogo, el zip para el campus y la marca ✉', async () => {
    await page.click('#tab-guia');
    await page.click('#entregar-guia');
    await page.locator('#ask-dialog[open]').waitFor();
    expect(await page.locator('#ask-title').innerText()).toBe('Entregar la guía «Primeros programas»');
    const lista = await page.locator('.entrega-lista li').allInnerTexts();
    expect(lista[0]).toBe('◐Suma de dos números (con código guardado) — pruebas: 1 de 1 (de otra versión del código)');
    expect(await page.locator('.entrega-avisos').innerText()).toContain('no se probó con su código de ahora: Suma de dos números');
    // Sin legajo no se descarga.
    await page.fill('#entrega-nombre', 'Ana Pérez');
    await page.fill('#entrega-legajo', '');
    await page.click('#ask-ok');
    expect(await page.locator('#ask-error').innerText()).toBe('Escribí tu legajo.');
    await page.fill('#entrega-legajo', 'FAI-123');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#ask-ok')]);
    expect(download.suggestedFilename()).toBe('primeros-programas-FAI-123.zip');
    const zip = readFileSync((await download.path())!);
    // CPython lee el zip, compila cada .py y verifica el sha256 de su cabecera.
    const out = JSON.parse(
      execFileSync(
        'python3',
        [
          '-I',
          '-c',
          `import sys, io, json, zipfile, hashlib
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
fin = '# --- fin de la cabecera ---\\n'
ok = {}
for n in z.namelist():
    if n.endswith('.py'):
        t = z.read(n).decode()
        compile(t, n, 'exec')
        head, code = t.split(fin, 1)
        sha = [l.split(': ')[1] for l in head.splitlines() if l.startswith('# sha256: ')][0]
        ok[n] = sha == hashlib.sha256(code.encode()).hexdigest() and 'legajo: FAI-123' in head
print(json.dumps({'nombres': sorted(z.namelist()), 'ok': ok, 'entrega': json.loads(z.read('entrega.json')), 'resumen': z.read('resumen.md').decode()}))`,
        ],
        { input: zip, encoding: 'utf8' },
      ),
    );
    expect(out.nombres).toEqual(['entrega.json', 'multiplicar-dos-numeros.py', 'par-o-impar.py', 'resumen.md', 'suma-dos-numeros.py']);
    expect(Object.values(out.ok)).toEqual([true, true, true]);
    expect(out.entrega).toMatchObject({ formato: 1, generador: 'hijitus', banco: 'enunciados-python', alumno: { nombre: 'Ana Pérez', legajo: 'FAI-123' } });
    const suma = out.entrega.ejercicios.find((e: any) => e.id === 'suma-dos-numeros');
    expect(suma).toMatchObject({ archivo: 'suma-dos-numeros.py', estado: 'empezado', pistas: 0, pruebas: { bien: 1, total: 1, al_dia: false } });
    expect(out.resumen).toContain('- **Legajo:** FAI-123');
    // Después: dónde se entrega, y la guía marca ✉ lo entregado sin cambios.
    await page.locator('#help-dialog[open]').waitFor();
    expect(await page.locator('#help-body').innerText()).toContain('Se descargó primeros-programas-FAI-123.zip');
    expect(await page.locator('#help-body #ir-a-la-entrega').getAttribute('href')).toBe('https://campus.example/mod/assign/view.php?id=7');
    await page.click('#help-dialog button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('#guia .guia-ej .marca')?.textContent === '✉');
    expect(await page.locator('#guia .guia-entregada').innerText()).toContain('Última entrega');
    // El nombre y el legajo se recuerdan.
    await page.click('#entregar-guia');
    await page.locator('#ask-dialog[open]').waitFor();
    expect(await page.inputValue('#entrega-legajo')).toBe('FAI-123');
    await page.click('#ask-cancel');
    // Cambiar el código saca la marca ✉.
    await setText('a = int(input())\nb = int(input())\nprint(b + a)\n');
    await page.waitForFunction(() => document.querySelector('#guia .guia-ej .marca')?.textContent === '◐', null, { timeout: 10_000 });
  });

  it('«Todos los ejercicios» filtra el catálogo; lo de fuera de la guía va a la práctica', async () => {
    await page.click('#guia-modo');
    await page.locator('#guia-filtro-tema').waitFor();
    expect(await page.locator('#guia h2').innerText()).toBe('Todos los ejercicios');
    expect(await page.locator('#guia .guia-ej').count()).toBe(15);
    await page.selectOption('#guia-filtro-tema', 'condicionales');
    await page.waitForFunction(() => document.querySelectorAll('#guia .guia-ej').length === 3);
    // Mayoría de edad es de la guía: queda en su proyecto.
    await page.click('#guia .guia-ej:has-text("Mayoría de edad")');
    await openTab('mayoria-de-edad.py');
    expect((await project()).id).toBe('guia:enunciados-python:primeros-programas');
    // Factorial no: va al proyecto de práctica del banco.
    await page.click('#tab-guia');
    await page.selectOption('#guia-filtro-tema', 'while');
    await page.click('#guia .guia-ej:has-text("Factorial")');
    await page.waitForFunction(() => (window as any).__hijitus.project().id === 'practica:enunciados-python', null, { timeout: 30_000 });
    await openTab('factorial.py');
    expect(await text()).toBe('# factorial\n');
    // La práctica también sabe de su banco: la pestaña Guía muestra el catálogo.
    await page.click('#tab-guia');
    await page.locator('#guia .guia-ej').first().waitFor();
    expect(await page.locator('#guia h2').innerText()).toBe('Todos los ejercicios');
    expect(await page.locator('#guia-modo').count()).toBe(0);
  });

  it('Archivo › Guías vuelve a la guía', async () => {
    await page.click('#menubar >> text="Archivo"');
    await page.click('[role="menu"]:visible >> text=Guías…');
    await page.click('#help-dialog button[aria-label="Abrir la guía «Primeros programas»"]');
    await page.waitForFunction(() => (window as any).__hijitus.project().id === 'guia:enunciados-python:primeros-programas', null, { timeout: 30_000 });
    await guideShown('Primeros programas');
  });

  it('sin errores de página', () => {
    expect(errors).toEqual([]);
  });
});
