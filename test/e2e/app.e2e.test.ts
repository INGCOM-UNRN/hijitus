/**
 * Prueba de punta a punta en un navegador sin interfaz (SPEC §6.3).
 * Requiere Chrome instalado (o CHROME_PATH). Captura en E2E_SCREENSHOT.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const consoleErrors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setText = (from: string, to: string) =>
  page.evaluate(
    ([a, b]) => {
      const v = (window as any).__hijitus.view;
      const doc = v.state.doc.toString() as string;
      const i = doc.indexOf(a!);
      if (i < 0) throw new Error(`no está: ${a}`);
      v.dispatch({ changes: { from: i, to: i + a!.length, insert: b } });
    },
    [from, to],
  );
const blockTypes = () =>
  page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(true).map((b: any) => b.type) as string[]);
const settle = (ms = 450) => page.waitForTimeout(ms);

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  const url = server.resolvedUrls!.local[0]!;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && consoleErrors.push(`HTTP ${r.status()} ${r.url()}`));
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
});

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

describe('IDE en el navegador', () => {
  it('carga el ejemplo como bloques, sin errores de consola', async () => {
    const types = await blockTypes();
    expect(types).toContain('py_for');
    expect(types).toContain('py_def');
    expect(types).toContain('py_if');
    expect(types).not.toContain('py_opaque_stmt');
    const tops = await page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true).length);
    expect(tops).toBe(3);
    expect(consoleErrors).toEqual([]);
  });

  it('texto → bloques: una edición conserva los IDs del resto', async () => {
    const before = await page.evaluate(() =>
      (window as any).__hijitus.ws.getAllBlocks(true).filter((b: any) => b.type === 'py_def').map((b: any) => b.id),
    );
    await setText('notas = []', 'notas = [10]');
    await settle();
    const after = await page.evaluate(() =>
      (window as any).__hijitus.ws.getAllBlocks(true).filter((b: any) => b.type === 'py_def').map((b: any) => b.id),
    );
    expect(after).toEqual(before);
    expect(await blockTypes()).toContain('py_number');
  });

  it('bloques → texto: editar un campo cambia solo esa línea', async () => {
    const t0 = await text();
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const b = ws.getAllBlocks(true).find((x: any) => x.type === 'py_string' && x.getFieldValue('RAW') === '"No hay notas"');
      b.setFieldValue('"Sin notas"', 'RAW');
    });
    await settle(100);
    const t1 = await text();
    expect(t1).toBe(t0.replace('"No hay notas"', '"Sin notas"'));
  });

  it('Ctrl+Z en los bloques deshace con el historial de CodeMirror', async () => {
    await page.click('#blocks .blocklySvg', { position: { x: 300, y: 600 } });
    await page.keyboard.press('Control+z');
    await settle();
    expect(await text()).toContain('"No hay notas"');
  });

  it('bloques → texto: mover una sentencia re-sangra solo lo movido', async () => {
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      // Saca `notas.append(nota)` del for y lo pone al final del programa.
      const append = ws.getAllBlocks(true).find((x: any) => x.type === 'py_method')!.getSurroundParent();
      const stmt = append.type === 'py_expr' ? append : append.getParent();
      let last = ws.getTopBlocks(true).at(-1);
      while (last.getNextBlock()) last = last.getNextBlock();
      stmt.unplug(true);
      last.nextConnection.connect(stmt.previousConnection);
    });
    await settle(100);
    const t = await text();
    expect(t).toMatch(/for i in range\(n\):\n    nota = float\(input\("Nota: "\)\)\n\n\ndef/);
    expect(t.trimEnd().endsWith('notas.append(nota)')).toBe(true);
  });

  it('redibujo incremental: tras cada edición el workspace coincide con el texto', async () => {
    const files = readdirSync('test/corpus').filter((f) => f.endsWith('.py')).sort();
    const replaceAll = (t: string) =>
      page.evaluate((x) => {
        const v = (window as any).__hijitus.view;
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
      }, t);
    for (const f of files) {
      const src = readFileSync(`test/corpus/${f}`, 'utf8');
      await replaceAll(src);
      await settle();
      // Ediciones locales: borrar una línea del medio y agregar una al final.
      const lines = src.split('\n');
      const mid = Math.floor(lines.length / 2);
      await replaceAll([...lines.slice(0, mid), ...lines.slice(mid + 1)].join('\n') + 'print("fin")\n');
      await settle();
      const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
      const ro = await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly());
      if (!ro) expect(snap.blocks, f).toBe(snap.text);
    }
  });

  it('rendimiento: editar una línea de un programa de 300 líneas recrea pocos bloques', async () => {
    const src = readFileSync('test/corpus/11_anidado.py', 'utf8');
    let prog = '';
    while (prog.split('\n').length < 300) prog += src.replace(/busca/g, `busca${prog.length}`) + '\n';
    await page.evaluate((p) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: p } });
    }, prog);
    await settle(1500);
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        const v = (window as any).__hijitus.view;
        const at = v.state.doc.toString().indexOf('contador = 0');
        v.dispatch({ changes: { from: at, to: at + 'contador = 0'.length, insert: `contador = ${Math.random() < 2 ? 1 : 0}` } });
      });
      await settle();
      const st = await page.evaluate(() => (window as any).__hijitus.stats());
      expect(st.created).toBeLessThanOrEqual(2);
      times.push(st.ms);
      console.log(await page.locator("#status").innerText());
      const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
      expect(snap.blocks).toBe(snap.text);
    }
    console.log(`redibujo incremental, 300 líneas: ${times.map((t) => t.toFixed(1)).join(', ')} ms`);
  });

  it('error de sintaxis persistente: bloques atenuados y de solo lectura', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'notas = []\nif len(notas) > 0:\n    pass\n' } });
    });
    await settle();
    await setText('if len(notas) > 0:', 'if len(notas) > 0');
    await settle(900);
    const ro = await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly());
    expect(ro).toBe(true);
    expect(await page.locator('#blocks.sync-error').count()).toBe(1);
    await setText('if len(notas) > 0', 'if len(notas) > 0:');
    await settle();
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
    expect(consoleErrors).toEqual([]);
  });
});
