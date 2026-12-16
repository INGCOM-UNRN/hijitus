import * as Blockly from 'blockly/core';
import { describe, expect, it } from 'vitest';
import { defineBlocks } from '../src/blocks/defs.js';
import { normalize, paletteKey, pushRecent, searchPalette, type PaletteEntry } from '../src/app/paleta.js';

const entry = (type: string, own: string, words = '', tip = ''): PaletteEntry => ({
  state: { type },
  key: type,
  own: normalize(own),
  words: normalize(words),
  tip: normalize(tip),
});

describe('paleta', () => {
  it('busca sin tildes ni mayúsculas, todas las palabras, y ordena por lo que se ve, las palabras y el tooltip', () => {
    const entries = [
      entry('py_fstring', 'fstring f"{}"', 'texto', 'campos como {lista[i]}'),
      entry('py_list', 'list [ , ]', 'lista arreglo'),
      entry('py_while', 'while ? :', 'mientras bucle'),
      entry('py_listcomp', 'listcomp [ for in ]', 'lista comprensión'),
    ];
    const types = (q: string) => searchPalette(entries, q).map((e) => e.state.type);
    expect(types('lista')).toEqual(['py_list', 'py_listcomp', 'py_fstring']);
    expect(types('LISTA comprensión')).toEqual(['py_listcomp']);
    expect(types('Mientras')).toEqual(['py_while']);
    expect(types('while')).toEqual(['py_while']);
    expect(types('   ')).toEqual([]);
    expect(types('zzz')).toEqual([]);
  });

  it('la clave de un bloque no depende de IDs, coordenadas ni del orden de las claves', () => {
    expect(paletteKey({ type: 'py_for', id: 'a', x: 1, y: 2, fields: { T0: 'x' }, inputs: { ITER: { block: { id: 'b', type: 'py_call' } } } })).toBe(
      paletteKey({ inputs: { ITER: { block: { type: 'py_call' } } }, fields: { T0: 'x' }, type: 'py_for' }),
    );
    expect(paletteKey({ type: 'py_for' })).not.toBe(paletteKey({ type: 'py_while' }));
  });

  it('los recientes: el último primero, sin repetidos, a lo sumo ocho', () => {
    let list: Record<string, unknown>[] = [];
    for (const t of ['a', 'b', 'c', 'a']) list = pushRecent(list, { type: t });
    expect(list.map((s) => s.type)).toEqual(['a', 'c', 'b']);
    for (let i = 0; i < 10; i++) list = pushRecent(list, { type: `t${i}` });
    expect(list).toHaveLength(8);
    expect(list[0]!.type).toBe('t9');
  });

  it('todos los bloques py_* tienen tooltip (M32)', () => {
    defineBlocks();
    const ws = new Blockly.Workspace();
    const pyTypes = Object.keys(Blockly.Blocks).filter((t) => t.startsWith('py_'));
    expect(pyTypes.length).toBeGreaterThan(20);
    const faltantes: string[] = [];
    for (const type of pyTypes) {
      const b = ws.newBlock(type);
      const tip = b.getTooltip().trim();
      if (!tip) faltantes.push(type);
    }
    ws.dispose();
    expect(faltantes).toEqual([]);
  });
});
