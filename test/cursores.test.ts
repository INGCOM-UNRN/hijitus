/** Dónde quedó el cursor de cada archivo (M95). */
import { describe, expect, it } from 'vitest';
import { clampCursor, CURSORES_KEY, loadCursores, MAX_CURSORES, saveCursor } from '../src/app/cursores.js';

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('cursores por archivo (M95)', () => {
  it('guarda y lee el cursor de cada archivo', () => {
    const s = memoria();
    saveCursor(s, 'a', { anchor: 10, head: 12, top: 3 });
    saveCursor(s, 'b', { anchor: 0, head: 0, top: 1 });
    saveCursor(s, 'a', { anchor: 5, head: 5, top: 2 });
    const all = loadCursores(s);
    expect(all.get('a')).toEqual({ anchor: 5, head: 5, top: 2 });
    // El último que se tocó va al final.
    expect([...all.keys()]).toEqual(['b', 'a']);
  });

  it('se queda con los más recientes', () => {
    const s = memoria();
    for (let i = 0; i < MAX_CURSORES + 5; i++) saveCursor(s, `f${i}`, { anchor: i, head: i, top: 1 });
    const all = loadCursores(s);
    expect(all.size).toBe(MAX_CURSORES);
    expect(all.has('f0')).toBe(false);
    expect(all.has(`f${MAX_CURSORES + 4}`)).toBe(true);
  });

  it('descarta lo que no vale sin perder lo demás', () => {
    const s = memoria();
    s.setItem(CURSORES_KEY, 'no es json');
    expect(loadCursores(s).size).toBe(0);
    s.setItem(CURSORES_KEY, JSON.stringify([['a', { anchor: 1, head: 1, top: 1 }], ['b', { anchor: -1, head: 0, top: 1 }], ['c', { anchor: 0, head: 0, top: 0 }], 'x', ['d', { anchor: 1.5, head: 0, top: 1 }]]));
    expect([...loadCursores(s).keys()]).toEqual(['a']);
    // Un almacén que no acepta escribir no rompe nada.
    expect(() => saveCursor({ getItem: () => null, setItem: () => { throw new Error('lleno'); } }, 'a', { anchor: 0, head: 0, top: 1 })).not.toThrow();
  });

  it('se ajusta a un texto que cambió', () => {
    expect(clampCursor({ anchor: 100, head: 90, top: 40 }, 50, 10)).toEqual({ anchor: 50, head: 50, top: 10 });
    expect(clampCursor({ anchor: 3, head: 4, top: 2 }, 50, 10)).toEqual({ anchor: 3, head: 4, top: 2 });
  });
});
