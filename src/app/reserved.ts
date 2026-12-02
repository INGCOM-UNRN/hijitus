/**
 * Aviso de identificador reservado (SPEC §2.5): `___` es el centinela de un
 * hueco vacío de los bloques. Si el alumno lo escribe a mano en el texto, se
 * marca con una explicación; los huecos que emiten los bloques no se marcan.
 *
 * Se decide con el árbol de Lezer: solo cuenta `___` como nombre de variable,
 * no dentro de un string o un comentario.
 */
import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Range, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

export const HOLE = '___';
export const RESERVED_MESSAGE =
  '`___` es un identificador reservado: marca un hueco vacío de los bloques, y el programa no se ejecuta hasta completarlo.';

const HOLE_RE = /(?<![\p{L}\p{N}_])___(?![\p{L}\p{N}_])/gu;

const mark = Decoration.mark({ class: 'cm-reserved', attributes: { title: RESERVED_MESSAGE } });

/** ¿Hay un `___` suelto (no parte de un nombre más largo) en `pos`? */
function isHoleAt(state: EditorState, pos: number): boolean {
  const a = Math.max(0, pos - 1);
  const around = state.doc.sliceString(a, Math.min(state.doc.length, pos + HOLE.length + 1));
  HOLE_RE.lastIndex = 0;
  const m = HOLE_RE.exec(around);
  return !!m && a + m.index === pos;
}

/** Posiciones de `___` como nombre de variable entre `from` y `to`. */
export function holesIn(state: EditorState, from: number, to: number): number[] {
  const a = state.doc.lineAt(from).from;
  const b = state.doc.lineAt(to).to;
  const text = state.doc.sliceString(a, b);
  const tree = syntaxTree(state);
  const out: number[] = [];
  for (const m of text.matchAll(HOLE_RE)) {
    const pos = a + m.index;
    if (tree.resolveInner(pos, 1).name === 'VariableName') out.push(pos);
  }
  return out;
}

/**
 * Campo con las marcas de los `___` escritos a mano. `fromBlocks` dice qué
 * transacciones vienen de los bloques: esas no agregan marcas.
 */
export function reservedHoles(fromBlocks: (tr: Transaction) => boolean) {
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
      if (!tr.docChanged) return deco;
      deco = deco.map(tr.changes);
      const doc = tr.state.doc;
      // Se descarta lo que ya no dice `___` (por ejemplo, el hueco se completó).
      deco = deco.update({ filter: (f, t) => t - f === HOLE.length && isHoleAt(tr.state, f) });
      if (fromBlocks(tr)) return deco;
      const added: Range<Decoration>[] = [];
      const seen = new Set<number>();
      deco.between(0, doc.length, (f) => void seen.add(f));
      tr.changes.iterChangedRanges((_fa, _ta, fromB, toB) => {
        for (const pos of holesIn(tr.state, fromB, toB)) {
          if (seen.has(pos)) continue;
          seen.add(pos);
          added.push(mark.range(pos, pos + HOLE.length));
        }
      });
      return added.length ? deco.update({ add: added, sort: true }) : deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

/** ¿Hay algún `___` escrito a mano? */
export function hasReserved(state: EditorState, field: StateField<DecorationSet>): boolean {
  return state.field(field, false)?.size ? true : false;
}
