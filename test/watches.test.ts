/** Expresiones vigiladas (M25): qué se acepta y cómo se guardan por archivo. */
import { describe, expect, it } from 'vitest';
import { loadWatches, saveWatches, watchProblem } from '../src/app/watches.js';

describe('watchProblem', () => {
  it('acepta expresiones sin efectos', () => {
    for (const ok of ['total', 'total / n', 'xs[0] + xs[-1]', 'd["a"]', 'x > 3 and not y', 'xs[1:3]', '(a, b)', 'p.x', '"hola" * 2', ' n ']) expect(watchProblem(ok), ok).toBeNull();
  });

  it('rechaza las que pueden cambiar el programa, diciendo qué tienen', () => {
    expect(watchProblem('len(xs)')).toMatch(/^Tiene una llamada a una función/);
    expect(watchProblem('xs.pop()')).toMatch(/una llamada/);
    expect(watchProblem('f"{g()}"')).toMatch(/una llamada/);
    expect(watchProblem('(y := 3)')).toMatch(/:=/);
    expect(watchProblem('lambda: 1')).toMatch(/lambda/);
    expect(watchProblem('[a for a in b]')).toMatch(/comprensión/);
    expect(watchProblem('(a for a in b)')).toMatch(/comprensión/);
  });

  it('rechaza lo que no es una expresión', () => {
    for (const bad of ['', '   ', 'x = 1', 'a b', 'x if', 'if x:\n    y', 'a\nb', 'import os']) expect(watchProblem(bad), bad).toMatch(/expresión/);
    expect(watchProblem('x'.repeat(201))).toMatch(/demasiado larga/);
  });
});

describe('loadWatches y saveWatches', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      m,
    };
  };

  it('guardan por clave de archivo, y una lista vacía borra la entrada', () => {
    const s = mem();
    saveWatches('archivo:a', ['total', 'n'], s);
    saveWatches('archivo:b', ['xs[0]'], s);
    expect(loadWatches('archivo:a', s)).toEqual(['total', 'n']);
    expect(loadWatches('archivo:b', s)).toEqual(['xs[0]']);
    expect(loadWatches('archivo:c', s)).toEqual([]);
    saveWatches('archivo:a', [], s);
    expect(s.m.has('hijitus-vigiladas:archivo:a')).toBe(false);
  });

  it('descartan lo guardado que no sirve', () => {
    const s = mem();
    s.setItem('hijitus-vigiladas:x', '{roto');
    expect(loadWatches('x', s)).toEqual([]);
    s.setItem('hijitus-vigiladas:x', JSON.stringify(['ok', 3, 'len(x)', null]));
    expect(loadWatches('x', s)).toEqual(['ok']);
  });
});
