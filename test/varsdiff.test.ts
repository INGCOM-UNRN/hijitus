/** Variables que cambiaron entre dos pausas (M81). */
import { describe, expect, it } from 'vitest';
import type { Frame, Value } from '../src/runtime/protocol.js';
import { diffPause, frameKey, resolver } from '../src/app/varsdiff.js';

const int = (n: number): Value => ({ t: 'int', v: String(n) });
const list = (id: number, ...items: Value[]): Value => ({ t: 'list', id, items });
const ref = (id: number): Value => ({ t: 'ref', id, of: 'list' });
const mod = (vars: [string, Value][], line = 1): Frame => ({ name: '<módulo>', line, vars });

describe('diffPause', () => {
  it('la primera pausa no marca nada', () => {
    expect(diffPause(null, [mod([['x', int(1)]])]).size).toBe(0);
  });

  it('marca las nuevas y las que cambiaron, con el valor anterior', () => {
    const d = diffPause([mod([['x', int(1)], ['y', int(2)]])], [mod([['x', int(5)], ['y', int(2)], ['z', int(0)]])]);
    expect(Object.fromEntries(d.get('0:<módulo>')!)).toEqual({ x: { kind: 'cambió', antes: '1' }, z: { kind: 'nueva' } });
  });

  it('un cambio por aliasing marca las dos variables', () => {
    // a = [1]; b = a  →  b.append(2). La segunda aparición llega como ref.
    const prev = [mod([['a', list(7, int(1))], ['b', ref(7)]])];
    const cur = [mod([['a', list(7, int(1), int(2))], ['b', ref(7)]])];
    const d = diffPause(prev, cur).get('0:<módulo>')!;
    expect(d.get('a')).toEqual({ kind: 'cambió', antes: '[1]' });
    expect(d.get('b')).toEqual({ kind: 'cambió', antes: '[1]' });
  });

  it('una lista que pasa de completa a ref sin cambiar no se marca', () => {
    const prev = [{ name: 'f', line: 2, vars: [['xs', list(3, int(1))]] as [string, Value][] }, mod([['ys', ref(3)]])];
    const cur = [{ name: 'f', line: 3, vars: [['xs', list(3, int(1))]] as [string, Value][] }, mod([['ys', ref(3)]])];
    expect(diffPause(prev, cur).size).toBe(0);
  });

  it('un frame nuevo (una llamada) no marca sus variables, y el de afuera conserva su clave', () => {
    const prev = [mod([['n', int(3)]])];
    const cur = [{ name: 'f', line: 5, vars: [['k', int(3)]] as [string, Value][] }, mod([['n', int(3)]])];
    expect(diffPause(prev, cur).size).toBe(0);
    expect(frameKey(cur, 1)).toBe(frameKey(prev, 0));
  });

  it('los ciclos no cuelgan', () => {
    const cyc: Value = { t: 'list', id: 1, items: [int(0), ref(1)] };
    expect(resolver([mod([['c', cyc]])])(cyc)).toBe('[0, list…]');
  });
});
