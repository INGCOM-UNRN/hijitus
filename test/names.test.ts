import { describe, expect, it } from 'vitest';
import { parser } from '@lezer/python';
import { allStmts } from '../src/sync/model.js';
import { analyzeScopes } from '../src/sync/scope.js';
import { definitionOf, FREE, frameOf, nameAt, occurrences, scopeKey, type NameContext } from '../src/app/names.js';
import { blocksOf } from './helpers.js';

async function ctx(text: string): Promise<NameContext> {
  const m = await blocksOf(text);
  return { text, tree: parser.parse(text), stmts: allStmts(m.body), info: analyzeScopes(m) };
}

/** Posición de la `k`-ésima aparición (desde 0) de `part` en el texto. */
function at(text: string, part: string, k = 0): number {
  let i = -1;
  for (let j = 0; j <= k; j++) i = text.indexOf(part, i + 1);
  if (i < 0) throw new Error(`no está: ${part}`);
  return i;
}

/** Las apariciones como «línea:columna» (desde 1), para leer los tests. */
function where(text: string, rs: { from: number }[]): string[] {
  return rs.map((r) => {
    const before = text.slice(0, r.from).split('\n');
    return `${before.length}:${before[before.length - 1]!.length + 1}`;
  });
}

const SRC = `x = 10


def f(x, y=x):
    x = x + y
    return [x * k for k in range(x)]


def g():
    return x + len([x for x in "ab"])


print(f(1), g(), x)
`;

describe('nombres por ámbito en el texto (M57, M58)', () => {
  it('nameAt solo ve nombres de variables, no strings ni atributos', async () => {
    const c = await ctx('s = "x"  # x\nprint(s.upper)\n');
    expect(nameAt(c, at(c.text, 's'))?.name).toBe('s');
    expect(nameAt(c, at(c.text, 'x'))).toBeNull();
    expect(nameAt(c, at(c.text, 'x', 1))).toBeNull();
    expect(nameAt(c, at(c.text, 'upper') + 1)).toBeNull();
    // Con el cursor justo al final del nombre también vale.
    expect(nameAt(c, at(c.text, 's =') + 1)?.name).toBe('s');
  });

  it('con x local en dos funciones, las apariciones de una no incluyen las de la otra ni las globales', async () => {
    const c = await ctx(SRC);
    const inF = nameAt(c, at(SRC, 'x = x'))!;
    expect(where(SRC, occurrences(c, inF))).toEqual(['4:7', '5:5', '5:9', '6:13', '6:34']);
    // El valor por defecto `y=x` se evalúa afuera: es la x global.
    const glob = nameAt(c, at(SRC, 'x'))!;
    expect(where(SRC, occurrences(c, glob))).toEqual(['1:1', '4:12', '10:12', '13:18']);
    // La x de la comprensión de g es de la comprensión.
    const comp = nameAt(c, at(SRC, '[x for') + 1)!;
    expect(where(SRC, occurrences(c, comp))).toEqual(['10:21', '10:27']);
    // Los nombres libres (print, range) forman su propio grupo.
    expect(scopeKey(c, nameAt(c, at(SRC, 'print'))!)).toBe(FREE);
  });

  it('ir a la definición: local antes que global, parámetros, funciones y comprensiones', async () => {
    const c = await ctx(SRC);
    const def = (part: string, k = 0) => {
      const d = definitionOf(c, nameAt(c, at(SRC, part, k))!);
      return d && where(SRC, [d.at])[0];
    };
    expect(def('x + y')).toBe('4:7'); // el parámetro x de f, no la x global
    expect(def('y\n')).toBe('4:10');
    expect(def('k in')).toBe('6:23');
    expect(def('x + len')).toBe('1:1');
    expect(def('f(1)')).toBe('4:5');
    expect(def('x)\n')).toBe('1:1');
    expect(def('print')).toBeNull();
  });

  it('una lambda liga sus parámetros', async () => {
    const t = 'a = 1\nh = lambda a: a + 1\nprint(a)\n';
    const c = await ctx(t);
    expect(where(t, occurrences(c, nameAt(c, at(t, 'a +'))!))).toEqual(['2:12', '2:15']);
    expect(where(t, occurrences(c, nameAt(c, at(t, 'a)'))!))).toEqual(['1:1', '3:7']);
  });
});

describe('frameOf (M83)', () => {
  it('el frame del ámbito que liga el nombre', async () => {
    const c = await ctx(SRC);
    const frame = (part: string, k = 0, off = 0) => frameOf(c, nameAt(c, at(SRC, part, k) + off)!);
    // La x global, la de f (parámetro y asignada) y la de g (global, porque g no la asigna).
    expect(frame('x = 10')).toBe('<módulo>');
    expect(frame('x = x + y')).toBe('f');
    expect(frame('return x +', 0, 7)).toBe('<módulo>');
    // La k de la comprensión no tiene frame propio en el inspector, y len es libre.
    expect(frame('k in range')).toBeNull();
    expect(frame('len(')).toBeNull();
  });
});

