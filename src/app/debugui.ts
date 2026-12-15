/**
 * Piezas de CodeMirror para la ejecución y la depuración (SPEC §4.2, §4.4).
 */
import { type EditorState, RangeSet, StateEffect, StateField, type ChangeSet, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, type DecorationSet } from '@codemirror/view';
import type { Range } from '../sync/model.js';

// ------------------------------------------------------------------ breakpoints

const toggleBreakpoint = StateEffect.define<{ pos: number; on: boolean }>({
  map: (v, mapping) => ({ pos: mapping.mapPos(v.pos), on: v.on }),
});

/** Reemplaza todos los breakpoints: posiciones de inicio de línea en el documento nuevo. */
const resetBreakpoints = StateEffect.define<number[]>();

const marker = new (class extends GutterMarker {
  override toDOM() {
    const d = document.createElement('span');
    d.className = 'cm-breakpoint';
    d.textContent = '●';
    d.setAttribute('aria-label', 'breakpoint');
    return d;
  }
})();

/** Breakpoints como rangos de CodeMirror: se desplazan solos con las ediciones (§4.4). */
const breakpoints = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(resetBreakpoints)) set = RangeSet.of([...new Set(e.value)].sort((a, b) => a - b).map((p) => marker.range(p)));
      if (!e.is(toggleBreakpoint)) continue;
      set = e.value.on
        ? set.update({ add: [marker.range(e.value.pos)] })
        : set.update({ filter: (from) => from !== e.value.pos });
    }
    return set;
  },
});

function toggleAt(view: EditorView, pos: number) {
  const line = view.state.doc.lineAt(pos);
  let has = false;
  view.state.field(breakpoints).between(line.from, line.from, () => {
    has = true;
  });
  view.dispatch({ effects: toggleBreakpoint.of({ pos: line.from, on: !has }) });
}

export const breakpointGutter: Extension = [
  breakpoints,
  gutter({
    class: 'cm-breakpoint-gutter',
    markers: (v) => v.state.field(breakpoints),
    initialSpacer: () => marker,
    domEventHandlers: {
      mousedown(view, line) {
        toggleAt(view, line.from);
        return true;
      },
    },
  }),
];

/** ¿La transacción agrega o quita breakpoints? */
export function changesBreakpoints(tr: { effects: readonly StateEffect<unknown>[] }): boolean {
  return tr.effects.some((e) => e.is(toggleBreakpoint) || e.is(resetBreakpoints));
}

/**
 * Efecto que deja los breakpoints en las líneas `lines` del documento que
 * resulta de `changes`: para los comandos que mueven sentencias (M52), donde
 * la línea se reemplaza en vez de desplazarse.
 */
export function relocateBreakpoints(state: EditorState, changes: ChangeSet, lineMap: ReadonlyMap<number, number>): StateEffect<number[]> | null {
  const old = breakpointLines(state);
  if (!old.length) return null;
  const doc = changes.apply(state.doc);
  const regions: [number, number][] = [];
  changes.iterChangedRanges((fromA, toA) => void regions.push([fromA, toA]));
  const lines = old.map((l) => {
    const start = state.doc.line(l).from;
    const mapped = lineMap.get(l);
    if (mapped !== undefined && regions.some(([a, b]) => start >= a && start <= b)) return doc.line(mapped).from;
    return doc.lineAt(changes.mapPos(start, -1)).from;
  });
  return resetBreakpoints.of(lines);
}

/** Líneas (1-based) con breakpoint. */
export function breakpointLines(state: EditorState): number[] {
  const out: number[] = [];
  const iter = state.field(breakpoints).iter();
  for (; iter.value; iter.next()) out.push(state.doc.lineAt(iter.from).number);
  return out;
}

export function setBreakpoint(view: EditorView, line: number, on = true) {
  view.dispatch({ effects: toggleBreakpoint.of({ pos: view.state.doc.line(line).from, on }) });
}

// ------------------------------------------------------------------ resaltado

const setActive = StateEffect.define<Range | null>();
const setError = StateEffect.define<Range | null>();
const setSub = StateEffect.define<Range | null>();

function deco(cls: string) {
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(d, tr) {
      d = d.map(tr.changes);
      // Una marca de error se borra al editar (el texto ya no es el ejecutado).
      if (cls === 'cm-run-error' && tr.docChanged) d = Decoration.none;
      for (const e of tr.effects) {
        const mine = cls === 'cm-run-active' ? e.is(setActive) : cls === 'cm-subexpr' ? e.is(setSub) : e.is(setError);
        if (!mine) continue;
        const r = e.value as Range | null;
        d = r && r.from < r.to ? Decoration.set([Decoration.mark({ class: cls }).range(r.from, r.to)]) : Decoration.none;
      }
      return d;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

export const runMarks: Extension = [deco('cm-run-active'), deco('cm-run-error'), deco('cm-subexpr')];

/** Resalta una subexpresión (al pasar por su valor intermedio). */
export function markSubexpr(view: EditorView, r: Range | null) {
  view.dispatch({ effects: setSub.of(r) });
}

export function markActive(view: EditorView, r: Range | null) {
  view.dispatch({ effects: setActive.of(r), ...(r ? { selection: { anchor: r.from }, scrollIntoView: true } : {}) });
}

export function markError(view: EditorView, r: Range | null) {
  view.dispatch({ effects: setError.of(r), ...(r ? { scrollIntoView: true, selection: { anchor: r.from } } : {}) });
}
