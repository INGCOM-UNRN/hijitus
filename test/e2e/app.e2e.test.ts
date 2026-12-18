/**
 * Prueba de punta a punta en un navegador sin interfaz (SPEC §6.3).
 * Requiere Chrome instalado (o CHROME_PATH). Captura en E2E_SCREENSHOT.
 */
import { launchBrowser, } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const consoleErrors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
/**
 * Espera a que el texto contenga `part`. Para ediciones desde los bloques:
 * Blockly entrega sus eventos en un requestAnimationFrame, y WebKit sin
 * interfaz a veces deja de pintar cuadros hasta 2 s (por ejemplo, al cerrarse
 * el editor de un opaco). La sincronización en sí tarda unos 10 ms.
 */
const textContains = (part: string) =>
  page.waitForFunction((p) => (window as any).__hijitus.view.state.doc.toString().includes(p), part, { timeout: 5000 }).then(() => text());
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
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Ruido esperado: la detección de entorno de Pyodide (isClassicWorker) prueba
    // importScripts("data:text/javascript,"); en el iframe aislado la CSP lo
    // bloquea (Pyodide sigue con import()) y Firefox lo informa en la consola.
    // WebKit lo escribe «Content Security Policy», sin guiones.
    if (m.text().includes('data:text/javascript,') && /Content[- ]Security[- ]Policy/.test(m.text())) return;
    consoleErrors.push(m.text());
  });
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
    await page.click('#blocks .blocklySvg', { position: { x: 300, y: 300 } });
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
    expect(t).toMatch(/for i in range\(n\):\n {4}nota = float\(input\("Nota: "\)\)\n\n\ndef/);
    expect(t.trimEnd().endsWith('notas.append(nota)')).toBe(true);
  });

  it('redibujo incremental: tras cada edición el workspace coincide con el texto', async () => {
    // Todo el corpus escrito a mano y una muestra del sintético (uno de cada diez).
    const files = [
      ...readdirSync('test/corpus').filter((f) => f.endsWith('.py')).sort(),
      ...readdirSync('test/corpus/sintetico')
        .filter((f) => f.endsWith('.py'))
        .sort()
        .filter((_, i) => i % 10 === 0)
        .map((f) => `sintetico/${f}`),
    ];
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
  }, 240_000);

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

  it('punto de entrada: if __name__ == "__main__" tiene bloque propio', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: "def main():\n    print('hola')\n\n\nif __name__ == '__main__':\n    main()\n" } });
    });
    await settle();
    expect(await blockTypes()).toContain('py_main');
    expect(await blockTypes()).not.toContain('py_compare');
    // Editar el cuerpo desde el bloque toca solo esa línea y conserva las comillas.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const m = ws.getAllBlocks(true).find((b: any) => b.type === 'py_main');
      m.getInputTargetBlock('DO0').getInputTargetBlock('VALUE').setFieldValue('inicio', 'CALLEE');
    });
    await settle(100);
    expect(await text()).toBe("def main():\n    print('hola')\n\n\nif __name__ == '__main__':\n    inicio()\n");

    // Un bloque nuevo, como el de la caja de herramientas, emite la forma canónica.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\n' } });
    });
    await settle();
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const call = { type: 'py_call', extraState: { n: 0, kw: [] }, fields: { CALLEE: 'main' } };
      const b = Blockly.serialization.blocks.append(
        { type: 'py_main', inputs: { DO0: { block: { type: 'py_expr', inputs: { VALUE: { block: call } } } } } },
        ws,
      );
      b.moveTo(new Blockly.utils.Coordinate(0, 2000));
    });
    await settle(100);
    expect(await text()).toMatch(/^x = 1\n+if __name__ == "__main__":\n {4}main\(\)\n$/);
    expect(consoleErrors).toEqual([]);
  });

  it('lienzo: las llamadas con argumentos por nombre usan el bloque, no el opaco', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'import lienzo\nlienzo.rect(0, 0, 50, 50, "red", relleno=True)\n' } });
    });
    await settle();
    const types = await blockTypes();
    expect(types).not.toContain('py_opaque_stmt');
    expect(types).not.toContain('py_opaque_expr');
    // El menú ofrece los argumentos por nombre de la función. Al quitar uno, su
    // valor queda suelto en el lienzo y va al texto como borrador (§2.5).
    const menu = await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const c = ws.getAllBlocks(true).find((b: any) => b.type === 'py_call');
      const opts: any[] = [];
      c.customContextMenu(opts);
      opts.find((o) => o.text === '− relleno=').callback();
      return opts.map((o) => o.text).filter((t: string) => t.endsWith('='));
    });
    expect(menu).toEqual(['＋ color=', '− relleno=']);
    await settle(100);
    expect(await text()).toBe('import lienzo\nlienzo.rect(0, 0, 50, 50, "red")\n# [borrador] True\n');
    expect(consoleErrors).toEqual([]);
  });

  it('borradores (SPEC §2.5): bloque de valor suelto y pila deshabilitada', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\nprint(x)\n# [borrador] x + 1\n' } });
    });
    await settle();
    // El borrador del texto se dibuja como un bloque de valor suelto deshabilitado.
    const loose = await page.evaluate(() =>
      (window as any).__hijitus.ws
        .getTopBlocks(true)
        .filter((b: any) => !b.previousConnection)
        .map((b: any) => [b.type, b.isEnabled()]),
    );
    expect(loose).toEqual([['py_binop', false]]);

    // Soltar un bloque de valor en el lienzo agrega un borrador al texto.
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const b = Blockly.serialization.blocks.append({ type: 'py_name', fields: { NAME: 'suelto' } }, ws);
      b.moveTo(new Blockly.utils.Coordinate(500, 2000));
    });
    await settle(100);
    expect(await text()).toBe('x = 1\nprint(x)\n# [borrador] x + 1\n\n# [borrador] suelto\n');

    // Deshabilitar `print(x)` lo comenta como borrador; volver a habilitarlo lo restaura.
    const toggle = (on: boolean) =>
      page.evaluate((enable) => {
        const { ws } = (window as any).__hijitus;
        const p = ws.getAllBlocks(true).find((b: any) => b.type === 'py_expr');
        p.setDisabledReason(!enable, 'MANUALLY_DISABLED');
      }, on);
    await toggle(false);
    await settle(100);
    expect(await text()).toBe('x = 1\n# [borrador] print(x)\n\n# [borrador] x + 1\n\n# [borrador] suelto\n');
    await settle();
    const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
    expect(snap.blocks).toBe(snap.text);
    await toggle(true);
    await settle(100);
    expect(await text()).toBe('x = 1\nprint(x)\n\n# [borrador] x + 1\n\n# [borrador] suelto\n');
    expect(consoleErrors).toEqual([]);
  });

  it('variables por ámbito (SPEC §1.5): menú, aviso de local nueva y renombrado', async () => {
    const src = 'total = 0\n\n\ndef f(n):\n    total = n\n    return total\n\n\nprint(f(total))\n';
    await page.evaluate((x) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
    }, src);
    await settle();
    const info = await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const names = ws.getAllBlocks(true).filter((b: any) => b.type === 'py_name');
      const opts = (b: any) => b.getField('NAME').getOptions(false).map((o: any) => o[1]).filter((v: string) => !v.startsWith('\u0000'));
      const inside = names.find((b: any) => b.getSurroundParent()?.type === 'py_def' || b.getRootBlock().type === 'py_def');
      const outside = names.find((b: any) => b.getRootBlock().type !== 'py_def');
      const warn = ws.getAllBlocks(true).filter((b: any) => b.type === 'py_assign').map((b: any) => b.getIcon?.('warning') ? 1 : 0);
      return { inside: opts(inside), outside: opts(outside), warn };
    });
    expect(info.inside).toEqual(expect.arrayContaining(['f', 'n', 'total']));
    expect(info.outside).not.toContain('n');
    expect(info.warn).toEqual([0, 1]);

    // Renombrar `total` dentro de la función no toca la global.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const b = ws.getAllBlocks(true).find((x: any) => x.type === 'py_name' && x.getFieldValue('NAME') === 'total' && x.getRootBlock().type === 'py_def');
      const opt = b.customContextMenu ? (() => { const o: any[] = []; b.customContextMenu(o); return o; })() : [];
      opt.find((o: any) => o.text.startsWith('Renombrar')).callback();
    });
    await page.locator('#ask-field').fill('resultado');
    await page.keyboard.press('Enter');
    await settle(150);
    expect(await text()).toBe('total = 0\n\n\ndef f(n):\n    resultado = n\n    return resultado\n\n\nprint(f(total))\n');
    // Los bloques también cambian (antes quedaban con el nombre viejo).
    await settle();
    const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
    expect(snap.blocks).toBe(snap.text);
    expect(consoleErrors).toEqual([]);
  });

  it('persistencia (SPEC §2.6, §6.2): texto, historial y layout sobreviven a una recarga', async () => {
    const src = 'x = 1\nprint(x)\n\n\ndef f():\n    pass\n';
    await page.evaluate((x) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
    }, src);
    await settle();
    // Mover la pila de la función a un lugar propio (sigue debajo del código en orden vertical).
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const def = ws.getTopBlocks(true).find((b: any) => b.type === 'py_def');
      def.moveTo(new Blockly.utils.Coordinate(777, 900));
    });
    await page.waitForTimeout(2600);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
    expect(await text()).toBe(src);
    const pos = await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const def = ws.getTopBlocks(true).find((b: any) => b.type === 'py_def');
      const p = def.getRelativeToSurfaceXY();
      return [Math.round(p.x), Math.round(p.y)];
    });
    expect(pos).toEqual([777, 900]);
    const versions = await page.evaluate(async () => ((await (window as any).__hijitus.versions()) as { text: string }[]).map((v) => v.text));
    expect(versions.at(-1)).toBe(src);
    expect(versions.length).toBeLessThanOrEqual(50);
    expect(consoleErrors).toEqual([]);
  });

  it('más de 1000 líneas: los bloques no se actualizan solos y se ofrece sincronizar (§6.2)', async () => {
    const big = Array.from({ length: 1100 }, (_, i) => `v${i} = ${i}`).join('\n') + '\n';
    await page.evaluate((t) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } });
    }, big);
    await settle();
    expect(await page.evaluate(() => (window as any).__hijitus.blocksStale())).toBe(true);
    expect(await page.locator('#manual-sync').isVisible()).toBe(true);
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(true);
    expect(await page.locator('#status').innerText()).toContain('más de 1000 líneas');
    await page.click('#manual-sync');
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
    expect(await page.evaluate(() => (window as any).__hijitus.blocksStale())).toBe(false);
    expect(await page.evaluate(() => (window as any).__hijitus.ws.getTopBlocks(true)[0].type)).toBe('py_assign');
    // De vuelta a un programa chico: la sincronización en vivo vuelve sola.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x = 1\n' } });
    });
    await settle();
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
    expect(await page.evaluate(() => (window as any).__hijitus.blocksStale())).toBe(false);
    expect(await page.locator('#manual-sync').isVisible()).toBe(false);
  });

  it('f-strings con campos simples tienen bloque propio y se editan desde el bloque (§1.1)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'nombre = "Ana"\nprint(f"Hola {nombre}!")\n' } });
    });
    await settle();
    expect(await blockTypes()).toContain('py_fstring');
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      ws.getAllBlocks(true).find((b: any) => b.type === 'py_fstring').setFieldValue('Chau ', 'T0');
    });
    await settle(100);
    expect(await text()).toBe('nombre = "Ana"\nprint(f"Chau {nombre}!")\n');
  });

  it('bloque opaco: código coloreado, editor CodeMirror y conversión al subconjunto (§1.3)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'x: int = 3  # anotación\nprint(x)\n' } });
    });
    await settle();
    expect(await blockTypes()).toContain('py_opaque_stmt');
    // El comentario final va como ícono del bloque; en el código, int es builtin y 3 número.
    expect(await page.locator('#blocks .hijitus-code .hz-fn').first().textContent()).toBe('int');
    expect(await page.locator('#blocks .hijitus-code .hz-num').first().textContent()).toBe('3');
    // Clic en el campo: se abre el mini editor.
    await page.locator('#blocks .hijitus-code').first().click();
    const editor = page.locator('.hijitus-code-editor .cm-content');
    await editor.waitFor({ state: 'visible' });
    expect(await page.locator('.hijitus-code-editor .ͼ1, .hijitus-code-editor .cm-line').count()).toBeGreaterThan(0);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('x = 4');
    await page.keyboard.press('Control+Enter');
    // El texto editado entra en el subconjunto: pasa a ser un bloque de asignación.
    expect(await textContains('x = 4')).toBe('x = 4  # anotación\nprint(x)\n');
    await settle();
    expect(await blockTypes()).not.toContain('py_opaque_stmt');
    expect(await blockTypes()).toContain('py_assign');
  });

  it('comprensiones, métodos cualesquiera y f-strings con expresiones tienen bloque (M04)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: 'xs = [3, 1]\nys = [x * 2 for x in xs if x]\nt.forward(10)\nprint(f"{len(xs)} y {xs[0] + 1}")\n' },
      });
    });
    await settle();
    const types = await blockTypes();
    expect(types).not.toContain('py_opaque_stmt');
    expect(types).not.toContain('py_opaque_expr');
    expect(types).toContain('py_listcomp');
    // Un método fuera del menú se muestra y queda entre las opciones; elegir otro cambia el texto.
    const opts = await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const m = ws.getAllBlocks(true).find((b: any) => b.type === 'py_method');
      const f = m.getField('METHOD');
      const out = { text: f.getText() as string, options: f.getOptions().map((o: any) => o[1]) as string[] };
      f.setValue('append');
      return out;
    });
    expect(opts.text).toBe('forward');
    expect(opts.options).toContain('forward');
    expect(opts.options).toContain('lower');
    expect(await textContains('t.append(10)\n')).toContain('t.append(10)\n');
    // Quitar el if de la comprensión desde su menú (la forma del bloque).
    await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const lc = ws.getAllBlocks(true).find((b: any) => b.type === 'py_listcomp');
      lc.loadExtraState({ ...lc.saveExtraState(), cond: false });
      ws.fireChangeListener?.(new (window as any).__hijitus.Blockly.Events.BlockChange(lc, 'mutation', null, '', ''));
    });
    expect(await textContains('ys = [x * 2 for x in xs]\n')).toContain('ys = [x * 2 for x in xs]\n');
  });

  it('editar un número en el texto destella solo su bloque (M06)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'a = 1\nb = 2\nprint(a + b)\n' } });
    });
    await settle(1200); // el destello de la carga ya se apagó
    const flashed = async () => {
      await page.waitForSelector('#blocks .hijitus-destello', { timeout: 3000 });
      return page.evaluate(() => {
        const { ws } = (window as any).__hijitus;
        return [...document.querySelectorAll('#blocks .hijitus-destello')].map((g) => {
          const b = ws.getBlockById(g.getAttribute('data-id'));
          return { type: b.type as string, value: b.getFieldValue('RAW') as string | null, animation: getComputedStyle(g.querySelector(':scope > .blocklyPath')!).animationName };
        });
      });
    };
    await setText('b = 2', 'b = 7');
    expect(await flashed()).toEqual([{ type: 'py_number', value: '7', animation: 'hijitus-destello' }]);
    // La clase se va sola.
    await page.waitForFunction(() => !document.querySelector('#blocks .hijitus-destello'), null, { timeout: 3000 });
    // Sin movimiento: la marca está, pero sin animación.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await setText('a = 1', 'a = 5');
      expect(await flashed()).toEqual([{ type: 'py_number', value: '5', animation: 'none' }]);
    } finally {
      await page.emulateMedia({ reducedMotion: null });
    }
  });

  it('el tooltip de un opaco dice por qué no tiene bloque (M05)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'with open("datos.txt") as f:\n    pass\n\ndoble = lambda x: 2 * x\n' } });
    });
    await settle();
    const tips = () =>
      page.evaluate(() => {
        const { ws, Blockly } = (window as any).__hijitus;
        const tip = (type: string) => Blockly.Tooltip.getTooltipOfObject(ws.getAllBlocks(true).find((b: any) => b.type === type)) as string;
        return { stmt: tip('py_opaque_stmt'), expr: tip('py_opaque_expr') };
      });
    let t = await tips();
    expect(t.stmt).toMatch(/^Sin bloque: `with` no tiene bloque\./);
    expect(t.expr).toMatch(/^Sin bloque: `lambda` no tiene bloque\./);
    // Otro motivo con el mismo bloque: el tooltip se actualiza.
    await setText('lambda x: 2 * x', '{2 * x for x in xs}');
    await settle();
    t = await tips();
    expect(t.expr).toMatch(/^Sin bloque: los conjuntos por comprensión no tienen bloque\./);
  });

  it('Formatear aplica ruff format a pedido y se puede deshacer (§2.2)', async () => {
    const messy = "x=[1,2 ,3]\ndef f( a ):\n  return a*2\nprint( f(x [0]) )\n";
    await page.evaluate((t) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } });
    }, messy);
    await settle();
    await page.click('#format');
    await page.waitForFunction(() => !document.getElementById('format')!.hasAttribute('aria-busy'), null, { timeout: 60_000 });
    expect(await text()).toBe('x = [1, 2, 3]\n\n\ndef f(a):\n    return a * 2\n\n\nprint(f(x[0]))\n');
    await settle();
    expect(await blockTypes()).toContain('py_def');
    // Ctrl+Z en el editor vuelve al texto anterior.
    await page.locator('#editor-panel .cm-content').click();
    await page.keyboard.press('Control+z');
    expect(await text()).toBe(messy);
    // Con errores de sintaxis no formatea y lo dice.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'if x\n' } });
    });
    await page.click('#format');
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.includes('No se puede formatear'));
  });

  it('valores por defecto: se ven y se editan en el bloque de la función (v2)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'def f(a, b=2):\n    return a + b\n' } });
    });
    await settle();
    const ok = await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const def = ws.getAllBlocks(true).find((b: any) => b.type === 'py_def');
      const d = def.getInputTargetBlock('D1');
      d.setFieldValue('3', 'RAW');
      return def.getInput('D0') === null && d.type === 'py_number';
    });
    expect(ok).toBe(true);
    await settle(100);
    expect(await text()).toBe('def f(a, b=3):\n    return a + b\n');
    // Desde el menú: un valor por defecto más (sufijo) agrega un hueco ___.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const def = ws.getAllBlocks(true).find((b: any) => b.type === 'py_def');
      const opts: any[] = [];
      def.customContextMenu(opts);
      opts.find((o) => o.text === '＋ valor por defecto').callback();
    });
    await settle(100);
    expect(await text()).toBe('def f(a=___, b=3):\n    return a + b\n');
  });

  it('mover el cursor en el texto marca el bloque sin sacarle el foco al editor', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'a = 1\nb = 2\nprint(a + b)\n' } });
    });
    await settle();
    const focused = () => page.evaluate(() => document.activeElement?.classList.contains('cm-content') ?? false);
    await page.click('#text .cm-line >> nth=1');
    expect(await focused()).toBe(true);
    expect(await page.locator('#blocks .blocklySelected').count()).toBe(1);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe(true);
    // Una edición que recrea bloques tampoco le saca el foco.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, insert: 'c = 3\n' }, userEvent: 'input.type' });
    });
    await settle();
    expect(await focused()).toBe(true);
    expect(await page.locator('#blocks .blocklySelected').count()).toBe(1);
  });

  it('un ___ escrito a mano lleva el aviso de identificador reservado; el de los bloques no (§2.5)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'def f(a, b=3):\n    return a + b\n' } });
    });
    await settle();
    // Un hueco que crean los bloques: sin aviso.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const def = ws.getAllBlocks(true).find((b: any) => b.type === 'py_def');
      const opts: any[] = [];
      def.customContextMenu(opts);
      opts.find((o) => o.text === '＋ valor por defecto').callback();
    });
    await settle();
    expect(await text()).toBe('def f(a=___, b=3):\n    return a + b\n');
    expect(await page.locator('.cm-reserved').count()).toBe(0);
    await setText('return a + b', 'return a + ___');
    await settle();
    expect(await page.locator('.cm-reserved').allInnerTexts()).toEqual(['___']);
    expect(await page.locator('#status').innerText()).toContain('identificador reservado');
    // En los bloques es un hueco vacío, como el que emiten ellos.
    expect(await text()).toBe('def f(a=___, b=3):\n    return a + ___\n');
    await setText('return a + ___', 'return a + b');
    await settle();
    expect(await page.locator('.cm-reserved').count()).toBe(0);
    expect(await page.locator('#status').innerText()).not.toContain('identificador reservado');
  });

  it('try/except con bloque propio: se edita desde el menú (v2)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'try:\n    x = int("a")\nexcept ValueError as e:\n    x = 0\n' } });
    });
    await settle();
    expect(await blockTypes()).toContain('py_try');
    expect(await blockTypes()).not.toContain('py_opaque_stmt');
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const t = ws.getAllBlocks(true).find((b: any) => b.type === 'py_try');
      const opts: any[] = [];
      t.customContextMenu(opts);
      opts.find((o) => o.text === '＋ finally').callback();
    });
    await settle(100);
    expect(await text()).toBe('try:\n    x = int("a")\nexcept ValueError as e:\n    x = 0\nfinally:\n    ...\n');
  });

  it('caché de pilas: ediciones en distintas pilas y movimientos mantienen texto y bloques iguales (§6.1)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({
        changes: {
          from: 0,
          to: v.state.doc.length,
          insert: 'a = 1\nb = 2\n\n\ndef f(x):\n    return x + 3\n\n\nc = f(4)\nprint(c)\n',
        },
      });
    });
    await settle();
    const edit = (from: string, to: string) =>
      page.evaluate(
        ([a, b]) => {
          const ws = (window as any).__hijitus.ws;
          const n = ws.getAllBlocks(true).find((x: any) => x.type === 'py_number' && x.getFieldValue('RAW') === a);
          n.setFieldValue(b, 'RAW');
        },
        [from, to] as const,
      );
    const same = async () => {
      await settle(150);
      const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
      expect(snap.blocks).toBe(snap.text);
    };
    await edit('1', '10');
    await same();
    await edit('3', '30');
    await same();
    await edit('4', '40');
    await same();
    expect(await text()).toBe('a = 10\nb = 2\n\n\ndef f(x):\n    return x + 30\n\n\nc = f(40)\nprint(c)\n');
    // Un movimiento ensucia todo; después, otra edición de campo.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const b2 = ws.getAllBlocks(true).find((x: any) => x.type === 'py_number' && x.getFieldValue('RAW') === '2').getSurroundParent() ?? null;
      const stmt = ws.getAllBlocks(true).find((x: any) => x.type === 'py_assign' && x.getInputTargetBlock('VALUE')?.getFieldValue('RAW') === '2');
      let last = ws.getTopBlocks(true).at(-1);
      while (last.getNextBlock()) last = last.getNextBlock();
      stmt.unplug(true);
      last.nextConnection.connect(stmt.previousConnection);
      void b2;
    });
    await same();
    await edit('10', '11');
    await same();
    expect(await text()).toBe('a = 11\n\n\ndef f(x):\n    return x + 30\n\n\nc = f(40)\nprint(c)\nb = 2\n');
  });

  it('editar solo un campo en el texto actualiza el bloque en el lugar, sin recrearlo (§6.1)', async () => {
    const set = (t: string) =>
      page.evaluate((x) => {
        const v = (window as any).__hijitus.view;
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
      }, t);
    await set('def f(a):\n    total = a + 1\n    return total\n\n\nx = f(2)\n');
    await settle();
    const idOf = () => page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(true).find((b: any) => b.type === 'py_assign').id);
    const before = await idOf();
    for (const t of [
      'def f(a):\n    total = a + 5\n    return total\n\n\nx = f(2)\n', // número
      'def f(a):\n    total = a * 5\n    return total\n\n\nx = f(2)\n', // operador
      'def f(a):\n    suma = a * 5\n    return total\n\n\nx = f(2)\n', // nombre
    ]) {
      await set(t);
      await settle();
      const st = await page.evaluate(() => (window as any).__hijitus.stats());
      expect(st.created).toBe(0);
      expect(st.patched).toBeGreaterThanOrEqual(1);
      expect(await idOf()).toBe(before);
      const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
      expect(snap.blocks).toBe(snap.text);
    }
  });

  it('el límite del watchdog se elige por sesión y rige en la próxima ejecución (§5)', async () => {
    // Se elige en Ver › Configuración (Ctrl+,).
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+Comma');
    await page.waitForSelector('#ask-dialog[open] #pref-limite');
    await page.selectOption('#pref-limite', '0');
    await page.click('#ask-ok');
    await page.waitForFunction(() => sessionStorage.getItem('hijitus-watchdog') === '0');
    const secs = await page.evaluate(async () => {
      const w = window as any;
      const rt = await w.__hijitus.runtimePromise;
      return rt.watchdogSeconds;
    });
    expect(secs).toBe(0);
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Control+Comma');
    await page.waitForSelector('#ask-dialog[open] #pref-limite');
    expect(await page.inputValue('#pref-limite')).toBe('0');
    await page.selectOption('#pref-limite', '10');
    await page.click('#ask-ok');
    await page.waitForSelector('#ask-dialog', { state: 'hidden' });
  });

  it('abrir y descargar un .py (se agrega al proyecto y se descarga con su nombre)', async () => {
    const src = 'for i in range(3):\r\n    print(i)\r\n';
    await page.setInputFiles('#open', { name: 'otro.py', mimeType: 'text/x-python', buffer: Buffer.from(src) });
    await settle();
    expect(await text()).toBe('for i in range(3):\n    print(i)\n');
    expect(await blockTypes()).toContain('py_for');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
    expect(download.suggestedFilename()).toBe('otro.py');
    const path = await download.path();
    // Con la fecha y la hora de la descarga arriba; el texto del editor no cambia.
    expect(readFileSync(path, 'utf8')).toMatch(/^# Descargado de hijitus: \d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(UTC[+-]\d\d:\d\d\)\nfor i in range\(3\):\n {4}print\(i\)\n$/);
    expect(await text()).toBe('for i in range(3):\n    print(i)\n');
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

    // Un error de sangría (Tree-sitter no lo marca; lo detecta lint.ts) también.
    await setText('    pass', 'pass');
    await settle(900);
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(true);
    expect(await page.locator('#status').innerText()).toContain('Falta el bloque');
    await setText('pass', '    pass');
    await settle();
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
    expect(consoleErrors).toEqual([]);
  });

  it('avisos estáticos suaves en editor y bloques, silenciables desde Configuración (M139)', async () => {
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({
        changes: {
          from: 0,
          to: v.state.doc.length,
          insert: 'def f():\n    sobra = 1\n    list = [2]\n    return list\n    muerto = 3\n',
        },
      });
    });
    await settle();
    const kinds = await page.evaluate(() => [...document.querySelectorAll('.cm-soft-warn')].map((el) => el.getAttribute('data-warn-kind')));
    expect(kinds).toContain('unused-var');
    expect(kinds).toContain('shadow-builtin');
    expect(kinds).toContain('unreachable');
    expect(await page.locator('#blocks .hijitus-soft-warn').count()).toBeGreaterThanOrEqual(2);

    // Silenciar desde Configuración: desaparecen en texto y bloques.
    await page.click('#ab-config');
    await page.waitForSelector('#pref-avisos-estaticos');
    await page.uncheck('#pref-avisos-estaticos');
    await page.click('dialog[open] button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('.cm-soft-warn').length === 0, null, { timeout: 3000 });
    expect(await page.locator('#blocks .hijitus-soft-warn').count()).toBe(0);

    // Volver a activar para no alterar las demás pruebas.
    await page.click('#ab-config');
    await page.waitForSelector('#pref-avisos-estaticos');
    await page.check('#pref-avisos-estaticos');
    await page.click('dialog[open] button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('.cm-soft-warn').length > 0, null, { timeout: 3000 });
    expect(consoleErrors).toEqual([]);
  });

  it('correcciones rápidas con Ctrl+. aplican y se deshacen en un paso (M140)', async () => {
    const setDoc = async (src: string, cursor: number) => {
      await page.evaluate(
        ({ s, pos }) => {
          const v = (window as any).__hijitus.view;
          v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: s }, selection: { anchor: pos } });
          v.focus();
        },
        { s: src, pos: cursor },
      );
      await settle();
    };

    // 1) Falta `:`
    await setDoc('if True\n    print(1)\n', 4);
    await page.keyboard.press('Control+.');
    await page.waitForSelector('#quickfix-menu button[data-fix-id="add-colon"]');
    await page.click('#quickfix-menu button[data-fix-id="add-colon"]');
    expect(await text()).toBe('if True:\n    print(1)\n');
    await page.keyboard.press('Control+z');
    expect(await text()).toBe('if True\n    print(1)\n');

    // 2) `=` en vez de `==`
    await setDoc('x = 1\nif x = 1:\n    print(x)\n', 11);
    await page.keyboard.press('Control+.');
    await page.waitForSelector('#quickfix-menu button[data-fix-id="assign-to-eq"]');
    await page.click('#quickfix-menu button[data-fix-id="assign-to-eq"]');
    expect(await text()).toBe('x = 1\nif x == 1:\n    print(x)\n');

    // 3) Paréntesis sin cerrar
    await setDoc('print(1 + 2\n', 5);
    await page.keyboard.press('Control+.');
    await page.waitForSelector('#quickfix-menu button[data-fix-id="close-delim"]');
    await page.click('#quickfix-menu button[data-fix-id="close-delim"]');
    expect(await text()).toBe('print(1 + 2)\n');

    // 4) Renombrar builtin sombreado en todo su ámbito
    await setDoc('list = [1, 2]\nprint(list)\n', 2);
    await page.keyboard.press('Control+.');
    await page.waitForSelector('#quickfix-menu button[data-fix-id^="rename-builtin:"]');
    await page.click('#quickfix-menu button[data-fix-id^="rename-builtin:"]');
    expect(await text()).toBe('mi_list = [1, 2]\nprint(mi_list)\n');
    await settle();
    expect(await page.locator('.cm-soft-warn[data-warn-kind="shadow-builtin"]').count()).toBe(0);
    expect(consoleErrors).toEqual([]);
  });
});
