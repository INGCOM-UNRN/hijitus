/**
 * Ejecución y depuración desde la interfaz (SPEC §4, §6.2).
 */
import { execFileSync } from 'node:child_process';
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

const setText = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
const consoleText = () => page.locator('#console-out').innerText();
const idle = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'idle', null, { timeout: 30_000 });
const paused = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'paused', null, { timeout: 10_000 });
const activeText = () => page.locator('.cm-run-active').allInnerTexts();
const blockTypes = () => page.evaluate(() => (window as any).__hijitus.ws.getAllBlocks(true).map((b: any) => b.type) as string[]);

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

describe('ejecución desde la interfaz', () => {
  it('los botones del panel de la terminal se ven todos iguales', async () => {
    await page.evaluate(() => {
      document.getElementById('console-end')!.hidden = false;
      document.getElementById('preload-row')!.hidden = false;
    });
    const looks = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#console .panel-bar button, #preload-row button')].map((b) => {
        const c = getComputedStyle(b);
        return {
          id: b.id,
          look: [c.fontSize, c.fontFamily, c.fontWeight, c.borderTopWidth, c.borderTopColor, c.borderRadius, c.paddingLeft, c.color, c.backgroundColor, c.height].join(' | '),
        };
      }),
    );
    await page.evaluate(() => {
      document.getElementById('console-end')!.hidden = true;
      document.getElementById('preload-row')!.hidden = true;
    });
    expect(looks.length).toBeGreaterThanOrEqual(6);
    // Sin presionar: el tamaño, la letra, el borde, el color y el alto son los mismos.
    expect(new Set(looks.map((l) => l.look)).size, JSON.stringify(looks, null, 1)).toBe(1);
    // M112: la barra entra en una sola fila desde 320 px y las acciones del menú «⋯» se alcanzan con teclado.
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: vp.height });
    try {
      await page.click('#ab-terminal');
      const tops = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#console .panel-bar button')]
          .filter((b) => !b.hidden)
          .map((b) => Math.round(b.getBoundingClientRect().top)),
      );
      expect(new Set(tops).size).toBe(1);
      await page.focus('#console-more-btn');
      await page.keyboard.press('ArrowDown');
      await page.locator('#console-more-menu').waitFor({ state: 'visible' });
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('console-copy');
      await page.keyboard.press('ArrowDown');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('console-save');
      await page.keyboard.press('Escape');
      expect(await page.locator('#console-more-menu').isHidden()).toBe(true);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('console-more-btn');
    } finally {
      await page.setViewportSize(vp);
    }
  });

  it('Ejecutar con input() desde la consola', async () => {
    await setText('n = int(input("¿Cuántos? "))\nfor i in range(n):\n    print("hola", i)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.locator('#console-input input').waitFor({ state: 'visible' });
    await page.fill('#console-input input', '2');
    await page.press('#console-input input', 'Enter');
    await idle();
    expect(await consoleText()).toBe('¿Cuántos? 2\nhola 0\nhola 1\n');
  });

  it('Depurar con F10/F11: resalta la sentencia en el texto y en los bloques', async () => {
    await setText('def doble(x):\n    return x * 2\n\na = 1\nb = doble(a)\nprint(b)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    expect(await activeText()).toEqual(['def doble(x):']);
    // Las dos vistas siguen editables durante la sesión.
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
    expect(await page.locator('#text .cm-content').getAttribute('contenteditable')).toBe('true');
    await page.keyboard.press('F10');
    await paused();
    expect(await activeText()).toEqual(['a = 1']);
    // Solo el bloque de la sentencia activa está resaltado y seleccionado en el lienzo.
    expect(await page.locator('#blocks .blocklyHighlighted').count()).toBe(1);
    expect(await page.locator('#blocks .blocklySelected').count()).toBe(1);
    await page.keyboard.press('F10');
    await paused();
    await page.keyboard.press('F11'); // entra en doble
    await paused();
    expect(await activeText()).toEqual(['return x * 2']);
    expect(await page.locator('#vars').innerText()).toContain('x = 1');
    await page.keyboard.press('F10'); // pausa de retorno
    await paused();
    expect(await page.locator('#vars').innerText()).toContain('devuelve 2');
    await page.keyboard.press('F5'); // continuar
    await idle();
    expect(await consoleText()).toBe('2\n');
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
  });

  it('en pausa se edita el texto y los bloques; las pausas siguen en su lugar y corre la versión de cuando empezó', async () => {
    await setText('a = 1\nb = 2\nprint(a + b)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    expect(await activeText()).toEqual(['a = 1']);
    // En el texto: una línea nueva al principio, como la escribe el alumno.
    // (keyboard.type de Playwright no llega a CodeMirror con EditContext en Chrome headless.)
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, insert: '# nota\n' }, userEvent: 'input.type' });
    });
    await page.waitForTimeout(500);
    expect(await consoleText()).toContain('Editaste el programa');
    await page.keyboard.press('F10');
    await paused();
    // La pausa se trasladó al texto actual.
    expect(await activeText()).toEqual(['b = 2']);
    expect(await page.locator('#blocks .blocklySelected').count()).toBe(1);
    // Desde los bloques: el 2 pasa a 5.
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      ws.getAllBlocks(false).find((b: any) => b.type === 'py_number' && b.getFieldValue('RAW') === '2').setFieldValue('5', 'RAW');
    });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__hijitus.view.state.doc.toString())).toBe('# nota\na = 1\nb = 5\nprint(a + b)\n');
    await page.keyboard.press('F10');
    await paused();
    expect(await activeText()).toEqual(['print(a + b)']);
    await page.keyboard.press('F5');
    await idle();
    // Corrió la versión de cuando empezó la sesión.
    expect((await consoleText()).trim().split('\n').at(-1)).toBe('3');
    expect(errors).toEqual([]);
  });

  it('en una cabecera de bucle se resalta solo la cabecera del bloque (§4.2)', async () => {
    await setText('for i in range(2):\n    print(i)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    expect(await activeText()).toEqual(['for i in range(2):']);
    // Estilo propio en la cabecera, no el contorno completo del bloque.
    expect(await page.locator('#blocks .hijitus-active-header').count()).toBe(1);
    expect(await page.locator('#blocks .blocklyHighlighted').count()).toBe(0);
    const h = await page.evaluate(() => {
      const r = document.querySelector('#blocks .hijitus-active-header') as SVGRectElement;
      const block = r.parentNode as SVGGElement;
      return [r.getBBox().height, block.getBBox().height];
    });
    expect(h[0]!).toBeLessThan(h[1]! / 2);
    await page.keyboard.press('F10'); // print(i)
    await paused();
    expect(await page.locator('#blocks .hijitus-active-header').count()).toBe(0);
    expect(await page.locator('#blocks .blocklyHighlighted').count()).toBe(1);
    await page.keyboard.press('F10'); // de vuelta en la cabecera
    await paused();
    expect(await activeText()).toEqual(['for i in range(2):']);
    expect(await page.locator('#blocks .hijitus-active-header').count()).toBe(1);
    await page.click('#btn-stop');
    await idle();
    expect(await page.locator('#blocks .hijitus-active-header').count()).toBe(0);
  });

  it('vista de memoria: dos variables que apuntan a la misma lista muestran dos flechas a una caja (§4.7)', async () => {
    await setText('a = [1, [2, 3]]\nb = a\nc = 5\nprint(c)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('F10');
      await paused();
    }
    await page.click('#mem-toggle');
    // Una caja por objeto: la lista externa y la interna.
    expect(await page.locator('#vars .mem-object').count()).toBe(2);
    // a y b apuntan a la misma caja; la lista externa apunta a la interna.
    const arrows = await page.evaluate(() => [...document.querySelectorAll('#vars .mem-arrow')].map((p) => (p as SVGPathElement).dataset.target));
    expect(arrows.length).toBe(3);
    const outer = await page.locator('#vars .mem-object').first().getAttribute('data-id');
    expect(arrows.filter((t) => t === outer).length).toBe(2);
    // c es un entero: va en línea, sin flecha.
    expect(await page.locator('#vars .mem-var', { hasText: 'c' }).locator('.mem-int').textContent()).toBe('5');
    // Volver a la lista.
    await page.click('#mem-toggle');
    expect(await page.locator('#vars').innerText()).toMatch(/b = → #\d+ \(el mismo objeto\)/);
    await page.click('#btn-stop');
    await idle();
  });

  it('el inspector marca lo que cambió en el último paso, también por aliasing (M81)', async () => {
    await setText('a = [1]\nb = a\nb.append(2)\nx = 0\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    // La primera pausa no marca nada.
    expect(await page.locator('#vars .var-badge').count()).toBe(0);
    await page.keyboard.press('F10');
    await paused();
    const row = (name: string) => page.locator('#vars .var', { hasText: new RegExp(`^${name} = `) });
    expect(await row('a').locator('.var-badge').textContent()).toBe('nueva');
    await page.keyboard.press('F10');
    await paused();
    // a ya no es nueva; b sí.
    expect(await row('a').locator('.var-badge').count()).toBe(0);
    expect(await row('b').locator('.var-badge').textContent()).toBe('nueva');
    await page.keyboard.press('F10'); // b.append(2): cambia la lista de las dos
    await paused();
    for (const n of ['a', 'b']) {
      expect(await row(n).locator('.var-badge').textContent(), n).toBe('cambió');
      expect(await row(n).getAttribute('title'), n).toBe('Antes: [1]');
    }
    await page.click('#btn-stop');
    await idle();
  });

  it('lienzo: el primer dibujo muestra la pestaña Lienzo y pinta (§3.3)', async () => {
    await setText('import lienzo\nlienzo.rect(0, 0, 400, 300, "#123456", True)\n');
    await page.waitForTimeout(400);
    expect(await blockTypes()).toEqual(expect.arrayContaining(['py_import', 'py_call']));
    expect(await blockTypes()).not.toContain('py_opaque_stmt');
    await page.click('#btn-run');
    await idle();
    expect(await page.locator('#lienzo-wrap').isVisible()).toBe(true);
    const px = await page.evaluate(() => Array.from((document.getElementById('lienzo') as HTMLCanvasElement).getContext('2d')!.getImageData(200, 150, 1, 1).data));
    expect(px).toEqual([0x12, 0x34, 0x56, 255]);
    await page.click('#tab-vars');
    expect(await page.locator('#lienzo-wrap').isVisible()).toBe(false);
  });

  it('turtle (§3.3): bloques propios, relleno en el lienzo y el cursor en su capa', async () => {
    await setText(
      'import turtle\n\nturtle.speed(0)\nturtle.color("black", "#00ff00")\nturtle.begin_fill()\nfor i in range(4):\n    turtle.forward(100)\n    turtle.left(90)\nturtle.end_fill()\n',
    );
    await page.waitForTimeout(400);
    expect(await blockTypes()).not.toContain('py_opaque_stmt');
    await page.click('#btn-run');
    await idle();
    const px = (id: string, x: number, y: number) =>
      page.evaluate(([i, a, b]) => Array.from((document.getElementById(i as string) as HTMLCanvasElement).getContext('2d')!.getImageData(a as number, b as number, 1, 1).data), [id, x, y] as const);
    // El cuadrado va de (0, 0) a (100, 100) de la tortuga: x 200..300 e y 50..150 del lienzo.
    expect(await px('lienzo', 250, 100)).toEqual([0, 255, 0, 255]);
    expect(await px('lienzo', 150, 100)).toEqual([0, 0, 0, 0]);
    // El cursor quedó en el origen, en la capa de arriba (no en el dibujo).
    expect((await px('lienzo-tortugas', 203, 150))[3]).toBeGreaterThan(0);
    // Ejecutar de nuevo limpia el dibujo y los cursores.
    await setText('import turtle\nturtle.hideturtle()\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await idle();
    expect((await px('lienzo-tortugas', 203, 150))[3]).toBe(0);
    expect(await px('lienzo', 250, 100)).toEqual([0, 0, 0, 0]);
    await page.click('#tab-vars');
  });

  it('valores intermedios en el panel; al pasar el mouse se resalta la subexpresión (v2)', async () => {
    await setText('notas = [7, 9]\ni = 1\nprom = (notas[0] + notas[i]) / 2\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    await page.keyboard.press('F10');
    await paused();
    await page.keyboard.press('F10');
    await paused();
    const rows = page.locator('#vars .subexprs .sub');
    expect(await rows.allInnerTexts()).toEqual([
      'notas → [7, 9] #1',
      'notas[0] → 7',
      'i → 1',
      'notas[i] → 9',
      'notas[0] + notas[i] → 16',
      '(notas[0] + notas[i]) / 2 → 8.0',
    ]);
    await rows.nth(3).hover();
    expect(await page.locator('.cm-subexpr').allInnerTexts()).toEqual(['notas[i]']);
    await page.click('#btn-stop');
    await idle();
  });

  it('un breakpoint en el margen pausa la ejecución normal', async () => {
    await setText('total = 0\nfor i in range(5):\n    total += i\nprint(total)\n');
    await page.waitForTimeout(400);
    // Clic en el margen de breakpoints, a la altura de la línea 4.
    const clickGutter = async (line: number) => {
      const [x, y] = await page.evaluate((n) => {
        const v = (window as any).__hijitus.view;
        const c = v.coordsAtPos(v.state.doc.line(n).from);
        const g = document.querySelector('.cm-breakpoint-gutter')!.getBoundingClientRect();
        return [g.x + g.width / 2, (c.top + c.bottom) / 2];
      }, line);
      await page.mouse.click(x, y);
    };
    await clickGutter(4);
    expect(await page.locator('.cm-breakpoint >> visible=true').count()).toBe(1);
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['print(total)']);
    expect(await page.locator('#vars').innerText()).toContain('total = 10');
    await page.click('#btn-run'); // Continuar
    await idle();
    await clickGutter(4); // quitar el breakpoint
    expect(await page.locator('.cm-breakpoint >> visible=true').count()).toBe(0);
  });

  it('los breakpoints que se cambian en pausa rigen en la ejecución en curso', async () => {
    const bp = (line: number, on = true) =>
      page.evaluate(([n, o]) => (window as any).__hijitus.setBreakpoint(n, o), [line, on] as const);
    const vars = () => page.locator('#vars').innerText();
    await setText('for i in range(3):\n    a = i\n    b = i\nprint("fin")\n');
    await page.waitForTimeout(400);
    // RUN: en la primera pausa la línea 3 todavía no corrió; en la segunda, sí
    // (y quedó desactivada para sys.monitoring).
    await bp(2);
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['a = i']);
    await page.click('#btn-run');
    await paused();
    expect(await vars()).toContain('i = 1');
    await bp(2, false);
    await bp(3);
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['b = i']);
    expect(await vars()).toContain('i = 1');
    await bp(3, false);
    await page.click('#btn-run');
    await idle();
    expect((await consoleText()).trim().split('\n').at(-1)).toBe('fin');

    // DEBUG con el texto editado: el breakpoint se traslada a la línea que
    // corre, y uno en una línea escrita durante la sesión no cuenta.
    await page.click('#btn-debug');
    await paused();
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.dispatch({ changes: { from: 0, insert: 'x = 0\n' }, userEvent: 'input.type' });
    });
    await page.waitForTimeout(400);
    await bp(1); // x = 0: no existe en lo que corre
    await bp(5); // print("fin"), la línea 4 de lo que corre
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['print("fin")']);
    expect(await vars()).toContain('b = 2');
    await page.click('#btn-run');
    await idle();
    await bp(1, false);
    await bp(5, false);
    expect(errors).toEqual([]);
  });

  it('un breakpoint puesto con el programa corriendo lo detiene ya (Modo A)', async () => {
    const bp = (line: number, on = true) =>
      page.evaluate(([n, o]) => (window as any).__hijitus.setBreakpoint(n, o), [line, on] as const);
    const running = () => page.waitForFunction(() => (window as any).__hijitus.runner().current === 'running');
    await setText('i = 0\nwhile i < 10**9:\n    i += 1\nprint("fin")\n');
    await page.waitForTimeout(400);
    // RUN sin breakpoints: no hay eventos de sys.monitoring hasta que se pone uno.
    await page.click('#btn-run');
    await running();
    await page.waitForTimeout(300);
    await bp(3);
    await paused();
    expect(await activeText()).toEqual(['i += 1']);
    // Quitado con el programa corriendo de nuevo: ya no para.
    await bp(3, false);
    await page.click('#btn-run');
    await running();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__hijitus.runner().current)).toBe('running');
    await page.click('#btn-stop');
    await idle();

    // DEBUG con Continuar: el breakpoint nuevo también detiene el bucle en curso.
    await page.click('#btn-debug');
    await paused();
    await page.click('#btn-run');
    await running();
    await page.waitForTimeout(300);
    await bp(3);
    await paused();
    expect(await activeText()).toEqual(['i += 1']);
    await bp(3, false);
    await page.click('#btn-stop');
    await idle();
    expect(errors).toEqual([]);
  });

  it('breakpoint desde el menú contextual del bloque: se ve en el margen y en el bloque', async () => {
    await setText('a = 1\nb = a + 1\nprint(b)\n');
    await page.waitForTimeout(400);
    const toggleOn = (type: string) =>
      page.evaluate((t) => {
        const ws = (window as any).__hijitus.ws;
        const b = ws.getAllBlocks(true).find((x: any) => x.type === t);
        const opts: any[] = [];
        b.customContextMenu(opts);
        const o = opts.find((x) => x.text.endsWith('breakpoint'));
        o.callback();
        return o.text;
      }, type);
    expect(await toggleOn('py_expr')).toBe('Agregar breakpoint');
    await page.waitForTimeout(50);
    expect(await page.locator('.cm-breakpoint >> visible=true').count()).toBe(1);
    expect(await page.locator('#blocks .hijitus-breakpoint').count()).toBe(1);
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['print(b)']);
    await page.click('#btn-run');
    await idle();
    expect(await toggleOn('py_expr')).toBe('Quitar breakpoint');
    await page.waitForTimeout(50);
    expect(await page.locator('#blocks .hijitus-breakpoint').count()).toBe(0);
  });

  it('F9 pone y quita el breakpoint desde el texto y desde el lienzo, y se ve en las dos vistas (M82)', async () => {
    await setText('a = 1\nb = a + 1\nprint(b)\n');
    await page.waitForTimeout(400);
    // Texto: la línea del cursor.
    await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      v.focus();
      v.dispatch({ selection: { anchor: v.state.doc.line(2).from + 3 } });
    });
    await page.keyboard.press('F9');
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([2]);
    expect(await page.locator('#blocks .hijitus-breakpoint').count()).toBe(1);
    await page.keyboard.press('F9');
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([]);
    expect(await page.locator('#blocks .hijitus-breakpoint').count()).toBe(0);

    // Lienzo: una expresión dentro de print(b) pone el de su sentencia.
    await page.evaluate(() => {
      const { ws, Blockly } = (window as any).__hijitus;
      const stmt = ws.getTopBlocks(true).flatMap((t: any) => t.getDescendants(true)).find((x: any) => x.type === 'py_expr');
      Blockly.getFocusManager().focusNode(stmt.getChildren(true)[0]);
    });
    await page.keyboard.press('F9');
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([3]);
    expect(await page.locator('.cm-breakpoint >> visible=true').count()).toBe(1);
    expect(await page.locator('#blocks .hijitus-breakpoint').count()).toBe(1);
    await page.click('#btn-run');
    await paused();
    expect(await activeText()).toEqual(['print(b)']);
    await page.click('#btn-run');
    await idle();
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
  });

  it('Ir a la línea actual vuelve a mostrar la pausa en el texto y en el lienzo (M85)', async () => {
    const code = 'a = 1\nb = 2\n' + Array.from({ length: 80 }, (_, i) => `v${i} = ${i}\n`).join('');
    await setText(code);
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    await page.keyboard.press('F10');
    await paused();
    expect(await activeText()).toEqual(['b = 2']);
    const visible = () =>
      page.evaluate(() => {
        const inside = (el: Element | null, box: Element) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const b = box.getBoundingClientRect();
          return r.bottom > b.top && r.top < b.bottom && r.right > b.left && r.left < b.right;
        };
        const v = (window as any).__hijitus.view;
        return {
          text: inside(document.querySelector('.cm-run-active'), v.scrollDOM),
          // El contorno propio: el grupo del bloque incluye los bloques que le siguen.
          block: inside(document.querySelector('#blocks .blocklyHighlighted > .blocklyPath'), document.querySelector('#blocks .blocklySvg')!),
        };
      });
    expect(await visible()).toEqual({ text: true, block: true });
    // El alumno se va lejos en las dos vistas.
    await page.evaluate(() => {
      const h = (window as any).__hijitus;
      h.view.scrollDOM.scrollTop = h.view.scrollDOM.scrollHeight;
      h.ws.scroll(-20000, -20000);
    });
    await page.waitForTimeout(100);
    expect(await visible()).toEqual({ text: false, block: false });
    await page.click('#btn-here');
    await page.waitForTimeout(300);
    expect(await visible()).toEqual({ text: true, block: true });
    // Con el atajo, igual.
    await page.evaluate(() => ((window as any).__hijitus.view.scrollDOM.scrollTop = 1e6));
    await page.keyboard.press('Alt+F5');
    await page.waitForTimeout(300);
    expect((await visible()).text).toBe(true);
    await page.click('#btn-stop');
    await idle();
    expect(await page.locator('#btn-here').isDisabled()).toBe(true);
  });

  it('las cabeceras de la pila llevan a cada llamada, también después de editar (M84)', async () => {
    await setText('def f(n):\n    if n == 0:\n        return 0\n    return f(n - 1)\n\n\nprint(f(2))\n');
    await page.waitForTimeout(400);
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3));
    await page.click('#btn-run');
    await paused();
    const heads = page.locator('#vars .frame-link');
    expect(await heads.allInnerTexts()).toEqual(['En f() · línea 3', 'En f() · línea 4', 'En f() · línea 4', 'Variables globales']);
    const at = () =>
      page.evaluate(() => {
        const h = (window as any).__hijitus;
        const line = h.view.state.doc.lineAt(h.view.state.selection.main.head).number;
        const g = document.querySelector('#blocks .blocklySelected');
        const b = g && h.ws.getBlockById(g.getAttribute('data-id'));
        return { line, block: b?.type ?? null };
      });
    await heads.nth(3).click();
    expect(await at()).toEqual({ line: 7, block: 'py_expr' });
    for (const [i, line] of [[2, 4], [1, 4], [0, 3]] as const) {
      await heads.nth(i).click();
      expect(await at(), `cabecera ${i}`).toEqual({ line, block: 'py_return' });
    }
    // Con dos líneas nuevas arriba, la llamada del módulo está en la 9.
    await page.evaluate(() => (window as any).__hijitus.view.dispatch({ changes: { from: 0, insert: '# uno\n# dos\n' } }));
    await page.waitForTimeout(400);
    await heads.nth(3).click();
    expect((await at()).line).toBe(9);
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(5, false));
    await page.click('#btn-stop');
    await idle();
  });

  it('en una pausa, el mouse sobre un nombre muestra su valor en el frame de su ámbito (M83)', async () => {
    const src = 'total = 5\n\n\ndef f(n):\n    return n * 2\n\n\ndef g(m):\n    return m + 1\n\n\nprint(f(total))\n';
    await setText(src);
    await page.waitForTimeout(400);
    /** Pasa el mouse por la `k`-ésima aparición de `part` y devuelve el tooltip (o null). */
    const hover = async (part: string, k = 0) => {
      await page.mouse.move(5, 5);
      await page.waitForTimeout(100);
      const xy = await page.evaluate(
        ([p, n]) => {
          const v = (window as any).__hijitus.view;
          const t = v.state.doc.toString();
          let i = -1;
          for (let j = 0; j <= (n as number); j++) i = t.indexOf(p, i + 1);
          const c = v.coordsAtPos(i + 1);
          return { x: c.left + 1, y: (c.top + c.bottom) / 2 };
        },
        [part, k] as const,
      );
      await page.mouse.move(xy.x, xy.y);
      return page
        .waitForSelector('.cm-pause-value', { timeout: 1500 })
        .then((e) => e.textContent())
        .catch(() => null);
    };
    // Sin pausa, nada.
    expect(await hover('total')).toBeNull();
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(5));
    await page.click('#btn-run');
    await paused();
    expect(await hover('n * 2')).toBe('n = 5');
    expect(await hover('total', 1)).toBe('total = 5');
    // g no está en la pila: su m no muestra nada.
    expect(await hover('m + 1')).toBeNull();
    await page.mouse.move(5, 5);
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(5, false));
    await page.click('#btn-stop');
    await idle();
  });

  it('al cumplirse el límite, la consola pregunta si seguir esperando (M78)', async () => {
    const limits = (secs: number, grace: number) =>
      page.evaluate(
        async ([s, g]) => {
          const rt = await (window as any).__hijitus.runtimePromise;
          const before = [rt.watchdogSeconds, rt.watchdogGraceMs];
          rt.watchdogSeconds = s;
          rt.watchdogGraceMs = g;
          return before as [number, number];
        },
        [secs, grace] as const,
      );
    const before = await limits(1, 4000);
    try {
      await setText('n = 0\nwhile True:\n    n = n + 1\n');
      await page.waitForTimeout(300);
      await page.click('#btn-run');
      const ask = page.locator('#console-out .watchdog-ask');
      await ask.waitFor({ timeout: 5000 });
      expect(await ask.innerText()).toMatch(/lleva 1 s corriendo sin parar\. ¿Seguís esperando\? Se corta en \d s/);
      await ask.locator('.watchdog-keep').click();
      expect(await ask.count()).toBe(0);
      expect(await page.locator('#console-out').innerText()).toContain('el límite de esta ejecución pasa a 2 s');
      // Con el límite duplicado, vuelve a preguntar; esta vez se corta a mano.
      await ask.waitFor({ timeout: 5000 });
      expect(await ask.innerText()).toContain('lleva 2 s corriendo');
      await ask.locator('.watchdog-cut').click();
      await idle();
      expect(await ask.count()).toBe(0);
      // Sin respuesta, se corta como antes.
      await limits(1, 500);
      await page.click('#btn-run');
      await idle();
      expect(await ask.count()).toBe(0);
      expect(await page.locator('#console-out').innerText()).toContain('Se cortó la ejecución: estuvo 1 s corriendo sin parar');
    } finally {
      await limits(...before);
    }
  });

  it('expresiones vigiladas: se rechazan las llamadas, se evalúan en cada pausa y se guardan por archivo (M25)', async () => {
    await setText('total = 0\nfor i in range(3):\n    total = total + i\nprint(total)\n');
    await page.waitForTimeout(400);
    await page.evaluate(() => (window as any).__hijitus.showTab?.('vars'));
    const list = () => page.locator('#watch-list .watch-text').allInnerTexts();
    const add = async (t: string) => {
      await page.fill('#watch-input', t);
      await page.press('#watch-input', 'Enter');
    };
    await add('len(range(3))');
    expect(await page.locator('#watch-msg').innerText()).toMatch(/^Tiene una llamada a una función/);
    expect(await list()).toEqual([]);
    expect(await page.inputValue('#watch-input')).toBe('len(range(3))');
    await add('total * 2');
    expect(await page.locator('#watch-msg').innerText()).toBe('');
    expect(await list()).toEqual(['total * 2 = …']);

    await page.click('#btn-debug');
    await paused();
    expect(await list()).toEqual(["total * 2: NameError: name 'total' is not defined"]);
    await page.keyboard.press('F10');
    await paused();
    expect(await list()).toEqual(['total * 2 = 0']);
    await page.keyboard.press('F10');
    await paused();
    // En la pausa: se agrega y se evalúa ya, sin seguir ni perder las marcas de M81.
    const marks = await page.locator('#vars .var-new, #vars .var-changed').count();
    const line = await activeText();
    await add('i + 100');
    await page.waitForFunction(() => document.querySelectorAll('#watch-list .watch').length === 2 && !document.querySelector('#watch-list')!.textContent!.includes('…'));
    expect(await list()).toEqual(['total * 2 = 0', 'i + 100 = 100']);
    expect(await activeText()).toEqual(line);
    expect(await page.locator('#vars .var-new, #vars .var-changed').count()).toBe(marks);
    // Agregar y dar un paso enseguida: el paso no se pierde.
    await add('i');
    await page.keyboard.press('F10');
    await paused();
    await page.waitForFunction(() => document.querySelectorAll('#watch-list .watch').length === 3);
    expect(await list()).toEqual(['total * 2 = 0', 'i + 100 = 100', 'i = 0']);
    expect(await activeText()).toEqual(['for i in range(3):']);
    await page.locator('#watch-list .watch-del').nth(1).click();
    expect(await list()).toEqual(['total * 2 = 0', 'i = 0']);
    await page.click('#btn-stop');
    await idle();

    // Por archivo: otro archivo tiene su propia lista (vacía) y al volver está la de antes.
    const keyNow = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith('hijitus-vigiladas:')));
    expect(keyNow).toBeTruthy();
    expect(await page.evaluate((k) => localStorage.getItem(k!), keyNow)).toBe(JSON.stringify(['total * 2', 'i']));
    const clave = keyNow!.slice('hijitus-vigiladas:'.length);
    await page.evaluate(() => (window as any).__hijitus.runner().setWatchFile('archivo:otro'));
    expect(await list()).toEqual([]);
    await page.evaluate((c) => (window as any).__hijitus.runner().setWatchFile(c), clave);
    expect(await list()).toEqual(['total * 2 = …', 'i = …']);
    for (let k = 0; k < 2; k++) await page.locator('#watch-list .watch-del').first().click();
    expect(await page.evaluate((k) => localStorage.getItem(k!), keyNow)).toBeNull();
  });

  it('breakpoint con condición desde el margen; cambiarla en la pausa rige enseguida; un error se muestra (M24)', async () => {
    await setText('s = 0\nfor i in range(6):\n    s += i\nprint(s)\n');
    await page.waitForTimeout(400);
    // Botón derecho en el margen de la línea 3: el diálogo de la condición.
    const xy = await page.evaluate(() => {
      const v = (window as any).__hijitus.view;
      const c = v.coordsAtPos(v.state.doc.line(3).from);
      const g = document.querySelector('.cm-breakpoint-gutter')!.getBoundingClientRect();
      return { x: g.left + g.width / 2, y: (c.top + c.bottom) / 2 };
    });
    await page.mouse.click(xy.x, xy.y, { button: 'right' });
    await page.locator('#ask-field').waitFor();
    expect(await page.locator('#ask-title').innerText()).toBe('Condición del breakpoint de la línea 3');
    await page.fill('#ask-field', 'len(str(i)) > 0');
    await page.click('#ask-ok');
    expect(await page.locator('#ask-error').innerText()).toMatch(/^Tiene una llamada a una función/);
    await page.fill('#ask-field', 'i == 2');
    await page.click('#ask-ok');
    await page.locator('#ask-dialog').waitFor({ state: 'hidden' });
    const mark = page.locator('.cm-breakpoint-cond');
    expect(await mark.innerText()).toBe('◆');
    expect(await mark.getAttribute('title')).toBe('Pausa solo si i == 2');
    // El bloque también tiene su breakpoint.
    expect(await page.evaluate(() => (window as any).__hijitus.breakpoints())).toEqual([3]);

    const iNow = () => page.evaluate(() => [...document.querySelectorAll('#vars .var')].map((e) => e.textContent!).find((t) => t.startsWith('i = '))?.split(' ')[2]);
    await page.click('#btn-debug');
    await paused();
    await page.keyboard.press('F5');
    await paused();
    expect(await iNow()).toBe('2');
    // Cambiada en la pausa: el próximo Continuar ya la usa.
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true, 'i == 4'));
    await page.keyboard.press('F5');
    await paused();
    expect(await iNow()).toBe('4');
    // Con un error: pausa y lo dice en la consola, sin cortar el programa.
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true, 'j > 0'));
    await page.keyboard.press('F5');
    await paused();
    expect(await iNow()).toBe('5');
    expect(await page.locator('#console-out').innerText()).toContain("Breakpoint de la línea 3: La condición «j > 0» dio un error: NameError: name 'j' is not defined. Se pausó para que la revises.");
    // Sin condición (vacía), es un breakpoint común.
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, true, ''));
    expect(await page.locator('.cm-breakpoint-cond').count()).toBe(0);
    await page.keyboard.press('F5');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('15');
    await page.evaluate(() => (window as any).__hijitus.setBreakpoint(3, false));
  });

  it('en una pausa, las variables de la sentencia se ven en globos sobre sus bloques (M26)', async () => {
    await setText('total = 0\nfor i in range(3):\n    total = total + i\nprint(total)\n');
    await page.waitForTimeout(400);
    /** Los globos, con su posición y si quedan arriba de un bloque py_name del mismo nombre, sin tapar controles. */
    const balloons = () =>
      page.evaluate(() => {
        const h = (window as any).__hijitus;
        const controls = ['.blocklyZoom', '.blocklyTrash', '.blocklyScrollbarVertical', '.blocklyScrollbarHorizontal', '.blocklyToolbox', '.blocklyFlyout']
          .flatMap((s) => [...document.querySelectorAll(`#blocks ${s}`)])
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0);
        const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return [...document.querySelectorAll('#blocks .block-value')].map((el) => {
          const r = el.getBoundingClientRect();
          const name = el.textContent!.split(' = ')[0];
          // Los py_name con ese nombre y las variables de los for (campos T0, T1…).
          const anchors = h.ws.getAllBlocks(false).flatMap((b: any) =>
            b.type === 'py_name' && b.getFieldValue('NAME') === name
              ? [b.getSvgRoot()]
              : b.type === 'py_for'
                ? b.inputList.flatMap((i: any) => i.fieldRow).filter((f: any) => /^T\d+$/.test(f.name ?? '') && f.getValue() === name).map((f: any) => f.getSvgRoot())
                : [],
          );
          const over = anchors.some((a: Element) => {
            const br = a.getBoundingClientRect();
            return r.bottom <= br.top + 1 && br.top - r.bottom < 40 && Math.abs(r.left - br.left) < 2;
          });
          return {
            text: el.textContent,
            over,
            covers: controls.some((c) => hit(r, c)),
            mouse: getComputedStyle(el.parentElement!).pointerEvents,
            x: Math.round(r.left),
            y: Math.round(r.top),
          };
        });
      });
    await page.click('#btn-debug');
    await paused();
    await page.keyboard.press('F10');
    await paused();
    // Cabecera del for: solo i (range(3) no tiene variables), y todavía no existe.
    expect(await balloons()).toEqual([]);
    await page.keyboard.press('F10');
    await paused();
    expect(await activeText()).toEqual(['total = total + i']);
    let b = await balloons();
    expect(b.map((x) => x.text).sort()).toEqual(['i = 0', 'total = 0']);
    for (const x of b) expect(x, x.text!).toMatchObject({ over: true, covers: false, mouse: 'none' });
    // Al desplazar el lienzo, los globos siguen a sus bloques (hacia la izquierda: a la derecha, el último
    // bloque de la fila puede salir del lienzo, y un globo que no entra no se muestra).
    await page.evaluate(() => (window as any).__hijitus.ws.scroll((window as any).__hijitus.ws.scrollX - 30, (window as any).__hijitus.ws.scrollY + 20));
    await page.waitForTimeout(150);
    // (Blockly puede acotar el desplazamiento: lo que importa es que cada globo siga sobre su bloque.)
    const moved = await balloons();
    expect(moved.map((x) => x.text).sort()).toEqual(['i = 0', 'total = 0']);
    for (const x of moved) expect(x, x.text!).toMatchObject({ over: true, covers: false });
    expect(moved.some((x) => x.y !== b.find((y) => y.text === x.text)!.y)).toBe(true);
    // Al seguir, se van; en la pausa siguiente (cabecera del for), el valor nuevo de i.
    await page.keyboard.press('F10');
    await paused();
    b = await balloons();
    expect(b.map((x) => x.text)).toEqual(['i = 0']);
    expect(b[0]).toMatchObject({ over: true, covers: false });
    await page.click('#btn-stop');
    await idle();
    expect(await balloons()).toEqual([]);
  });

  it('repetir con la misma entrada y entradas guardadas por archivo, que viajan en el zip (M76)', async () => {
    await setText('a = input("a? ")\nb = input("b? ")\nprint(int(a) + int(b))\n');
    await page.waitForTimeout(400);
    const out = () => page.locator('#console-out').innerText();
    const clear = () => page.click('#console-clear');
    await clear();
    await page.click('#btn-run');
    for (const v of ['3', '4']) {
      await page.locator('#console-input input').waitFor({ state: 'visible' });
      await page.fill('#console-input input', v);
      await page.press('#console-input input', 'Enter');
    }
    await idle();
    const first = await out();
    expect(first).toBe('a? 3\nb? 4\n7\n');
    // Repetir: la misma salida, sin escribir nada; también con Ctrl+Shift+F5.
    await clear();
    await page.click('#console-more-btn');
    await page.click('#console-repeat');
    await idle();
    expect(await out()).toBe(first);
    expect(await page.locator('#console-input').isHidden()).toBe(true);
    await clear();
    await page.keyboard.press('Control+Shift+F5');
    await idle();
    expect(await out()).toBe(first);

    // Entradas guardadas: con la entrada precargada.
    await page.click('#preload-toggle');
    await page.fill('#preload', '10\n20');
    await page.click('#preload-save');
    await page.locator('#ask-field').waitFor();
    await page.fill('#ask-field', 'diez y veinte');
    await page.click('#ask-ok');
    // El diálogo se cierra antes de que se guarde: se espera a la opción nueva.
    await page.locator('#preload-saved option', { hasText: 'diez y veinte' }).waitFor({ state: 'attached' });
    expect(await page.locator('#preload-saved option').allInnerTexts()).toEqual(['Entradas guardadas…', 'diez y veinte']);
    await page.fill('#preload', '1\n1');
    await page.selectOption('#preload-saved', 'diez y veinte');
    expect(await page.inputValue('#preload')).toBe('10\n20');
    await clear();
    await page.click('#btn-run');
    await idle();
    expect(await out()).toContain('30');
    // Repetir una ejecución precargada precarga lo mismo, aunque la caja cambie.
    await page.fill('#preload', '2\n2');
    await clear();
    await page.click('#console-more-btn');
    await page.click('#console-repeat');
    await idle();
    expect(await out()).toContain('30');

    // En el zip del proyecto, al lado del programa.
    await page.click('#menubar >> text="Archivo"');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[role="menu"]:visible >> text=Descargar el proyecto (.zip)')]);
    const listed = execFileSync(
      'python3',
      ['-c', 'import json, sys, zipfile\nz = zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n: z.read(n).decode() for n in z.namelist() if n.endswith(".entradas.json")}))', (await dl.path())!],
      { encoding: 'utf8' },
    );
    const files = JSON.parse(listed) as Record<string, string>;
    expect(Object.values(files).map((t) => JSON.parse(t))).toContainEqual([{ nombre: 'diez y veinte', texto: '10\n20' }]);

    await page.click('#preload-delete');
    expect(await page.locator('#preload-saved option').allInnerTexts()).toEqual(['Sin entradas guardadas']);
    await page.fill('#preload', '');
    await page.click('#preload-toggle');
  });

  it('una salida larga: subir no salta al final, «Ir al final» lo retoma y la consola guarda las últimas líneas (M79)', async () => {
    await setText('import time\nfor i in range(40):\n    print("\\n".join(str(i * 1000 + k) for k in range(1000)))\n    time.sleep(0.05)\n');
    await page.waitForTimeout(400);
    await page.click('#console-clear');
    const dist = () => page.evaluate(() => {
      const o = document.getElementById('console-out')!;
      return o.scrollHeight - o.scrollTop - o.clientHeight;
    });
    await page.click('#btn-run');
    await page.waitForFunction(() => {
      const o = document.getElementById('console-out')!;
      return o.scrollHeight > 10 * o.clientHeight;
    }, null, { timeout: 60_000 });
    expect(await dist()).toBeLessThan(5);
    expect(await page.locator('#console-end').isHidden()).toBe(true);
    // Subir con la rueda mientras sale: deja de seguir la salida.
    const box = (await page.locator('#console-out').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -3000);
    await page.locator('#console-end').waitFor({ state: 'visible' });
    const top = await page.evaluate(() => document.getElementById('console-out')!.scrollTop);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.getElementById('console-out')!.scrollTop)).toBeLessThanOrEqual(top);
    expect(await dist()).toBeGreaterThan(1000);
    await idle();
    expect(await dist()).toBeGreaterThan(1000);
    // Guarda las últimas 10.000 líneas (más un bloque), con el aviso arriba.
    const text = await page.evaluate(() => document.getElementById('console-out')!.textContent!);
    expect(text).toMatch(/^\(Se descartaron líneas viejas: la consola guarda las últimas 10000\.\)\n/);
    expect(text.endsWith('\n39999\n')).toBe(true);
    const lines = text.split('\n').length;
    expect(lines).toBeGreaterThanOrEqual(10_000);
    expect(lines).toBeLessThan(10_600);
    // «Ir al final» vuelve a seguir la salida.
    await page.click('#console-end');
    expect(await dist()).toBeLessThan(5);
    expect(await page.locator('#console-end').isHidden()).toBe(true);
    await page.click('#console-clear');
  });

  it('paso atrás muestra las pausas anteriores sin que el programa retroceda (M27)', async () => {
    await setText('x = 1\nx = x + 10\nx = x * 2\nprint(x)\n');
    await page.waitForTimeout(400);
    const active = () => page.evaluate(() => document.querySelector('.cm-run-active')?.textContent ?? null);
    const xVal = () => page.evaluate(() => [...document.querySelectorAll('#vars-body .var')].map((e) => e.textContent!).find((t) => t.startsWith('x = '))?.split(' ')[2] ?? null);
    expect(await page.locator('#btn-back').isDisabled()).toBe(true);
    await page.click('#btn-debug');
    await paused();
    expect(await page.locator('#btn-back').isDisabled()).toBe(true); // la primera pausa no tiene anterior
    for (let i = 0; i < 3; i++) {
      const seq = await page.evaluate(() => (window as any).__hijitus.runner().lastPause.seq as number);
      await page.click('#btn-over');
      await page.waitForFunction((n) => {
        const r = (window as any).__hijitus.runner();
        return r.current === 'paused' && r.lastPause?.seq !== n;
      }, seq);
    }
    expect(await active()).toBe('print(x)');
    expect(await xVal()).toBe('22');
    // Atrás: la pausa anterior, con sus variables y lo que cambió en ella; el aviso dice que no retrocede.
    await page.click('#btn-back');
    expect(await active()).toBe('x = x * 2');
    expect(await xVal()).toBe('11');
    expect(await page.locator('#history-note').isVisible()).toBe(true);
    expect(await page.locator('#history-text').innerText()).toContain('Mirando la pausa 3 de 4');
    expect(await page.locator('#history-text').innerText()).toContain('no retrocede');
    expect(await page.evaluate(() => document.body.classList.contains('history-view'))).toBe(true);
    await page.keyboard.press('Control+Shift+F10');
    await page.keyboard.press('Control+Shift+F10');
    expect(await active()).toBe('x = 1');
    expect(await xVal()).toBeNull();
    expect(await page.locator('#btn-back').isDisabled()).toBe(true);
    // Adelante, y «Volver a la pausa actual».
    await page.keyboard.press('Control+Shift+F11');
    expect(await active()).toBe('x = x + 10');
    await page.click('#history-live');
    expect(await active()).toBe('print(x)');
    expect(await page.locator('#history-note').isHidden()).toBe(true);
    // Paso desde una pausa anterior: el programa sigue desde la actual (no volvió atrás).
    await page.click('#btn-back');
    await page.click('#btn-over');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('22');
    expect(await page.evaluate(() => document.body.classList.contains('history-view'))).toBe(false);
    expect(await page.locator('#btn-back').isDisabled()).toBe(true);
  });

  it('el historial del paso atrás se queda con las últimas 500 pausas (M27)', { timeout: 120_000 }, async () => {
    await setText('s = 0\nfor i in range(600):\n    s += i\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    const res = await page.evaluate(async () => {
      const h = (window as any).__hijitus;
      const r = h.runner();
      for (let k = 0; k < 520; k++) {
        const seq = r.lastPause.seq;
        r.command(h.runtime.Cmd.STEP_OVER);
        while (r.current !== 'paused' || r.lastPause.seq === seq) await new Promise((ok) => setTimeout(ok, 0));
      }
      let back = 0;
      while (r.stepBack()) back++;
      return { back, line: r.history[0].pos.line };
    });
    // 521 pausas: quedan 500, y desde la última se puede ir 499 veces atrás.
    expect(res.back).toBe(499);
    expect(await page.locator('#history-text').innerText()).toContain('Mirando la pausa 1 de 500');
    await page.click('#btn-stop');
    await idle();
  });

  it('se depura una clase: Paso adentro entra al método, con self en el inspector y su bloque marcado (M23)', async () => {
    await setText('class Contador:\n    def __init__(self):\n        self.n = 0\n\n    def sumar(self, k):\n        self.n += k\n\n\nc = Contador()\nc.sumar(5)\nprint(c.n)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    const step = async (btn: string) => {
      const seq = await page.evaluate(() => (window as any).__hijitus.runner().lastPause.seq as number);
      await page.click(btn);
      await page.waitForFunction((n) => {
        const r = (window as any).__hijitus.runner();
        return r.current === 'paused' && r.lastPause?.seq !== n;
      }, seq);
    };
    const active = () => page.evaluate(() => document.querySelector('.cm-run-active')?.textContent ?? null);
    // La primera pausa es la cabecera de la clase; Paso la ejecuta entera.
    expect(await active()).toBe('class Contador:');
    await step('#btn-over');
    expect(await active()).toBe('c = Contador()');
    await step('#btn-over');
    await step('#btn-into');
    expect(await active()).toBe('self.n += k');
    expect(await page.locator('#vars-body').innerText()).toContain('En sumar()');
    expect(await page.locator('#vars-body').innerText()).toMatch(/k = 5/);
    expect(await page.locator('#vars-body').innerText()).toMatch(/self = /);
    // El bloque marcado es el de la sentencia del método.
    const marked = await page.evaluate(() => {
      const b = (window as any).__hijitus.runner().activeBlock;
      return b ? [b.type, b.getRootBlock().type] : null;
    });
    expect(marked).toEqual(['py_aug_assign', 'py_class']);
    await page.click('#btn-run');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('5');
  });

  it('Depurar pausa ante una excepción sin atrapar y la muestra en el inspector', async () => {
    await setText('notas = []\nprint(sum(notas) / len(notas))\n');
    await page.waitForTimeout(400);
    await page.click('#btn-debug');
    await paused();
    await page.keyboard.press('F5');
    await paused();
    expect(await page.locator('#vars').innerText()).toContain('ZeroDivisionError: division by zero');
    expect(await page.locator('#console-out').innerText()).toContain('Se intentó dividir por cero');
    await page.keyboard.press('F5');
    await idle();
    expect(await page.locator('#console-out').innerText()).toContain('ZeroDivisionError');
  });

  it('un error resalta la subexpresión y explica en español, con el mensaje original debajo', async () => {
    await setText('notas = [7, 8]\nprint(notas[0] + notas[2])\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await idle();
    const out = await consoleText();
    // La explicación de friendly-traceback, con los datos de este error.
    expect(out).toContain('Ha intentado obtener el elemento con índice `2` de `notas`, una `list` de longitud `2`.');
    expect(out).toContain('IndexError: list index out of range');
    expect(await page.locator('.cm-run-error').allInnerTexts()).toEqual(['notas[2]']);
  });

  it('RUN se niega a ejecutar con huecos ___', async () => {
    await setText('x = ___\nprint(x)\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    expect(await consoleText()).toContain('Hay huecos vacíos');
    expect(await page.locator('.cm-run-error').allInnerTexts()).toEqual(['___']);
  });

  it('Terminar corta un bucle infinito', async () => {
    await setText('while True:\n    pass\n');
    await page.waitForTimeout(400);
    await page.click('#btn-run');
    await page.waitForTimeout(300);
    await page.click('#btn-stop');
    await idle();
    expect(await consoleText()).toContain('Ejecución detenida');
    expect(await page.evaluate(() => (window as any).__hijitus.ws.isReadOnly())).toBe(false);
    expect(errors).toEqual([]);
  });

  it('Reiniciar Python limpia variables del REPL y muestra diagnóstico del Worker (M152)', async () => {
    // Esperar a que la reserva esté lista para comprobar la promoción rápida (< 1 s).
    await page.waitForFunction(() => document.getElementById('worker-diag')?.dataset.reserve === 'ready', null, { timeout: 25_000 });
    expect(await page.locator('#worker-diag').innerText()).toContain('Python: listo');
    expect(await page.locator('#worker-diag').innerText()).toContain('reserva: lista');

    // Definir una variable en el REPL y verificarla.
    await page.fill('#repl-input', 'var_m152 = 99');
    await page.press('#repl-input', 'Enter');
    await idle();
    await page.fill('#repl-input', 'var_m152');
    await page.press('#repl-input', 'Enter');
    await idle();
    expect(await consoleText()).toContain('99');

    // Reiniciar Python desde el menú «⋯» de la terminal.
    const t0 = Date.now();
    await page.click('#console-more-btn');
    await page.click('#console-restart');
    await page.waitForFunction(() => document.getElementById('console-out')?.textContent?.includes('reserva promovida'), null, { timeout: 5000 });
    expect(Date.now() - t0).toBeLessThan(1500);
    await idle();

    // La variable del REPL ya no existe.
    await page.fill('#repl-input', 'var_m152');
    await page.press('#repl-input', 'Enter');
    await idle();
    expect(await consoleText()).toContain('NameError');
    expect(errors).toEqual([]);
  });

  it('exportar Lienzo como PNG y SVG descarga ambos formatos con el dibujo (M163)', async () => {
    const fs = await import('node:fs');
    await setText(
      'import lienzo\nlienzo.rect(0, 0, 400, 100, "#75AADB", relleno=True)\nlienzo.circulo(200, 150, 28, "#FCBF49", relleno=True)\n',
    );
    await page.waitForTimeout(300);
    await page.click('#btn-run');
    await idle();

    expect(await page.locator('#lienzo-export-png').isDisabled()).toBe(false);
    expect(await page.locator('#lienzo-export-svg').isDisabled()).toBe(false);

    const [pngDl] = await Promise.all([page.waitForEvent('download'), page.click('#lienzo-export-png')]);
    expect(pngDl.suggestedFilename()).toBe('lienzo.png');
    const pngBytes = fs.readFileSync(await pngDl.path());
    // Firma mágica PNG: 89 50 4E 47
    expect([...pngBytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const [svgDl] = await Promise.all([page.waitForEvent('download'), page.click('#lienzo-export-svg')]);
    expect(svgDl.suggestedFilename()).toBe('lienzo.svg');
    const svgText = fs.readFileSync(await svgDl.path(), 'utf8');
    expect(svgText).toContain('<svg ');
    expect(svgText).toContain('#75AADB');
    expect(svgText).toContain('#FCBF49');
    expect(errors).toEqual([]);
  });
});
