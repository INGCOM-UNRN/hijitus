/**
 * Interfaz estilo IDE: barra de menús, barra de herramientas y terminal `>>>`.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const consoleText = () => page.locator('#console-out').innerText();
const state = () => page.evaluate(() => (window as any).__hijitus.runner().current as string);
const idle = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 30_000 });
const prompt = () => page.locator('#repl-prompt').innerText();

/** Escribe una línea en la terminal y espera a que termine. */
async function repl(line: string) {
  await page.locator('#repl-input').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !(document.getElementById('repl-input') as HTMLInputElement).disabled);
  await page.fill('#repl-input', line);
  await page.press('#repl-input', 'Enter');
  await idle();
}

/** Lo que imprimió la terminal desde la marca. */
async function outputSince(mark: string): Promise<string> {
  const all = await consoleText();
  return all.slice(all.lastIndexOf(mark) + mark.length);
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
  await idle();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('terminal >>>', () => {
  it('evalúa expresiones y muestra su valor', async () => {
    await repl('2 + 3');
    expect(await outputSince('>>> 2 + 3')).toContain('5');
    await repl('"hola".upper()');
    expect(await outputSince('.upper()')).toContain("'HOLA'");
    expect(await prompt()).toBe('>>>');
  });

  it('una sentencia compuesta sigue con ... hasta la línea en blanco', async () => {
    await repl('def doble(x):');
    expect(await prompt()).toBe('...');
    await repl('    return x * 2');
    expect(await prompt()).toBe('...');
    await repl('');
    expect(await prompt()).toBe('>>>');
    await repl('doble(21)');
    expect(await outputSince('>>> doble(21)')).toContain('42');
  });

  it('↑ recupera las líneas anteriores', async () => {
    await page.focus('#repl-input');
    await page.press('#repl-input', 'ArrowUp');
    expect(await page.inputValue('#repl-input')).toBe('doble(21)');
    await page.press('#repl-input', 'ArrowDown');
    expect(await page.inputValue('#repl-input')).toBe('');
  });

  it('después de ejecutar el programa, la terminal ve sus variables (como IDLE)', async () => {
    await setText('respuesta = 41\n\n\ndef saludo(n):\n    return "hola " + n\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await idle();
    await repl('respuesta + 1');
    expect(await outputSince('>>> respuesta + 1')).toContain('42');
    await repl('saludo("ana")');
    expect(await outputSince('saludo("ana")')).toContain("'hola ana'");
  });

  it('un error muestra la explicación y el traceback, sin marcar el editor', async () => {
    await repl('1 / 0');
    const out = await outputSince('>>> 1 / 0');
    expect(out).toContain('ZeroDivisionError');
    expect(out).toContain('File "<consola>"');
    expect(await page.locator('.cm-run-error').count()).toBe(0);
    await repl('if True print(1)');
    expect(await outputSince('if True print(1)')).toContain('SyntaxError');
    expect(await prompt()).toBe('>>>');
  });

  it('input() pide la entrada en la misma consola', async () => {
    await page.fill('#repl-input', 'nombre = input("¿Nombre? ")');
    await page.press('#repl-input', 'Enter');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', 'Ada');
    await page.press('#console-input input', 'Enter');
    await idle();
    await repl('nombre');
    expect(await outputSince('>>> nombre\n')).toContain("'Ada'");
  });

  it('Terminar corta un bucle infinito escrito en la terminal', async () => {
    await repl('while True:');
    await page.fill('#repl-input', '    pass');
    await page.press('#repl-input', 'Enter');
    await idle();
    await page.fill('#repl-input', '');
    await page.press('#repl-input', 'Enter');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'running');
    await page.click('#btn-stop');
    await idle();
    expect(await consoleText()).toContain('KeyboardInterrupt');
    // El intérprete sigue vivo.
    await repl('7 * 6');
    expect(await outputSince('>>> 7 * 6')).toContain('42');
  });

  it('la tortuga conserva su estado entre líneas', async () => {
    await repl('import turtle');
    await repl('turtle.speed(0)');
    await repl('turtle.forward(50)');
    await repl('turtle.position()');
    expect(await outputSince('>>> turtle.position()')).toContain('(50.0, 0.0)');
  });

  it('Ctrl+C descarta la entrada a medio escribir', async () => {
    await repl('for i in range(3):');
    expect(await prompt()).toBe('...');
    await page.press('#repl-input', 'Control+c');
    expect(await prompt()).toBe('>>>');
    expect(errors).toEqual([]);
  });

  it('el historial de la terminal sobrevive a una recarga y Ctrl+R busca hacia atrás (M72)', async () => {
    await repl('alfa = 123');
    await repl('beta = 456');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    await page.waitForFunction(() => !(document.getElementById('repl-input') as HTMLInputElement).disabled, null, { timeout: 60_000 });
    await page.focus('#repl-input');
    await page.press('#repl-input', 'Control+r');
    expect(await prompt()).toBe('(buscar):');
    await page.keyboard.type('alfa');
    expect(await page.inputValue('#repl-input')).toBe('alfa = 123');
    await page.press('#repl-input', 'Enter');
    await page.waitForFunction(() => !(document.getElementById('repl-input') as HTMLInputElement).disabled);
    await repl('alfa');
    expect(await outputSince('>>> alfa')).toContain('123');
    expect(errors).toEqual([]);
  });

  it('muestra un separador con role="separator" al iniciar cada ejecución (M73)', async () => {
    await page.evaluate(() => (window as any).__hijitus.runner().clearConsole());
    await setText('print("primera")\n');
    await page.waitForTimeout(300);
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await page.evaluate(() => (window as any).__hijitus.runner().print('x\n'));
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    // Con limpiarConsola apagado, aparece el separador entre ejecuciones.
    await page.click('#menubar >> text="Ver"');
    await page.click('[role="menu"]:visible >> text=Configuración');
    await page.uncheck('#pref-limpiar');
    await page.click('#ask-ok');
    await page.waitForSelector('#ask-dialog', { state: 'hidden' });
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await page.waitForFunction(() => document.querySelectorAll('#console-out [role="separator"]').length >= 1);
    const sepText = await page.locator('#console-out [role="separator"]').last().innerText();
    expect(sepText).toMatch(/^Ejecución \d+ · \d{2}:\d{2}$/);
    expect(errors).toEqual([]);
  });

  it('copia solo stdout/stderr de la última ejecución y descarga consola.txt (M74)', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await setText('print("uno")\nprint("dos")\n');
    await page.waitForTimeout(300);
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await page.click('#console-more-btn');
    await page.click('#console-copy');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe('uno\ndos\n');

    await page.click('#console-more-btn');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#console-save')]);
    expect(dl.suggestedFilename()).toBe('consola.txt');
    expect(errors).toEqual([]);
  });

  it('errores clicables: enlaza líneas de <alumno>, traslada tras editar y no enlaza otros archivos (M75)', async () => {
    await setText('import math\nx = 1\nmath.sqrt(-1)\n');
    await page.waitForTimeout(300);
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });

    const links = page.locator('#console-out .console-link');
    expect(await links.count()).toBeGreaterThanOrEqual(1);
    const linkTexts = await links.allInnerTexts();
    expect(linkTexts.some((t) => t.includes('3'))).toBe(true);

    // Editar arriba para desplazar la línea 3 -> línea 5.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, insert: '# uno\n# dos\n' } });
    });
    await links.first().focus();
    await page.keyboard.press('Enter');
    const line = await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      return v.state.doc.lineAt(v.state.selection.main.head).number;
    });
    expect(line).toBe(5);
    expect(errors).toEqual([]);
  });

  it('informa el tiempo de ejecución sin contar time.sleep ni input() (M80)', async () => {
    await setText('import time\ntime.sleep(1.5)\nx = input()\nprint(x)\n');
    await page.waitForTimeout(300);
    const t0 = Date.now();
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.waitForTimeout(1000);
    await page.fill('#console-input input', 'ok');
    await page.press('#console-input input', 'Enter');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    const wallSecs = (Date.now() - t0) / 1000;
    const st = await page.locator('#status').innerText();
    const m = st.match(/Terminó en (\d+),(\d+) s/);
    expect(m).toBeTruthy();
    const secs = Number(`${m![1]}.${m![2]}`);
    expect(wallSecs).toBeGreaterThanOrEqual(2.4);
    expect(secs).toBeLessThan(wallSecs - 2.0);
    expect(errors).toEqual([]);
  });
});

describe('barra de menús y herramientas', () => {
  it('los ítems del menú siguen el estado de los botones', async () => {
    await page.click('#menubar >> text=Ejecutar');
    const menu = page.locator('[role="menu"]:visible');
    expect(await menu.locator('[role="menuitem"]').allInnerTexts()).toEqual(
      expect.arrayContaining([expect.stringContaining('Ejecutar / Continuar'), expect.stringContaining('Paso')]),
    );
    expect(await menu.locator('[role="menuitem"]', { hasText: /^PasoF10/ }).getAttribute('aria-disabled')).toBe('true');
    expect(await menu.locator('[role="menuitem"]', { hasText: 'Ejecutar / Continuar' }).getAttribute('aria-disabled')).toBe('false');
    await page.keyboard.press('Escape');
    expect(await page.locator('[role="menu"]:visible').count()).toBe(0);
  });

  it('con el teclado: abrir, recorrer y activar Ejecutar', async () => {
    await setText('print("desde el menú")\n');
    await page.waitForTimeout(400);
    await page.focus('#menu-0');
    await page.keyboard.press('ArrowRight'); // Editar
    await page.keyboard.press('ArrowRight'); // Ver
    await page.keyboard.press('ArrowRight'); // Ejecutar
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('Ejecutar / Continuar');
    await page.keyboard.press('Enter');
    await idle();
    expect(await consoleText()).toContain('desde el menú');
  });

  it('Ver › Tema oscuro alterna el tema y se ve marcado', async () => {
    const before = await page.evaluate(() => document.documentElement.dataset.theme);
    await page.click('#menubar >> text="Ver"');
    await page.click('[role="menu"]:visible >> text=Tema oscuro');
    const after = await page.evaluate(() => document.documentElement.dataset.theme);
    expect(after).not.toBe(before);
    await page.click('#menubar >> text="Ver"');
    const item = page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: 'Tema oscuro' });
    expect(await item.getAttribute('aria-checked')).toBe(String(after === 'dark'));
    await page.keyboard.press('Escape');
    await page.click('#menubar >> text="Ver"');
    await page.click('[role="menu"]:visible >> text=Tema oscuro');
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(before);
  });

  it('Deshacer y Rehacer desde la barra', async () => {
    await setText('x = 1\n');
    await page.waitForTimeout(100);
    await page.click('#undo');
    expect(await text()).not.toBe('x = 1\n');
    await page.click('#redo');
    expect(await text()).toBe('x = 1\n');
  });

  it('Ayuda › Atajos de teclado abre un diálogo', async () => {
    await page.click('#menubar >> text=Ayuda');
    await page.click('[role="menu"]:visible >> text=Atajos de teclado');
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#help-dialog').innerText()).toContain('Shift+F11');
    // Por categorías (los menús y después lo que no tiene menú), y cada tecla como tecla.
    expect(await page.locator('#help-dialog h3').allInnerTexts()).toEqual([
      'Archivo',
      'Editar',
      'Ver',
      'Ejecutar',
      'Ayuda',
      'En el texto',
      'En los bloques',
      'En las pestañas y los paneles',
      'En la terminal',
    ]);
    expect(await page.locator('#help-dialog tr', { hasText: 'Salir de la función' }).locator('kbd').allInnerTexts()).toEqual(['Shift', 'F11']);
    // M97: cada atajo que muestran los menús está en la ayuda, en el grupo de su menú, y no hay otros.
    const fromMenus = await page.evaluate(() =>
      [...document.querySelectorAll('#menubar [role="menu"]')].map((m) => ({
        title: document.getElementById(m.getAttribute('aria-labelledby')!)!.textContent,
        keys: [...m.querySelectorAll('.menu-key')].map((k) => k.textContent),
      })).filter((m) => m.keys.length),
    );
    const inHelp = await page.evaluate(() =>
      [...document.querySelectorAll('#help-dialog h3')].map((h) => ({
        title: h.textContent,
        keys: [...(h.nextElementSibling as HTMLTableElement).rows].map((r) => r.cells[0]!.textContent),
      })),
    );
    expect(inHelp.slice(0, fromMenus.length)).toEqual(fromMenus);
    await page.click('#help-dialog button');
    expect(await page.locator('#help-dialog').isVisible()).toBe(false);
    // Se abre también con Ctrl+? (fuera del texto: ahí, en un teclado en inglés, es el borrador).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+?');
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#help-title').innerText()).toMatch(/Atajos de teclado/);
    await page.keyboard.press('Escape');
    expect(await page.locator('#help-dialog').isVisible()).toBe(false);
    expect(await state()).toBe('idle');
    expect(errors).toEqual([]);
  });
  it('paleta de comandos: todas las acciones de los menús, con el teclado (M96)', async () => {
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+Shift+P');
    const dlg = page.locator('#cmd-palette');
    await dlg.waitFor({ state: 'visible' });
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('cmd-input');
    expect(await page.getAttribute('#cmd-input', 'role')).toBe('combobox');
    // Todas las acciones de los menús (menos la paleta misma), con su atajo.
    const menuItems = await page.evaluate(() =>
      [...document.querySelectorAll('#menubar [role^="menuitem"] .menu-label')].map((l) => l.textContent).filter((t) => t !== 'Paleta de comandos…'),
    );
    const options = page.locator('#cmd-list [role="option"]');
    expect(await page.locator('#cmd-list .cmd-label').allInnerTexts()).toEqual(menuItems);
    expect(await options.filter({ hasText: 'Ejecutar / Continuar' }).locator('.menu-key').innerText()).toBe('F5');
    // Sin ejecución, Paso está deshabilitado: se ve así, y Enter no hace nada.
    await page.keyboard.type('paso');
    // Primero lo que empieza con lo buscado.
    const found = await page.locator('#cmd-list .cmd-label').allInnerTexts();
    expect(found.slice(0, 3)).toEqual(['Paso', 'Paso atrás (solo la vista)', 'Paso adelante (solo la vista)']);
    expect(found).toContain('Depurar paso a paso');
    expect(await options.first().getAttribute('aria-disabled')).toBe('true');
    expect(await page.getAttribute('#cmd-input', 'aria-activedescendant')).toBe(await options.first().getAttribute('id'));
    await page.keyboard.press('Enter');
    expect(await dlg.isVisible()).toBe(true);
    expect(await page.locator('#cmd-live').innerText()).toMatch(/«Paso» no está disponible/);
    // Escape cierra y el foco vuelve al texto.
    await page.keyboard.press('Escape');
    expect(await dlg.isVisible()).toBe(false);
    expect(await page.evaluate(() => !!document.activeElement?.closest('.cm-editor'))).toBe(true);
    // F1 también la abre; sin tildes, flechas y Enter ejecutan.
    const pressed = () => page.getAttribute('#mem-toggle', 'aria-pressed');
    const before = await pressed();
    await page.keyboard.press('F1');
    await dlg.waitFor({ state: 'visible' });
    await page.keyboard.type('memoria');
    expect(await page.locator('#cmd-list .cmd-label').allInnerTexts()).toEqual(['Vista de memoria']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await dlg.isVisible()).toBe(false);
    expect(await pressed()).not.toBe(before);
    // Y con el ratón.
    await page.keyboard.press('Control+Shift+P');
    await page.keyboard.type('vista de mem');
    await page.click('#cmd-list [role="option"]');
    expect(await pressed()).toBe(before);
    expect(errors).toEqual([]);
  });
  it('un clic en la barra de estado muestra los últimos avisos, con los errores aunque otro los tape (M100)', async () => {
    const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 30_000 });
    // Un error al formatear, que después tapa la sincronización.
    await setText('x = (\n');
    await page.click('#format');
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('No se puede formatear'), null, { timeout: 60_000 });
    await setText('x = 1\n');
    await synced();
    expect(await page.locator('#status').innerText()).not.toMatch(/formatear/);
    // La lista: una región log, con la hora y el error marcado.
    const panel = page.locator('#status-log');
    expect(await panel.isVisible()).toBe(false);
    await page.click('#status');
    await panel.waitFor({ state: 'visible' });
    expect(await page.getAttribute('#status-log-toggle', 'aria-expanded')).toBe('true');
    expect(await page.getAttribute('#status-log-region', 'role')).toBe('log');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('status-log');
    const error = page.locator('#status-log-list li.status-log-error', { hasText: 'No se puede formatear' });
    expect(await error.count()).toBe(1);
    expect(await error.locator('time').innerText()).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(await error.textContent()).toMatch(/\d Error: No se puede formatear/);
    // Lo de rutina de la sincronización no se guarda.
    expect(await page.locator('#status-log-list li', { hasText: 'Sincronizado' }).count()).toBe(0);
    expect(await page.locator('#status-log-list li').count()).toBeLessThanOrEqual(20);
    // Un aviso nuevo con la lista abierta se agrega al final, sin rehacer los demás.
    const first = await page.locator('#status-log-list li').first().evaluate((li) => ((li as any).__marca = 1));
    expect(first).toBe(1);
    await page.evaluate(() => document.getElementById('format')!.click());
    await page.waitForFunction(() => document.querySelector('#status-log-list li:last-child')?.textContent?.includes('Formateando'));
    expect(await panel.isVisible()).toBe(true);
    await page.mouse.click(5, 300);
    expect(await page.locator('#status-log-list li').first().evaluate((li) => (li as any).__marca)).toBe(1);
    // El clic en Formatear la cerró (un clic afuera la cierra). Se abre de nuevo; Escape la cierra
    // y el foco va al botón «Avisos», que también la abre.
    expect(await panel.isVisible()).toBe(false);
    await page.click('#status');
    await panel.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    expect(await panel.isVisible()).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('status-log-toggle');
    await page.keyboard.press('Enter');
    await panel.waitFor({ state: 'visible' });
    // Un clic afuera la cierra.
    await page.mouse.click(5, 300);
    expect(await panel.isVisible()).toBe(false);
    expect(errors).toEqual([]);
  });

  it('la barra de estado tiene lugares fijos: sincronización, línea y columna, sangría, modo y versión (M107)', async () => {
    const posIs = (t: string) => page.waitForFunction((x) => document.getElementById('sb-pos')!.textContent === x, t, { timeout: 5_000 });
    await setText('x = 1\nif x:\n    print("ñandú 🐍", x)\n');
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado · 3 sentencias'), null, { timeout: 30_000 });
    // El aviso es corto: sin tiempos ni redibujo (eso va con ?perf=1).
    const aviso = await page.locator('#status').innerText();
    expect(aviso).toMatch(/^Sincronizado · 3 sentencias/);
    expect(aviso).not.toMatch(/ ms|redibujo/);
    expect(await page.locator('#sb-sync').innerText()).toBe('✓ Bloques');
    expect(await page.locator('#sb-sync').isDisabled()).toBe(true);
    expect(await page.locator('#sb-indent').innerText()).toBe('4 espacios');
    expect(await page.locator('#run-mode').getAttribute('title')).toContain('Modo A');
    // La columna cuenta caracteres (🐍 es uno, aunque en UTF-16 ocupa dos) y no está en la región que se anuncia.
    await page.evaluate(() => { const v = (window as any).__hijitus.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('x)') } }); });
    await posIs('Lín 3, Col 22');
    expect(await page.evaluate(() => document.getElementById('sb-pos')!.closest('[role=status], [aria-live]'))).toBeNull();
    // Ir a la línea: desde la barra y con Ctrl+G, también con línea:columna.
    await page.click('#sb-pos');
    await page.locator('#ask-field').fill('2');
    await page.keyboard.press('Enter');
    await posIs('Lín 2, Col 1');
    await page.keyboard.press('Control+g');
    await page.locator('#ask-field').fill('3:5');
    await page.keyboard.press('Enter');
    await posIs('Lín 3, Col 5');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);
    // Un borrador: lo cuenta, y un clic lleva a él.
    await setText('x = 1\n# [borrador] y = 2\nprint(x)\n');
    await page.waitForFunction(() => document.getElementById('sb-sync')!.textContent === '◌ 1 borrador');
    await page.evaluate(() => (window as any).__hijitus.view.dispatch({ selection: { anchor: 0 } }));
    await page.click('#sb-sync');
    await posIs('Lín 2, Col 1');
    // Un error de sintaxis: ✖ con la línea, y un clic lleva a ella.
    await setText('x = 1\n\nif x\n    pass\n');
    await page.waitForFunction(() => document.getElementById('sb-sync')!.textContent!.startsWith('✖'), null, { timeout: 30_000 });
    expect(await page.locator('#sb-sync').innerText()).toBe('✖ Error en la línea 3');
    await page.click('#sb-sync');
    await posIs('Lín 3, Col 1');
    await setText('x = 1\n');
    await page.waitForFunction(() => document.getElementById('sb-sync')!.textContent === '✓ Bloques', null, { timeout: 30_000 });
    // La sangría abre Configuración y la versión, Acerca de.
    await page.click('#sb-indent');
    await page.locator('#ask-dialog[open] #pref-sangria').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !(document.getElementById('ask-dialog') as HTMLDialogElement).open);
    await page.click('#version');
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#help-dialog tr', { hasText: 'Versión' }).count()).toBe(1);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  it('la versión SemVer se ve en la barra de estado y en Ayuda › Acerca de hijitus', async () => {
    const { version } = JSON.parse(readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { version: string };
    // En desarrollo no es el código del tag: lleva el commit como metadato de build.
    const v = new RegExp(`^${version.replaceAll('.', '\\.')}(\\+[0-9a-f]{7}(\\.modificado)?)?$`);
    const barra = await page.locator('#version').innerText();
    expect(barra.replace(/^hijitus /, '')).toMatch(v);
    await page.click('#menubar >> text=Ayuda');
    await page.click('[role="menu"]:visible >> text=Acerca de hijitus');
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    const fila = await page.locator('#help-dialog tr', { hasText: 'Versión' }).locator('td').innerText();
    expect(fila).toMatch(v);
    expect(`hijitus ${fila}`).toBe(barra);
    await page.click('#help-dialog button');
  });

  it('el título de la pestaña refleja archivo, proyecto y estado, y el ícono avisa un input() en segundo plano (M108)', async () => {
    const titleIs = (re: RegExp) =>
      page.waitForFunction((src) => new RegExp(src).test(document.title), re.source, { timeout: 15_000 });
    const iconHref = () => page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute('href'));
    const origIcon = await iconHref();

    // Título con archivo y proyecto.
    await titleIs(/^[^●▶⏸⌨].*\.py — .+ · hijitus$/);

    // Editar marca ● sin guardar y al guardarse desaparece.
    await setText('x = input("Nombre: ")\nprint(x)\n');
    await titleIs(/^● /);
    await titleIs(/^[^●▶⏸⌨]/);

    // Esperar input(): prefijo ⌨ y punto en el ícono cuando la pestaña está oculta.
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await titleIs(/^⌨ /);
    expect(await iconHref()).toBe(origIcon);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await iconHref()).toMatch(/^data:image\/png;base64,/);

    // Al volver a la pestaña, el ícono vuelve al original.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await iconHref()).toBe(origIcon);

    // Si vuelve a ocultarse y el programa termina, el ícono también vuelve al original.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await iconHref()).toMatch(/^data:image\/png;base64,/);
    await page.click('#btn-stop');
    await titleIs(/^[^●▶⏸⌨]/);
    expect(await iconHref()).toBe(origIcon);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // En pausa del depurador: prefijo ⏸.
    await setText('a = 1\nb = 2\n');
    await titleIs(/^[^●▶⏸⌨]/);
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(2, true));
    await page.click('#btn-debug');
    await titleIs(/^⏸ /);
    await page.click('#btn-stop');
    await titleIs(/^[^●▶⏸⌨]/);
    expect(errors).toEqual([]);
  }, 90_000);

  it('abrir rápido con Ctrl+P: filtra archivos sin tildes, pasa a comandos con > y respeta ejecución (M117)', async () => {
    // Creamos un segundo archivo con tilde para probar el filtrado sin tildes.
    await page.click('#file-new');
    await page.locator('#ask-dialog[open] #ask-field').waitFor();
    await page.fill('#ask-field', 'cálculo.py');
    await page.click('#ask-ok');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'cálculo.py');

    // Ctrl+P abre la paleta en modo archivos; buscamos «programa» y Enter cambia a programa.py.
    await page.keyboard.press('Control+p');
    await page.locator('#cmd-palette[open]').waitFor();
    await page.fill('#cmd-input', 'programa');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#file-tabs [aria-selected="true"]')?.textContent === 'programa.py');

    // Buscar «calculo» sin tilde encuentra «cálculo.py».
    await page.keyboard.press('Control+p');
    await page.locator('#cmd-palette[open]').waitFor();
    await page.fill('#cmd-input', 'calculo');
    expect(await page.locator('#cmd-list [role="option"]').first().textContent()).toContain('cálculo.py');
    // Escribir `>` pasa a los comandos.
    await page.fill('#cmd-input', '>tema oscuro');
    expect(await page.locator('#cmd-list [role="option"]').first().textContent()).toContain('Tema oscuro');
    await page.keyboard.press('Escape');

    // Durante una ejecución no deja cambiar de archivo.
    await setText('x = input("? ")\n');
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'input', null, { timeout: 60_000 });
    await page.keyboard.press('Control+p');
    await page.locator('#cmd-palette[open]').waitFor();
    await page.fill('#cmd-input', 'calculo');
    expect(await page.locator('#cmd-list [role="option"]').first().getAttribute('aria-disabled')).toBe('true');
    await page.keyboard.press('Enter');
    expect(await page.locator('#cmd-live').textContent()).toContain('no está disponible');
    await page.keyboard.press('Escape');
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(errors).toEqual([]);
  }, 90_000);

  it('novedades de la versión: aparece una vez al cambiar de versión, no en la primera visita ni por metadato de build (M118)', async () => {
    const { version } = JSON.parse(readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { version: string };
    // Primera visita ya guardó la versión base sin mostrar aviso.
    expect(await page.evaluate(() => localStorage.getItem('hijitus-version'))).toBe(version);
    expect(await page.locator('#whats-new').count()).toBe(0);

    // Un cambio solo de build (+otrohash) no dispara el aviso.
    await page.evaluate((v) => localStorage.setItem('hijitus-version', `${v}+0000000`), version);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 30_000 });
    expect(await page.locator('#whats-new').count()).toBe(0);

    // Desde una versión anterior (0.1.0): aparece el aviso, abre el CHANGELOG y se cierra con Escape.
    await page.evaluate(() => localStorage.setItem('hijitus-version', '0.1.0'));
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 30_000 });
    const bar = page.locator('#whats-new');
    await bar.waitFor({ state: 'visible' });
    expect(await bar.innerText()).toContain(`hijitus se actualizó a ${version}`);
    await bar.locator('.whats-new-link').click();
    expect(await bar.count()).toBe(0);
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#help-title').innerText()).toContain(version);
    expect(await page.locator('#help-dialog .whats-new-body').innerText()).toContain('0.2.0');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !(document.getElementById('help-dialog') as HTMLDialogElement).open);

    // Al recargar otra vez ya no aparece (una sola vez por versión).
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 30_000 });
    expect(await page.locator('#whats-new').count()).toBe(0);
    expect(errors).toEqual([]);
  }, 90_000);

  it('errores inesperados de la interfaz van a la barra y a Avisos con Copiar detalles sin código del alumno (M119)', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await setText('secreto_del_alumno = "no_filtrar_123"\n');
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 30_000 });

    // Disparamos el mismo error dos veces: aparece en la barra y se agrupa en Avisos.
    await page.evaluate(() => {
      (window as any).__hijitus.triggerUiError('fallo simulado M119');
      (window as any).__hijitus.triggerUiError('fallo simulado M119');
    });
    expect(await page.locator('#status').innerText()).toContain('fallo simulado M119');
    await page.click('#status-log-toggle');
    const last = page.locator('#status-log-list li').last();
    await last.waitFor({ state: 'visible' });
    expect(await last.innerText()).toContain('fallo simulado M119');
    expect(await last.innerText()).toContain('(2 veces)');

    await last.locator('.status-copy-btn').click();
    const details = await page.evaluate(() => navigator.clipboard.readText());
    expect(details).toContain('Versión:');
    expect(details).toContain('Navegador:');
    expect(details).toContain('Modo:');
    expect(details).toContain('fallo simulado M119');
    expect(details).not.toContain('secreto_del_alumno');
    expect(details).not.toContain('no_filtrar_123');
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });

  it('todos los botones con ítem de menú coinciden en title y aria-keyshortcuts, y Ctrl+F5 depura (M120)', async () => {
    const btns = await page.evaluate(
      () => (window as any).__hijitus.menuButtons() as { label: string; shortcut: string; title: string; ariaKeyshortcuts: string | null }[],
    );
    expect(btns.length).toBeGreaterThanOrEqual(12);
    for (const b of btns) {
      expect(b.title.endsWith(`(${b.shortcut})`), `${b.label}: title="${b.title}"`).toBe(true);
      const expectedAria = b.shortcut.replaceAll('Ctrl', 'Control');
      expect(b.ariaKeyshortcuts, `${b.label}: aria-keyshortcuts`).toBe(expectedAria);
    }
    // Depurar tiene atajo Ctrl+F5 y arranca la depuración sin recargar.
    expect(await page.locator('#btn-debug').getAttribute('title')).toBe('Depurar paso a paso (Ctrl+F5)');
    expect(await page.locator('#btn-debug').getAttribute('aria-keyshortcuts')).toBe('Control+F5');
    await setText('a = 1\nb = 2\n');
    await page.waitForFunction(() => !(document.getElementById('btn-debug') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(2, true));
    await page.keyboard.press('Control+F5');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 60_000 });
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(errors).toEqual([]);
  }, 90_000);
});
