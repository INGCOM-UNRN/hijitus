import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import type { Module, Stmt } from '../src/sync/model.js';
import { childBodies, walkStmts } from '../src/sync/model.js';
import { indexParsed, minimalChange, printModule } from '../src/sync/print.js';
import { blocksOf, judge, loadCorpus } from './helpers.js';

const corpus = loadCorpus();

function clone<T>(x: T): T {
  return structuredClone(x);
}

/** Todos los cuerpos del módulo (incluido el del módulo mismo). */
function allBodies(m: Module): Stmt[][] {
  const out: Stmt[][] = [m.body];
  for (const { stmt } of walkStmts(m.body)) out.push(...childBodies(stmt));
  return out;
}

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

describe('impresión reutilizando el texto fuente (SPEC §2.2)', () => {
  for (const { name, src } of corpus) {
    it(`${name}: sin cambios, el texto sale byte a byte igual`, async () => {
      const m = await blocksOf(src);
      expect(printModule(m, src, indexParsed(m))).toBe(src);
    });
  }

  it('editar un bloque solo cambia las líneas de su sentencia', async () => {
    for (const { name, src } of corpus) {
      const parsed = await blocksOf(src);
      const idx = indexParsed(parsed);
      for (const { stmt } of walkStmts(parsed.body)) {
        if (stmt.kind !== 'assign') continue;
        const m = clone(parsed);
        const s = [...walkStmts(m.body)].find((x) => x.stmt.id === stmt.id)!.stmt;
        if (s.kind !== 'assign') continue;
        s.value = { kind: 'number', raw: '42' };
        const out = printModule(m, src, idx);
        const c = minimalChange(src, out)!;
        const lineStart = src.lastIndexOf('\n', stmt.range!.from - 1) + 1;
        const lineEnd = src.indexOf('\n', stmt.range!.to);
        expect(c.from, `${name} @${stmt.range!.from}`).toBeGreaterThanOrEqual(lineStart);
        expect(c.to, `${name} @${stmt.range!.from}`).toBeLessThanOrEqual(lineEnd < 0 ? src.length : lineEnd);
      }
    }
  });

  it('un texto vacío o de solo líneas en blanco se reimprime igual', async () => {
    for (const src of ['', '\n', '\n\n', '   \n\t\n']) {
      const m = await blocksOf(src);
      expect(m.body).toEqual([]);
      expect(printModule(m, src, indexParsed(m))).toBe(src);
    }
  });

  it('cambiar solo el nombre de una variable llega al texto', async () => {
    const src = 'total = 0\nprint(total)\n';
    const parsed = await blocksOf(src);
    const m = clone(parsed);
    const s = m.body[1]!;
    if (s.kind !== 'expr' || s.value.kind !== 'call' || s.value.args[0]!.kind !== 'name') throw new Error();
    s.value.args[0]!.name = 'suma';
    expect(printModule(m, src, indexParsed(parsed))).toBe('total = 0\nprint(suma)\n');
  });

  it('mutaciones aleatorias: el texto impreso equivale a G del workspace', async () => {
    const r = rng(7);
    const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const cases: { printed: string; canonical: string; what: string }[] = [];
    let n = 0;
    for (const { name, src } of corpus) {
      const parsed = await blocksOf(src);
      const idx = indexParsed(parsed);
      for (let k = 0; k < 40; k++) {
        const m = clone(parsed);
        const ops: string[] = [];
        for (let step = 0; step < 1 + Math.floor(r() * 3); step++) {
          const bodies = allBodies(m).filter((b) => b.length > 0);
          const op = bodies.length ? Math.floor(r() * 4) : 3;
          if (op === 0) {
            // Borrar
            const b = pick(bodies);
            b.splice(Math.floor(r() * b.length), 1);
            ops.push('borrar');
          } else if (op === 1) {
            // Mover (corte y pegado) a otro cuerpo, sin meterlo en sí mismo
            const b = pick(bodies);
            const i = Math.floor(r() * b.length);
            const [s] = b.splice(i, 1);
            const inside = new Set(allBodies({ body: [s!] }).slice(1));
            const targets = allBodies(m).filter((t) => !inside.has(t));
            const t = pick(targets);
            t.splice(Math.floor(r() * (t.length + 1)), 0, s!);
            ops.push('mover');
          } else if (op === 2) {
            // Editar una expresión
            const all = [...walkStmts(m.body)].map((x) => x.stmt).filter((s) => s.kind === 'assign' || s.kind === 'expr');
            if (!all.length) continue;
            const s = pick(all);
            if (s.kind === 'assign' || s.kind === 'expr') s.value = { kind: 'name', name: 'editado' };
            ops.push('editar');
          } else {
            // Insertar un bloque nuevo (sin rango)
            const t = pick(allBodies(m));
            t.splice(Math.floor(r() * (t.length + 1)), 0, {
              kind: 'expr',
              id: `nuevo${++n}`,
              value: { kind: 'call', callee: 'print', args: [{ kind: 'string', raw: '"nuevo"' }], kwargs: [] },
            });
            ops.push('insertar');
          }
        }
        cases.push({ printed: printModule(m, src, idx), canonical: generate(m), what: `${name} [${ops.join(', ')}]` });
      }
    }
    const js = judge(cases.flatMap((c) => [c.printed, c.canonical]));
    cases.forEach((c, i) => {
      const [p, g] = [js[2 * i]!, js[2 * i + 1]!];
      expect(p.error, `${c.what}\n${c.printed}`).toBeNull();
      expect(p.ast, `${c.what}\n${c.printed}`).toBe(g.ast);
      expect(p.comments, c.what).toEqual(g.comments);
    });
  });
});

describe('unidad de sangría del texto fuente', () => {
  it('detecta 2 espacios, tabs y 4 por defecto', async () => {
    const { indentUnit } = await import('../src/sync/generate.js');
    expect(indentUnit('def f():\n  return 1\n')).toBe('  ');
    expect(indentUnit('x = 1  # a:\nif x:  # b\n\tprint(x)\n')).toBe('\t');
    expect(indentUnit('x = 1\n')).toBe('    ');
  });

  it('regenerar una compuesta en un archivo con sangría de 2 no re-sangra a sus hermanas', async () => {
    const src = 'def f(d):\n  pos = 0\n  for i in d:\n    pos = i\n  return pos\n';
    const parsed = await blocksOf(src);
    const m = clone(parsed);
    const f = m.body[0]!;
    if (f.kind !== 'def') throw new Error();
    const a = f.body[0]!;
    if (a.kind !== 'assign') throw new Error();
    a.value = { kind: 'number', raw: '42' };
    // Cuerpo nuevo en el for: se genera con la unidad del archivo.
    const loop = f.body[1]!;
    if (loop.kind !== 'for') throw new Error();
    loop.body.push({ kind: 'expr', value: { kind: 'call', callee: 'print', args: [{ kind: 'name', name: 'i' }], kwargs: [] }, id: 'nuevo' });
    expect(printModule(m, src, indexParsed(parsed))).toBe('def f(d):\n  pos = 42\n  for i in d:\n    pos = i\n    print(i)\n  return pos\n');
  });
});
