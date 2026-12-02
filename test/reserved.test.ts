import { Annotation, EditorState, type StateField } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { python } from '../src/app/pylang';
import { reservedHoles } from '../src/app/reserved';

const fromBlocks = Annotation.define<boolean>();

function setup(doc = '') {
  const field = reservedHoles((tr) => tr.annotation(fromBlocks) === true);
  let st = EditorState.create({ doc, extensions: [python(), field] });
  const marked = () => {
    const out: string[] = [];
    st.field(field as StateField<DecorationSet>).between(0, st.doc.length, (f, t) => void out.push(`${f}:${st.doc.sliceString(f, t)}`));
    return out;
  };
  const edit = (from: number, to: number, insert: string, blocks = false) => {
    st = st.update({ changes: { from, to, insert }, annotations: blocks ? fromBlocks.of(true) : [] }).state;
  };
  const type = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) edit(at + i, at + i, s[i]!);
  };
  return { marked, edit, type, get doc() { return st.doc.toString(); } };
}

describe('aviso de identificador reservado ___ (§2.5)', () => {
  it('marca un ___ escrito a mano, tecla por tecla', () => {
    const e = setup('x = \n');
    e.type(4, '___');
    expect(e.marked()).toEqual(['4:___']);
  });

  it('no marca los huecos que emiten los bloques', () => {
    const e = setup('x = 1\n');
    e.edit(4, 5, '___', true);
    expect(e.marked()).toEqual([]);
  });

  it('no marca ___ dentro de un string, un comentario ni como parte de un nombre', () => {
    const e = setup('');
    e.edit(0, 0, "s = '___'\n# ___\n___x = 1\nx___ = 2\n");
    expect(e.marked()).toEqual([]);
  });

  it('la marca se va al completar el hueco, desde el texto o desde los bloques', () => {
    const e = setup('');
    e.edit(0, 0, 'a = ___\nb = ___\n');
    expect(e.marked()).toEqual(['4:___', '12:___']);
    e.type(7, '_'); // ____ ya no es el centinela
    expect(e.marked()).toEqual(['13:___']);
    e.edit(13, 16, '2', true);
    expect(e.marked()).toEqual([]);
  });

  it('la marca sigue al ___ cuando cambia el texto de alrededor', () => {
    const e = setup('');
    e.edit(0, 0, 'print(___)\n');
    e.edit(0, 0, '# hola\n');
    expect(e.marked()).toEqual(['13:___']);
  });
});
