/**
 * Piezas de CodeMirror para la ejecución y la depuración (SPEC §4.2, §4.4).
 */
import { type EditorState, RangeSet, StateEffect, StateField, type ChangeSet, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, type DecorationSet } from '@codemirror/view';
import type { Range } from '../sync/model.js';

// ------------------------------------------------------------------ breakpoints

/** `cond`: la condición del breakpoint (M24); sin ella, o vacía, pausa siempre. */
const toggleBreakpoint = StateEffect.define<{ pos: number; on: boolean; cond?: string }>({
  map: (v, mapping) => ({ ...v, pos: mapping.mapPos(v.pos) }),
});

/** Reemplaza todos los breakpoints: posiciones de inicio de línea en el documento nuevo, con su condición. */
const resetBreakpoints = StateEffect.define<[number, string][]>();

/** El punto del margen; con condición (M24) es un rombo, y la condición se lee al pasar el mouse. */
class BreakpointMarker extends GutterMarker {
  constructor(readonly cond: string) {
    super();
  }
  override eq(o: GutterMarker): boolean {
    return o instanceof BreakpointMarker && o.cond === this.cond;
  }
  override toDOM() {
    const d = document.createElement('span');
    d.className = this.cond ? 'cm-breakpoint cm-breakpoint-cond' : 'cm-breakpoint';
    d.textContent = this.cond ? '◆' : '●';
    d.setAttribute('aria-label', this.cond ? `breakpoint con condición: ${this.cond}` : 'breakpoint');
    if (this.cond) d.title = `Pausa solo si ${this.cond}`;
    return d;
  }
}

const marker = new BreakpointMarker('');
const markerFor = (cond: string | undefined) => (cond?.trim() ? new BreakpointMarker(cond.trim()) : marker);

/** Breakpoints como rangos de CodeMirror: se desplazan solos con las ediciones (§4.4). */
const breakpoints = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(resetBreakpoints)) {
        const byPos = new Map(e.value);
        set = RangeSet.of([...byPos].sort((a, b) => a[0] - b[0]).map(([p, c]) => markerFor(c).range(p)));
      }
      if (!e.is(toggleBreakpoint)) continue;
      const { pos } = e.value;
      set = set.update({ filter: (from) => from !== pos });
      if (e.value.on) set = set.update({ add: [markerFor(e.value.cond).range(pos)] });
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
      mousedown(view, line, event) {
        // El botón derecho edita la condición (M24), no pone ni quita.
        if ((event as MouseEvent).button !== 0) return false;
        toggleAt(view, line.from);
        return true;
      },
      contextmenu(view, line, event) {
        if (!conditionEditor) return false;
        event.preventDefault();
        conditionEditor(view.state.doc.lineAt(line.from).number);
        return true;
      },
    },
  }),
];

/** M24: quién edita la condición de un breakpoint (la app pone su diálogo). */
let conditionEditor: ((line: number) => void) | null = null;
export function setConditionEditor(f: (line: number) => void) {
  conditionEditor = f;
}

/** ¿La transacción agrega o quita breakpoints? */
export function changesBreakpoints(tr: { effects: readonly StateEffect<unknown>[] }): boolean {
  return tr.effects.some((e) => e.is(toggleBreakpoint) || e.is(resetBreakpoints));
}

/**
 * Efecto que deja los breakpoints en las líneas `lines` del documento que
 * resulta de `changes`: para los comandos que mueven sentencias (M52), donde
 * la línea se reemplaza en vez de desplazarse.
 */
export function relocateBreakpoints(state: EditorState, changes: ChangeSet, lineMap: ReadonlyMap<number, number>): StateEffect<[number, string][]> | null {
  const old = breakpointLines(state);
  if (!old.length) return null;
  const doc = changes.apply(state.doc);
  const regions: [number, number][] = [];
  changes.iterChangedRanges((fromA, toA) => void regions.push([fromA, toA]));
  const conds = breakpointConditions(state);
  const lines = old.map((l): [number, string] => {
    const start = state.doc.line(l).from;
    const mapped = lineMap.get(l);
    const cond = conds.get(l) ?? '';
    if (mapped !== undefined && regions.some(([a, b]) => start >= a && start <= b)) return [doc.line(mapped).from, cond];
    return [doc.lineAt(changes.mapPos(start, -1)).from, cond];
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

/** M24: la condición de cada breakpoint que la tiene (línea 1-based → expresión). */
export function breakpointConditions(state: EditorState): Map<number, string> {
  const out = new Map<number, string>();
  const iter = state.field(breakpoints).iter();
  for (; iter.value; iter.next()) {
    const m = iter.value as BreakpointMarker;
    if (m.cond) out.set(state.doc.lineAt(iter.from).number, m.cond);
  }
  return out;
}

/**
 * Pone o quita el breakpoint de la línea. Con `cond` (M24) lo pone con esa
 * condición (vacía: sin condición); sin `cond`, poner conserva la que tenía.
 */
export function setBreakpoint(view: EditorView, line: number, on = true, cond?: string) {
  const keep = cond ?? breakpointConditions(view.state).get(line);
  view.dispatch({ effects: toggleBreakpoint.of({ pos: view.state.doc.line(line).from, on, ...(keep ? { cond: keep } : {}) }) });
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
