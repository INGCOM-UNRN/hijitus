/**
 * Pruebas propias de un programa (deckard-python §3.5): el YAML en el panel
 * Pruebas, la validación en vivo, las pruebas de E/S y de funciones, las
 * opacas y los mensajes; y que viajen en el zip del proyecto.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
const state = (s: string, timeout = 60_000) => page.waitForFunction((x) => (window as any).__hijitus.runner().state === x, s, { timeout });
const setText = (t: string) =>
  page.evaluate((text) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  }, t);
/** Escribe el YAML en el editor de pruebas (reemplaza todo, como lo haría el alumno). */
const setYaml = (t: string) =>
  page.evaluate((text) => {
    const view = (window as any).__hijitus.pruebasEditor().view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  }, t);

const PROGRAMA = `def es_par(n):
    return n % 2 == 0


def saludar(nombre):
    print("hola", nombre)


if __name__ == "__main__":
    n = int(input("Número: "))
    print("par" if es_par(n) else "impar")
`;

const PRUEBAS = `formato: 1
mensajes:
  bien: ¡Bien!
  mal: Revisá el resto de dividir por 2.
pruebas:
  - nombre: un par por entrada
    entrada: "4\\n"
    salida: "par\\n"
  - nombre: es_par con un par
    funcion: es_par
    argumentos: [10]
    resultado: true
  - nombre: saluda
    funcion: saludar
    argumentos: [Ana]
    salida: "hola Ana\\n"
  - nombre: el cero
    funcion: es_par
    argumentos: [0]
    resultado: true
    opaca: true
    mensajes:
      mal: ¿Y el cero?
  - nombre: de la corrección
    entrada: "7\\n"
    salida: "impar\\n"
    oculta: true
`;

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await synced();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('pruebas propias en YAML', () => {
  it('sin pruebas, el panel lo ofrece y «Probar casos» no aparece', async () => {
    expect(await page.locator('#btn-casos').isHidden()).toBe(true);
    await page.click('#tab-casos');
    expect(await page.locator('#casos').innerText()).toContain('Editar pruebas');
    await page.click('#pruebas-editar');
    expect(await page.locator('#pruebas-editar').getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('#pruebas-editor-wrap').isVisible()).toBe(true);
    expect(await page.locator('#pruebas-ejemplo').isVisible()).toBe(true);
  });

  it('valida en vivo y dice qué tiene', async () => {
    await setText(PROGRAMA);
    await synced();
    await setYaml('formato: 1\npruebas:\n  - salida: 5\n');
    await page.waitForFunction(() => document.getElementById('pruebas-estado')!.classList.contains('error'));
    expect(await page.locator('#pruebas-estado').innerText()).toContain('prueba 1: «salida» tiene que ser un texto');
    await setYaml(PRUEBAS);
    await page.waitForFunction(() => !document.getElementById('pruebas-estado')!.classList.contains('error') && document.getElementById('pruebas-estado')!.textContent !== '');
    expect(await page.locator('#pruebas-estado').innerText()).toBe('4 pruebas · 3 de funciones · 1 opaca · 1 oculta, que solo usa la corrección');
    await page.waitForFunction(() => !(document.getElementById('btn-casos') as HTMLButtonElement).hidden);
  });

  it('«Probar casos» corre las de E/S y las de funciones, con sus mensajes', { timeout: 300_000 }, async () => {
    // Pyodide termina de cargar en segundo plano (en Firefox tarda más).
    await state('idle', 180_000);
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '4 de 4 pruebas bien', null, { timeout: 60_000 });
    const casos = await page.locator('#casos').innerText();
    expect(casos).toContain('Prueba 2: es_par con un par');
    expect(casos).toContain('¡Bien!');
    // La oculta no se corre en hijitus.
    expect(casos).not.toContain('de la corrección');
    // La de función muestra la llamada y los valores.
    await page.locator('#casos details', { hasText: 'es_par con un par' }).locator('summary').click();
    const det = await page.locator('#casos details', { hasText: 'es_par con un par' }).innerText();
    expect(det).toContain('es_par(10)');
    expect(det).toContain('Resultado esperado');
    expect(det).toContain('True');
  });

  it('cuando falla: el mensaje de «mal», y la opaca sin los datos', async () => {
    await setText(PROGRAMA.replace('return n % 2 == 0', 'return n % 2 == 1'));
    await synced();
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 4 pruebas bien', null, { timeout: 60_000 });
    const casos = await page.locator('#casos').innerText();
    expect(casos).toContain('Revisá el resto de dividir por 2.');
    expect(casos).toContain('¿Y el cero?');
    const opaca = await page.locator('.casos-lista.verificacion').innerText();
    expect(opaca).toContain('el cero');
    expect(opaca).not.toContain('es_par(0)');
    expect(opaca).not.toContain('True');
    const det = await page.locator('#casos details', { hasText: 'es_par con un par' }).innerText();
    expect(det).toContain('False');
    expect(await page.locator('#casos .caso-primero-fallido').count()).toBe(1);
    expect(await page.locator('#casos .caso-primero-fallido').innerText()).toContain('Primer fallo');
    // M92: desde la primera diferencia, con el primer carácter más marcado y el fin de línea visible.
    expect(await page.locator('#casos .caso-primero-fallido mark.diff-desde').first().innerText()).toBe('par↵\n');
    expect(await page.locator('#casos .caso-primero-fallido .diff-primero').first().innerText()).toBe('p');
    // La opaca sigue sin mostrar la salida.
    expect(await page.locator('.casos-lista.verificacion pre').count()).toBe(0);
    expect(await page.locator('#casos .casos-leyenda').innerText()).toContain('· es un espacio');
  });

  it('se guardan con el archivo y viajan en el zip', { timeout: 300_000 }, async () => {
    await page.reload();
    await synced();
    await state('idle', 180_000);
    expect(await page.evaluate(() => (window as any).__hijitus.project().archivos[0].pruebas)).toBe(PRUEBAS);
    expect(await page.locator('#btn-casos').isHidden()).toBe(false);
    await page.click('#menubar >> text="Archivo"');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[role="menu"]:visible >> text=Descargar el proyecto (.zip)')]);
    const dir = mkdtempSync(join(tmpdir(), 'hijitus-pruebas-'));
    const zip = join(dir, 'p.zip');
    await dl.saveAs(zip);
    const nombres = execFileSync('python3', ['-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); print(z.namelist()); print(z.read("programa.pruebas.yaml").decode())', zip], { encoding: 'utf8' });
    expect(nombres).toContain("'programa.py', 'programa.pruebas.yaml'");
    expect(nombres).toContain('nombre: es_par con un par');
    expect(errors).toEqual([]);
  });
  it('un espacio de más al final de una línea se ve marcado (M92)', { timeout: 120_000 }, async () => {
    await setText('print("par ")\nprint("fin")\n');
    await synced();
    await setYaml('formato: 1\npruebas:\n  - nombre: exacta\n    salida: "par\\nfin\\n"\n    comparar: exacto\n  - nombre: por líneas\n    salida: "par\\nfin\\n"\n');
    await page.waitForFunction(() => document.getElementById('pruebas-estado')!.textContent!.startsWith('2 pruebas'));
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 2 pruebas bien', null, { timeout: 60_000 });
    const det = page.locator('#casos details', { hasText: 'exacta' });
    const [esperada, obtenida] = await det.locator('.caso-salida pre').allInnerTexts().then((x) => x.slice(-2));
    expect(esperada).toBe('par↵\nfin↵\n');
    expect(obtenida).toBe('par·↵\nfin↵\n');
    // La diferencia empieza en el espacio: en la esperada, el fin de línea; en la obtenida, el espacio.
    expect(await det.locator('.caso-salida pre').last().locator('.diff-primero').innerText()).toBe('·');
    expect(await det.locator('.caso-salida pre').nth(-2).locator('.diff-primero').innerText()).toBe('↵\n');
    // La que compara por líneas pasa: un caso bien no marca nada.
    expect(await page.locator('#casos details', { hasText: 'por líneas' }).locator('mark').count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it('Ctrl+Shift+Enter prueba los casos, y el pie dice cuántos pasaron; un clic lleva a Pruebas (M93)', { timeout: 120_000 }, async () => {
    await setText('print("par")\nprint("fin")\n');
    await synced();
    await page.click('#tab-vars');
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+Shift+Enter');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '2 de 2 pruebas bien', null, { timeout: 60_000 });
    // El atajo no escribió nada en el texto.
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe('print("par")\nprint("fin")\n');
    expect(await page.locator('#casos-resumen').innerText()).toBe('✔ 2/2 casos');
    await setText('print("par ")\nprint("fin")\n');
    await synced();
    await page.keyboard.press('Control+Shift+Enter');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 2 pruebas bien', null, { timeout: 60_000 });
    expect(await page.locator('#casos-resumen').innerText()).toBe('✘ 1/2 casos');
    // El clic en el pie lleva a la pestaña Pruebas.
    await page.click('#tab-vars');
    expect(await page.locator('#tab-casos').getAttribute('aria-selected')).toBe('false');
    await page.click('#casos-resumen');
    expect(await page.locator('#tab-casos').getAttribute('aria-selected')).toBe('true');
    // El menú muestra el atajo.
    await page.click('#menubar >> text="Ejecutar"');
    expect(await page.locator('[role="menu"]:visible').innerText()).toContain('Ctrl+Shift+Enter');
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  it('correr un solo caso y depurar un caso fallido con su entrada precargada (M186)', { timeout: 120_000 }, async () => {
    await setText('n = int(input())\nprint(n * 2)\n');
    await synced();
    await setYaml('formato: 1\npruebas:\n  - nombre: pasa\n    entrada: "3\\n"\n    salida: "6\\n"\n  - nombre: falla\n    entrada: "4\\n"\n    salida: "9\\n"\n');
    await page.waitForFunction(() => document.getElementById('pruebas-estado')!.textContent!.startsWith('2 pruebas'));
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 2 pruebas bien', null, { timeout: 60_000 });

    const detFalla = page.locator('#casos details', { hasText: 'falla' });
    // Correr solo este caso
    await detFalla.locator('.caso-run-one').click();
    await page.waitForFunction(() => !document.getElementById('btn-casos')?.hasAttribute('disabled'), null, { timeout: 30_000 });
    expect(await page.locator('#casos .casos-resumen').innerText()).toBe('1 de 2 pruebas bien');

    // Depurar este caso fallido: arranca en pausa con la entrada "4" precargada
    await detFalla.locator('.caso-debug-one').click();
    await page.waitForFunction(() => !(document.getElementById('btn-over') as HTMLButtonElement).disabled, null, { timeout: 15_000 });
    // Un paso ejecuta n = int(input()) tomando "4" sin bloquear
    await page.click('#btn-over');
    await page.waitForFunction(
      () => !(document.getElementById('btn-over') as HTMLButtonElement).disabled && (document.getElementById('vars-body')?.textContent ?? '').includes('4'),
      null,
      { timeout: 10_000 },
    );
    await page.click('#btn-stop');
    await page.waitForFunction(() => !(document.getElementById('btn-debug') as HTMLButtonElement).disabled, null, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  it('editor visual en tabla crea, edita y borra casos generando YAML válido (M185)', { timeout: 120_000 }, async () => {
    await setText('x = int(input())\nprint(x + 10)\n');
    await synced();
    await setYaml('');
    await page.click('#tab-casos');
    if ((await page.locator('#pruebas-editar').getAttribute('aria-pressed')) !== 'true') {
      await page.click('#pruebas-editar');
    }
    await page.click('#pruebas-modo-tabla');
    await page.waitForSelector('#pruebas-tabla-add');

    // Agregar 2 casos
    await page.click('#pruebas-tabla-add');
    await page.click('#pruebas-tabla-add');
    const rows = page.locator('#pruebas-tabla-wrap tbody tr');
    expect(await rows.count()).toBe(2);

    // Editar fila 1
    await rows.nth(0).locator('input[aria-label="Nombre del caso 1"]').fill('diez mas cinco');
    await rows.nth(0).locator('input[aria-label="Nombre del caso 1"]').dispatchEvent('change');
    await rows.nth(0).locator('textarea[aria-label="Entrada del caso 1"]').fill('5\n');
    await rows.nth(0).locator('textarea[aria-label="Entrada del caso 1"]').dispatchEvent('change');
    await rows.nth(0).locator('textarea[aria-label="Salida esperada del caso 1"]').fill('15\n');
    await rows.nth(0).locator('textarea[aria-label="Salida esperada del caso 1"]').dispatchEvent('change');

    // Borrar fila 2
    await rows.nth(1).locator('.pruebas-tabla-del').click();
    expect(await rows.count()).toBe(1);

    await page.waitForFunction(() => document.getElementById('pruebas-estado')!.textContent!.startsWith('1 prueba'), null, { timeout: 5000 });
    await page.click('#btn-casos');
    await page.waitForFunction(() => document.querySelector('#casos .casos-resumen')?.textContent === '1 de 1 prueba bien', null, { timeout: 60_000 });
    expect(errors).toEqual([]);
  });
});
