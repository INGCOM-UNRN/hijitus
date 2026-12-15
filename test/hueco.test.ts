/** Escribir una expresión en un hueco (M64). */
import { describe, expect, it } from 'vitest';
import { parseHoleExpr } from '../src/app/hueco.js';
import { defaultIdGen } from '../src/sync/toBlocks.js';
import { getParser } from './helpers.js';

describe('expresión en un hueco (M64)', () => {
  it('una expresión da sus bloques', async () => {
    const p = await getParser();
    const r = parseHoleExpr('  n % 2 == 0 ', p, defaultIdGen('h'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.type).toBe('py_compare');
    const c = parseHoleExpr('len(lista)', p, defaultIdGen('h'));
    expect(c.ok && c.state.type).toBe('py_call');
    // Fuera del subconjunto: un opaco, como en el texto.
    const o = parseHoleExpr('(y := 3)', p, defaultIdGen('h'));
    expect(o.ok && o.state.type).toBe('py_opaque_expr');
  });

  it('rechaza lo inválido, las sentencias, lo vacío y más de una expresión', async () => {
    const p = await getParser();
    const err = (s: string) => {
      const r = parseHoleExpr(s, p, defaultIdGen('h'));
      return r.ok ? null : r.error;
    };
    expect(err('1 +')).toMatch(/no es una expresión de Python válida/i);
    expect(err('x = 1')).toMatch(/es una sentencia/);
    expect(err('return 2')).toMatch(/es una sentencia/);
    expect(err('   ')).toMatch(/Escribí una expresión/);
    expect(err('1\n2')).toMatch(/una sola expresión/);
  });
});
