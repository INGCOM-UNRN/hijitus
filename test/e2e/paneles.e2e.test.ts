/**
 * Paneles reorganizables (dock.ts): arrastrar una pestaña a otro grupo (se
 * superponen), a un lado (divide) o al borde; el teclado; los divisores; y la
 * disposición guardada.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const synced = () => page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });

/** La disposición como texto: grupos 'a|b*' (* el que se ve), divisiones [dir, ...]. */
function shape(n: any): unknown {
  if (n.kind === 'group') return n.panels.map((p: string) => (p === n.active ? `${p}*` : p)).join('|');
  return [n.dir, ...n.children.map(shape)];
}
const layout = async () => shape(JSON.parse((await page.evaluate(() => localStorage.getItem('hijitus-paneles'))) ?? 'null'));
/** Las pestañas visibles de cada grupo, en orden. */
const groups = () =>
  page.locator('.dock-group:visible').evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll<HTMLElement>('.dock-tab')].filter((t) => !t.hidden).map((t) => t.textContent)));
const box = async (sel: string) => (await page.locator(sel).boundingBox())!;

async function drag(tab: string, x: number, y: number) {
  const b = await box(`#tab-${tab}`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 20, b.y + b.height / 2 + 20, { steps: 4 });
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await synced();
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('paneles reorganizables', () => {
  it('la disposición por omisión: código y bloques arriba, terminal y lo demás abajo', async () => {
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
    expect(await page.locator('#tab-vars').getAttribute('aria-selected')).toBe('true');
    expect(await page.locator('#vars').isVisible()).toBe(true);
    expect(await page.locator('#lienzo').isVisible()).toBe(false);
  });

  it('arrastrar el lienzo sobre los bloques lo superpone como pestaña', async () => {
    const b = await box('#blocks');
    await drag('lienzo', b.x + b.width / 2, b.y + b.height / 2);
    expect(await groups()).toEqual([['Código'], ['Bloques', 'Lienzo'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Esquema', 'Historial']]);
    expect(await page.locator('#lienzo').isVisible()).toBe(true);
    expect(await page.locator('#blocks').isVisible()).toBe(false);
    // Clic en la pestaña: vuelven los bloques, con su espacio de trabajo intacto.
    await page.click('#tab-bloques');
    expect(await page.locator('#blocks .blocklySvg').isVisible()).toBe(true);
    expect(await page.locator('#lienzo').isVisible()).toBe(false);
  });

  it('soltar en el borde de un grupo lo divide; la terminal al lado del código', async () => {
    const t = await box('#text');
    await drag('terminal', t.x + t.width - 10, t.y + t.height / 2);
    expect(await layout()).toEqual(['col', ['row', 'editor*', 'terminal*', 'bloques*|lienzo'], 'apunte|guia|consigna|casos|vars*|esquema|historial']);
    // Los dos se ven a la vez, uno al lado del otro.
    const a = await box('#text');
    const c = await box('#console');
    expect(Math.abs(a.y - c.y)).toBeLessThan(2);
    expect(c.x).toBeGreaterThan(a.x + a.width - 2);
    // El código sigue editable después de moverse.
    await page.click('#editor-panel .cm-line >> nth=0', { position: { x: 4, y: 4 } });
    await page.keyboard.press('Control+Home');
    await page.keyboard.type('# hola\n');
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString().includes('# hola'));
  });

  it('al borde de toda la disposición', async () => {
    const d = await box('#dock');
    await drag('consigna', d.x + d.width - 4, d.y + d.height / 2);
    const s = (await layout()) as any[];
    expect(s[0]).toBe('row');
    expect(s[s.length - 1]).toBe('consigna*');
  });

  it('con el teclado: flechas entre pestañas y Alt+Mayús+flecha mueve el panel', async () => {
    await page.focus('#tab-bloques');
    await page.keyboard.press('ArrowRight');
    expect(await page.locator('#tab-lienzo').getAttribute('aria-selected')).toBe('true');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('tab-lienzo');
    // El lienzo pasa al grupo de abajo (Variables).
    await page.keyboard.press('Alt+Shift+ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('tab-lienzo');
    expect((await groups()).find((g) => g.includes('Lienzo'))).toEqual(['Apunte', 'Pruebas', 'Variables', 'Esquema', 'Historial', 'Lienzo']);
  });

  it('los divisores cambian el tamaño, con el mouse y con el teclado', async () => {
    const sep = page.locator('.dock-splitter[aria-orientation="vertical"]').first();
    const before = (await box('#text')).width;
    const s = (await sep.boundingBox())!;
    await page.mouse.move(s.x + 2, s.y + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.x + 120, s.y + s.height / 2, { steps: 6 });
    await page.mouse.up();
    const after = (await box('#text')).width;
    expect(after - before).toBeGreaterThan(80);
    await sep.focus();
    await page.keyboard.press('ArrowLeft');
    expect((await box('#text')).width).toBeLessThan(after);
    // Blockly se acomoda a su panel.
    await page.waitForFunction(() => {
      const svg = document.querySelector('#blocks .blocklySvg')!.getBoundingClientRect();
      const host = document.getElementById('blocks')!.getBoundingClientRect();
      return Math.abs(svg.width - host.width) < 2;
    });
  });

  it('la disposición se recuerda al recargar, y Ayuda › Restablecer los paneles vuelve a la de siempre', async () => {
    const saved = await layout();
    await page.reload();
    await synced();
    expect(await layout()).toEqual(saved);
    expect((await groups()).find((g) => g.includes('Lienzo'))).toEqual(['Apunte', 'Pruebas', 'Variables', 'Esquema', 'Historial', 'Lienzo']);
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
  });

  it('Ejecutar un dibujo trae el lienzo al frente, esté donde esté', async () => {
    const b = await box('#blocks');
    await drag('lienzo', b.x + b.width / 2, b.y + b.height / 2);
    await page.click('#tab-bloques');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'import lienzo\nlienzo.rect(10, 10, 50, 50)\n' } });
    });
    await synced();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('tab-lienzo')!.getAttribute('aria-selected') === 'true', null, { timeout: 60_000 });
    expect(await page.locator('#lienzo').isVisible()).toBe(true);
  });

  it('si se mueven todos los paneles de abajo, los de arriba ocupan su lugar', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    // Los de abajo, uno por uno hacia arriba con el teclado (los que no están disponibles quedan, ocultos).
    for (const id of ['terminal', 'apunte', 'guia', 'consigna', 'casos', 'vars', 'lienzo', 'esquema', 'historial']) {
      const tab = page.locator(`#tab-${id}`);
      if (!(await tab.isVisible())) continue;
      await tab.focus();
      await page.keyboard.press('Alt+Shift+ArrowUp');
    }
    // Ya no queda nada visible abajo: lo de arriba llega hasta el pie.
    const dock = await box('.dock');
    const visibles = await page.evaluate(() =>
      [...document.querySelectorAll('.dock-group')].filter((g) => (g as HTMLElement).offsetParent !== null).map((g) => g.getBoundingClientRect().bottom),
    );
    expect(Math.max(...visibles)).toBeGreaterThan(dock.y + dock.height - 2);
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
  });

  it('la barra de actividad abre, cierra y trae al frente los paneles; la × y Supr los cierran', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    const pressed = (id: string) => page.getAttribute(`#ab-${id}`, 'aria-pressed');
    const cerrados = () => page.evaluate(() => JSON.parse(localStorage.getItem('hijitus-paneles-cerrados') ?? '[]'));
    // Un botón por panel; la guía, sin guía, no aparece.
    expect(await page.locator('#ab-panels .ab-btn:visible').count()).toBe(10);
    expect(await page.locator('#ab-guia').isVisible()).toBe(false);
    for (const id of ['editor', 'bloques', 'terminal', 'vars']) expect(await pressed(id)).toBe('true');
    // La terminal se ve: el botón la cierra, y Variables (al lado) ocupa su lugar.
    const antes = await box('#vars');
    await page.click('#ab-terminal');
    expect(await page.locator('#console').isVisible()).toBe(false);
    expect(await page.locator('#tab-terminal').isVisible()).toBe(false);
    expect(await pressed('terminal')).toBe('false');
    expect(await cerrados()).toEqual(['terminal']);
    expect((await box('#vars')).width).toBeGreaterThan(antes.width + 50);
    // Otra vez: vuelve a su lugar, al frente.
    await page.click('#ab-terminal');
    expect(await page.locator('#console').isVisible()).toBe(true);
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
    // El lienzo está detrás de Variables: el botón lo trae al frente, no lo cierra.
    await page.click('#ab-lienzo');
    expect(await page.locator('#tab-lienzo').getAttribute('aria-selected')).toBe('true');
    expect(await pressed('lienzo')).toBe('true');
    // La × del grupo cierra el que se ve, y el foco no se pierde.
    const x = page.locator('.dock-group', { has: page.locator('#tab-lienzo') }).locator('.dock-close');
    expect(await x.getAttribute('aria-label')).toBe('Cerrar Lienzo');
    await x.click();
    expect(await page.locator('#tab-lienzo').isVisible()).toBe(false);
    expect(await pressed('lienzo')).toBe('false');
    // Supr en una pestaña también.
    await page.focus('#tab-esquema');
    await page.keyboard.press('Delete');
    expect(await page.locator('#tab-esquema').isVisible()).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('tab');
    // Se recuerda al recargar.
    await page.reload();
    await synced();
    expect((await cerrados()).sort()).toEqual(['esquema', 'lienzo']);
    expect(await page.locator('#tab-lienzo').isVisible()).toBe(false);
    // Un programa que dibuja vuelve a abrir el lienzo, donde estaba.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'import lienzo\nlienzo.rect(10, 10, 50, 50)\n' } });
    });
    await synced();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('tab-lienzo')!.getAttribute('aria-selected') === 'true', null, { timeout: 60_000 });
    expect(await page.locator('#lienzo').isVisible()).toBe(true);
    expect(await pressed('lienzo')).toBe('true');
    // Restablecer los paneles abre todo.
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    expect(await cerrados()).toEqual([]);
    expect(await page.locator('#tab-esquema').isVisible()).toBe(true);
  });

  it('maximizar un panel: doble clic, ⤢, Escape y Ctrl+Alt+M, sin tocar la disposición guardada (M109)', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    const guardado = await page.evaluate(() => localStorage.getItem('hijitus-paneles'));
    const cajas = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.dock-group')].map((g) => { const r = g.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }));
    const antes = await cajas();
    const dock = await box('#dock');
    // Doble clic en la pestaña: su grupo ocupa todo el lugar.
    await page.dblclick('#tab-editor');
    expect(await groups()).toEqual([['Código']]);
    const ed = await box('#panel-editor');
    expect(ed.width).toBeGreaterThan(dock.width - 4);
    expect(ed.height).toBeGreaterThan(dock.height - 40);
    const btn = page.locator('.dock-group', { has: page.locator('#tab-editor') }).locator('.dock-max-btn');
    expect(await btn.getAttribute('aria-pressed')).toBe('true');
    expect(await btn.getAttribute('aria-label')).toBe('Restaurar Código');
    // La barra de actividad: la terminal está tapada; elegirla la maximiza a ella.
    expect(await page.getAttribute('#ab-terminal', 'aria-pressed')).toBe('true');
    await page.click('#ab-terminal');
    expect(await groups()).toEqual([['Terminal']]);
    // El ⤢ (ahora ⤡) vuelve, con los tamaños exactos de antes.
    await page.locator('.dock-group', { has: page.locator('#tab-terminal') }).locator('.dock-max-btn').click();
    expect(await groups()).toEqual([['Código'], ['Bloques'], ['Terminal'], ['Apunte', 'Consigna', 'Pruebas', 'Variables', 'Lienzo', 'Esquema', 'Historial']]);
    expect(await cajas()).toEqual(antes);
    // Escape en la pestaña también vuelve.
    await page.locator('.dock-group', { has: page.locator('#tab-vars') }).locator('.dock-max-btn').click();
    expect((await groups())[0]).toContain('Variables');
    await page.focus('#tab-vars');
    await page.keyboard.press('Escape');
    expect((await groups()).length).toBe(4);
    // Ctrl+Alt+M desde el editor maximiza el código; otra vez, vuelve.
    await page.click('.cm-content');
    await page.keyboard.press('Control+Alt+m');
    expect(await groups()).toEqual([['Código']]);
    expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);
    // Ejecutar no saca del maximizado (la terminal queda tapada).
    await page.evaluate(() => (window as any).__hijitus.view.dispatch({ changes: { from: 0, to: (window as any).__hijitus.view.state.doc.length, insert: 'print(1)\n' } }));
    await synced();
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(await groups()).toEqual([['Código']]);
    await page.keyboard.press('Control+Alt+m');
    expect((await groups()).length).toBe(4);
    // Nada de esto se guardó.
    expect(await page.evaluate(() => localStorage.getItem('hijitus-paneles'))).toBe(guardado);
  });

  it('pestañas que no entran en su grupo: botón ⌄ con menú ARIA y desplazamiento al activar (M110)', async () => {
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: 820, height: vp.height });
    try {
      await page.click('#menubar >> text="Ayuda"');
      await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
      const grp = page.locator('.dock-group', { has: page.locator('#tab-vars') });
      const more = grp.locator('.dock-more-btn');
      await more.waitFor({ state: 'visible' });
      expect(await more.getAttribute('aria-haspopup')).toBe('menu');
      expect(await more.getAttribute('aria-expanded')).toBe('false');

      // Abrir con el mouse: aparece el menú con las pestañas ocultas (p. ej. Historial).
      await more.click();
      const menu = page.locator('.dock-more-menu[role="menu"]');
      await menu.waitFor({ state: 'visible' });
      expect(await more.getAttribute('aria-expanded')).toBe('true');
      const items = await menu.locator('[role="menuitem"]').allTextContents();
      expect(items).toContain('Historial');

      // Escape cierra y devuelve el foco al botón ⌄.
      await page.keyboard.press('Escape');
      expect(await menu.count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.classList.contains('dock-more-btn'))).toBe(true);

      // Con el teclado: ArrowDown abre, End va a la última (Historial) y Enter la activa y la muestra en la barra.
      await page.keyboard.press('ArrowDown');
      await menu.waitFor({ state: 'visible' });
      await page.keyboard.press('End');
      const chosen = await page.evaluate(() => document.activeElement?.textContent ?? '');
      await page.keyboard.press('Enter');
      expect(await menu.count()).toBe(0);
      expect(await grp.locator('.dock-tab[aria-selected="true"]').textContent()).toBe(chosen);
      // La pestaña activada quedó visible dentro de la barra.
      const visible = await grp.evaluate((g) => {
        const bar = g.querySelector('.dock-tabs')!.getBoundingClientRect();
        const sel = g.querySelector('.dock-tab[aria-selected="true"]')!.getBoundingClientRect();
        return sel.left >= bar.left - 1 && sel.right <= bar.right + 1;
      });
      expect(visible).toBe(true);
    } finally {
      await page.setViewportSize(vp);
    }
  });

  it('la barra de actividad se maneja con el teclado: un solo Tab, y flechas', async () => {
    await page.focus('#explorer-toggle');
    expect(await page.locator('#activity-bar .ab-btn[tabindex="0"]').count()).toBe(1);
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('project-btn');
    await page.keyboard.press('End');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('ab-config');
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('explorer-toggle');
    // Explorador muestra y oculta los archivos del proyecto.
    const visible = await page.locator('#explorer').isVisible();
    await page.keyboard.press('Enter');
    expect(await page.locator('#explorer').isVisible()).toBe(!visible);
    expect(await page.getAttribute('#explorer-toggle', 'aria-pressed')).toBe(String(!visible));
    await page.keyboard.press('Enter');
    // Configuración abre el diálogo.
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.locator('#ask-dialog[open] #pref-tema').waitFor();
    await page.keyboard.press('Escape');
  });

  it('atajos del explorador y la terminal: Ctrl+B, Ctrl+J y Ctrl+Shift+E (M113)', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    // Los title de la barra de actividad incluyen los atajos.
    expect(await page.getAttribute('#explorer-toggle', 'title')).toContain('Ctrl+B');
    expect(await page.getAttribute('#ab-terminal', 'title')).toContain('Ctrl+J');

    // Ctrl+B alterna el explorador (desde el editor).
    await page.click('.cm-content');
    const expAntes = await page.locator('#explorer').isVisible();
    await page.keyboard.press('Control+b');
    expect(await page.locator('#explorer').isVisible()).toBe(!expAntes);
    await page.keyboard.press('Control+b');
    expect(await page.locator('#explorer').isVisible()).toBe(expAntes);

    // Ctrl+Shift+E abre el explorador si estaba cerrado y enfoca la lista de archivos.
    if (await page.locator('#explorer').isVisible()) await page.keyboard.press('Control+b');
    expect(await page.locator('#explorer').isVisible()).toBe(false);
    await page.keyboard.press('Control+Shift+E');
    expect(await page.locator('#explorer').isVisible()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.classList.contains('efile'))).toBe(true);

    // Ctrl+J cierra la terminal si se ve y la vuelve a abrir.
    expect(await page.locator('#console').isVisible()).toBe(true);
    await page.keyboard.press('Control+j');
    expect(await page.locator('#console').isVisible()).toBe(false);
    await page.keyboard.press('Control+j');
    expect(await page.locator('#console').isVisible()).toBe(true);

    // Figuran en Ayuda › Atajos de teclado.
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Atajos de teclado');
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    const help = await page.locator('#help-dialog').innerText();
    expect(help).toContain('Ctrl+B');
    expect(help).toContain('Ctrl+J');
    expect(help).toContain('Ctrl+Shift+E');
    await page.keyboard.press('Escape');
  });

  it('insignias en la barra de actividad: salida tapada, espera entrada y pruebas (M115)', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    const badge = (id: string) => page.locator(`#ab-${id} .ab-badge`);
    const lbl = (id: string) => page.locator(`#ab-${id} .ab-lbl`);

    // Con el código maximizado (terminal tapada), ejecutar print() muestra un punto en Terminal.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'print("hola")\n' } });
    });
    await synced();
    await page.dblclick('#tab-editor');
    await page.waitForFunction(() => !(document.getElementById('btn-run') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await badge('terminal').waitFor({ state: 'visible' });
    expect(await badge('terminal').evaluate((e) => e.classList.contains('ab-badge-dot'))).toBe(true);
    expect(await lbl('terminal').textContent()).toBe('Terminal, salida nueva');

    // Al ver la terminal, el punto se va.
    await page.click('#ab-terminal');
    expect(await badge('terminal').isHidden()).toBe(true);
    expect(await lbl('terminal').textContent()).toBe('Terminal');
    await page.dblclick('#tab-terminal');

    // Con input() esperando entrada, muestra ⌨ y el nombre accesible dice «espera entrada».
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = input("? ")\n' } });
    });
    await synced();
    await page.click('#btn-run');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'input', null, { timeout: 60_000 });
    expect(await badge('terminal').isVisible()).toBe(true);
    expect(await badge('terminal').textContent()).toBe('⌨');
    expect(await lbl('terminal').textContent()).toBe('Terminal, espera entrada');
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(await badge('terminal').isHidden()).toBe(true);
    expect(await lbl('terminal').textContent()).toBe('Terminal');
  }, 90_000);

  it('deshacer los cambios de la disposición: cerrar un panel y cambiar de perfil (M121)', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    const antes = await groups();

    // Cerrar la terminal con Ctrl+J (o botón): aparece el aviso sin robar el foco.
    await page.click('.cm-content');
    await page.keyboard.press('Control+j');
    expect(await page.locator('#console').isVisible()).toBe(false);
    const toast = page.locator('#dock-undo');
    await toast.waitFor({ state: 'visible' });
    expect(await toast.innerText()).toContain('Se cerró Terminal');
    // No robó el foco del editor.
    expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);

    // Cambiar de perfil encima de la terminal cerrada: Deshacer devuelve la disposición Y la terminal cerrada.
    const layoutConCerrada = await page.evaluate(() => localStorage.getItem('hijitus-paneles'));
    await page.keyboard.press('Alt+5');
    await toast.waitFor({ state: 'visible' });
    expect(await toast.innerText()).toContain('Perfil');
    expect(await page.locator('#console').isVisible()).toBe(true);

    // Alcanzable con el teclado: enfocar el botón Deshacer y presionar Enter.
    const btn = toast.locator('.dock-undo-btn');
    await btn.focus();
    await page.keyboard.press('Enter');
    expect(await toast.count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('hijitus-paneles'))).toBe(layoutConCerrada);
    expect(await page.locator('#console').isVisible()).toBe(false);

    // Restablecer y luego deshacer también vuelve al estado con la terminal cerrada.
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    expect(await groups()).toEqual(antes);
    await toast.locator('.dock-undo-btn').click();
    expect(await page.locator('#console').isVisible()).toBe(false);

    // Dejamos restablecido.
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');
    await toast.locator('.dock-undo-close').click();
  });

  it('paneles vacíos con texto y acción que desaparecen al haber contenido (M122)', async () => {
    await page.click('#menubar >> text="Ayuda"');
    await page.click('[role="menu"]:visible >> text=Restablecer los paneles');

    // 1. Variables: antes de depurar muestra texto y botón Depurar; al depurar desaparece.
    await page.click('#tab-vars');
    await page.locator('#vars-empty').waitFor({ state: 'visible' });
    expect(await page.locator('#vars-empty').innerText()).toContain('Las variables aparecen al depurar');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'a = 1\nb = 2\n' } });
    });
    await synced();
    await page.waitForFunction(() => !(document.getElementById('vars-empty-debug') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(2, true));
    await page.click('#vars-empty-debug');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 60_000 });
    expect(await page.locator('#vars-empty').isHidden()).toBe(true);
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });

    // 2. Lienzo: texto y «Insertar un ejemplo»; al ejecutar el ejemplo, desaparece.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '' } });
    });
    await synced();
    await page.click('#tab-lienzo');
    await page.locator('#lienzo-empty').waitFor({ state: 'visible' });
    expect(await page.locator('#lienzo-empty').innerText()).toContain('import lienzo');
    await page.click('#lienzo-empty-example');
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toContain('import lienzo');
    await synced();
    await page.click('#btn-run');
    await page.waitForFunction(() => document.getElementById('lienzo-empty')!.hidden === true, null, { timeout: 60_000 });
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(await page.locator('#lienzo-empty').isHidden()).toBe(true);

    // 3. Consigna: botones «Abrir una guía» y «Abrir una consigna».
    await page.click('#tab-consigna');
    const cEmpty = page.locator('#consigna .panel-empty');
    await cEmpty.waitFor({ state: 'visible' });
    expect(await cEmpty.locator('button').allTextContents()).toEqual(['Abrir una guía', 'Abrir una consigna']);

    // 4. Pruebas: explicación y «Escribir pruebas propias» abre el editor de pruebas.
    await page.click('#tab-casos');
    const pEmpty = page.locator('#casos .panel-empty');
    await pEmpty.waitFor({ state: 'visible' });
    await pEmpty.locator('button', { hasText: 'Escribir pruebas propias' }).click();
    await page.locator('#pruebas-editor-wrap').waitFor({ state: 'visible' });

    // 5. Esquema: vacío en archivo sin código, desaparece al escribir código.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '' } });
    });
    await synced();
    await page.click('#tab-esquema');
    await page.locator('#esquema .outline-empty').waitFor({ state: 'visible' });
    await page.locator('#esquema .outline-empty button').click();
    expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'def f():\n    pass\n' } });
    });
    await page.waitForFunction(() => (document.querySelector('#esquema .outline-empty') as HTMLElement).hidden === true);
    expect(await page.locator('#esquema .outline-empty').isHidden()).toBe(true);
  }, 90_000);

  it('sin errores de página', () => {
    expect(errors).toEqual([]);
  });
});
