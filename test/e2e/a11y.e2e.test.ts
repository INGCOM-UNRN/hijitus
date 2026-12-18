/**
 * Accesibilidad (SPEC §6.2): contraste WCAG AA en ambos temas (axe-core sobre
 * el HTML; los colores de los bloques los verifica test/palette.test.ts) y
 * navegación por teclado en Blockly.
 */
import { launchBrowser, } from './browser.js';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

const require = createRequire(import.meta.url);
let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, bypassCSP: true });
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function contrastViolations() {
  return page.evaluate(async () => {
    const r = await (window as any).axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    return r.violations.flatMap((v: any) =>
      v.nodes.map((n: any) => `${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`),
    ) as string[];
  });
}

describe('accesibilidad', () => {
  it('contraste AA en el tema claro', async () => {
    await page.evaluate(() => (window as any).__hijitus.setTheme('light'));
    await page.waitForTimeout(200);
    expect(await contrastViolations()).toEqual([]);
  });

  it('contraste AA en el tema oscuro', async () => {
    await page.evaluate(() => (window as any).__hijitus.setTheme('dark'));
    await page.waitForTimeout(200);
    expect(await contrastViolations()).toEqual([]);
  });

  it('el panel Pruebas con el editor YAML: contraste AA en ambos temas', async () => {
    await page.click('#tab-casos');
    await page.click('#pruebas-editar');
    await page.click('#pruebas-ejemplo');
    await page.waitForFunction(() => document.getElementById('pruebas-estado')!.textContent !== '');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      expect(await contrastViolations(), t).toEqual([]);
    }
  });

  it('Ayuda › Atajos de teclado (las teclas como teclas): contraste AA en ambos temas', async () => {
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.locator('#menubar [role="menuitem"]', { hasText: /^Ayuda$/ }).click();
      await page.locator('[role="menu"]:visible [role="menuitem"]', { hasText: 'Atajos de teclado' }).click();
      await page.locator('#help-dialog').waitFor({ state: 'visible' });
      await page.waitForTimeout(200);
      expect(await contrastViolations(), t).toEqual([]);
      await page.click('#help-dialog button');
    }
  });

  it('la barra de actividad y la × de los paneles: nombres accesibles y axe en ambos temas', async () => {
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run(['#activity-bar', '#explorer', '.dock-head'], { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
    }
    expect(await page.getByRole('button', { name: 'Terminal', exact: true }).getAttribute('aria-pressed')).toBe('true');
    expect(await page.getByRole('button', { name: 'Cerrar Terminal' }).count()).toBe(1);
    expect(await page.getByRole('toolbar', { name: 'Vistas y paneles' }).count()).toBe(1);
  });

  it('el menú de pestañas ocultas (M110) pasa axe-core en ambos temas', async () => {
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: 820, height: vp.height });
    try {
      const more = page.locator('.dock-group', { has: page.locator('#tab-vars') }).locator('.dock-more-btn');
      await more.waitFor({ state: 'visible' });
      for (const t of ['light', 'dark']) {
        await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
        await more.click();
        await page.locator('.dock-more-menu[role="menu"]').waitFor({ state: 'visible' });
        await page.waitForTimeout(150);
        const r = await page.evaluate(async () => {
          const res = await (window as any).axe.run(['.dock-head', '.dock-more-menu'], { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
          return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
        });
        expect(r, t).toEqual([]);
        await page.keyboard.press('Escape');
      }
    } finally {
      await page.setViewportSize(vp);
    }
  });

  it('el menú «⋯» de la terminal (M112) pasa axe-core en ambos temas', async () => {
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.click('#console-more-btn');
      await page.locator('#console-more-menu').waitFor({ state: 'visible' });
      await page.waitForTimeout(150);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run(['#console .panel-bar', '#console-more-menu'], { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });

  it('F6 y Shift+F6 recorren las regiones visibles, saltean las ocultas y recuerdan el foco (M114)', async () => {
    const regionOfFocus = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        if (!a) return 'none';
        if (document.getElementById('menubar')?.contains(a)) return 'menubar';
        if (document.querySelector('.toolbar')?.contains(a)) return 'toolbar';
        if (document.getElementById('activity-bar')?.contains(a)) return 'activity-bar';
        if (document.getElementById('explorer')?.contains(a)) return 'explorer';
        const g = a.closest('.dock-group');
        if (g) return `group:${g.querySelector('.dock-tab[aria-selected="true"]')?.id ?? ''}`;
        if (document.querySelector('footer')?.contains(a)) return 'footer';
        return 'other';
      });

    // Empezamos desde el editor (CodeMirror): F6 no choca con CodeMirror.
    await page.click('.cm-content');
    expect(await regionOfFocus()).toBe('group:tab-editor');

    // Recorremos hacia adelante toda la vuelta y volvemos al grupo del editor recordando .cm-content.
    const visited: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('F6');
      const r = await regionOfFocus();
      visited.push(r);
      if (r === 'group:tab-editor') break;
    }
    expect(visited).toContain('menubar');
    expect(visited).toContain('toolbar');
    expect(visited).toContain('activity-bar');
    expect(visited).toContain('footer');
    expect(visited[visited.length - 1]).toBe('group:tab-editor');
    // Recordó que el foco estaba en el editor (CodeMirror).
    expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);

    // Shift+F6 vuelve a la región anterior.
    const prevExpected = visited[visited.length - 2];
    await page.keyboard.press('Shift+F6');
    expect(await regionOfFocus()).toBe(prevExpected);

    // Si ocultamos el explorador, F6 lo saltea.
    const expVis = await page.locator('#explorer').isVisible();
    if (expVis) await page.click('#explorer-toggle');
    expect(await page.locator('#explorer').isVisible()).toBe(false);
    await page.focus('#explorer-toggle');
    await page.keyboard.press('F6');
    expect(await regionOfFocus()).not.toBe('explorer');
    if (expVis) await page.click('#explorer-toggle');

    // Desde Blockly, F6 tampoco choca y pasa a la región siguiente.
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const first = ws.getTopBlocks(true)[0];
      if (first) Blockly.getFocusManager().focusNode(first);
    });
    const inBlocks = await regionOfFocus();
    await page.keyboard.press('F6');
    expect(await regionOfFocus()).not.toBe(inBlocks);
  });

  it('el divisor y el menú contextual del explorador (M116) pasan axe-core en ambos temas', async () => {
    if (await page.locator('#explorer').isHidden()) await page.click('#explorer-toggle');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.locator('#explorer-files .efile').first().click({ button: 'right' });
      await page.locator('.efile-menu[role="menu"]').waitFor({ state: 'visible' });
      await page.waitForTimeout(150);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run(['#explorer', '#explorer-splitter', '.efile-menu'], { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });

  it('los estados vacíos de los paneles (M122) pasan axe-core en ambos temas', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '' } });
    });
    await page.waitForTimeout(400);
    const panels: [string, string][] = [
      ['#tab-vars', '#vars'],
      ['#tab-lienzo', '#lienzo-wrap'],
      ['#tab-consigna', '#consigna-wrap'],
      ['#tab-casos', '#casos-wrap'],
      ['#tab-esquema', '#esquema'],
    ];
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(150);
      for (const [tab, sel] of panels) {
        await page.click(tab);
        const r = await page.evaluate(async (s) => {
          const res = await (window as any).axe.run(s, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
          return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
        }, sel);
        expect(r, `${t} ${sel}`).toEqual([]);
      }
    }
  });

  it('el modo proyector pasa axe-core en ambos temas, también con la letra grande (M98)', { timeout: 120_000 }, async () => {
    const toggle = async () => {
      await page.locator('#menubar .menu-top', { hasText: /^Ver$/ }).click();
      await page.locator('[role="menu"]:visible [role="menuitemcheckbox"]', { hasText: 'Modo proyector' }).click();
    };
    await toggle();
    expect(await page.evaluate(() => document.body.classList.contains('proyector'))).toBe(true);
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+=');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
    }
    await page.keyboard.press('Control+0');
    await toggle();
    expect(await page.evaluate(() => document.body.classList.contains('proyector'))).toBe(false);
  });

  it('los últimos avisos de la barra de estado: región log, sin violaciones de axe en ambos temas (M100)', async () => {
    await page.evaluate(() => (window as any).__hijitus.status([{ text: 'Un error de prueba', cls: 'error' }]));
    await page.evaluate(() => (window as any).__hijitus.status([{ text: 'Una advertencia de prueba', cls: 'warn' }]));
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.click('#status-log-toggle');
      await page.locator('#status-log').waitFor({ state: 'visible' });
      await page.waitForTimeout(200);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run('#status-log');
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
      expect(await page.getAttribute('#status-log-region', 'role')).toBe('log');
      await page.keyboard.press('Escape');
    }
  });

  it('la paleta de comandos: patrón combobox de ARIA, sin violaciones de axe en ambos temas (M96)', async () => {
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.keyboard.press('F1');
      await page.locator('#cmd-palette').waitFor({ state: 'visible' });
      await page.keyboard.type('ejecutar');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(200);
      const r = await page.evaluate(async () => {
        const res = await (window as any).axe.run('#cmd-palette');
        return res.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`)) as string[];
      });
      expect(r, t).toEqual([]);
      const combo = await page.evaluate(() => {
        const i = document.getElementById('cmd-input')!;
        const active = document.getElementById(i.getAttribute('aria-activedescendant')!);
        return { focused: document.activeElement === i, expanded: i.getAttribute('aria-expanded'), controls: i.getAttribute('aria-controls'), active: active?.getAttribute('role'), selected: active?.getAttribute('aria-selected') };
      });
      expect(combo).toEqual({ focused: true, expanded: 'true', controls: 'cmd-list', active: 'option', selected: 'true' });
      await page.keyboard.press('Escape');
    }
  });

  it('el buscador de la paleta: nombre accesible, contraste AA y las flechas llevan a los resultados (M61)', async () => {
    const field = page.locator('#palette-search');
    expect(await field.getAttribute('aria-label')).toMatch(/Buscar bloques/);
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await field.fill('');
      await page.waitForTimeout(200);
      expect(await contrastViolations(), `${t}, vacío`).toEqual([]);
      await field.fill('lista');
      await page.waitForTimeout(200);
      expect(await contrastViolations(), `${t}, con texto`).toEqual([]);
    }
    await field.focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => !!document.activeElement?.closest('.blocklyFlyout'));
    await page.keyboard.press('Escape');
    await field.fill('');
  });

  it('el esquema es un árbol de ARIA con contraste AA en ambos temas (M68)', async () => {
    await page.click('#tab-esquema');
    await page.waitForFunction(() => document.querySelectorAll('#esquema [role="treeitem"]').length > 0);
    expect(await page.locator('#esquema [role="tree"]').getAttribute('aria-label')).toBe('Esquema del programa');
    // Un solo elemento con tabindex 0 (foco itinerante).
    expect(await page.locator('#esquema [role="treeitem"][tabindex="0"]').count()).toBe(1);
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      expect(await contrastViolations(), t).toEqual([]);
    }
  });

  it('las variables que cambiaron se marcan con palabras y con contraste AA en ambos temas (M81)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\nx = 2\ny = 0\n' } });
    });
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
    await page.click('#btn-debug');
    for (let i = 0; i < 3; i++) {
      await page.waitForFunction((s) => (window as any).__hijitus.runner().current === s, 'paused');
      if (i < 2) await page.keyboard.press('F10');
    }
    await page.click('#tab-vars');
    // La marca no es solo un color: dice «cambió».
    expect(await page.locator('#vars .var-changed .var-badge').textContent()).toBe('cambió');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      expect(await contrastViolations(), t).toEqual([]);
    }
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle');
  });

  it('el tema elegido se recuerda al recargar', async () => {
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  });

  it('navegación por teclado en Blockly: las flechas mueven el foco entre bloques', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'a = 1\nb = 2\nc = 3\n' } });
    });
    await page.waitForTimeout(500);
    const focused = () =>
      page.evaluate(() => {
        const { Blockly } = (window as any).__hijitus;
        const n = Blockly.getFocusManager().getFocusedNode();
        return n && typeof n.type === 'string' ? `${n.type}:${n.id}` : String(n?.constructor?.name ?? null);
      });
    // Foco en el primer bloque y navegación con el teclado.
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const first = ws.getTopBlocks(true)[0];
      Blockly.getFocusManager().focusNode(first);
    });
    const start = await focused();
    expect(start.startsWith('py_assign:')).toBe(true);
    await page.keyboard.press('ArrowDown');
    const next = await focused();
    expect(next).not.toBe(start);
    expect(next).not.toBe('null');
  });
});
