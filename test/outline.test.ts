/** Esquema del programa (M68). */
import { describe, expect, it } from 'vitest';
import { outlineKey, outlineOf } from '../src/app/outline.js';
import { blocksOf } from './helpers.js';

const shape = (xs: ReturnType<typeof outlineOf>): unknown => xs.map((x) => (x.children.length ? [x.label, shape(x.children)] : x.label));

describe('esquema (M68)', () => {
  it('funciones anidadas (también dentro de un if) y el código principal al final', async () => {
    const src =
      'import math\n# nota\ndef f(a, b=1):\n    def g():\n        pass\n    return g\n\nif True:\n    def h(x):\n        pass\nx = f(1)\n';
    const m = await blocksOf(src);
    const o = outlineOf(m);
    expect(shape(o)).toEqual([['f(a, b)', ['g()']], 'h(x)', 'Código principal']);
    // El código principal es la primera sentencia que corre (el if), no el import ni el comentario.
    expect(o[2]!.id).toBe(m.body.find((s) => s.kind === 'if')!.id);
  });

  it('sin código: vacío; la clave cambia solo si cambia lo que se ve', async () => {
    expect(outlineOf(await blocksOf('# solo un comentario\n'))).toEqual([]);
    const a = await blocksOf('def f():\n    return 1\n');
    const b = await blocksOf('def f():\n    return 2\n');
    b.body[0]!.id = a.body[0]!.id;
    expect(outlineKey(outlineOf(a))).toBe(outlineKey(outlineOf(b)));
  });
});
