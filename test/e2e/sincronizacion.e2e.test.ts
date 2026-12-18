/**
 * Sincronización bloques ↔ texto con secuencias aleatorias de ediciones (SPEC
 * §2, §6.3), sobre el workspace real de Blockly y el cableado de main.ts: la
 * caché de pilas, las sentencias de confianza y el re-parseo diferido (§6.1).
 *
 * Cada caso carga un programa del corpus y aplica operaciones al azar, desde
 * los bloques (campo, mover, duplicar, borrar, deshabilitar, soltar como
 * borrador, volver a enganchar) y desde el texto (duplicar, borrar o insertar
 * líneas, cambiar números; solo si CPython acepta el resultado). Después de
 * cada una:
 *  1. el texto es Python válido (todo estado del lienzo tiene un .py válido, §2.5);
 *  2. el workspace leído como modelo es igual al del texto re-parseado;
 *  3. imprimir el workspace desde cero, sin cachés, da el texto actual;
 *  4. las operaciones que no crean ni borran sentencias conservan los IDs (un
 *     campo puede sumar uno: el comentario interno de una expresión multilínea
 *     se reemite en su propia línea, desvío documentado en docs/arquitectura/sincronizacion.md).
 * Al final, deshacer todo vuelve al programa original y rehacer, al final.
 *
 * Reproducible: E2E_SYNC_SEED fija la semilla, E2E_SYNC_OPS las operaciones
 * por programa y E2E_SYNC_ALL=1 suma todo el corpus sintético (por defecto va
 * uno de cada 40, para que la corrida de CI dure poco). Un fallo informa el
 * programa, la semilla y las operaciones hasta ahí.
 *
 * Progreso: con E2E_SYNC_LOG=<archivo> se agrega una línea por programa
 * (número, nombre, operaciones y tiempo), para ver con `tail -f` dónde está
 * una corrida larga y en qué programa se trabó.
 */
import { launchBrowser } from './browser.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type ViteDevServer } from 'vite';

// Semilla fija por defecto, como property.test.ts: CI reproducible. Para explorar, otra semilla.
const SEED = Number(process.env.E2E_SYNC_SEED ?? 20261210);
const OPS = Number(process.env.E2E_SYNC_OPS ?? 6);
const LOG = process.env.E2E_SYNC_LOG;
const progress = (line: string) => {
  if (LOG) appendFileSync(LOG, `${new Date().toISOString().slice(11, 19)} ${line}\n`);
};

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const pageErrors: string[] = [];

/** Generador reproducible (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ¿CPython parsea el texto? (SPEC §2.1, §2.5). Es `ast.parse` y no `compile`:
 * un `return` suelto en el módulo es sintaxis válida que el compilador
 * rechaza después, y el lienzo permite armarlo.
 */
function compiles(src: string): boolean {
  try {
    execFileSync('python3', ['-I', '-c', 'import ast, sys; ast.parse(sys.stdin.read())'], { input: src, stdio: ['pipe', 'ignore', 'ignore'] });
    return true;
  } catch {
    return false;
  }
}

const text = () => page.evaluate(() => (window as any).__hijitus.view.state.doc.toString() as string);
const setDoc = (t: string) =>
  page.evaluate((x) => {
    const v = (window as any).__hijitus.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: x } });
  }, t);
/** Las ediciones desde bloques sincronizan en una microtarea; las de texto, con 300 ms de espera. */
const settle = (ms: number) => page.waitForTimeout(ms);

/** Estado observable después de una operación. */
async function observe() {
  return page.evaluate(() => {
    const h = (window as any).__hijitus;
    const snap = h.snapshot();
    const ws = h.ws;
    // Un `...` junto a otras sentencias es un bloque; solo en su cuerpo, es el cuerpo vacío
    // (§2.5) y no lo es: no cuenta para los IDs estables.
    const ellipsis = (b: any) => b.type === 'py_expr' && b.getInputTargetBlock('VALUE')?.getFieldValue('TEXT') === '...';
    const ids = ws
      .getAllBlocks(false)
      .filter((b: any) => !b.outputConnection && b.isEnabled() && !b.getInheritedDisabled() && !ellipsis(b))
      .map((b: any) => b.id)
      .sort();
    return {
      text: h.view.state.doc.toString() as string,
      snap: snap as { blocks: string; text: string },
      reprint: h.reprint() as string,
      readOnly: ws.isReadOnly() as boolean,
      status: document.getElementById('status')!.textContent as string,
      ids: ids as string[],
    };
  });
}

/**
 * Una operación sobre los bloques, elegida con los números `r` (en [0, 1)).
 * Devuelve su descripción, o null si no aplica a este workspace.
 */
function blockOp(kind: string, r: number[]): Promise<string | null> {
  return page.evaluate(
    ([kind, r]) => {
      const h = (window as any).__hijitus;
      const ws = h.ws;
      const B = h.Blockly;
      const DIS = 'MANUALLY_DISABLED';
      let k = 0;
      const pick = (xs: any[]): any => (xs.length ? xs[Math.floor(r[k++ % r.length]! * xs.length)] : undefined);
      const all = ws.getAllBlocks(false).filter((b: any) => !b.isInsertionMarker() && !b.isShadow());
      const enabled = (b: any) => b.isEnabled() && !b.getInheritedDisabled();
      const stmts = all.filter((b: any) => b.previousConnection && enabled(b));
      const desc = (b: any) => `${b.type}#${b.id}`;
      const isUnder = (c: any, b: any) => {
        for (let x = c; x; x = x.getParent()) if (x === b) return true;
        return false;
      };
      const bottom = () => Math.max(0, ...ws.getTopBlocks(false).map((b: any) => b.getRelativeToSurfaceXY().y + b.getHeightWidth().height));
      switch (kind) {
        case 'campo': {
          const NUMS = ['0', '7', '42', '3.5', '1e3', '100000'];
          const STRS = ['"hola"', "'ñandú'", '"con \\"comillas\\""', "'🙂 emoji'", '""', "'a\\\\b'"];
          const cands: [any, string, string[]][] = [];
          for (const b of all) {
            if (b.type === 'py_number') cands.push([b, 'RAW', NUMS]);
            else if (b.type === 'py_string') cands.push([b, 'RAW', STRS]);
            else if (b.type === 'py_comment') cands.push([b, 'TEXT', ['# un comentario', '# con ñ y acentos: á é']]);
            else if (b.type === 'py_def') cands.push([b, 'NAME', ['funcion_nueva', 'otra']]);
            else if (b.type === 'py_class') cands.push([b, 'NAME', ['ClaseNueva', 'Ñandú']]);
            else if (b.type === 'py_getattr') cands.push([b, 'ATTR', ['valor', 'año']]);
          }
          const c = pick(cands);
          if (!c) return null;
          const [b, name, vals] = c;
          const cur = b.getFieldValue(name);
          const v = pick(vals.filter((x: string) => x !== cur));
          if (v === undefined) return null;
          b.setFieldValue(v, name);
          return `campo ${desc(b)}.${name} ${JSON.stringify(cur)} → ${JSON.stringify(v)}`;
        }
        case 'mover': {
          const b = pick(stmts.filter((x: any) => x.getParent() || x.getNextBlock()));
          if (!b) return null;
          const targets: any[] = [];
          for (const c of stmts) {
            if (isUnder(c, b)) continue;
            if (c.nextConnection && (!c.nextConnection.targetBlock() || b.nextConnection)) targets.push(c.nextConnection);
            for (const inp of c.inputList)
              if (inp.type === B.inputs.inputTypes.STATEMENT && (!inp.connection.targetBlock() || b.nextConnection)) targets.push(inp.connection);
          }
          const t = pick(targets.filter((t) => t !== b.previousConnection.targetConnection));
          if (!t) return null;
          b.unplug(true);
          t.connect(b.previousConnection);
          return `mover ${desc(b)} → ${desc(t.getSourceBlock())}`;
        }
        case 'duplicar': {
          const b = pick(stmts.filter((x: any) => x.nextConnection));
          if (!b) return null;
          const st = B.serialization.blocks.save(b, { addNextBlocks: false, saveIds: false, addCoordinates: false });
          const nb = B.serialization.blocks.append(st, ws);
          b.nextConnection.connect(nb.previousConnection);
          return `duplicar ${desc(b)}`;
        }
        case 'borrar': {
          const b = pick(stmts);
          if (!b) return null;
          const d = desc(b);
          b.dispose(true);
          return `borrar ${d}`;
        }
        case 'deshabilitar': {
          const b = pick(stmts);
          if (!b) return null;
          b.setDisabledReason(true, DIS);
          return `deshabilitar ${desc(b)}`;
        }
        case 'soltar': {
          const b = pick(stmts.filter((x: any) => x.getParent()));
          if (!b) return null;
          b.unplug(true);
          b.moveTo(new B.utils.Coordinate(40, bottom() + 60));
          return `soltar ${desc(b)}`;
        }
        case 'envolver':
        case 'desenvolver': {
          // Por el menú del bloque, como el alumno (M65, M66).
          const menuOf = (b: any) => {
            const opts: any[] = [];
            b.customContextMenu(opts);
            return opts;
          };
          const want = kind === 'envolver' ? 'Envolver en…' : 'Quitar el ';
          const b = pick(stmts.filter((x: any) => menuOf(x).some((o) => o.text.startsWith(want))));
          if (!b) return null;
          menuOf(b)
            .find((o) => o.text.startsWith(want))
            .callback();
          if (kind === 'desenvolver') return `desenvolver ${desc(b)}`;
          const sel = document.getElementById('wrap-kind') as HTMLSelectElement;
          sel.value = pick(['if', 'for', 'while', 'def', 'try']);
          const n = (document.getElementById('wrap-count') as HTMLInputElement);
          n.value = String(1 + Math.floor(r[k++ % r.length]! * Math.min(3, Number(n.max))));
          (document.getElementById('ask-ok') as HTMLButtonElement).click();
          return `envolver ${desc(b)} en ${sel.value} (${n.value})`;
        }
        case 'enganchar': {
          const loose = ws.getTopBlocks(false).filter((x: any) => x.previousConnection && !x.isEnabled());
          const b = pick(loose);
          const t = pick(stmts.filter((x: any) => x.nextConnection && !x.nextConnection.targetBlock() && !isUnder(x, b)));
          if (!b || !t) return null;
          t.nextConnection.connect(b.previousConnection);
          b.setDisabledReason(false, DIS);
          return `enganchar ${desc(b)} → ${desc(t)}`;
        }
        case 'crear': {
          // M03: crear un bloque desde la paleta (como al soltarlo en el lienzo).
          const kindNew = pick(['py_pass', 'py_assign']);
          const state =
            kindNew === 'py_pass'
              ? { type: 'py_pass', x: 40, y: bottom() + 60 }
              : {
                  type: 'py_assign',
                  x: 40,
                  y: bottom() + 60,
                  extraState: { n: 1 },
                  fields: { T0: `p_${Math.floor(r[k++ % r.length]! * 90) + 10}` },
                  inputs: { VALUE: { block: { type: 'py_number', fields: { RAW: String(Math.floor(r[k++ % r.length]! * 99)) } } } },
                };
          const nb = B.serialization.blocks.append(state, ws);
          return `crear ${desc(nb)}`;
        }
        case 'opaco': {
          // M03: editar el código de un bloque opaco.
          const opaques = ws.getAllBlocks(false).filter((x: any) => x.isEnabled() && (x.type === 'py_opaque_stmt' || x.type === 'py_opaque_expr'));
          const b = pick(opaques);
          if (!b) return null;
          const next = b.type === 'py_opaque_stmt' ? `pass  # op ${Math.floor(r[k++ % r.length]! * 99)}` : `(${Math.floor(r[k++ % r.length]! * 99)} + 1)`;
          b.setFieldValue(next, 'TEXT');
          return `opaco ${desc(b)} = ${next}`;
        }
        case 'renombrar': {
          // M03: renombrar una variable desde el menú del bloque.
          const menuOf = (b: any) => {
            const opts: any[] = [];
            b.customContextMenu(opts);
            return opts;
          };
          const b = pick(ws.getAllBlocks(false).filter((x: any) => x.isEnabled() && menuOf(x).some((o) => o.text?.startsWith('Renombrar '))));
          if (!b) return null;
          const opt = menuOf(b).find((o: any) => o.text?.startsWith('Renombrar '));
          opt.callback();
          const field = document.getElementById('ask-field') as HTMLInputElement | null;
          if (!field) return null;
          const nuevo = `ren_${Math.floor(r[k++ % r.length]! * 900) + 100}`;
          field.value = nuevo;
          (document.getElementById('ask-ok') as HTMLButtonElement).click();
          return `renombrar ${desc(b)} → ${nuevo}`;
        }
        case 'colapsar': {
          // M03: colapsar o expandir una sentencia compuesta.
          const comp = stmts.filter((x: any) => ['py_if', 'py_for', 'py_while', 'py_def', 'py_try', 'py_class'].includes(x.type));
          const b = pick(comp);
          if (!b) return null;
          b.setCollapsed(!b.isCollapsed());
          return `colapsar ${desc(b)} (${b.isCollapsed() ? 'si' : 'no'})`;
        }
      }
      return null;
    },
    [kind, r] as const,
  );
}

/** Una edición de texto que CPython acepta, o null. */
function textOp(src: string, rand: () => number): { desc: string; next: string } | null {
  const lines = src.split('\n');
  const at = (n: number) => Math.floor(rand() * n);
  for (let intento = 0; intento < 8; intento++) {
    const kind = ['duplicar', 'borrar', 'insertar', 'numero'][at(4)]!;
    const i = at(Math.max(1, lines.length - 1));
    let next: string;
    if (kind === 'duplicar') next = [...lines.slice(0, i + 1), lines[i]!, ...lines.slice(i + 1)].join('\n');
    else if (kind === 'borrar') next = [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n');
    else if (kind === 'insertar') {
      const indent = /^\s*/.exec(lines[i + 1] ?? '')![0];
      next = [...lines.slice(0, i + 1), `${indent}print("nuevo ñ", ${i})`, ...lines.slice(i + 1)].join('\n');
    } else {
      const nums = [...src.matchAll(/\b[1-9]\d*\b/g)];
      if (!nums.length) continue;
      const m = nums[at(nums.length)]!;
      next = src.slice(0, m.index) + String(1 + at(999)) + src.slice(m.index! + m[0].length);
    }
    if (next !== src && compiles(next)) return { desc: `texto ${kind} (línea ${i + 1})`, next };
  }
  return null;
}

beforeAll(async () => {
  server = await createServer({ server: { port: 0 }, logLevel: 'silent' });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => document.getElementById('status')!.textContent!.startsWith('Sincronizado'), null, { timeout: 60_000 });
}, 120_000);

afterAll(async () => {
  if (process.env.E2E_SCREENSHOT) await page.screenshot({ path: process.env.E2E_SCREENSHOT });
  await browser?.close();
  await server?.close();
});

const files = [
  ...readdirSync('test/corpus')
    .filter((f) => f.endsWith('.py'))
    .sort(),
  ...readdirSync('test/corpus/sintetico')
    .filter((f) => f.endsWith('.py'))
    .sort()
    .filter((_, i) => process.env.E2E_SYNC_ALL === '1' || i % 40 === 0)
    .map((f) => `sintetico/${f}`),
].filter((f) => !process.env.E2E_SYNC_FILE || f.includes(process.env.E2E_SYNC_FILE));

const BLOCK_OPS = [
  'campo',
  'campo',
  'mover',
  'mover',
  'duplicar',
  'borrar',
  'deshabilitar',
  'soltar',
  'enganchar',
  'envolver',
  'desenvolver',
  'crear',
  'opaco',
  'renombrar',
  'colapsar',
  'formatear',
  'pegar',
];
/** Las que no borran sentencias habilitadas: conservan sus IDs. */
const KEEP_IDS = new Set(['campo', 'mover', 'envolver', 'colapsar']);
/** Las que editan el texto desde el menú del bloque (M65, M66, M03): esperan la sincronización texto → bloques. */
const TEXT_EDITS = new Set(['envolver', 'desenvolver', 'renombrar', 'formatear', 'pegar']);

describe('regresiones encontradas por las ediciones aleatorias', () => {
  const snapshotOk = async () => {
    const o = await observe();
    expect(o.snap.blocks).toBe(o.snap.text);
    expect(o.reprint).toBe(o.text);
    return o;
  };

  it('un cambio del lienzo que llega después de reemplazar el texto no lo pisa: manda el texto', async () => {
    await setDoc('a = 1\nb = 2\nc = 3\n');
    await settle(600);
    // Blockly entrega el evento del campo en un cuadro posterior: para entonces, el texto ya es otro.
    await page.evaluate(() => {
      const h = (window as any).__hijitus;
      const n = h.ws.getAllBlocks(true).find((b: any) => b.type === 'py_number');
      n.setFieldValue('9', 'RAW');
      h.view.dispatch({ changes: { from: 0, to: h.view.state.doc.length, insert: 'def f():\n    return 5\n' } });
    });
    await settle(800);
    const o = await snapshotOk();
    expect(o.text).toBe('def f():\n    return 5\n');
    expect(o.status).toMatch(/^Sincronizado/);
  });

  it('intercambiar dos sentencias de un cuerpo conserva los dos bloques y no cuelga el lienzo', async () => {
    // Con los IDs conservados (M52), la cola vieja de la segunda contiene a la
    // primera: el redibujo cerraba un ciclo y Blockly quedaba en un bucle.
    await setDoc('if True:\n    if 1:\n        pass\n    while 0:\n        pass\nprint(2)\n');
    await settle(600);
    const ids = async () => (await observe()).ids;
    const before = await ids();
    await setDoc('if True:\n    while 0:\n        pass\n    if 1:\n        pass\nprint(2)\n');
    await settle(450);
    await snapshotOk();
    expect([...(await ids())].sort()).toEqual([...before].sort());
    await page.evaluate(() => (window as any).__hijitus.history.undo());
    await settle(450);
    await snapshotOk();
  });

  it('duplicar un for, cambiar la copia y deshacer: el cuerpo del original queda con los IDs del modelo', async () => {
    const src = 'for _ in range(5):\n    print(1)\n    print(2)\nprint("fin")\n';
    await setDoc(src);
    await settle(600);
    // Duplicar y cambiar el número de la copia, en un mismo grupo del
    // historial: un solo deshacer quita la copia ya distinta del original.
    await blockOp('duplicar', [0, 0, 0]);
    await settle(150);
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const nums = ws.getAllBlocks(true).filter((b: any) => b.type === 'py_number' && b.getFieldValue('RAW') === '5');
      nums[1].setFieldValue('0', 'RAW');
    });
    await settle(150);
    expect(await text()).toBe('for _ in range(5):\n    print(1)\n    print(2)\nfor _ in range(0):\n    print(1)\n    print(2)\nprint("fin")\n');
    await page.evaluate(() => (window as any).__hijitus.history.undo());
    await settle(450);
    expect((await snapshotOk()).text).toBe(src);
  });

  it('los IDs del cuerpo pasan de un for borrado a otro igual: el lienzo los toma', async () => {
    // El LCS empareja primero el sufijo común: el cuerpo del for que queda
    // recibe los IDs del cuerpo del for borrado, aunque su texto no cambió.
    await setDoc('a = 1\nfor _ in range(5):\n    print(1)\nfor _ in range(0):\n    print(1)\n');
    await settle(600);
    await setDoc('a = 2\nfor _ in range(5):\n    print(1)\n');
    await settle(600);
    await snapshotOk();
  });

  it('intercambiar dos sentencias idénticas sin cambiar el texto actualiza los IDs del modelo', async () => {
    await setDoc('x = 1\nprint(x)\nprint(x)\n');
    await settle(600);
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      const [a, b] = ws.getAllBlocks(true).filter((x: any) => x.type === 'py_expr');
      a.unplug(true);
      b.nextConnection.connect(a.previousConnection);
    });
    await settle(150);
    expect((await snapshotOk()).text).toBe('x = 1\nprint(x)\nprint(x)\n');
  });

  it('deshabilitar un def entre dos borradores no los funde', async () => {
    const src = 'x = 1\n# [borrador] a = 1\n\n\ndef f():\n    return 2\n\n\n# [borrador] b = 2\nprint(x)\n';
    await setDoc(src);
    await settle(600);
    await page.evaluate(() => {
      const ws = (window as any).__hijitus.ws;
      ws.getAllBlocks(false).find((b: any) => b.type === 'py_def').setDisabledReason(true, 'MANUALLY_DISABLED');
    });
    await settle(450);
    const o = await snapshotOk();
    expect(o.text).toContain('# [borrador] a = 1\n\n\n# [borrador] def f():\n# [borrador]     return 2\n\n\n# [borrador] b = 2\n');
  });

  it('formatear un programa ya formateado no deja la barra en «Formateando…» (M03)', async () => {
    await setDoc('x = 1\n');
    await settle(450);
    await page.click('#format');
    await page.waitForFunction(() => document.getElementById('format')?.getAttribute('aria-busy') !== 'true', null, { timeout: 30_000 });
    await settle(300);
    const o = await snapshotOk();
    expect(o.status).toBe('Sin cambios: el programa ya estaba formateado.');
  });
});

describe(`sincronización con ediciones aleatorias (semilla ${SEED}, ${OPS} por programa)`, () => {
  it(
    'cada paso deja texto válido, bloques iguales al texto, la impresión sin cachés igual, y los IDs estables',
    async () => {
      let probados = 0;
      const opCounts = new Map<string, number>();
      progress(`semilla ${SEED}: ${files.length} programas, ${OPS} operaciones cada uno`);
      for (const [n, f] of files.entries()) {
        const t0 = Date.now();
        const src = readFileSync(`test/corpus/${f}`, 'utf8');
        if (!compiles(src)) continue;
        await setDoc(src);
        await settle(450);
        const start = await observe();
        // Un programa que Tree-sitter no acepta entero (divergencias) deja el lienzo de solo lectura.
        if (start.readOnly || start.snap.blocks !== start.snap.text) continue;
        probados++;
        // El historial agrupa cambios contiguos a menos de 500 ms (newGroupDelay):
        // la carga del programa tiene que quedar en su propio grupo para volver a ella.
        await settle(600);
        const rand = rng(SEED * 1000 + n);
        const log: string[] = [];
        let prev = start;
        let now = start;
        const where = () =>
          `${f} (semilla ${SEED}):\n  ${log.join('\n  ')}\n--- texto anterior ---\n${prev.text}\n--- texto ---\n${now.text}`;
        let applied = 0;
        for (let step = 0; step < OPS; step++) {
          let done: string | null;
          let kind: string;
          if (rand() < 0.3) {
            kind = 'texto';
            const t = textOp(prev.text, rand);
            done = t?.desc ?? null;
            if (t) {
              await setDoc(t.next);
              await settle(450);
            }
          } else {
            kind = BLOCK_OPS[Math.floor(rand() * BLOCK_OPS.length)]!;
            if (kind === 'formatear') {
              const ok = await page.evaluate(() => {
                const btn = document.getElementById('format') as HTMLButtonElement | null;
                if (!btn || btn.disabled) return false;
                btn.click();
                return true;
              });
              done = ok ? 'formatear (ruff)' : null;
              if (done) {
                await page.waitForFunction(() => document.getElementById('format')?.getAttribute('aria-busy') !== 'true', null, { timeout: 30_000 });
                await settle(450);
              }
            } else if (kind === 'pegar') {
              const snippet = 'pegado_ok = 1\n';
              done = await page.evaluate((snip) => {
                const h = (window as any).__hijitus;
                const doc = h.view.state.doc.toString();
                const at = doc.length;
                const prefix = doc.endsWith('\n') || doc === '' ? '' : '\n';
                h.view.dispatch({ changes: { from: at, to: at, insert: prefix }, selection: { anchor: at + prefix.length } });
                const dt = new DataTransfer();
                dt.setData('text/plain', snip);
                h.view.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                return 'pegar texto';
              }, snippet);
              if (done) await settle(450);
            } else {
              done = await blockOp(kind, [rand(), rand(), rand()]);
              if (done) await settle(TEXT_EDITS.has(kind) ? 450 : 150);
            }
          }
          if (!done) continue;
          opCounts.set(kind, (opCounts.get(kind) ?? 0) + 1);
          log.push(done);
          now = await observe();
          if (now.text === prev.text) {
            // Una operación que no cambió el texto no agrega historial.
            log[log.length - 1] += ' (sin cambio)';
          } else applied++;
          expect(now.readOnly, where()).toBe(false);
          expect(now.status, where()).toMatch(/^(Sincronizado|Sin cambios: el programa ya estaba formateado)/);
          expect(compiles(now.text), where()).toBe(true);
          expect(now.snap.blocks, where()).toBe(now.snap.text);
          expect(now.reprint, where()).toBe(now.text);
          if (KEEP_IDS.has(kind)) expect(prev.ids.filter((id) => !now.ids.includes(id)), where()).toEqual([]);
          prev = now;
        }
        // Deshacer vuelve al programa cargado; rehacer, al último texto. El
        // historial guarda unos 100 eventos (y esta prueba carga muchos
        // programas), así que se deshace hasta llegar, con un tope.
        const final = prev.text;
        await page.evaluate(
          ([src, max]) => {
            const h = (window as any).__hijitus;
            for (let i = 0; i < max! && h.view.state.doc.toString() !== src; i++) h.history.undo();
          },
          [src, 2 * OPS + 2] as const,
        );
        await settle(450);
        const undone = await observe();
        expect(undone.text, `${where()}\n(después de deshacer ${applied})`).toBe(src);
        expect(undone.snap.blocks, where()).toBe(undone.snap.text);
        await page.evaluate(() => {
          const h = (window as any).__hijitus.history;
          for (let i = 0; i < 200 && h.depth()[1] > 0; i++) h.redo();
        });
        await settle(450);
        const redone = await observe();
        expect(redone.text, `${where()}\n(después de rehacer)`).toBe(final);
        expect(redone.snap.blocks, where()).toBe(redone.snap.text);
        progress(`[${n + 1}/${files.length}] ${f}: ${applied} cambios, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      }
      progress(`semilla ${SEED}: terminó, ${probados} programas probados`);
      expect(probados).toBeGreaterThan(20);
      if (!process.env.E2E_SYNC_FILE) {
        for (const op of ['crear', 'opaco', 'renombrar', 'colapsar', 'formatear', 'pegar']) {
          expect(opCounts.get(op) ?? 0, `operación M03 «${op}» no apareció`).toBeGreaterThan(0);
        }
      }
      expect(pageErrors).toEqual([]);
    },
    // Con E2E_SYNC_ALL=1 son unos 350 programas.
    process.env.E2E_SYNC_ALL === '1' ? 3_600_000 : 600_000,
  );
});
