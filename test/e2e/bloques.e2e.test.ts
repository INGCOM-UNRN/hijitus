/**
 * Calidad de vida del editor de bloques (M61–M70): paleta, ediciones
 * estructurales desde el lienzo, esquema y navegación.
 */
import { readFileSync } from 'node:fs';
import { launchBrowser } from './browser.js';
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


/** Elige un ítem de un menú de la barra. */
async function menu(top: string, item: string) {
  await page.locator('#menubar [role="menuitem"]', { hasText: new RegExp(`^${top}$`) }).click();
  await page.locator('[role="menu"]:visible [role="menuitem"]', { hasText: item }).first().click();
}

/** Copia al lienzo el bloque `index` del flyout de la categoría `category` (como soltarlo). */
const dropFromCategory = (category: number, index: number) =>
  page.evaluate(
    ([c, i]) => {
      const { ws, Blockly } = (window as any).__hijitus;
      const tb = ws.getToolbox();
      tb.selectItemByPosition(c);
      const src = tb.getFlyout().getWorkspace().getTopBlocks(true)[i];
      const state = Blockly.serialization.blocks.save(src, { addCoordinates: false });
      tb.clearSelection();
      Blockly.serialization.blocks.append(state, ws);
    },
    [category, index] as const,
  );

/** Posición de cada categoría en la caja de herramientas. */
const CAT = { recientes: 0, control: 1, variables: 2, funciones: 5 } as const;

/** Los tipos de los bloques de arriba del flyout a la vista. */
const flyoutTypes = () =>
  page.evaluate(() =>
    ((window as any).__hijitus.ws.getToolbox().getFlyout().getWorkspace().getTopBlocks(true) as any[]).map((b) => b.type as string),
  );

describe('paleta', () => {
  it('buscar «lista» muestra los bloques de listas, y Enter agrega el primero (M61)', async () => {
    await load('', '');
    const field = page.locator('#palette-search');
    await field.fill('lista');
    await page.waitForFunction(() => (window as any).__hijitus.ws.getToolbox().getFlyout().isVisible());
    const types = await flyoutTypes();
    for (const t of ['py_list', 'py_listcomp', 'py_subscript', 'py_slice', 'py_method']) expect(types).toContain(t);
    expect(types).not.toContain('py_while');
    // Sin tildes ni mayúsculas, y con Enter el primero va al lienzo.
    await field.fill('');
    await field.pressSequentially('MIENTRAS');
    expect((await flyoutTypes())[0]).toBe('py_while');
    await field.press('Enter');
    await textIs('while ___:\n    ...\n');
    await synced();
    expect(await field.inputValue()).toBe('');
    expect(await page.evaluate(() => (window as any).__hijitus.ws.getToolbox().getFlyout().isVisible())).toBe(false);
    // Lo que no coincide con nada lo dice.
    await field.fill('zzz');
    expect(await flyoutTypes()).toEqual([]);
    await field.press('Escape');
    expect(await field.inputValue()).toBe('');
    expect(errors).toEqual([]);
  });


  it('los bloques preparados dan exactamente su texto (M63)', async () => {
    for (const [cat, want] of [
      [CAT.control, 'for x in range(___):\n    ...\n'],
      [CAT.variables, 'x = int(input("Ingresá un número: "))\n'],
      [CAT.funciones, 'print(___)\n'],
    ] as const) {
      await load('', '');
      await dropFromCategory(cat, 0);
      await textIs(want);
      await synced();
    }
  });

  it('el último bloque usado aparece primero en Recientes, también al recargar (M62)', async () => {
    await load('', '');
    await dropFromCategory(CAT.control, 2);
    await textIs('while ___:\n    ...\n');
    await synced();
    const recent = async () => {
      await page.evaluate((c) => (window as any).__hijitus.ws.getToolbox().selectItemByPosition(c), CAT.recientes);
      const t = await flyoutTypes();
      await page.evaluate(() => (window as any).__hijitus.ws.getToolbox().clearSelection());
      return t;
    };
    expect((await recent())[0]).toBe('py_while');
    // Lo que crea la sincronización (escribir en el texto) no cuenta.
    await load('if ___:\n    ...\n', '');
    expect((await recent())[0]).toBe('py_while');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'));
    expect((await recent())[0]).toBe('py_while');
    expect(errors).toEqual([]);
  });
});

describe('navegación en el lienzo', () => {
  it('el cursor del texto lleva el lienzo hasta un bloque fuera de la vista, y no lo mueve si ya se ve (M70)', async () => {
    const SRC = Array.from({ length: 80 }, (_, i) => `x${i} = ${i}`).join('\n') + '\n';
    await load(SRC, 'x0');
    const scroll = () => page.evaluate(() => [(window as any).__hijitus.ws.scrollX, (window as any).__hijitus.ws.scrollY]);
    const visible = (name: string) =>
      page.evaluate((n) => {
        const { ws } = (window as any).__hijitus;
        const b = ws.getAllBlocks(true).find((x: any) => x.type === 'py_assign' && x.getInputTargetBlock('T0')?.getFieldValue('NAME') === n);
        const r = b.getBoundingRectangleWithoutChildren();
        const v = ws.getMetricsManager().getViewMetrics(true);
        return r.top >= v.top && r.bottom <= v.top + v.height;
      }, name);
    expect(await visible('x79')).toBe(false);
    const goTo = (part: string) =>
      page.evaluate((p) => {
        const v = (window as any).__hijitus.view;
        v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf(p) } });
      }, part);
    await goTo('x79');
    await page.waitForTimeout(100);
    expect(await visible('x79')).toBe(true);
    // Otro bloque que ya se ve: el lienzo no se mueve.
    const before = await scroll();
    await goTo('x78');
    await page.waitForTimeout(100);
    expect(await scroll()).toEqual(before);
    // Mientras se arrastra un bloque, tampoco.
    const box = await page.evaluate(() => {
      const { ws } = (window as any).__hijitus;
      const b = ws.getAllBlocks(true).filter((x: any) => x.type === 'py_assign').at(-1);
      const r = b.getSvgRoot().getBoundingClientRect();
      return { x: r.left + 8, y: r.top + r.height / 2 };
    });
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 30, { steps: 5 });
    const during = await scroll();
    await goTo('x0');
    await page.waitForTimeout(100);
    expect(await scroll()).toEqual(during);
    await page.mouse.move(box.x, box.y, { steps: 5 });
    await page.mouse.up();
  });

  it('Ver › Enfocar la función actual colapsa las demás, y Expandir todo las abre (M69)', async () => {
    const SRC = 'def a():\n    return 1\n\n\ndef b():\n    return 2\n\n\ndef c():\n    return 3\n';
    await load(SRC, 'return 2');
    const collapsed = () =>
      page.evaluate(() =>
        (window as any).__hijitus.ws
          .getTopBlocks(true)
          .filter((x: any) => x.type === 'py_def')
          .map((x: any) => [x.getFieldValue('NAME'), x.isCollapsed()]),
      );
    await menu('Ver', 'Enfocar la función actual');
    await page.waitForFunction(() => (window as any).__hijitus.ws.getTopBlocks(true).filter((x: any) => x.isCollapsed()).length === 2);
    expect(await collapsed()).toEqual([
      ['a', true],
      ['b', false],
      ['c', true],
    ]);
    await menu('Ver', 'Expandir todo');
    await page.waitForFunction(() => (window as any).__hijitus.ws.getTopBlocks(true).every((x: any) => !x.isCollapsed()));
    expect(await text()).toBe(SRC);
    expect(errors).toEqual([]);
  });
});

/** Abre el menú del bloque `type` número `nth` (clic derecho en su borde izquierdo) y devuelve sus opciones. */
async function openBlockMenu(type: string, nth = 0): Promise<string[]> {
  const p = await page.evaluate(
    ([t, n]) => {
      const { ws } = (window as any).__hijitus;
      const b = ws.getAllBlocks(true).filter((x: any) => x.type === t)[n as number];
      ws.scrollBoundsIntoView(b.getBoundingRectangleWithoutChildren());
      const r = b.getSvgRoot().getBoundingClientRect();
      return { x: r.left + 6, y: r.top + 10 };
    },
    [type, nth] as const,
  );
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.locator('.blocklyContextMenu').waitFor({ state: 'visible' });
  return page.locator('.blocklyContextMenu .blocklyMenuItem').allInnerTexts();
}
const pickMenu = (item: string) => page.locator('.blocklyContextMenu .blocklyMenuItem', { hasText: item }).click();

describe('ediciones estructurales desde el lienzo', () => {
  it('Envolver en… pone las sentencias en un while con el hueco, en un paso de deshacer y con sus IDs (M65)', async () => {
    const SRC = 'a = 1\nb = 2\nc = 3\n';
    await load(SRC, 'a');
    const ids = [await blockOf('py_assign', 1), await blockOf('py_assign', 2)];
    const depth = await undoDepth();
    expect(await openBlockMenu('py_assign', 1)).toContain('Envolver en…');
    await pickMenu('Envolver en…');
    await page.locator('#wrap-kind').selectOption('while');
    await page.locator('#wrap-count').fill('2');
    await page.click('#ask-ok');
    await textIs('a = 1\nwhile ___:\n    b = 2\n    c = 3\n');
    await synced();
    expect(await undoDepth()).toBe(depth + 1);
    expect([await blockOf('py_assign', 1), await blockOf('py_assign', 2)]).toEqual(ids);
    // El hueco queda seleccionado en el texto.
    expect(await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      return v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);
    })).toBe('___');
    await page.evaluate(() => (window as any).__hijitus.history.undo());
    await textIs(SRC);
    await synced();
    expect(errors).toEqual([]);
  });

  it('Extraer a una función: el def antes, la llamada en su lugar, en un paso de deshacer; un return se rechaza (M67)', async () => {
    const SRC = 'a = 2\nb = 3\nc = a * b\nd = c + 1\nprint(c, d)\n';
    await load(SRC, 'a');
    const depth = await undoDepth();
    expect(await openBlockMenu('py_assign', 2)).toContain('Extraer a una función…');
    await pickMenu('Extraer a una función…');
    await page.locator('#extract-name').fill('calcular');
    await page.locator('#extract-count').fill('2');
    await page.click('#ask-ok');
    await textIs('a = 2\nb = 3\ndef calcular(a, b):\n    c = a * b\n    d = c + 1\n    return c, d\n\n\nc, d = calcular(a, b)\nprint(c, d)\n');
    await synced();
    expect(await undoDepth()).toBe(depth + 1);
    // Con un return en el tramo: lo dice en el diálogo y no cambia nada.
    const FN = 'def f():\n    x = 1\n    return x\n';
    await load(FN, 'x = 1');
    await openBlockMenu('py_assign');
    await pickMenu('Extraer a una función…');
    await page.locator('#extract-count').fill('2');
    await page.click('#ask-ok');
    expect(await page.locator('#ask-error').innerText()).toMatch(/return/);
    await page.keyboard.press('Escape');
    expect(await text()).toBe(FN);
    expect(errors).toEqual([]);
  });

  it('Quitar el for conserva el cuerpo, y no se ofrece en un if con else (M66)', async () => {
    await load('for i in range(3):\n    print(i)\nif i:\n    pass\nelse:\n    pass\n', 'for');
    const id = await blockOf('py_expr');
    const depth = await undoDepth();
    expect(await openBlockMenu('py_for')).toContain('Quitar el for (conservar el cuerpo)');
    await pickMenu('Quitar el for');
    await textIs('print(i)\nif i:\n    pass\nelse:\n    pass\n');
    await synced();
    expect(await blockOf('py_expr')).toEqual(id);
    expect(await undoDepth()).toBe(depth + 1);
    expect((await openBlockMenu('py_if')).some((t) => t.startsWith('Quitar el'))).toBe(false);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
});

describe('escribir en un hueco', () => {
  /** Posición en pantalla del hueco `input` del primer bloque `type`. */
  const holePoint = (type: string, input: string) =>
    page.evaluate(
      ([t, i]) => {
        const { ws, Blockly } = (window as any).__hijitus;
        const b = ws.getAllBlocks(true).find((x: any) => x.type === t);
        ws.scrollBoundsIntoView(b.getBoundingRectangleWithoutChildren());
        const c = b.getInput(i).connection;
        const p = Blockly.utils.svgMath.wsToScreenCoordinates(ws, new Blockly.utils.Coordinate(c.x + 14, c.y));
        return { x: p.x, y: p.y };
      },
      [type, input] as const,
    );

  it('doble clic en un hueco vacío: la expresión se vuelve bloques, en un paso de deshacer (M64)', async () => {
    await load('while ___:\n    print(1)\n', 'print');
    const depth = await undoDepth();
    const p = await holePoint('py_while', 'COND');
    await page.mouse.dblclick(p.x, p.y);
    await page.locator('#hole-input').waitFor({ state: 'visible' });
    // Una sentencia no va: lo dice y no cambia nada.
    await page.locator('#hole-input').fill('x = 1');
    await page.keyboard.press('Enter');
    expect(await page.locator('#hole-error').innerText()).toMatch(/es una sentencia/);
    await page.locator('#hole-input').fill('1 +');
    await page.keyboard.press('Enter');
    expect(await page.locator('#hole-error').innerText()).toMatch(/no cambió nada/);
    expect(await text()).toBe('while ___:\n    print(1)\n');
    await page.locator('#hole-input').fill('n % 2 == 0');
    await page.keyboard.press('Enter');
    await textIs('while n % 2 == 0:\n    print(1)\n');
    await synced();
    expect(await page.locator('#hole-editor').isVisible()).toBe(false);
    expect(await undoDepth()).toBe(depth + 1);
    await page.evaluate(() => (window as any).__hijitus.history.undo());
    await textIs('while ___:\n    print(1)\n');
    await synced();
    expect(errors).toEqual([]);
  });

  it('Enter con el foco en un hueco abre el editor; Esc lo cierra sin cambiar nada (M64)', async () => {
    await load('print(___)\n', 'print');
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const b = ws.getAllBlocks(true).find((x: any) => x.type === 'py_call');
      Blockly.getFocusManager().focusNode(b.getInput('A0').connection);
    });
    await page.keyboard.press('Enter');
    await page.locator('#hole-input').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    expect(await page.locator('#hole-editor').isVisible()).toBe(false);
    expect(await text()).toBe('print(___)\n');
    await page.keyboard.press('Enter');
    await page.locator('#hole-input').fill('len("hola")');
    await page.keyboard.press('Enter');
    await textIs('print(len("hola"))\n');
    await synced();
    expect(errors).toEqual([]);
  });
});

describe('esquema', () => {
  it('lista las funciones y el código principal; un clic lleva al texto y al bloque; no se redibuja si no cambió (M68)', async () => {
    const SRC = 'def a():\n    def interna():\n        return 0\n    return 1\n\n\ndef b(x):\n    return x\n\n\nprint(a(), b(2))\n';
    await load(SRC, 'print');
    await page.click('#tab-esquema');
    const items = page.locator('#esquema [role="treeitem"]');
    await page.waitForFunction(() => document.querySelectorAll('#esquema [role="treeitem"]').length === 4);
    expect(await items.locator(':scope > .outline-label').allInnerTexts()).toEqual(['def a()', 'def interna()', 'def b(x)', 'Código principal']);
    expect(await items.nth(1).getAttribute('aria-level')).toBe('2');
    await items.nth(2).locator(':scope > .outline-label').click();
    const where = () =>
      page.evaluate(() => {
        const h = (window as any).__hijitus;
        const pos = h.view.state.selection.main.head;
        // La selección cruzada marca el bloque (addSelect), sin cambiar la selección de Blockly.
        const marked = document.querySelector('#blocks .blocklySelected');
        const sel = h.ws.getAllBlocks(false).find((b: any) => b.getSvgRoot() === marked);
        return [h.view.state.doc.lineAt(pos).text, sel?.type, sel?.getFieldValue('NAME')];
      });
    expect(await where()).toEqual(['def b(x):', 'py_def', 'b']);
    // Cambiar un cuerpo no cambia el esquema: los nodos son los mismos.
    await page.evaluate(() => ((document.querySelector('#esquema [role="treeitem"]') as any).marca = 1));
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      const at = v.state.doc.toString().indexOf('return 1') + 'return '.length;
      v.dispatch({ changes: { from: at, to: at + 1, insert: '5' } });
    });
    await synced();
    expect(await page.evaluate(() => (document.querySelector('#esquema [role="treeitem"]') as any).marca)).toBe(1);
    // Una función nueva sí lo redibuja.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, insert: 'def c():\n    pass\n\n\n' } });
    });
    await synced();
    await page.waitForFunction(() => document.querySelectorAll('#esquema [role="treeitem"]').length === 5);
    // Con el teclado: flechas y Enter.
    await items.first().focus();
    await page.keyboard.press('End');
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Código principal');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => document.activeElement?.querySelector('.outline-label')?.textContent)).toBe('def interna()');
    await page.keyboard.press('Enter');
    expect((await where())[0]).toBe('    def interna():');
    expect(errors).toEqual([]);
  });

  it('class tiene bloque propio: editar sus campos solo toca su línea, y el esquema la muestra (M23)', async () => {
    const SRC =
      'class Punto:\n    """Un punto."""\n\n    def __init__(self, x):\n        self.x = x\n\n    def doble(self):\n        return self.x * 2\n\n\np = Punto(3)\nprint(p.doble(), p.x)\n';
    await load(SRC, 'print');
    expect(await blockOf('py_class')).not.toBeNull();
    expect(await page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(false).filter((b: any) => b.type === 'py_getattr').length)).toBe(3);
    expect(await blockOf('py_opaque_stmt')).toBeNull();
    // El nombre de la clase y el de un atributo, desde los bloques.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      ws.getAllBlocks(false).find((b: any) => b.type === 'py_class').setFieldValue('Vector', 'NAME');
    });
    await textIs(SRC.replace('class Punto:', 'class Vector:'));
    await synced();
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      ws.getAllBlocks(false).find((b: any) => b.type === 'py_getattr' && b.getParent()?.type === 'py_assign').setFieldValue('valor', 'ATTR');
    });
    await textIs(SRC.replace('class Punto:', 'class Vector:').replace('self.x = x', 'self.valor = x'));
    await synced();
    // «＋ clase base» desde el menú del bloque.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const b = ws.getAllBlocks(false).find((x: any) => x.type === 'py_class');
      const opts: any[] = [];
      b.customContextMenu(opts);
      opts.find((o) => o.text === '＋ clase base').callback();
    });
    await page.waitForFunction(() => (window as any).__hijitus.view.state.doc.toString().startsWith('class Vector(Base):'));
    await synced();
    await page.click('#tab-esquema');
    await page.waitForFunction(() => document.querySelectorAll('#esquema [role="treeitem"]').length === 4);
    expect(await page.locator('#esquema [role="treeitem"] > .outline-label').allInnerTexts()).toEqual([
      'class Vector(Base)',
      'def __init__(self, x)',
      'def doble(self)',
      'Código principal',
    ]);
    expect(errors).toEqual([]);
  });

  it('exporta todas las pilas como SVG y PNG con el tema actual (M36)', async () => {
    await load('x = 1\n\n\ndef f():\n    return 2\n', 'x = 1');
    await page.evaluate(() => (window as any).__hijitus.setTheme('dark'));

    await page.click('#menubar >> text="Archivo"');
    const [dlSvg] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[role="menu"]:visible >> text=Exportar bloques como SVG'),
    ]);
    const svgPath = await dlSvg.path();
    expect(svgPath).toBeTruthy();
    const svg = readFileSync(svgPath!, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('def');
    expect(svg).toContain('return');
    // Tema oscuro: fondo oscuro en el rectángulo raíz.
    expect(svg).not.toContain('fill="#ffffff"');

    await page.click('#menubar >> text="Archivo"');
    const [dlPng] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[role="menu"]:visible >> text=Exportar bloques como PNG'),
    ]);
    const pngPath = await dlPng.path();
    expect(pngPath).toBeTruthy();
    const png = readFileSync(pngPath!);
    expect(png.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);

    await page.evaluate(() => (window as any).__hijitus.setTheme('light'));
    expect(errors).toEqual([]);
  });
});
