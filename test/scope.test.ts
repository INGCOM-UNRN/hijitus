import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import type { Module, Stmt } from '../src/sync/model.js';
import { walkStmts } from '../src/sync/model.js';
import { analyzeScopes, bindingScope, definitionSite, MODULE_SCOPE, renameInScope, treeBindings, visibleNames } from '../src/sync/scope.js';
import { blocksOf, getParser } from './helpers.js';

const find = (m: Module, pred: (s: Stmt) => boolean) => [...walkStmts(m.body)].map((x) => x.stmt).find(pred)!;
const opaqueBindings = async () => {
  const p = await getParser();
  return (s: Stmt & { kind: 'opaque' }) => treeBindings(p.parse(s.lines.join('\n')).rootNode);
};

const SRC = `total = 0
lista = [1, 2]


def suma(valores):
    total = 0
    for v in valores:
        total += v

    def interna():
        return total + extra

    return total


try:
    extra = int(input())
except ValueError as e:
    extra = 0
with open("x") as f:
    pass
print(suma(lista))
`;

describe('modelo de variables y alcance (SPEC §1.5)', () => {
  it('los nombres se derivan del código, por ámbito', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m, await opaqueBindings());
    expect([...info.names.get(MODULE_SCOPE)!].sort()).toEqual(['e', 'extra', 'f', 'lista', 'suma', 'total']);
    const def = find(m, (s) => s.kind === 'def' && s.name === 'suma');
    expect([...info.names.get(def.id)!].sort()).toEqual(['interna', 'total', 'v', 'valores']);
  });

  it('el menú solo ofrece lo visible en la posición', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m, await opaqueBindings());
    const ret = find(m, (s) => s.kind === 'return' && s.value?.kind === 'binop');
    expect(visibleNames(info, ret.id)).toEqual(['e', 'extra', 'f', 'interna', 'lista', 'suma', 'total', 'v', 'valores']);
    const first = m.body[0]!;
    expect(visibleNames(info, first.id)).not.toContain('valores');
    expect(bindingScope(info, ret.id, 'total')).toBe(find(m, (s) => s.kind === 'def' && s.name === 'suma').id);
    expect(bindingScope(info, ret.id, 'extra')).toBe(MODULE_SCOPE);
  });

  it('ir a la definición: la primera asignación del ámbito más interno, o el def de un parámetro (M57)', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m, await opaqueBindings());
    const suma = find(m, (s) => s.kind === 'def' && s.name === 'suma');
    const localTotal = find(m, (s) => s.kind === 'assign' && info.scopeOf.get(s.id) === suma.id);
    const ret = find(m, (s) => s.kind === 'return' && s.value?.kind === 'binop');
    const aug = find(m, (s) => s.kind === 'aug_assign');
    const last = m.body[m.body.length - 1]!;
    // Un nombre local va a su asignación local, no a la global del mismo nombre.
    expect(definitionSite(info, aug.id, 'total')).toBe(localTotal.id);
    expect(definitionSite(info, ret.id, 'total')).toBe(localTotal.id);
    expect(definitionSite(info, m.body[0]!.id, 'total')).toBe(m.body[0]!.id);
    // Un parámetro va al def; una función, a su def; el nombre de una excepción, a su try.
    expect(definitionSite(info, aug.id, 'valores')).toBe(suma.id);
    expect(definitionSite(info, last.id, 'suma')).toBe(suma.id);
    const tryStmt = find(m, (s) => s.kind === 'try');
    expect(definitionSite(info, ret.id, 'e')).toBe(tryStmt.id);
    // Adentro del try, la asignación (y no el try entero).
    expect(definitionSite(info, ret.id, 'extra')).toBe(find(m, (s) => s.kind === 'assign' && s.targets[0]?.kind === 'name' && s.targets[0].name === 'extra').id);
    // Sin definición en el programa.
    expect(definitionSite(info, last.id, 'print')).toBeNull();
    expect(definitionSite(info, last.id, 'valores')).toBeNull();
  });

  it('avisa cuando una función asigna un nombre que también es global', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m);
    const local = find(m, (s) => s.kind === 'assign' && info.scopeOf.get(s.id) !== MODULE_SCOPE);
    const aug = find(m, (s) => s.kind === 'aug_assign');
    expect(info.shadowing.get(local.id)).toEqual(['total']);
    expect(info.shadowing.get(aug.id)).toEqual(['total']);
    expect(info.shadowing.get(m.body[0]!.id)).toBeUndefined();
  });

  it('renombrar solo cambia las referencias de ese ámbito', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m);
    const def = find(m, (s) => s.kind === 'def' && s.name === 'suma');
    renameInScope(m, info, def.id, 'total', 'acumulado');
    const out = generate(m);
    expect(out).toContain('total = 0\nlista');
    expect(out).toContain('    acumulado = 0\n    for v in valores:\n        acumulado += v');
    // La función interna lo ve por cierre: también se renombra.
    expect(out).toContain('return acumulado + extra');
    expect(out).toContain('    return acumulado\n');
  });

  it('renombrar en el módulo no entra en funciones que ligan el nombre', async () => {
    const m = await blocksOf(SRC);
    const info = analyzeScopes(m);
    renameInScope(m, info, MODULE_SCOPE, 'total', 'global_total');
    const out = generate(m);
    expect(out.startsWith('global_total = 0\n')).toBe(true);
    expect(out).toContain('    total = 0\n');
    expect(out).toContain('return total + extra');
  });
});

describe('renombrar en todas las formas de expresión', () => {
  it('llega a cada expresión con bloque y a los destinos con subíndice', async () => {
    const src = [
      'x = 1',
      's = "a"',
      'y = [x, -x, not x, x and s, x < s <= x, abs(x), x[x], s[x:x], {x: x}, f"{x}!", x if x else s]',
      'y.append(x)',
      't = x, s',
      'print(x, sep=x, end=x)',
      'x[x] = x',
      'x += x',
      'for i in range(x):',
      '    while x > i:',
      '        x -= 1',
      'if x:',
      '    print(x)',
      'elif not x:',
      '    print(-x)',
      'else:',
      '    print(+x)',
      'def g(a=x):',
      '    return x',
      '',
    ].join('\n');
    const m = await blocksOf(src);
    const info = analyzeScopes(m);
    const touched = renameInScope(m, info, MODULE_SCOPE, 'x', 'z');
    const out = generate(m);
    // Solo `s` y los nombres que no son `x` quedan: ninguna `x` sobrevive como identificador.
    expect(out.match(/\bx\b/g), out).toBeNull();
    expect(out).toContain('y = [z, -z, not z, z and s, z < s <= z, abs(z), z[z], s[z:z], {z: z}, f"{z}!", z if z else s]\ny.append(z)\nt = z, s');
    expect(out).toContain('z[z] = z');
    expect(out).toContain('def g(a=z):\n    return z');
    // Las sentencias que no la usan no se tocan.
    expect(touched.has(m.body[1]!.id)).toBe(false);
  });

  it('renombra el nombre de la función en sus llamadas', async () => {
    const m = await blocksOf('def f(n):\n    return n\n\n\nprint(f(f(1)))\n');
    renameInScope(m, analyzeScopes(m), MODULE_SCOPE, 'f', 'doble');
    expect(generate(m)).toContain('print(doble(doble(1)))');
  });

  it('no toca opacos ni borradores (son texto)', async () => {
    const m = await blocksOf('x = 1\nprint({x for _ in "ab"})\n# [borrador] print(x)\n');
    renameInScope(m, analyzeScopes(m), MODULE_SCOPE, 'x', 'z');
    expect(generate(m)).toBe('z = 1\nprint({x for _ in "ab"})\n# [borrador] print(x)\n');
  });

  it('lista por comprensión: su variable es de su propio ámbito (M04)', async () => {
    const m = await blocksOf('x = [1]\na = [x for _ in x]\nb = [x * 2 for x in x if x]\n');
    renameInScope(m, analyzeScopes(m), MODULE_SCOPE, 'x', 'z');
    // En `b`, el iterable es el `x` de afuera; el resto es la variable de la comprensión.
    expect(generate(m)).toBe('z = [1]\na = [z for _ in z]\nb = [x * 2 for x in z if x]\n');
  });
});

describe('nombres que ligan los opacos (treeBindings)', () => {
  const casos: [string, string[]][] = [
    ['a, (b, *c) = 1, (2, 3)', ['a', 'b', 'c']],
    ['[d, e] = 1, 2', ['d', 'e']],
    ['f += 1', ['f']],
    ['for (g, h) in []: pass', ['g', 'h']],
    ['if (i := 3): pass', ['i']],
    ['import os.path, sys as j', ['j', 'os']],
    ['from os import path as k, sep', ['k', 'sep']],
    ['from os.path import join', ['join']],
    ['try:\n    pass\nexcept ValueError as l:\n    pass', ['l']],
    ['with open("x") as m, open("y") as (n, o): pass', ['m', 'n', 'o']],
    ['def p():\n    q = 1', ['p']],
    ['class R:\n    s = 1', ['R']],
    ['t = lambda u: u', ['t']],
    ['v = [w for w in []]', ['v']],
    ['x = {y: 1 for y in []}', ['x']],
    ['z = (a2 for a2 in [])', ['z']],
    ['b2 = {c2 for c2 in []}', ['b2']],
    ['match 1:\n    case [d2, *e2]:\n        pass', []],
  ];
  for (const [src, want] of casos) {
    it(JSON.stringify(src), async () => {
      const p = await getParser();
      expect(treeBindings(p.parse(src).rootNode).sort()).toEqual(want);
    });
  }
});
