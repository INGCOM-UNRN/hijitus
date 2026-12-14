import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import type { Module, Stmt } from '../src/sync/model.js';
import { walkStmts } from '../src/sync/model.js';
import { applyChange, stmtPatch } from '../src/sync/patch.js';
import { reconcile } from '../src/sync/reconcile.js';
import { defaultIdGen, toBlocks } from '../src/sync/toBlocks.js';
import { blocksOf, getParser, judge, loadCorpus } from './helpers.js';

const stmts = (m: Module): Stmt[] => [...walkStmts(m.body)].map((x) => x.stmt);

describe('rangos (SPEC §4.3: unidades UTF-16 como CodeMirror 6)', () => {
  it('los rangos de sentencia apuntan al texto correcto con ñ y emojis', async () => {
    const src = 'señal = "🐍🐍"  # 🐍\nprint(señal)\n';
    const m = await blocksOf(src);
    const [a, b] = m.body;
    expect(src.slice(a!.range!.from, a!.range!.to)).toBe('señal = "🐍🐍"  # 🐍');
    expect(src.slice(b!.range!.from, b!.range!.to)).toBe('print(señal)');
  });
});

describe('4. localidad de parches (SPEC §1.2.4, §2.2)', () => {
  it('re-emitir cualquier sentencia del corpus en su lugar conserva AST y comentarios', async () => {
    const cases: { src: string; patched: string; where: string }[] = [];
    for (const { name, src } of loadCorpus()) {
      const m = await blocksOf(src);
      for (const s of stmts(m)) {
        const c = stmtPatch(src, s);
        cases.push({ src, patched: applyChange(src, c), where: `${name} @${s.range!.from} (${s.kind})` });
      }
    }
    const js = judge(cases.flatMap((c) => [c.src, c.patched]));
    cases.forEach((c, i) => {
      const [orig, back] = [js[2 * i]!, js[2 * i + 1]!];
      expect(back.error, `${c.where}\n${c.patched}`).toBeNull();
      expect(back.ast, c.where).toBe(orig.ast);
      expect(back.comments, c.where).toEqual(orig.comments);
    });
  });

  it('editar un bloque solo cambia el rango de su sentencia', async () => {
    const src = 'a = 1   # uno\nif a:\n    b   =   2\n    c = 3\nd = 4\n';
    const m = await blocksOf(src);
    const b = stmts(m).find((s) => s.kind === 'assign' && s.targets[0]?.kind === 'name' && s.targets[0].name === 'b')!;
    if (b.kind !== 'assign') throw new Error();
    b.value = { kind: 'number', raw: '42' };
    const out = applyChange(src, stmtPatch(src, b));
    expect(out).toBe('a = 1   # uno\nif a:\n    b = 42\n    c = 3\nd = 4\n');
  });

  it('el parche respeta la sangría y el comentario final', async () => {
    const src = 'def f():\n    while x:\n        x  -=  1  # baja\n';
    const m = await blocksOf(src);
    const s = stmts(m).find((x) => x.kind === 'aug_assign')!;
    if (s.kind !== 'aug_assign') throw new Error();
    s.op = '+=';
    expect(applyChange(src, stmtPatch(src, s))).toBe('def f():\n    while x:\n        x += 1  # baja\n');
  });
});

describe('reconciliación con IDs estables (SPEC §2.4)', () => {
  async function parse(src: string, prefix: string) {
    const p = await getParser();
    return toBlocks(p.parse(src), src, defaultIdGen(prefix)).module;
  }
  const idOf = (m: Module, pred: (s: Stmt) => boolean) => stmts(m).find(pred)?.id;
  const header = (txt: string) => (s: Stmt) => s.kind === 'expr' && JSON.stringify(s.value).includes(txt);

  it('insertar una línea arriba conserva los IDs de lo demás', async () => {
    const a = await parse('print(1)\nprint(2)\nwhile x:\n    print(3)\n', 'a');
    const b = await parse('x = 0\nprint(1)\nprint(2)\nwhile x:\n    print(3)\n', 'b');
    const changed = reconcile(a, b);
    expect(idOf(b, header('"1"'))).toBe(idOf(a, header('"1"')));
    expect(idOf(b, header('"3"'))).toBe(idOf(a, header('"3"')));
    expect(stmts(b).filter((s) => s.id.startsWith('b')).map((s) => s.kind)).toEqual(['assign']);
    expect(changed.size).toBe(1);
  });

  it('editar una sentencia conserva su ID (emparejamiento por tipo en el hueco)', async () => {
    const a = await parse('x = 1\ny = 2\nz = 3\n', 'a');
    const b = await parse('x = 1\ny = 200\nz = 3\n', 'b');
    const changed = reconcile(a, b);
    expect(b.body.map((s) => s.id)).toEqual(a.body.map((s) => s.id));
    expect([...changed]).toEqual([a.body[1]!.id]);
  });

  it('sentencias idénticas se desambiguan por orden relativo', async () => {
    const a = await parse('print(1)\nprint(1)\nprint(1)\n', 'a');
    const b = await parse('print(1)\nprint(1)\n', 'b');
    reconcile(a, b);
    expect(b.body.map((s) => s.id)).toEqual([a.body[0]!.id, a.body[1]!.id]);
  });

  it('intercambiar dos sentencias conserva los IDs de las dos, aunque la LCS elija una (M52)', async () => {
    const a = await parse('def f():\n    return 1\n\nfor i in range(3):\n    print(i)\n    print(i * 2)\n', 'a');
    const b = await parse('for i in range(3):\n    print(i)\n    print(i * 2)\n\ndef f():\n    return 1\n', 'b');
    reconcile(a, b);
    const ids = (m: Module) => new Map(stmts(m).map((s) => [s.kind + ':' + JSON.stringify(s).slice(0, 60).replace(/"id":"[^"]*"/, ''), s.id]));
    expect(ids(b)).toEqual(ids(a));
    expect(stmts(b).some((s) => s.id.startsWith('b'))).toBe(false);
  });

  it('una sentencia que pasa a borrador conserva su ID, y al volver también (M51)', async () => {
    const p = await getParser();
    const parseD = (src: string, prefix: string) => toBlocks(p.parse(src), src, defaultIdGen(prefix), (c) => p.parse(c)).module;
    const a = parseD('x = 1\nif x:\n    print(x)\ny = 2\n', 'a');
    const b = parseD('x = 1\n# [borrador] if x:\n# [borrador]     print(x)\ny = 2\n', 'b');
    reconcile(a, b);
    const ifId = a.body[1]!.id;
    const d = b.body[1]!;
    expect(d.kind).toBe('draft');
    expect(d.id).toBe(ifId);
    if (d.kind !== 'draft') throw new Error();
    expect(d.body[0]!.id).toBe(ifId); // el bloque deshabilitado es el mismo
    const c = parseD('x = 1\nif x:\n    print(x)\ny = 2\n', 'c');
    reconcile(b, c);
    expect(c.body[1]!.id).toBe(ifId);
    expect(c.body.map((s) => s.id)).toEqual(a.body.map((s) => s.id));
  });

  it('emparejar fuera de los huecos nunca invierte el anidamiento (el lienzo colgaría un bloque de sí mismo)', async () => {
    const p = await getParser();
    const parseD = (src: string, prefix: string) => toBlocks(p.parse(src), src, defaultIdGen(prefix), (c) => p.parse(c)).module;
    const a = parseD('if a:\n    if b:\n        x = 1\n', 'a');
    const b = parseD('if b:\n    if a:\n        x = 1\n', 'b');
    reconcile(a, b);
    const outerA = a.body[0]!;
    const innerA = outerA.kind === 'if' ? outerA.clauses[0]!.body[0]! : null;
    const outerB = b.body[0]!;
    const innerB = outerB.kind === 'if' ? outerB.clauses[0]!.body[0]! : null;
    // Si el de afuera de antes queda adentro, el de adentro de antes no puede quedar afuera.
    expect(innerB!.id === outerA.id && outerB.id === innerA!.id).toBe(false);
    expect(new Set([outerB.id, innerB!.id]).size).toBe(2);
  });

  it('mover una sentencia dentro de un bloque conserva su ID', async () => {
    const a = await parse('if c:\n    pass\nprint(9)\n', 'a');
    const b = await parse('if c:\n    pass\n    print(9)\n', 'b');
    reconcile(a, b);
    expect(idOf(b, header('"9"'))).toBe(idOf(a, header('"9"')));
  });
});

describe('conformidad Tree-sitter vs. CPython (SPEC §2.1)', () => {
  it('una sentencia que Tree-sitter pega a la anterior queda opaca y se reporta', async () => {
    const src = 'def f():\n    t = a, 1  # c\n    [y]\n    z = 2\n';
    const p = await getParser();
    const r = toBlocks(p.parse(src), src);
    expect(r.divergences).toHaveLength(1);
    const def = r.module.body[0]!;
    if (def.kind !== 'def') throw new Error();
    expect(def.body.map((s) => s.kind)).toEqual(['opaque', 'assign']);
  });

  it('G no emite una sentencia que empiece con `[` sin paréntesis', async () => {
    const m = await blocksOf('x = 1\n[y]\n');
    expect(generate(m)).toBe('x = 1\n([y])\n');
  });

  it('G pone la tupla entre paréntesis si la sigue una línea con `(` o `[`', async () => {
    const m = await blocksOf('i, a = c, [v for v in l]  # c\n# entre\n((0)[x])\nb, c = c, b\nprint(b)\n');
    expect(generate(m)).toBe('i, a = (c, [v for v in l])  # c\n# entre\n(0)[x]\nb, c = c, b\nprint(b)\n');
  });
});

describe('estados incompletos (SPEC §2.5)', () => {
  it('`___` es un hueco y `...` un cuerpo vacío', async () => {
    const m = await blocksOf('x = ___\nwhile ___:\n    ...\n');
    expect(m.body[0]).toMatchObject({ kind: 'assign', value: { kind: 'hole' } });
    expect(m.body[1]).toMatchObject({ kind: 'while', test: { kind: 'hole' }, body: [] });
  });

  it('un error de sintaxis se reporta y no se pierde texto', async () => {
    const src = 'x = 1\nif x\n    y = (\nz = 3\n';
    const p = await getParser();
    const r = toBlocks(p.parse(src), src);
    expect(r.errors.length).toBeGreaterThan(0);
    const opaque = stmts(r.module).filter((s) => s.kind === 'opaque');
    expect(opaque.length).toBeGreaterThan(0);
  });
});
