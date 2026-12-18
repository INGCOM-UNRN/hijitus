/**
 * Proyectos con varios archivos (docs/banco-ejercicios.md §4.2): pestañas,
 * historial y breakpoints por archivo, persistencia, migración, zip.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { makeZip } from '../../src/app/zip.js';
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
let base: string;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const tabs = () => page.locator('#file-tabs [role="tab"]').allInnerTexts();
const activeTab = () => page.locator('#file-tabs [aria-selected="true"]').innerText();
const blockTypes = () => page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true).map((b: any) => b.type) as string[]);
const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
/** Espera a que el lienzo tenga esos bloques (la sincronización tiene debounce). */
const waitBlocks = (types: string[]) =>
  page.waitForFunction((t) => JSON.stringify((window as any).__hijitus.ws.getTopBlocks(true).map((b: any) => b.type)) === JSON.stringify(t), types);
/** Breakpoints visibles en el margen (CodeMirror dibuja además una copia oculta para medirlo). */
const bps = () =>
  page.evaluate(() => [...document.querySelectorAll('.cm-breakpoint')].filter((e) => getComputedStyle(e.closest('.cm-gutterElement')!).visibility !== 'hidden').length);
const idle = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
const project = () => page.evaluate(() => (window as any).__hijitus.project() as { nombre: string; archivos: { nombre: string; clave: string }[]; activo: string });

async function clickTab(name: string) {
  await page.click(`#file-tabs [role="tab"]:text-is("${name}")`);
  await page.waitForFunction((n) => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === n, name);
  await synced();
}

async function answer(value: string) {
  await page.locator('#ask-dialog[open] #ask-field').waitFor();
  await page.fill('#ask-field', value);
  await page.press('#ask-field', 'Enter');
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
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
});

describe('proyectos con varios archivos', () => {
  it('arranca con «Mi proyecto» y su programa.py', async () => {
    expect(await page.locator('#project-name').innerText()).toBe('Mi proyecto');
    expect(await tabs()).toEqual(['programa.py']);
    expect(await page.locator('#editor-panel').getAttribute('aria-labelledby')).toBe('ftab-0');
  });

  it('un archivo nuevo tiene su texto, sus bloques y su historial de deshacer', async () => {
    await setText('a = 1\n');
    await waitBlocks(['py_assign']);
    await page.click('#file-new');
    // Un nombre inválido no se acepta: el diálogo lo explica y sigue abierto.
    await answer('mi suma');
    expect(await page.locator('#ask-error').innerText()).toMatch(/\.py/);
    await answer('suma.py');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'suma.py');
    expect(await tabs()).toEqual(['programa.py', 'suma.py']);
    expect(await text()).toBe('');
    await setText('for i in range(3):\n    print(i)\n');
    await waitBlocks(['py_for']);

    await clickTab('programa.py');
    expect(await text()).toBe('a = 1\n');
    expect(await blockTypes()).toEqual(['py_assign']);
    // Deshacer en programa.py no toca suma.py.
    await page.click('#undo');
    expect(await text()).not.toBe('a = 1\n');
    await page.click('#redo');
    expect(await text()).toBe('a = 1\n');
    await clickTab('suma.py');
    expect(await text()).toBe('for i in range(3):\n    print(i)\n');
  });

  it('los breakpoints son de cada archivo, y se ejecuta el archivo activo', async () => {
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(2));
    expect(await bps()).toBe(1);
    await clickTab('programa.py');
    expect(await bps()).toBe(0);
    await clickTab('suma.py');
    expect(await bps()).toBe(1);
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(2, false));
    await idle();
    await page.click('#btn-run');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('0\n1\n2');
  });

  it('mientras corre un programa no se cambia de archivo', async () => {
    await setText('n = input("¿n? ")\nprint(n)\n');
    await waitBlocks(['py_assign']); // una sola pila
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    expect(await page.locator('#file-tabs [role="tab"]:text-is("programa.py")').getAttribute('aria-disabled')).toBe('true');
    // aria-disabled: Playwright no la cliquea sin `force`, pero un usuario sí puede.
    await page.click('#file-tabs [role="tab"]:text-is("programa.py")', { force: true });
    expect(await activeTab()).toBe('suma.py');
    expect(await page.locator('#console-out').innerText()).toContain('Terminá la ejecución');
    await page.fill('#console-input input', 'x');
    await page.press('#console-input input', 'Enter');
    await idle();
    expect(await page.locator('#file-tabs [role="tab"]:text-is("programa.py")').getAttribute('aria-disabled')).toBeNull();
  });

  it('renombrar con F2, y el proyecto se recupera al recargar', async () => {
    await page.focus('#file-tabs [aria-selected="true"]');
    await page.keyboard.press('F2');
    await answer('programa.py');
    expect(await page.locator('#ask-error').innerText()).toMatch(/Ya hay/);
    await answer('eco.py');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'eco.py');
    await page.waitForTimeout(2600); // guardado automático
    await page.reload();
    await synced();
    expect(await tabs()).toEqual(['programa.py', 'eco.py']);
    expect(await activeTab()).toBe('eco.py');
    expect(await text()).toBe('n = input("¿n? ")\nprint(n)\n');
    await clickTab('programa.py');
    expect(await text()).toBe('a = 1\n');
  });

  it('abrir varios .py los agrega al proyecto como externos', async () => {
    await page.setInputFiles('#open', [
      { name: 'Mi Entrega.py', mimeType: 'text/x-python', buffer: Buffer.from('print("uno")\r\n') },
      { name: 'eco.py', mimeType: 'text/x-python', buffer: Buffer.from('print("dos")\n') },
    ]);
    await page.waitForFunction(() => document.querySelectorAll('#file-tabs [role="tab"]').length === 4);
    expect(await tabs()).toEqual(['programa.py', 'eco.py', 'Mi_Entrega.py', 'eco-2.py']);
    expect(await activeTab()).toBe('eco-2.py');
    expect(await text()).toBe('print("dos")\n');
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(true);
    await clickTab('programa.py');
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(false);
  });

  it('descargar el archivo y el proyecto (.zip)', async () => {
    const [one] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
    expect(one.suggestedFilename()).toBe('programa.py');
    await page.click('#menubar >> text=Archivo');
    const [zip] = await Promise.all([page.waitForEvent('download'), page.click('[role="menu"]:visible >> text=Descargar el proyecto (.zip)')]);
    expect(zip.suggestedFilename()).toBe('mi-proyecto.zip');
    const listed = execFileSync('python3', ['-c', 'import sys, zipfile, json; z = zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: z.read(n).decode() for n in z.namelist()}))', await zip.path()]);
    expect(JSON.parse(listed.toString())).toEqual({
      'programa.py': 'a = 1\n',
      'eco.py': 'n = input("¿n? ")\nprint(n)\n',
      'Mi_Entrega.py': 'print("uno")\n',
      'eco-2.py': 'print("dos")\n',
    });
    // El archivo suelto lleva la fecha de la descarga arriba; los del .zip, no.
    expect(readFileSync(await one.path(), 'utf8')).toMatch(/^# Descargado de hijitus: .+\na = 1\n$/);
  });

  it('eliminar un archivo pide confirmación', async () => {
    await clickTab('eco-2.py');
    await page.keyboard.press('Delete'); // el foco quedó en la pestaña
    await page.locator('#ask-dialog[open]').waitFor();
    await page.click('#ask-cancel');
    expect(await tabs()).toHaveLength(4);
    await page.focus('#file-tabs [aria-selected="true"]');
    await page.keyboard.press('Delete');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.querySelectorAll('#file-tabs [role="tab"]').length === 3);
    // El activo pasa al vecino.
    expect(await activeTab()).toBe('Mi_Entrega.py');
  });

  it('otro proyecto, y volver', async () => {
    await page.click('#project-btn');
    await page.click('#project-new');
    await answer('Guía 1');
    await page.waitForFunction(() => document.getElementById('project-name')!.textContent === 'Guía 1');
    expect(await tabs()).toEqual(['programa.py']);
    expect(await text()).toBe('');
    await setText('print("guía")\n');
    await waitBlocks(['py_expr']);
    await page.click('#project-btn');
    await page.click('button[aria-label="Abrir «Mi proyecto»"]');
    await page.waitForFunction(() => document.getElementById('project-name')!.textContent === 'Mi proyecto');
    await synced();
    expect(await tabs()).toEqual(['programa.py', 'eco.py', 'Mi_Entrega.py']);
    await page.click('#project-btn');
    expect(await page.locator('.proyectos li').count()).toBe(2);
    await page.click('button[aria-label="Abrir «Guía 1»"]');
    await page.waitForFunction(() => document.getElementById('project-name')!.textContent === 'Guía 1');
    await synced();
    expect(await text()).toBe('print("guía")\n');
    expect((await project()).nombre).toBe('Guía 1');
    expect(errors).toEqual([]);
  });

  it('el panel de archivos muestra el proyecto y crea con Aceptar (clic)', async () => {
    const files = () => page.locator('#explorer-files .efile').allInnerTexts();
    expect(await page.locator('#explorer').isVisible()).toBe(true);
    expect(await page.locator('#explorer-project').innerText()).toBe('Guía 1');
    expect(await files()).toEqual(['programa.py']);
    // «Nuevo archivo» propone un nombre libre: Aceptar con el ratón lo crea.
    await page.click('#explorer-new');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    expect(await page.inputValue('#ask-field')).toBe('programa-2.py');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.querySelectorAll('#explorer-files .efile').length === 2);
    expect(await files()).toEqual(['programa.py', 'programa-2.py']);
    expect(await page.locator('#explorer-files .efile[aria-current="true"]').innerText()).toBe('programa-2.py');
    expect(await tabs()).toEqual(['programa.py', 'programa-2.py']);
    // Elegir un archivo en el panel lo abre.
    await page.click('#explorer-files .efile:text-is("programa.py")');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'programa.py');
    await synced();
    expect(await text()).toBe('print("guía")\n');
    // Nuevo proyecto desde el panel, también con clic en Aceptar.
    await page.click('#explorer-new-project');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'Desde el panel');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.getElementById('explorer-project')!.textContent === 'Desde el panel');
    expect(await files()).toEqual(['programa.py']);
    // El panel se oculta y se muestra; se recuerda.
    await page.click('#explorer-toggle');
    expect(await page.locator('#explorer').isHidden()).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('hijitus-explorer'))).toBe('0');
    await page.click('#explorer-toggle');
    expect(await page.locator('#explorer').isVisible()).toBe(true);
    expect(errors).toEqual([]);
  });

  it('cerrar la pestaña del archivo abierto: sigue en el proyecto y se reabre desde el panel', async () => {
    await page.click('#file-new');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'otro.py');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'otro.py');
    await synced();
    await setText('x = 1\n');
    // Con una sola pestaña no hay ×; con dos, la activa lo muestra.
    expect(await page.locator('#file-tabs .ftab-close').count()).toBe(2);
    await page.click('#file-tabs [aria-selected="true"] .ftab-close');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'programa.py');
    await synced();
    expect(await tabs()).toEqual(['programa.py']);
    expect(await page.locator('#file-tabs .ftab-close').count()).toBe(0);
    // En el panel sigue, marcado como cerrado; el clic la vuelve a abrir con su código.
    expect(await page.locator('#explorer-files .efile.cerrado').innerText()).toBe('otro.py');
    await page.click('#explorer-files .efile:text-is("otro.py")');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'otro.py');
    await synced();
    expect(await text()).toBe('x = 1\n');
    expect(await tabs()).toEqual(['programa.py', 'otro.py']);
    // Archivo › Cerrar la pestaña, y se recuerda al recargar.
    await page.click('#menubar >> text="Archivo"');
    await page.click('[role="menu"]:visible >> text=Cerrar la pestaña');
    await page.waitForFunction(() => document.querySelectorAll('#file-tabs [role="tab"]').length === 1);
    await page.waitForTimeout(2600);
    await page.reload();
    await synced();
    expect(await tabs()).toEqual(['programa.py']);
    expect(await page.locator('#explorer-files .efile').allInnerTexts()).toEqual(['programa.py', 'otro.py']);
    expect(errors).toEqual([]);
  });

  it('explorador más útil: ancho ajustable guardado y menú contextual por archivo (M116)', async () => {
    // Asegurar que el explorador esté visible.
    if (await page.locator('#explorer').isHidden()) await page.click('#explorer-toggle');
    const splitter = page.locator('#explorer-splitter');
    await splitter.waitFor({ state: 'visible' });
    const w0 = (await page.locator('#explorer').boundingBox())!.width;

    // Ajustar el ancho con el teclado y verificar que sobrevive a recargar.
    await splitter.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    const w1 = (await page.locator('#explorer').boundingBox())!.width;
    expect(w1).toBeGreaterThan(w0 + 40);
    await page.reload();
    await synced();
    const w2 = (await page.locator('#explorer').boundingBox())!.width;
    expect(Math.abs(w2 - w1)).toBeLessThanOrEqual(2);

    // Menú contextual con Shift+F10: Duplicar, luego Descargar y Eliminar.
    const firstFile = page.locator('#explorer-files .efile').first();
    await firstFile.focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.locator('.efile-menu[role="menu"]');
    await menu.waitFor({ state: 'visible' });
    expect(await menu.locator('[role="menuitem"]').allTextContents()).toEqual(['Renombrar', 'Duplicar', 'Descargar', 'Eliminar']);
    await menu.locator('[role="menuitem"]', { hasText: 'Duplicar' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#explorer-files .efile').length >= 2);

    // Clic derecho sobre el duplicado: Descargar y luego Eliminar.
    const copia = page.locator('#explorer-files .efile[aria-current="true"]');
    const copiaName = await copia.innerText();
    await copia.click({ button: 'right' });
    await menu.waitFor({ state: 'visible' });
    const [dl] = await Promise.all([page.waitForEvent('download'), menu.locator('[role="menuitem"]', { hasText: 'Descargar' }).click()]);
    expect(dl.suggestedFilename()).toBe(copiaName);

    await copia.click({ button: 'right' });
    await menu.waitFor({ state: 'visible' });
    await menu.locator('[role="menuitem"]', { hasText: 'Eliminar' }).click();
    await page.locator('#ask-dialog[open] #ask-ok').click();
    await page.waitForFunction((n) => ![...document.querySelectorAll('#explorer-files .efile')].some((e) => e.textContent === n), copiaName);
    expect(errors).toEqual([]);
  });

  it('duplicar un proyecto copia archivos e independencia respecto del original (M86)', async () => {
    await setText('orig = 123\n');
    await synced();
    const origName = await page.locator('#explorer-project').innerText();
    await page.click('#project-btn');
    await page.locator('#help-dialog[open]').waitFor();
    await page.locator('#help-dialog button', { hasText: 'Duplicar' }).first().click();
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'Proyecto duplicado');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.getElementById('explorer-project')!.textContent === 'Proyecto duplicado');
    await synced();
    expect(await text()).toBe('orig = 123\n');
    // Editar en la copia no modifica el original.
    await setText('copia = 456\n');
    await synced();
    await page.click('#project-btn');
    await page.locator('#help-dialog[open]').waitFor();
    await page.locator('#help-dialog li', { hasText: origName }).locator('button', { hasText: 'Abrir' }).click();
    await page.waitForFunction((n) => document.getElementById('explorer-project')!.textContent === n, origName);
    await synced();
    expect(await text()).toBe('orig = 123\n');
    expect(errors).toEqual([]);
  });

  it('arrastrar un .py lo agrega como externo, y arrastrar un .zip lo abre como proyecto nuevo (M87)', async () => {
    // 1. Soltar un .py sobre la ventana.
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['saludo = "hola"\n'], 'arrastrado.py', { type: 'text/x-python' }));
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'arrastrado.py', null, { timeout: 5_000 });
    await synced();
    expect(await text()).toBe('saludo = "hola"\n');
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(true);

    // 2. Descargar el proyecto como .zip y soltarlo sobre la ventana: abre un proyecto nuevo igual.
    await page.click('#menubar >> text="Archivo"');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[role="menu"]:visible >> text=Descargar el proyecto (.zip)')]);
    const zipBytes = [...readFileSync((await dl.path())!)];
    await page.evaluate((bytes: number[]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'reimportado.zip', { type: 'application/zip' }));
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, zipBytes);
    await page.waitForFunction(() => document.getElementById('explorer-project')!.textContent === 'reimportado', null, { timeout: 5_000 });
    await synced();
    expect(await page.locator('#explorer-files .efile').allInnerTexts()).toContain('arrastrado.py');
    await page.click('#explorer-files .efile:text-is("arrastrado.py")');
    await synced();
    expect(await text()).toBe('saludo = "hola"\n');
    expect(errors).toEqual([]);
  });

  it('buscar en todo el proyecto con Ctrl+Shift+F: encuentra en pestañas cerradas y con 10 archivos de 1000 líneas (M89)', async () => {
    // Creamos un .zip con inicio.py + 10 archivos de 1001 líneas (con una aguja única en la línea 500 del archivo 7).
    const enc = new TextEncoder();
    const baseLines = Array.from({ length: 1001 }, (_, i) => `# linea ${i + 1}`).join('\n') + '\n';
    const zip = await makeZip([
      { nombre: 'inicio.py', datos: enc.encode('x = 1\n') },
      ...Array.from({ length: 10 }, (_, k) => ({
        nombre: `grande_${k}.py`,
        datos: enc.encode(k === 7 ? baseLines.replace('# linea 500', 'aguja_secreta = 500') : baseLines),
      })),
    ]);
    await page.evaluate((bytes: number[]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'grandes.zip', { type: 'application/zip' }));
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [...zip]);
    await page.waitForFunction(() => document.querySelectorAll('#explorer-files .efile').length === 11, null, { timeout: 10_000 });

    // Cerramos la pestaña de grande_7.py para probar que igual busca ahí.
    await page.locator('#file-tabs .ftab', { hasText: 'grande_7.py' }).locator('.ftab-close').click({ force: true });
    await page.waitForFunction(() => ![...document.querySelectorAll('#file-tabs .ftab')].some((t) => t.textContent === 'grande_7.py'), null, { timeout: 5_000 });

    // Ctrl+Shift+F abre el diálogo y busca en todos los archivos sin bloquear la página.
    await page.keyboard.press('Control+Shift+F');
    await page.locator('#search-dialog[open]').waitFor({ timeout: 5_000 });
    await page.fill('#search-input', 'AGUJA_SECRETA');
    const hit = page.locator('#search-results .search-hit').first();
    await hit.waitFor({ state: 'visible', timeout: 10_000 });
    expect(await page.locator('#search-results .search-file h3').first().textContent()).toContain('grande_7.py');
    expect(await hit.textContent()).toContain('Lín 500:');

    // Un clic reabre grande_7.py en la línea 500.
    await hit.click();
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'grande_7.py', null, { timeout: 10_000 });
    const line = await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      return v.state.doc.lineAt(v.state.selection.main.head).number;
    });
    expect(line).toBe(500);
    expect(errors).toEqual([]);
  }, 60_000);

  it('papelera: eliminar un archivo lo guarda 30 días y restaurar devuelve texto e historial (M90)', async () => {
    await page.click('#file-new');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'borrable.py');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'borrable.py');
    await synced();
    await setText('rescatable = 777\n');
    await synced();
    await page.waitForTimeout(2600); // guardado con versión en el historial

    // Eliminar archivo: va a la papelera.
    await page.click('#menubar >> text="Archivo"');
    await page.click('[role="menu"]:visible >> text=Eliminar archivo…');
    await page.locator('#ask-dialog[open] #ask-ok').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('#explorer-files .efile')].some((e) => e.textContent === 'borrable.py'));

    // Abrir Papelera y restaurar: devuelve el texto y el historial.
    await page.click('#menubar >> text="Archivo"');
    await page.click('[role="menu"]:visible >> text=Papelera…');
    await page.locator('#help-dialog[open]').waitFor();
    const row = page.locator('#help-dialog li', { hasText: 'borrable.py' });
    await row.waitFor({ state: 'visible' });
    await row.locator('button', { hasText: 'Restaurar' }).click();
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'borrable.py');
    await synced();
    expect(await text()).toBe('rescatable = 777\n');
    const versions = await page.evaluate(() => (window as any).__hijitus.versions());
    expect(versions.length).toBeGreaterThanOrEqual(1);

    // Un ítem vencido (> 30 días) se purga solo al recargar.
    await page.evaluate(() => {
      const old = [{ kind: 'file', id: 'viejo', workspaceId: 'x', workspaceName: 'X', file: { nombre: 'expirado.py', clave: 'archivo:expirado' }, deletedAt: 1 }];
      localStorage.setItem('hijitus-papelera', JSON.stringify(old));
    });
    await page.reload();
    await synced();
    expect(await page.evaluate(() => localStorage.getItem('hijitus-papelera'))).toBeNull();
    expect(errors).toEqual([]);
  });

  it('indicador ● de sin guardar en la pestaña con texto accesible (M91)', async () => {
    const tab = page.locator('#file-tabs [aria-selected="true"]');
    const name = await tab.innerText();
    await setText('pendiente = 1\n');
    // Aparece la clase dirty (● en ::before) y el nombre accesible dice «sin guardar».
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.classList.contains('dirty') === true, null, { timeout: 5_000 });
    expect(await tab.getAttribute('aria-label')).toBe(`${name}, sin guardar`);
    expect(await tab.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('●');
    // Tras el guardado automático, desaparecen la clase y el aria-label.
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.classList.contains('dirty') === false, null, { timeout: 10_000 });
    expect(await tab.getAttribute('aria-label')).toBeNull();
    expect(errors).toEqual([]);
  });
});

describe('migración', () => {
  it('lo guardado antes de los proyectos queda como programa.py, con su historial', async () => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const errs: string[] = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    // Una página del mismo origen que no es la app, para preparar IndexedDB v1.
    await p.goto(`${base}test/e2e/fixtures/consigna.md`);
    await p.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const r = indexedDB.open('hijitus', 1);
          r.onupgradeneeded = () => {
            const db = r.result;
            db.createObjectStore('projects');
            db.createObjectStore('layouts');
            db.createObjectStore('versions', { autoIncrement: true }).createIndex('project', 'project');
          };
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction(['projects', 'versions'], 'readwrite');
            tx.objectStore('projects').put({ text: 'viejo = 42\n', external: false, consigna: '# Vieja', consignaUrl: '' }, 'proyecto');
            tx.objectStore('versions').add({ project: 'proyecto', text: 'viejo = 42\n', savedAt: 1 });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
          r.onerror = () => reject(r.error);
        }),
    );
    await p.goto(base);
    await p.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    expect(await p.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe('viejo = 42\n');
    expect(await p.locator('#file-tabs [role="tab"]').allInnerTexts()).toEqual(['programa.py']);
    expect(await p.locator('#consigna h2').innerText()).toBe('Vieja');
    const versions = await p.evaluate(async () => ((await (window as any).__hijitus.versions()) as { text: string }[]).map((v) => v.text));
    expect(versions).toEqual(['viejo = 42\n']);
    expect(errs).toEqual([]);
    await ctx.close();
  });

  it('avisa antes de cerrar solo si hay ejecución en curso (M46)', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const p = await ctx.newPage();
    let dialogs = 0;
    p.on('dialog', async (d) => {
      if (d.type() === 'beforeunload') {
        dialogs++;
        await d.accept();
      } else {
        await d.dismiss();
      }
    });
    await p.goto(base);
    await p.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    await p.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });

    // Esperar a que termine cualquier autosave pendiente.
    await p.waitForTimeout(1100);
    await p.goto(`${base}test/e2e/fixtures/consigna.md`);
    expect(dialogs).toBe(0);

    await p.goto(base);
    await p.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    await p.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await p.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'import time\ntime.sleep(5)\n' } });
    });
    await p.waitForTimeout(1100);
    await p.click('#btn-run');
    await p.waitForFunction(() => (window as any).__hijitus.runner().current === 'running', null, { timeout: 30_000 });
    await p.goto(`${base}test/e2e/fixtures/consigna.md`);
    expect(dialogs).toBe(1);
    await ctx.close();
  }, 90_000);

  it('historial de versiones: lista, muestra diferencias y restaura con undo (M35)', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const p = await ctx.newPage();
    await p.goto(base);
    await p.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });

    const v1 = 'x = 1\ny = 2\n';
    const v2 = 'x = 1\ny = 99\n';
    await p.evaluate((t) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } });
    }, v1);
    await p.waitForTimeout(2300);

    await p.evaluate((t) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } });
    }, v2);
    await p.waitForTimeout(2300);

    await p.click('.dock-tab:has-text("Historial")');
    await p.waitForFunction(() => document.querySelectorAll('#historial .historial-item').length >= 2);

    // La segunda versión en la lista (más reciente primero) es v1.
    await p.locator('#historial .historial-item').nth(1).click();
    const diffText = await p.locator('#historial .historial-diff').innerText();
    expect(diffText).toContain('- y = 99');
    expect(diffText).toContain('+ y = 2');

    await p.click('#historial-restore');
    expect(await p.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe(v1);

    // Restaurar fue una transacción de CodeMirror: Ctrl+Z / undo la deshace.
    await p.evaluate(() => (window as any).__hijitus.history.undo());
    expect(await p.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe(v2);
    await ctx.close();
  }, 60_000);

  it('el cursor y el desplazamiento de cada archivo se recuerdan, también al recargar (M95)', { timeout: 120_000 }, async () => {
    // Dos archivos propios, con Ctrl+Alt+N.
    const [otro, este] = ['m95-otro.py', 'm95-este.py'];
    for (const n of [otro, este]) {
      await page.evaluate(() => (window as any).__hijitus.view.focus());
      await page.keyboard.press('Control+Alt+N');
      await answer(n);
      await page.waitForFunction((x) => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === x, n);
    }
    await setText(Array.from({ length: 150 }, (_, i) => `x${i + 1} = ${i + 1}`).join('\n') + '\n');
    await synced();
    // El cursor en la línea 90, columna 3; arriba de todo, la línea 70.
    await page.evaluate(() => {
      const { view } = (window as any).__hijitus;
      const l = view.state.doc.line(90);
      view.dispatch({ selection: { anchor: l.from + 3 } });
      view.dispatch({ effects: view.constructor.scrollIntoView(view.state.doc.line(70).from, { y: 'start' }) });
    });
    const where = () =>
      page.evaluate(() => {
        const { view } = (window as any).__hijitus;
        const head = view.state.selection.main.head;
        const line = view.state.doc.lineAt(head);
        const top = view.state.doc.lineAt(view.lineBlockAtHeight(view.scrollDOM.scrollTop - view.documentPadding.top).from).number;
        return { line: line.number, col: head - line.from, top };
      });
    await page.waitForTimeout(100);
    const before = await where();
    expect(before).toMatchObject({ line: 90, col: 3 });
    expect(before.top).toBeGreaterThanOrEqual(69);
    // Otro archivo y de vuelta: igual.
    await clickTab(otro);
    await clickTab(este);
    await page.waitForTimeout(100);
    expect(await where()).toEqual(before);
    // Después de recargar: el mismo cursor y la misma línea arriba.
    await page.waitForTimeout(2600); // guardado automático del texto
    await page.reload();
    await synced();
    expect(await activeTab()).toBe(este);
    await page.waitForTimeout(200);
    const after = await where();
    expect({ line: after.line, col: after.col }).toEqual({ line: 90, col: 3 });
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
});
