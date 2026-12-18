import { describe, expect, it } from 'vitest';
import { quickFixesAt, softLint } from '../src/sync/lint.js';
import { blocksOf, getParser } from './helpers.js';

async function lint(code: string) {
  const parser = await getParser();
  const tree = parser.parse(code);
  try {
    const model = await blocksOf(code);
    return softLint(tree, code, model);
  } finally {
    tree.delete();
  }
}

describe('avisos estáticos suaves (M139)', () => {
  it('detecta variables asignadas sin usar en funciones y en el módulo', async () => {
    const code = 'def f():\n    sobra = 10\n    usada = 20\n    return usada\n\nlibre = 5\nprint(f())\n';
    const ws = await lint(code);
    const unused = ws.filter((w) => w.kind === 'unused-var');
    expect(unused.map((w) => w.name)).toEqual(['sobra', 'libre']);
    expect(unused.every((w) => w.stmtId)).toBe(true);
  });

  it('no marca _prefijos, constantes MAYÚSCULAS del módulo ni variables usadas en cierres', async () => {
    const code = 'PI = 3.14\n_priv = 1\ndef externa():\n    base = 2\n    for _ in range(3):\n        pass\n    def interna():\n        return base * PI\n    return interna()\nprint(externa())\n';
    const ws = await lint(code);
    expect(ws.filter((w) => w.kind === 'unused-var')).toEqual([]);
  });

  it('detecta código inalcanzable tras return y break', async () => {
    const code = 'def f(x):\n    return x + 1\n    y = 2\n\nfor i in range(5):\n    break\n    print(i)\n';
    const ws = await lint(code);
    const dead = ws.filter((w) => w.kind === 'unreachable');
    expect(dead).toHaveLength(2);
    expect(dead[0]!.message).toContain('return');
    expect(dead[1]!.message).toContain('break');
  });

  it('detecta sombreado de builtins frecuentes sin marcar atributos ni keywords', async () => {
    const code = 'list = [1, 2]\ndef sum(a):\n    return a\nprint(list, sum(1))\n';
    const ws = await lint(code);
    const shadows = ws.filter((w) => w.kind === 'shadow-builtin');
    expect(shadows.map((w) => w.name)).toEqual(['list', 'sum']);
  });
});

describe('correcciones rápidas (M140)', () => {
  it('propone agregar «:» cuando falta al final de una cabecera', () => {
    const code = 'if x > 0  # comentario\n    print(x)\n';
    const fixes = quickFixesAt(code, 3);
    const colon = fixes.find((f) => f.id === 'add-colon');
    expect(colon).toBeDefined();
    const c = colon!.changes[0]!;
    const out = code.slice(0, c.from) + c.insert + code.slice(c.to);
    expect(out).toBe('if x > 0:  # comentario\n    print(x)\n');
  });

  it('propone cambiar «=» por «==» en condiciones if/elif/while', () => {
    const code = 'if x = 3:\n    pass\n';
    const fixes = quickFixesAt(code, 5);
    const eq = fixes.find((f) => f.id === 'assign-to-eq');
    expect(eq).toBeDefined();
    const c = eq!.changes[0]!;
    const out = code.slice(0, c.from) + c.insert + code.slice(c.to);
    expect(out).toBe('if x == 3:\n    pass\n');
  });

  it('propone cerrar paréntesis o corchetes sin cerrar', () => {
    const code = 'print(len([1, 2\n';
    const fixes = quickFixesAt(code, 5);
    const close = fixes.find((f) => f.id === 'close-delim');
    expect(close).toBeDefined();
    const c = close!.changes[0]!;
    const out = code.slice(0, c.from) + c.insert + code.slice(c.to);
    expect(out).toBe('print(len([1, 2]))\n');
  });

  it('propone renombrar un builtin sombreado', async () => {
    const code = 'list = [1, 2]\nprint(list)\n';
    const ws = await lint(code);
    const fixes = quickFixesAt(code, 2, ws);
    const ren = fixes.find((f) => f.id.startsWith('rename-builtin:'));
    expect(ren).toBeDefined();
    expect(ren!.title).toContain('mi_list');
  });
});
