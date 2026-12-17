/**
 * Pantallas chicas: la barra de herramientas pasa a solo íconos cuando no
 * entra con las etiquetas, y fluye en varias filas; nada de la barra de
 * menús, la de herramientas ni el pie queda fuera del viewport.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
  // Con Probar casos, el caso más ancho de la barra.
  await page.evaluate(() => ((document.getElementById('btn-casos') as HTMLButtonElement).hidden = false));
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

/** Lo de las barras y el pie que se sale del viewport por la derecha, y el ancho de la página. */
const fuera = () =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll('header *, footer *')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.right > vw + 0.5;
      })
      .map((e) => e.id || e.tagName);
    return { out, scroll: document.documentElement.scrollWidth, vw };
  });
/** ¿Se ve la etiqueta de Ejecutar? (oculta queda de 1 px, como .sr-only) */
const etiquetaVisible = () => page.evaluate(() => document.querySelector('#btn-run .lbl')!.getBoundingClientRect().width > 1);

describe('pantallas chicas', () => {
  it('en pantalla ancha la barra lleva las etiquetas, en una sola fila', async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    expect(await etiquetaVisible()).toBe(true);
    const filas = await page.evaluate(() => new Set([...document.querySelectorAll('.toolbar > :not([hidden])')].map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); })).size);
    expect(filas).toBe(1);
  });

  for (const width of [1024, 768, 600, 480, 390, 320]) {
    it(`a ${width} px: nada fuera del viewport`, async () => {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(100);
      // M107: la barra de estado, en una sola fila.
      const filasPie = await page.evaluate(() => new Set([...document.querySelectorAll('footer > :not([hidden]):not(.status-log), .sb-right > *')].filter((e) => (e as HTMLElement).offsetWidth > 1).map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); })).size);
      expect(filasPie, 'filas del pie').toBe(1);
      const f = await fuera();
      expect(f.out).toEqual([]);
      expect(f.scroll).toBe(f.vw);
    });
  }

  it('angosta: solo íconos, con el nombre accesible y el tooltip intactos', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    expect(await etiquetaVisible()).toBe(false);
    for (const name of ['Ejecutar', 'Depurar', 'Probar casos']) expect(await page.getByRole('button', { name, exact: true }).count()).toBe(1);
    expect(await page.locator('#btn-run').getAttribute('title')).toBe('Ejecutar (F5)');
  });

  it('el último menú se abre dentro de la pantalla', async () => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.click('#menubar >> text=Ayuda');
    const r = await page.locator('[role="menu"]:visible').boundingBox();
    expect(r!.x).toBeGreaterThanOrEqual(0);
    expect(r!.x + r!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');
  });

  it('al volver a ensanchar, vuelven las etiquetas', async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    expect(await etiquetaVisible()).toBe(true);
    expect(errors).toEqual([]);
  });

  it('Ctrl+= y Ctrl+- cambian juntos el texto, los bloques, la terminal y las variables, y se recuerda (M98)', { timeout: 120_000 }, async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    const medir = () =>
      page.evaluate(() => {
        const px = (sel: string) => Number.parseFloat(getComputedStyle(document.querySelector(sel)!).fontSize);
        return { texto: px('#text .cm-editor'), terminal: px('#console-out'), variables: px('#vars'), bloques: (window as any).__hijitus.ws.scale as number, dpr: devicePixelRatio };
      });
    const antes = await medir();
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+=');
    await page.keyboard.press('Control+=');
    const grande = await medir();
    // 100 → 110 → 125 %.
    expect(grande.texto).toBeCloseTo(antes.texto * 1.25, 1);
    expect(grande.terminal).toBeCloseTo(antes.terminal * 1.25, 1);
    expect(grande.variables).toBeCloseTo(antes.variables * 1.25, 1);
    expect(grande.bloques).toBeCloseTo(antes.bloques * 1.25, 3);
    // El zoom del navegador no se tocó.
    expect(grande.dpr).toBe(antes.dpr);
    expect(await page.locator('#status').innerText()).toBe('Tamaño de letra: 125 %.');
    // Es una preferencia: se ve en el diálogo y sigue al recargar.
    const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('hijitus-preferencias')!).tamanoLetra);
    expect(guardado).toBe(125);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    const despues = await medir();
    expect(despues.texto).toBeCloseTo(grande.texto, 1);
    expect(despues.bloques).toBeCloseTo(grande.bloques, 3);
    await page.keyboard.press('Control+,');
    expect(await page.locator('#pref-tamano').inputValue()).toBe('125');
    await page.selectOption('#pref-tamano', '90');
    await page.click('#ask-ok');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--escala').trim() === '0.9');
    expect((await medir()).texto).toBeCloseTo(antes.texto * 0.9, 1);
    await page.keyboard.press('Control+-');
    expect((await medir()).texto).toBeCloseTo(antes.texto * 0.8, 1);
    await page.keyboard.press('Control+0');
    const normal = await medir();
    expect(normal.texto).toBeCloseTo(antes.texto, 1);
    expect(normal.bloques).toBeCloseTo(antes.bloques, 3);
    expect(errors).toEqual([]);
  });

  it('el modo proyector deja solo código, bloques y terminal, y al salir vuelve la disposición de antes (M98)', { timeout: 120_000 }, async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    const tabsVisibles = () => page.evaluate(() => [...document.querySelectorAll('.dock-tab')].filter((t) => (t as HTMLElement).offsetParent !== null).map((t) => t.id).sort());
    const layout = () => page.evaluate(() => JSON.stringify((window as any).__hijitus.layout()));
    const antes = await layout();
    const proyector = async () => {
      await page.locator('#menubar .menu-top', { hasText: /^Ver$/ }).click();
      await page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: 'Modo proyector' }).click();
    };
    await proyector();
    expect(await page.evaluate(() => document.body.classList.contains('proyector'))).toBe(true);
    expect(await tabsVisibles()).toEqual(['tab-bloques', 'tab-editor', 'tab-terminal']);
    // Los tres a la vista a la vez, y con alto contraste.
    for (const id of ['#panel-editor', '#panel-bloques', '#panel-terminal']) expect(await page.locator(id).isVisible()).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe('rgb(0, 0, 0)');
    // El menú lo muestra marcado; al recargar sigue.
    await page.locator('#menubar .menu-top', { hasText: /^Ver$/ }).click();
    expect(await page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: 'Modo proyector' }).getAttribute('aria-checked')).toBe('true');
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
    expect(await tabsVisibles()).toEqual(['tab-bloques', 'tab-editor', 'tab-terminal']);
    // Al salir, todo como antes.
    await proyector();
    expect(await page.evaluate(() => document.body.classList.contains('proyector'))).toBe(false);
    expect(await layout()).toBe(antes);
    expect(await tabsVisibles()).toContain('tab-vars');
    expect(errors).toEqual([]);
  });

  it('en pantalla angosta se ve un panel por vez y la barra de actividad va abajo; se escribe, se ejecuta, se responde y se depura (M111)', { timeout: 180_000 }, async () => {
    await page.setViewportSize({ width: 1400, height: 800 });
    const guardado = await page.evaluate(() => localStorage.getItem('hijitus-paneles'));
    const explorador = await page.locator('#explorer').isVisible();
    const grupos = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.dock-group')].filter((g) => g.offsetParent !== null).map((g) => [...g.querySelectorAll<HTMLElement>('.dock-tab')].filter((t) => !t.hidden).map((t) => t.id.replace('tab-', ''))));
    const frente = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.dock-tab[aria-selected=true]')].filter((t) => t.offsetParent !== null).map((t) => t.id.replace('tab-', '')));
    const idle = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await page.evaluate(() => { const v = (window as any).__hijitus.view; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'n = int(input("n? "))\nfor i in range(n):\n    print(i * 2)\n' } }); });
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado · 3'), null, { timeout: 60_000 });
    await idle();
    await page.setViewportSize({ width: 390, height: 760 });
    await page.waitForFunction(() => document.body.classList.contains('compacto'));
    // Un solo grupo a la vista, el del código, ocupando el lugar; la barra de actividad abajo.
    expect((await grupos()).length).toBe(1);
    expect(await frente()).toEqual(['editor']);
    const dock = (await page.locator('#dock').boundingBox())!;
    const bar = (await page.locator('#activity-bar').boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(dock.y + dock.height - 1);
    expect(bar.width).toBeGreaterThan(380);
    expect(dock.width).toBeGreaterThan(385);
    // La barra de herramientas: ejecutar y depurar, sin las de archivo ni edición; maximizar no aparece.
    expect(await page.locator('#undo').isVisible()).toBe(false);
    expect(await page.locator('#btn-run').isVisible()).toBe(true);
    expect(await page.locator('.dock-max-btn:visible').count()).toBe(0);
    // Ejecutar pasa a la terminal; se responde el input() y queda ahí.
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible', timeout: 60_000 });
    expect(await frente()).toEqual(['terminal']);
    await page.fill('#console-input input', '3');
    await page.press('#console-input input', 'Enter');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('0\n2\n4');
    expect(await frente()).toEqual(['terminal']);
    // La barra de actividad pasa de un panel a otro, y nunca cierra el que se ve.
    await page.click('#ab-bloques');
    expect(await frente()).toEqual(['bloques']);
    await page.click('#ab-bloques');
    expect(await frente()).toEqual(['bloques']);
    // Depurar desde los bloques: la entrada va en la terminal, y en la pausa vuelve a los bloques.
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true));
    const pausa = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 60_000 });
    await page.click('#btn-debug');
    // La primera pausa (en la primera línea) se ve en los bloques, que era la vista del código.
    await pausa();
    expect(await frente()).toEqual(['bloques']);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible', timeout: 60_000 });
    expect(await frente()).toEqual(['terminal']);
    await page.fill('#console-input input', '2');
    await page.press('#console-input input', 'Enter');
    await pausa();
    expect(await frente()).toEqual(['bloques']);
    await page.click('#btn-over');
    await pausa();
    await page.click('#btn-stop');
    await idle();
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
    // El explorador empieza cerrado (aunque en pantalla ancha estuviera abierto) y se abre encima de los paneles.
    expect(await page.locator('#explorer').isVisible()).toBe(false);
    await page.click('#explorer-toggle');
    const ex = (await page.locator('#explorer').boundingBox())!;
    expect(ex.x).toBeLessThan(5);
    await page.click('#explorer-toggle');
    // Al ensanchar (o rotar), todo vuelve a estar donde estaba, y nada se guardó.
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.waitForFunction(() => !document.body.classList.contains('compacto'));
    expect((await grupos()).length).toBe(4);
    expect(await page.evaluate(() => localStorage.getItem('hijitus-paneles'))).toBe(guardado);
    // El explorador, como estaba en pantalla ancha.
    expect(await page.locator('#explorer').isVisible()).toBe(explorador);
    expect(errors).toEqual([]);
  });
});
