import { describe, expect, it } from 'vitest';
import { diffLines } from '../src/app/diff.js';

describe('historial diffLines (M35)', () => {
  it('calcula diferencias por líneas entre código actual y versión', () => {
    expect(diffLines('a = 1\nb = 2\nc = 3', 'a = 1\nb = 99\nc = 3\nd = 4')).toEqual([
      { kind: 'eq', text: 'a = 1' },
      { kind: 'del', text: 'b = 2' },
      { kind: 'add', text: 'b = 99' },
      { kind: 'eq', text: 'c = 3' },
      { kind: 'add', text: 'd = 4' },
    ]);
  });

  it('soporta cadenas vacías', () => {
    expect(diffLines('', 'x = 1')).toEqual([{ kind: 'add', text: 'x = 1' }]);
    expect(diffLines('x = 1', '')).toEqual([{ kind: 'del', text: 'x = 1' }]);
  });
});
