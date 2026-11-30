import { describe, expect, it } from 'vitest';
import { generate } from '../src/sync/generate.js';
import type { Module, Stmt } from '../src/sync/model.js';
import { walkStmts } from '../src/sync/model.js';
import { analyzeScopes, bindingScope, MODULE_SCOPE, renameInScope, treeBindings, visibleNames } from '../src/sync/scope.js';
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
