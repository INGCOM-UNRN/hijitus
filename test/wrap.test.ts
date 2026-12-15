/** Envolver en… y desenvolver (M65, M66). */
import { describe, expect, it } from 'vitest';
import { applyChanges, findStmt, unwrappable, unwrapStmt, wrapStmts, WRAPPERS } from '../src/app/textcmds.js';
import { reconcile } from '../src/sync/reconcile.js';
import { allStmts, type Module } from '../src/sync/model.js';
import { blocksOf, judge } from './helpers.js';

/** El ID de la sentencia que empieza en la primera aparición de `needle`. */
function idAt(m: Module, src: string, needle: string): string {
  const pos = src.indexOf(needle);
  const s = allStmts(m.body).find((x) => x.range?.from === pos);
  if (!s) throw new Error(`no hay sentencia en ${needle}`);
  return s.id;
}

function valid(src: string) {
  const [j] = judge([src]);
  expect(j!.error, src).toBeNull();
}

describe('envolver en… (M65)', () => {
  const SRC = 'x = 1\ndef f():\n    a = 1\n    s = """uno\ndos"""\n    print(a)\ny = 2\n';

  it('cada construcción envuelve la sentencia y las siguientes, con el hueco seleccionado', async () => {
    const m = await blocksOf(SRC);
    const want = {
      if: 'if ___:',
      for: 'for x in ___:',
      while: 'while ___:',
      def: 'def funcion():',
      try: 'try:',
    };
    for (const k of WRAPPERS) {
      const e = wrapStmts(SRC, m, idAt(m, SRC, 'a = 1'), 2, k, '    ')!;
      const out = applyChanges(SRC, e.changes);
      const tail = k === 'try' ? '    except ___:\n        ...\n' : '';
      expect(out).toBe(`x = 1\ndef f():\n    ${want[k]}\n        a = 1\n        s = """uno\ndos"""\n${tail}    print(a)\ny = 2\n`);
      valid(out);
      expect(out.slice(e.anchor, e.head)).toBe(k === 'def' ? 'funcion' : '___');
    }
  });

  it('los bloques envueltos conservan su ID', async () => {
    const m = await blocksOf(SRC);
    const ids = ['a = 1', 's = """', 'print(a)'].map((n) => idAt(m, SRC, n));
    const e = wrapStmts(SRC, m, ids[0]!, 3, 'while', '    ')!;
    const out = applyChanges(SRC, e.changes);
    const next = await blocksOf(out);
    reconcile(m, next);
    expect(['a = 1', 's = """', 'print(a)'].map((n) => idAt(next, out, n))).toEqual(ids);
    expect(idAt(next, out, 'def f')).toBe(idAt(m, SRC, 'def f'));
  });

  it('envolver solo un comentario deja ... en el cuerpo', async () => {
    const src = '# nota\nx = 1\n';
    const m = await blocksOf(src);
    for (const k of WRAPPERS) {
      const out = applyChanges(src, wrapStmts(src, m, m.body[0]!.id, 1, k, '    ')!.changes);
      valid(out);
      expect(out.startsWith(`${k === 'for' ? 'for x in ___' : k === 'def' ? 'def funcion()' : k === 'try' ? 'try' : `${k} ___`}:\n    # nota\n    ...\n`)).toBe(true);
    }
  });

  it('cuenta de más: llega hasta el final del cuerpo; dos sentencias en una línea: no se puede', async () => {
    const m = await blocksOf(SRC);
    const e = wrapStmts(SRC, m, idAt(m, SRC, 'print(a)'), 9, 'if', '    ')!;
    expect(applyChanges(SRC, e.changes)).toBe('x = 1\ndef f():\n    a = 1\n    s = """uno\ndos"""\n    if ___:\n        print(a)\ny = 2\n');
    const inline = 'if a: b = 3\n';
    const mi = await blocksOf(inline);
    const inner = allStmts(mi.body).find((s) => s.kind === 'assign')!;
    expect(wrapStmts(inline, mi, inner.id, 1, 'while', '    ')).toBeNull();
    expect(unwrapStmt(inline, mi, mi.body[0]!.id)).toBeNull();
    const semi = 'a = 1; b = 2\n';
    const ms = await blocksOf(semi);
    expect(wrapStmts(semi, ms, ms.body[0]!.id, 1, 'if', '    ')).toBeNull();
  });
});

describe('desenvolver (M66)', () => {
  it('quita la cabecera y deja el cuerpo un nivel afuera, con el comentario de la cabecera', async () => {
    const src = 'def f():\n    for i in range(3):  # tres veces\n        a = i\n        s = """x\n  y"""\n    return a\n';
    const m = await blocksOf(src);
    const e = unwrapStmt(src, m, idAt(m, src, 'for'))!;
    const out = applyChanges(src, e.changes);
    expect(out).toBe('def f():\n    # tres veces\n    a = i\n    s = """x\n  y"""\n    return a\n');
    valid(out);
    const next = await blocksOf(out);
    reconcile(m, next);
    expect(idAt(next, out, 'a = i')).toBe(idAt(m, src, 'a = i'));
  });

  it('un try sin except deja el cuerpo y el finally', async () => {
    const src = 'try:\n    a = 1\nfinally:\n    print(a)\n';
    const m = await blocksOf(src);
    expect(applyChanges(src, unwrapStmt(src, m, m.body[0]!.id)!.changes)).toBe('a = 1\nprint(a)\n');
  });

  it('solo se ofrece para if sin elif ni else, for, while y try sin except', async () => {
    const src = 'if a:\n    pass\nif a:\n    pass\nelse:\n    pass\nwhile a:\n    pass\ntry:\n    pass\nexcept E:\n    pass\ndef f():\n    pass\n';
    const m = await blocksOf(src);
    expect(m.body.map(unwrappable)).toEqual(['if', null, 'while', null, null]);
    expect(unwrapStmt(src, m, m.body[1]!.id)).toBeNull();
    expect(findStmt(m, 'no-existe')).toBeNull();
  });

  it('envolver y desenvolver vuelve al texto original', async () => {
    const src = 'x = 1\nfor i in range(2):\n    print(i)\n    x += i\n';
    const m = await blocksOf(src);
    const wrapped = applyChanges(src, wrapStmts(src, m, idAt(m, src, 'print'), 2, 'if', '    ')!.changes);
    const w = await blocksOf(wrapped);
    expect(applyChanges(wrapped, unwrapStmt(wrapped, w, idAt(w, wrapped, 'if'))!.changes)).toBe(src);
  });
});
