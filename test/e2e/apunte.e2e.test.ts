/**
 * Panel «Apunte» (SPEC §5.1): navegación, búsqueda, glosario, modo lectura,
 * ejecución efímera, al editor, ver en bloques de solo lectura, memoria,
 * ejercicios con soluciones progresivas y contraste WCAG AA en ambos temas.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './browser.js';

const require = createRequire(import.meta.url);

let fixtureDir: string;
let server: ViteDevServer;
let browser: Browser;
let page: Page;

function createApunteFixture(dir: string) {
  mkdirSync(path.join(dir, 'paginas'), { recursive: true });
  mkdirSync(path.join(dir, 'figuras'), { recursive: true });

  writeFileSync(
    path.join(dir, 'figuras', 'demo.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#eef"/><text x="10" y="25" fill="#111">Diagrama</text></svg>',
  );

  const indice = {
    version: '1.0',
    generado: '2026-12-16T00:00:00Z',
    paginas: [
      {
        slug: 'lazos',
        titulo: '3. Lazos',
        grupo: 'Apunte',
        archivo: 'paginas/lazos.json',
        secciones: [{ id: 'while-lazos', titulo: 'Lazo while', profundidad: 2 }],
      },
      {
        slug: 'funciones',
        titulo: '5. Funciones',
        grupo: 'Apunte',
        archivo: 'paginas/funciones.json',
        secciones: [{ id: 'def-fn', titulo: 'Definir funciones', profundidad: 2 }],
      },
    ],
    glosario: {
      'term-lazo': {
        termino: 'Lazo',
        definicion: 'Estructura que repite instrucciones mientras se cumple una condición.',
        pagina: 'lazos',
        ancla: 'term-lazo',
      },
    },
    busqueda: [
      { pagina: 'lazos', ancla: 'while-lazos', titulo: 'Lazo while', texto: 'Ejemplo de contador con while.' },
      { pagina: 'funciones', ancla: 'def-fn', titulo: 'Definir funciones', texto: 'Cómo definir y llamar funciones.' },
    ],
  };
  writeFileSync(path.join(dir, 'indice.json'), JSON.stringify(indice));

  const lazos = {
    version: '1.0',
    slug: 'lazos',
    titulo: '3. Lazos',
    grupo: 'Apunte',
    secciones: [{ id: 'while-lazos', titulo: 'Lazo while', profundidad: 2 }],
    cuerpo: [
      { tipo: 'encabezado', profundidad: 1, id: 'lazos', hijos: [{ tipo: 'texto', valor: '3. Lazos' }] },
      {
        tipo: 'parrafo',
        hijos: [
          { tipo: 'texto', valor: 'Un ' },
          { tipo: 'referencia', pagina: 'lazos', ancla: 'term-lazo', termino: 'term-lazo', hijos: [{ tipo: 'texto', valor: 'lazo' }] },
          { tipo: 'texto', valor: ' repite código.' },
        ],
      },
      { tipo: 'encabezado', profundidad: 2, id: 'while-lazos', hijos: [{ tipo: 'texto', valor: 'Lazo while' }] },
      {
        tipo: 'codigo',
        lang: 'python',
        modo: 'ejecutable',
        id: 'contador-01',
        valor: 'total = 0\nfor i in range(1, 4):\n    total += i\nprint("SUMA=", total)',
      },
      {
        tipo: 'codigo',
        lang: 'python',
        modo: 'fragmento',
        valor: 'while condicion:\n    hacer_algo()',
      },
      { tipo: 'imagen', src: 'figuras/demo.svg', alt: 'Diagrama de prueba' },
      {
        tipo: 'ejercicio',
        id: 'ej-l-suma',
        numero: '1',
        enunciadoTexto: 'Mostrá la suma del 1 al 5.',
        hijos: [{ tipo: 'parrafo', hijos: [{ tipo: 'texto', valor: 'Mostrá la suma del 1 al 5.' }] }],
      },
      {
        tipo: 'solucion',
        ejercicioId: 'ej-l-suma',
        codigoPrincipal: 'print(sum(range(1, 6)))',
        hijos: [
          { tipo: 'codigo', lang: 'python', modo: 'ejecutable', id: 'sol-01', valor: 'print(sum(range(1, 6)))' },
        ],
      },
    ],
  };
  writeFileSync(path.join(dir, 'paginas', 'lazos.json'), JSON.stringify(lazos));

  const funciones = {
    version: '1.0',
    slug: 'funciones',
    titulo: '5. Funciones',
    grupo: 'Apunte',
    secciones: [{ id: 'def-fn', titulo: 'Definir funciones', profundidad: 2 }],
    cuerpo: [
      { tipo: 'encabezado', profundidad: 1, id: 'funciones', hijos: [{ tipo: 'texto', valor: '5. Funciones' }] },
      { tipo: 'encabezado', profundidad: 2, id: 'def-fn', hijos: [{ tipo: 'texto', valor: 'Definir funciones' }] },
      { tipo: 'parrafo', hijos: [{ tipo: 'texto', valor: 'Las funciones agrupan código reutilizable.' }] },
    ],
  };
  writeFileSync(path.join(dir, 'paginas', 'funciones.json'), JSON.stringify(funciones));
}

beforeAll(async () => {
  fixtureDir = mkdtempSync(path.join(tmpdir(), 'hijitus-apunte-'));
  createApunteFixture(fixtureDir);
  process.env.HIJITUS_APUNTE_DIR = fixtureDir;
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, bypassCSP: true });
  await page.goto(`${server.resolvedUrls!.local[0]!}#apunte=lazos&seccion=while-lazos`);
  await page.waitForSelector('#apunte-body h1');
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
}, 120_000);

afterAll(async () => {
  delete process.env.HIJITUS_APUNTE_DIR;
  await browser?.close();
  await server?.close();
  if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true });
});

async function contrastViolations() {
  return page.evaluate(async () => {
    const r = await (window as any).axe.run(document.getElementById('apunte-wrap'), {
      runOnly: { type: 'rule', values: ['color-contrast'] },
    });
    return r.violations.flatMap((v: any) =>
      v.nodes.map((n: any) => `${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`),
    ) as string[];
  });
}

describe('panel Apunte', () => {
  it('abre #apunte=lazos, muestra glosario, imagen SVG como <img> y fragmento sin botones', async () => {
    expect(await page.locator('#apunte-body h1').textContent()).toBe('3. Lazos');
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(false);

    const termTitle = await page.locator('#apunte-body a.apunte-term').getAttribute('title');
    expect(termTitle).toContain('Estructura que repite instrucciones');

    expect(await page.locator('#apunte-body figure.apunte-fig img').count()).toBe(1);
    expect(await page.locator('#apunte-body .apunte-code-frag .apunte-code-actions').count()).toBe(0);
    expect(await page.locator('#apunte-body .apunte-code-run .apunte-code-actions button').count()).toBeGreaterThanOrEqual(5);
  });

  it('alterna modo lectura, ajusta márgenes y sale con Escape', async () => {
    await page.click('#apunte-read-mode');
    expect(await page.evaluate(() => document.body.classList.contains('apunte-reading'))).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('apunte-body')!).getPropertyValue('--apunte-max-width').trim())).toBe('74ch');

    await page.click('#apunte-margin-inc');
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('apunte-body')!).getPropertyValue('--apunte-max-width').trim())).toBe('60ch');

    await page.click('#apunte-margin-dec');
    await page.click('#apunte-margin-dec');
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('apunte-body')!).getPropertyValue('--apunte-max-width').trim())).toBe('96ch');

    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.body.classList.contains('apunte-reading'))).toBe(false);
  });

  it('busca y navega a otro capítulo y vuelve', async () => {
    await page.fill('#apunte-search', 'funciones');
    await page.locator('#apunte-search-results .apunte-search-hit').first().click();
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '5. Funciones');
    await page.click('#apunte-prev');
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '3. Lazos');
  });

  it('ejecuta ejemplo efímero, abre bloques de solo lectura y copia al editor en proyecto Apunte', async () => {
    await page.waitForFunction(() => (window as any).__hijitus?.runner()?.current === 'idle', null, { timeout: 60_000 });
    const beforeDoc = await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString());

    await page.locator('#apunte-body .apunte-code-run').first().getByRole('button', { name: 'Ejecutar' }).click();
    await page.waitForFunction(() => (document.getElementById('console-out')?.textContent ?? '').includes('SUMA= 6'), null, {
      timeout: 30_000,
    });
    // El editor del estudiante no se tocó
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe(beforeDoc);

    // Ver en bloques de solo lectura
    await page.click('#tab-apunte');
    await page.locator('#apunte-body .apunte-code-run').first().getByRole('button', { name: 'Ver en bloques' }).click();
    await page.locator('#apunte-blocks-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#apunte-blocks-host svg.blocklySvg').count()).toBeGreaterThan(0);
    await page.locator('#apunte-blocks-dialog button', { hasText: 'Cerrar' }).click();

    // Al editor: abre en el proyecto «Apunte» sin aislamiento
    await page.locator('#apunte-body .apunte-code-run').first().getByRole('button', { name: 'Al editor' }).click();
    await page.waitForFunction(() => (window as any).__hijitus.project().id === 'apunte');
    expect(await page.evaluate(() => (window as any).__hijitus.isExternal())).toBe(false);
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toContain('SUMA=');
  });

  it('desbloquea la solución del ejercicio progresivamente al escribir un intento (○ → ◐)', async () => {
    await page.click('#tab-apunte');
    expect(await page.locator('[data-ej-badge="ej-l-suma"]').textContent()).toBe('○');
    expect(await page.locator('[data-sol-ejercicio="ej-l-suma"] .apunte-sol-locked').isVisible()).toBe(true);

    await page.locator('[data-ejercicio-id="ej-l-suma"] .apunte-solve-btn').click();
    await page.waitForFunction(() => {
      const p = (window as any).__hijitus.project();
      return p.archivos.find((f: any) => f.clave === p.activo)?.nombre === 'lazos_ej-l-suma.py';
    });
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'print(15)\n' } });
    });
    // Esperar el autosave (2 s) que actualiza ○ → ◐ y desbloquea la solución
    await page.waitForFunction(() => document.querySelector('[data-ej-badge="ej-l-suma"]')?.textContent === '◐', null, {
      timeout: 10_000,
    });
    await page.click('#tab-apunte');
    expect(await page.locator('[data-sol-ejercicio="ej-l-suma"] .apunte-solucion').isVisible()).toBe(true);
    await page.locator('[data-sol-ejercicio="ej-l-suma"] .apunte-solucion summary').click();
    await page.locator('[data-sol-ejercicio="ej-l-suma"] button', { hasText: 'Comparar con mi solución' }).click();
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    expect(await page.locator('#help-body .apunte-diff').textContent()).toContain('print(15)');
    await page.locator('#help-dialog button', { hasText: 'Cerrar' }).click();
  });

  it('mientras descarga una página muestra que está cargando, y una carga vieja no pisa la nueva', async () => {
    // Una página nueva (sin nada en caché), con la red lenta para «Funciones». Sin Service
    // Worker: lo que él pide no pasa por `route`.
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await p.route('**/paginas/funciones.json', async (route) => {
      await gate;
      await route.continue();
    });
    await p.goto(`${server.resolvedUrls!.local[0]!}#apunte=funciones`);
    const loading = p.locator('#apunte-body .apunte-loading[role="status"]');
    await loading.waitFor({ state: 'visible', timeout: 60_000 });
    // Primero baja el índice; con él, el indicador ya dice qué capítulo carga.
    await p.waitForFunction(() => document.querySelector('#apunte-body .apunte-loading')?.textContent === 'Cargando «5. Funciones»…');
    expect(await p.getAttribute('#apunte-body', 'aria-busy')).toBe('true');
    expect(await loading.locator('.apunte-spinner').isVisible()).toBe(true);
    // Mientras tanto se elige otro capítulo: ese es el que queda, aunque «Funciones» llegue después.
    await p.selectOption('#apunte-select', 'lazos');
    await p.waitForSelector('#apunte-body h1');
    expect(await p.locator('#apunte-body h1').textContent()).toBe('3. Lazos');
    release();
    await p.waitForTimeout(500);
    expect(await p.locator('#apunte-body h1').textContent()).toBe('3. Lazos');
    expect(await p.getAttribute('#apunte-body', 'aria-busy')).toBeNull();
    expect(await p.locator('#apunte-body .apunte-loading').count()).toBe(0);
    await ctx.close();
  });

  it('cumple contraste WCAG AA en tema claro y oscuro', async () => {
    await page.click('#tab-apunte');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(200);
      expect(await contrastViolations(), t).toEqual([]);
    }
  });

  it('resaltados y notas personales en el Apunte persisten tras recargar y pasan contraste AA (M193)', async () => {
    await page.click('#tab-apunte');
    await page.waitForSelector('#apunte-body p');
    const frase = await page.evaluate(() => {
      const p = document.querySelector('#apunte-body p');
      return (p?.textContent ?? '').trim().split(/\s+/).slice(0, 4).join(' ');
    });
    expect(frase.length).toBeGreaterThan(3);

    await page.click('#apunte-highlight-btn');
    await page.waitForSelector('#apunte-nota-pasaje');
    await page.fill('#apunte-nota-pasaje', frase);
    await page.fill('#apunte-nota-texto', 'Recordar para el parcial');
    await page.click('dialog[open] button[type="submit"]');

    await page.waitForSelector('#apunte-body mark.apunte-hl');
    expect((await page.locator('#apunte-body mark.apunte-hl').allTextContents()).join('')).toBe(frase);
    expect(await page.locator('#apunte-notas-btn').innerText()).toContain('Notas (1)');

    // Persiste tras recargar (IndexedDB)
    await page.reload();
    await page.click('#tab-apunte');
    await page.waitForSelector('#apunte-body mark.apunte-hl', { timeout: 15_000 });
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    expect(await page.locator('#apunte-notas-btn').innerText()).toContain('Notas (1)');

    // Abrir cajón de notas, verificar contraste AA en ambos temas y borrar
    await page.click('#apunte-notas-btn');
    await page.waitForSelector('#apunte-notas-drawer .apunte-nota-item');
    expect(await page.locator('#apunte-notas-drawer').innerText()).toContain('Recordar para el parcial');
    for (const t of ['light', 'dark']) {
      await page.evaluate((x) => (window as any).__hijitus.setTheme(x), t);
      await page.waitForTimeout(150);
      expect(await contrastViolations(), t).toEqual([]);
    }
    await page.click('#apunte-notas-drawer .apunte-nota-del');
    await page.waitForFunction(() => document.querySelectorAll('#apunte-body mark.apunte-hl').length === 0, null, { timeout: 5000 });
    expect(await page.locator('#apunte-notas-btn').innerText()).toBe('Notas');
  });

  it('marcadores del Apunte se agregan, navegan, persisten y se quitan (M194)', async () => {
    await page.click('#tab-apunte');
    await page.selectOption('#apunte-select', 'lazos');
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '3. Lazos');

    // Marcar «3. Lazos»
    await page.click('#apunte-bookmark-toggle');
    await page.waitForFunction(() => document.getElementById('apunte-bookmark-toggle')?.getAttribute('aria-pressed') === 'true');
    expect(await page.locator('#apunte-bookmarks-btn').innerText()).toContain('Marcadores (1)');

    // Navegar a «5. Funciones» y volver desde el cajón de Marcadores
    await page.selectOption('#apunte-select', 'funciones');
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '5. Funciones');
    await page.click('#apunte-bookmarks-btn');
    await page.waitForSelector('#apunte-bookmarks-drawer .apunte-nota-go');
    await page.click('#apunte-bookmarks-drawer .apunte-nota-go');
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '3. Lazos');

    // Persiste tras recargar y se puede quitar
    await page.reload();
    await page.click('#tab-apunte');
    await page.waitForFunction(() => document.getElementById('apunte-bookmarks-btn')?.textContent?.includes('Marcadores (1)'), null, { timeout: 15_000 });
    await page.click('#apunte-bookmarks-btn');
    await page.waitForSelector('#apunte-bookmarks-drawer .apunte-nota-del');
    await page.click('#apunte-bookmarks-drawer .apunte-nota-del');
    await page.waitForFunction(() => document.getElementById('apunte-bookmarks-btn')?.textContent === 'Marcadores');
  });

  it('exporta notas y pasajes resaltados del Apunte como Markdown (M198)', async () => {
    const fs = await import('node:fs');
    await page.click('#tab-apunte');
    await page.selectOption('#apunte-select', 'lazos');
    await page.waitForFunction(() => document.querySelector('#apunte-body h1')?.textContent === '3. Lazos');

    await page.click('#apunte-highlight-btn');
    await page.waitForSelector('#apunte-nota-pasaje');
    await page.fill('#apunte-nota-pasaje', 'repite código');
    await page.fill('#apunte-nota-texto', 'Nota exportable M198');
    await page.click('dialog[open] button[type="submit"]');
    await page.waitForSelector('#apunte-body mark.apunte-hl');

    await page.click('#apunte-notas-btn');
    await page.waitForSelector('#apunte-notas-export');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#apunte-notas-export')]);
    expect(dl.suggestedFilename()).toBe('notas-apunte.md');
    const md = fs.readFileSync(await dl.path(), 'utf8');
    expect(md).toContain('# Notas y resaltados del Apunte');
    expect(md).toContain('## 3. Lazos');
    expect(md).toContain('> repite código');
    expect(md).toContain('Nota exportable M198');

    // Limpiar la nota creada
    await page.click('#apunte-notas-drawer .apunte-nota-del');
    await page.waitForFunction(() => document.getElementById('apunte-notas-btn')?.textContent === 'Notas');
  });
});
