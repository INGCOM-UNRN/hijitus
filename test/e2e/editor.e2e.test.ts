/**
 * Comandos del editor de texto por sentencia (M51–M54, M60): cada uno es un
 * solo paso de deshacer y los bloques quedan iguales al texto.
 */
import { BROWSER, launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const textIs = (want: string) =>
  page.waitForFunction((w) => (window as any).__hijitus.view.state.doc.toString() === w, want, { timeout: 5000 }).catch(async () => {
    expect(await text()).toBe(want);
  });

/** Carga `src`, espera los bloques y deja el cursor en `at` (la primera aparición). */
async function load(src: string, at: string) {
  await page.evaluate(
    ([s, a]) => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: s } });
      v.focus();
      v.dispatch({ selection: { anchor: s!.indexOf(a!) } });
    },
    [src, at],
  );
  await synced();
}

/** Texto y bloques al día: el modelo del lienzo es el del texto. */
async function synced() {
  await page.waitForFunction(() => {
    const h = (window as any).__hijitus;
    const st = h.syncState();
    return st.texto === 'al-dia' && st.bloques === 'al-dia' && !st.reparseo && document.getElementById('status')!.textContent!.startsWith('Sincronizado');
  });
  await page.waitForTimeout(400);
  await page.waitForFunction(() => (window as any).__hijitus.syncState().texto === 'al-dia');
  const snap = await page.evaluate(() => (window as any).__hijitus.snapshot());
  expect(snap.blocks).toBe(snap.text);
}

const blockOf = (type: string, nth = 0) =>
  page.evaluate(
    ([t, n]) => {
      const b = (window as any).__hijitus.ws.getAllBlocks(true).filter((x: any) => x.type === t)[n as number];
      return b ? { id: b.id as string, enabled: b.isEnabled() as boolean } : null;
    },
    [type, nth] as const,
  );
const undoDepth = () => page.evaluate(() => (window as any).__hijitus.history.depth()[0] as number);

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('editor de texto por sentencia', () => {
  it('Ctrl+Shift+/ convierte un if en borrador y lo vuelve, con el mismo bloque (M51)', async () => {
    const SRC = 'x = 1\nif x:\n    s = """uno\n  dos"""\n    print(s)\ny = 2\n';
    await load(SRC, 'if x');
    const before = (await blockOf('py_if'))!;
    expect(before.enabled).toBe(true);
    const depth = await undoDepth();
    await page.keyboard.press('Control+Shift+/');
    await textIs('x = 1\n# [borrador] if x:\n# [borrador]     s = """uno\n# [borrador]   dos"""\n# [borrador]     print(s)\ny = 2\n');
    await synced();
    expect(await undoDepth()).toBe(depth + 1);
    expect(await blockOf('py_if')).toEqual({ id: before.id, enabled: false });
    // Ctrl+Alt+D es el mismo comando (en español, / ya lleva Shift).
    await page.keyboard.press('Control+Alt+d');
    await textIs(SRC);
    await synced();
    expect(await blockOf('py_if')).toEqual({ id: before.id, enabled: true });
  });

  it('Alt+↑ en la cabecera de un for lo sube entero por encima de un def, con su breakpoint y su bloque (M52)', async () => {
    await load('def f():\n    return 1\n\nfor i in range(3):\n    print(i)\n', 'for');
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(5));
    const forId = (await blockOf('py_for'))!.id;
    await page.keyboard.press('Alt+ArrowUp');
    await textIs('for i in range(3):\n    print(i)\n\ndef f():\n    return 1\n');
    await synced();
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([2]);
    expect((await blockOf('py_for'))!.id).toBe(forId);
    // En una sentencia simple, Alt+↓ sigue moviendo la línea.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('return') } });
    });
    await page.keyboard.press('Alt+ArrowUp');
    await textIs('for i in range(3):\n    print(i)\n\n    return 1\ndef f():\n');
    await page.keyboard.press('Control+z');
    await textIs('for i in range(3):\n    print(i)\n\ndef f():\n    return 1\n');
  });

  it('Alt+Shift+↓ duplica un while con su cuerpo: dos bloques, un paso de deshacer (M53)', async () => {
    const SRC = 'n = 3\nwhile n > 0:\n    n -= 1\n';
    await load(SRC, 'while');
    await page.keyboard.press('Alt+Shift+ArrowDown');
    await textIs('n = 3\nwhile n > 0:\n    n -= 1\nwhile n > 0:\n    n -= 1\n');
    await synced();
    const a = await blockOf('py_while', 0);
    const b = await blockOf('py_while', 1);
    expect(a && b && a.id !== b.id).toBe(true);
    await page.keyboard.press('Control+z');
    await textIs(SRC);
  });

  it('Tab salta entre los huecos ___ del texto (no los de strings ni comentarios) y del lienzo (M54)', async () => {
    const SRC = 'x = ___\ns = "___"  # ___\nprint(___)\n';
    await load(SRC, 'x');
    const sel = () => page.evaluate(() => {
      const s = (window as any).__hijitus.view.state.selection.main;
      return [s.from, s.to];
    });
    await page.keyboard.press('Tab');
    expect(await sel()).toEqual([4, 7]);
    await page.keyboard.press('Tab');
    expect(await sel()).toEqual([SRC.indexOf('print(') + 6, SRC.indexOf('print(') + 9]);
    await page.keyboard.press('Tab');
    expect(await sel()).toEqual([4, 7]);
    await page.keyboard.press('Shift+Tab');
    expect(await sel()).toEqual([SRC.indexOf('print(') + 6, SRC.indexOf('print(') + 9]);
    expect(await text()).toBe(SRC);
    // En el lienzo: del bloque de la asignación a su entrada vacía, y de ahí a la del print.
    const focused = () =>
      page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const { Blockly } = (window as any).__hijitus;
        const n = Blockly.getFocusManager().getFocusedNode();
        return n instanceof Blockly.RenderedConnection ? `conexión de ${n.getSourceBlock().type}` : String(n?.constructor?.name);
      });
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      Blockly.getFocusManager().focusNode(ws.getAllBlocks(true).find((b: any) => b.type === 'py_assign'));
    });
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('conexión de py_assign');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('conexión de py_call');
    await page.keyboard.press('Shift+Tab');
    expect(await focused()).toBe('conexión de py_assign');
  });

  it('sin huecos, Tab no toca el texto', async () => {
    await load('x = 1\n', 'x');
    await page.keyboard.press('Tab');
    expect(await text()).toBe('x = 1\n');
  });

  it('guías de sangría y aviso de tabs y espacios mezclados, con conversión en un paso (M55)', async () => {
    const SRC = 'def f():\n    return 1\n\ndef g(x):\n\tif x:\n\t\treturn 2\n\treturn 3\n';
    await load(SRC, 'def f');
    const guides = await page.evaluate(() => (window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-indent-guides').length);
    expect(guides).toBe(4);
    expect(await page.evaluate(() => getComputedStyle((window as any).__hijitus.view.contentDOM).getPropertyValue('--indent-cols'))).toBe('4');
    const warn = page.locator('#indent-warn');
    expect(await warn.isVisible()).toBe(true);
    expect(await warn.locator('button').textContent()).toBe('Convertir todo a 4 espacios');
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(6));
    const depth = await undoDepth();
    await warn.locator('button').click();
    await textIs('def f():\n    return 1\n\ndef g(x):\n    if x:\n        return 2\n    return 3\n');
    expect(await undoDepth()).toBe(depth + 1);
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([6]);
    await synced();
    expect(await warn.isVisible()).toBe(false);
  });

  it('Enter después de `:` sangra con la unidad del archivo, no con la de CodeMirror', async () => {
    for (const [src, unit] of [
      ['def f():\n    return 1\n\nif x:', '    '],
      ['def f():\n  return 1\n\nif x:', '  '],
      ['def f():\n\treturn 1\n\nif x:', '\t'],
      ['if x:', '    '],
    ] as const) {
      // Sin esperar la sincronización: `if x:` sin cuerpo es un error de sintaxis.
      await page.evaluate((t) => {
        const v = (window as any).__hijitus.view;
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: t.length } });
        v.focus();
      }, src);
      await page.keyboard.press('Enter');
      await textIs(src + '\n' + unit);
    }
  });

  it('plegar en el texto colapsa el bloque y colapsar el bloque pliega el texto (M56)', async () => {
    await load('def f(x):\n    y = x * 2\n    return y\n\nprint(f(1))\n', 'def');
    const collapsed = () =>
      page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(true).find((b: any) => b.type === 'py_def').isCollapsed() as boolean);
    const placeholders = () => page.evaluate(() => (window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-foldPlaceholder').length);
    await page.keyboard.press('Control+Shift+BracketLeft');
    expect(await placeholders()).toBe(1);
    await page.waitForFunction(() => (window as any).__hijitus.ws.getAllBlocks(true).find((b: any) => b.type === 'py_def').isCollapsed());
    // Editar otra parte no despliega nada, en ninguna de las dos vistas.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      const i = v.state.doc.toString().indexOf('f(1)');
      v.dispatch({ changes: { from: i + 2, to: i + 3, insert: '2' } });
    });
    await synced();
    expect(await placeholders()).toBe(1);
    expect(await collapsed()).toBe(true);
    // Desde el lienzo: expandir despliega el texto, y colapsar lo vuelve a plegar.
    const setCollapsed = (on: boolean) =>
      page.evaluate((c) => (window as any).__hijitus.ws.getAllBlocks(true).find((b: any) => b.type === 'py_def').setCollapsed(c), on);
    await setCollapsed(false);
    await page.waitForFunction(() => (window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-foldPlaceholder').length === 0);
    await setCollapsed(true);
    await page.waitForFunction(() => (window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-foldPlaceholder').length === 1);
    expect(await text()).toBe('def f(x):\n    y = x * 2\n    return y\n\nprint(f(2))\n');
    // Desplegar en el texto expande el bloque.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.focus();
      v.dispatch({ selection: { anchor: 0 } });
    });
    await page.keyboard.press('Control+Shift+BracketRight');
    await page.waitForFunction(() => !(window as any).__hijitus.ws.getAllBlocks(true).find((b: any) => b.type === 'py_def').isCollapsed());
    expect(await placeholders()).toBe(0);
  });

  it('F12 y Ctrl+clic van a la definición del ámbito, en el texto y en el lienzo (M57)', async () => {
    const SRC = 'x = 1\n\n\ndef f():\n    x = 2\n    return x\n\n\nprint(f(), x, nada)\n';
    await load(SRC, 'return x');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('return x') + 7 } });
    });
    const sel = () => page.evaluate(() => (({ from, to }) => [from, to])((window as any).__hijitus.view.state.selection.main));
    await page.keyboard.press('F12');
    // La x local de f, no la global.
    expect(await sel()).toEqual([SRC.indexOf('x = 2'), SRC.indexOf('x = 2') + 1]);
    // Ctrl+clic sobre la f de la llamada va al def.
    const box = await page.evaluate((i) => {
      const v = (window as any).__hijitus.view;
      const r = v.coordsAtPos(i);
      return { x: (r.left + r.right) / 2 + 2, y: (r.top + r.bottom) / 2 };
    }, SRC.indexOf('f(),'));
    await page.keyboard.down('Control');
    await page.mouse.click(box.x, box.y);
    await page.keyboard.up('Control');
    expect(await sel()).toEqual([SRC.indexOf('f():'), SRC.indexOf('f():') + 1]);
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.selection.ranges.length)).toBe(1);
    // Un nombre sin definición avisa en la barra de estado.
    await page.evaluate((i) => (window as any).__hijitus.view.dispatch({ selection: { anchor: i } }), SRC.indexOf('nada'));
    await page.keyboard.press('F12');
    expect(await page.locator('#status').textContent()).toContain('«nada» no está definido en este programa');
    // En el lienzo: F12 sobre el bloque de la variable x del print lleva al bloque de la asignación global.
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const call = ws.getAllBlocks(true).find((b: any) => b.type === 'py_call' && b.getFieldValue('CALLEE') === 'print');
      const x = call.getDescendants(true).find((b: any) => b.type === 'py_name' && b.getFieldValue('NAME') === 'x');
      Blockly.getFocusManager().focusNode(x);
    });
    await page.keyboard.press('F12');
    const focused = await page.evaluate(() => {
      const { Blockly, ws } = (window as any).__hijitus;
      const n = Blockly.getFocusManager().getFocusedNode();
      return n === ws.getTopBlocks(true)[0] ? 'primera sentencia' : String(n?.type);
    });
    expect(focused).toBe('primera sentencia');
    // El texto va a la definición (después, con el foco en el bloque, puede quedar seleccionada su sentencia).
    expect((await sel())[0]).toBe(0);
  });

  it('las apariciones resaltadas son las del ámbito del nombre, también en los bloques (M58)', async () => {
    const SRC = 'def f():\n    x = 1\n    return x\n\n\ndef g():\n    x = 2\n    return x\n';
    await load(SRC, 'return x');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('return x') + 7 } });
    });
    await page.waitForFunction(() => (window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-name-occurrence').length > 0);
    const marks = await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      return [...(window as any).__hijitus.view.contentDOM.querySelectorAll('.cm-name-occurrence')].map((e) => v.state.doc.lineAt(v.posAtDOM(e)).number);
    });
    expect(marks).toEqual([2, 3]);
    // En el lienzo, los campos x de f (la asignación y el return), no los de g.
    const fields = await page.evaluate(() => document.querySelectorAll('#blocks .hijitus-name-occurrence').length);
    expect(fields).toBe(2);
  });

  it('F2 renombra en el ámbito, pide confirmación si el nombre choca, y es un paso de deshacer (M59)', async () => {
    const SRC = 'x = 1\ny = 0\n\n\ndef f(a):\n    x = a\n    return [x for x in range(x)]\n\n\nprint(f(x), x)\n';
    await load(SRC, 'x = a');
    const depth = await undoDepth();
    await page.keyboard.press('F2');
    await page.locator('#ask-field').fill('total');
    await page.keyboard.press('Enter');
    // La x local y la del iterable de la comprensión cambian; la de adentro de la comprensión y las globales, no.
    await textIs('x = 1\ny = 0\n\n\ndef f(a):\n    total = a\n    return [x for x in range(total)]\n\n\nprint(f(x), x)\n');
    expect(await undoDepth()).toBe(depth + 1);
    await synced();
    // Un nombre que choca con otro visible pide confirmación; cancelar no cambia nada.
    await page.evaluate((i) => {
      const v = (window as any).__hijitus.view;
      v.focus();
      v.dispatch({ selection: { anchor: i } });
    }, SRC.indexOf('x = 1'));
    await page.keyboard.press('F2');
    await page.locator('#ask-field').fill('y');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('ask-title')!.textContent === '«y» ya existe');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    expect(await text()).toBe('x = 1\ny = 0\n\n\ndef f(a):\n    total = a\n    return [x for x in range(total)]\n\n\nprint(f(x), x)\n');
    await page.keyboard.press('Control+z');
    await textIs(SRC);
  });

  // Firefox no entrega los datos de un ClipboardEvent armado desde JavaScript
  // (getData da ''); un pegado real sí los trae.
  it.skipIf(BROWSER === 'firefox')('pegar con tabs dentro de un for con 4 espacios re-sangra lo pegado (M60)', async () => {
    await load('for i in range(4):\n    pass\n', 'for');
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      // Reemplaza `pass` (lo que sigue a la sangría de la línea).
      v.dispatch({ selection: { anchor: v.state.doc.line(2).from + 4, head: v.state.doc.line(2).to } });
      const dt = new DataTransfer();
      dt.setData('text/plain', '\tif i % 2:\n\t\tprint(i)');
      v.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await textIs('for i in range(4):\n    if i % 2:\n        print(i)\n');
    await synced();
    expect(errors).toEqual([]);
  });

  it('Shift+Enter envía la sentencia compuesta o selección a la terminal y avisa si está depurando (M71)', async () => {
    const SRC = 'for i in range(3):\n    print(i * 2)\n';
    await load(SRC, 'for');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    await page.keyboard.press('Shift+Enter');
    await page.waitForFunction(() => (document.getElementById('console-out')?.textContent ?? '').includes('4\n'));
    const out = await page.locator('#console-out').innerText();
    expect(out).toContain('0\n2\n4');

    // Durante una sesión de depuración, el atajo está deshabilitado y lo dice.
    await page.click('#btn-debug');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 60_000 });
    await page.evaluate(() => (window as any).__hijitus.view.focus());
    await page.keyboard.press('Shift+Enter');
    const consoleAfter = await page.locator('#console-out').innerText();
    expect(consoleAfter).toContain('durante una ejecución o depuración');
    await page.click('#btn-stop');
    await page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 60_000 });
    expect(errors).toEqual([]);
  }, 90_000);
});
