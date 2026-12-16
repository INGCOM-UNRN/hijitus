/**
 * El lienzo de bloques (M17): crearlo, la selección cruzada con el texto, el
 * plegado ⇄ colapsado (M56), los breakpoints en los bloques y el destello (M06).
 */
import * as Blockly from 'blockly/core';
import * as Es from 'blockly/msg/es';
import { MSG_ES } from '../blocks/msg-es.js';
import { Annotation, type StateEffect } from '@codemirror/state';
import { foldable, foldedRanges, foldEffect, unfoldEffect } from '@codemirror/language';
import { redo, undo } from '@codemirror/commands';
import { defineBlocks, onShapeChange, setBreakpointServices, toolbox } from '../blocks/defs.js';
import { setInteriorFn } from '../blocks/convert.js';
import { allStmts, childBodies, type Stmt } from '../sync/model.js';
import { stringInteriorLines } from '../sync/print.js';
import { stmtIdOf } from './sync/controller.js';
import { byId, ctl, dock, status, view, ws } from './ctx.js';
import { breakpointConditions, breakpointLines, setBreakpoint, setConditionEditor } from './debugui.js';
import { askText } from './dialogs.js';
import { runner } from './ejecucion.js';
import { stmtAt } from '../runtime/positions.js';
import { watchProblem } from './watches.js';
import { setupPalette } from './paleta.js';
import { blocksTheme, theme } from './theme.js';
import { scheduleLayoutSave } from './files.js';

/** Define los bloques y crea el lienzo (con la vista del texto ya creada: deshacer es el suyo). */
export function createBlocksWorkspace(): Blockly.WorkspaceSvg {
  Blockly.setLocale(Es as unknown as Record<string, string>);
  // Lo que `msg/es` todavía no traduce: navegación por teclado y lector de pantalla (M43).
  Object.assign(Blockly.Msg, MSG_ES);
  defineBlocks();
  setInteriorFn(stringInteriorLines);

  const ws = Blockly.inject('blocks', {
    theme: blocksTheme(theme),
    toolbox,
    renderer: 'zelos',
    // Medios desde el mismo origen: con COEP no se pueden cargar de otro (§3.2).
    media: `${import.meta.env.BASE_URL}blockly-media/`,
    trashcan: true,
    zoom: { controls: true, wheel: true, startScale: 0.8 },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  // Buscador y categoría «Recientes» de la paleta (M61, M62).
  setupPalette({ ws, toolbox, applying: () => ctl.applying });
  // Los paneles cambian de tamaño sin que cambie la ventana: Blockly se acomoda al suyo.
  new ResizeObserver(() => {
    if (byId('blocks').offsetWidth > 0) Blockly.svgResize(ws);
  }).observe(byId('blocks'));

  // Deshacer unificado (SPEC §2.2.5): Ctrl+Z en los bloques deshace en CodeMirror.
  {
    const reg = Blockly.ShortcutRegistry.registry;
    const K = Blockly.utils.KeyCodes;
    const key = (k: number, mods: number[]) => reg.createSerializedKey(k, mods);
    const shortcuts = [
      { name: 'undo', cmd: undo, keys: [key(K.Z, [K.CTRL]), key(K.Z, [K.META])] },
      { name: 'redo', cmd: redo, keys: [key(K.Z, [K.CTRL, K.SHIFT]), key(K.Z, [K.META, K.SHIFT]), key(K.Y, [K.CTRL])] },
    ];
    for (const { name, cmd, keys } of shortcuts) {
      reg.unregister(name);
      reg.register({
        name,
        preconditionFn: (w) => !w.isReadOnly(),
        callback: () => cmd(view),
        keyCodes: keys,
      });
    }
  }

  return ws;
}

/**
 * Bloque marcado desde el texto. Es solo el efecto visual de selección: en
 * Blockly 13, `common.setSelected` además enfoca el bloque, y eso le sacaba
 * el foco al editor de texto con cada movimiento del cursor.
 */
let textMarked: Blockly.BlockSvg | null = null;

/** Una selección hecha en el lienzo (mouse o teclado) reemplaza la marcada desde el texto. */
export function canvasSelected(id: string | null) {
  if (textMarked && textMarked.id !== id) showSelected(null);
  selectTextOf(id);
}

/** Bloque con el foco del teclado en el lienzo (no el marcado desde el texto), o null. */
export function focusedBlockId(): string | null {
  if (!byId('blocks').contains(document.activeElement)) return null;
  const n = Blockly.getFocusManager().getFocusedNode();
  return n instanceof Blockly.BlockSvg ? n.id : null;
}

// ------------------------------------------------------------------ plegado ⇄ colapsado (M56)

/** Un plegado hecho desde el lienzo: el oyente del texto no lo devuelve. */
export const foldFromBlocks = Annotation.define<boolean>();
/** Bloques colapsados por un plegado del texto (o que plegaron el texto al colapsarse). */
let collapsedIds = new Set<string>();

/** Líneas de la cabecera de una sentencia compuesta: de la primera (con sus decoradores) a la anterior a su cuerpo. */
function headerLines(s: Stmt): [number, number] | null {
  const first = childBodies(s)[0]?.[0];
  if (!s.range || !first?.range) return null;
  const doc = view.state.doc;
  const a = doc.lineAt(s.range.from).number;
  const b = doc.lineAt(first.range.from).number - 1;
  return b >= a ? [a, b] : null;
}

/** El rango que CodeMirror plegaría para la sentencia `s` (el de su cabecera). */
function foldRangeOf(s: Stmt): { from: number; to: number } | null {
  const h = headerLines(s);
  if (!h) return null;
  for (let n = h[0]; n <= h[1]; n++) {
    const line = view.state.doc.line(n);
    const r = foldable(view.state, line.from, line.to);
    if (r) return r;
  }
  return null;
}

/** Colapsa en el lienzo las sentencias plegadas en el texto, y expande las que se desplegaron. */
export function applyFoldsToBlocks(afterRender = false) {
  // Con el texto adelantado al modelo, lo hace el próximo redibujo.
  if (!afterRender && (ctl.sync.texto !== 'al-dia' || ctl.sync.textoAtrasado)) return;
  const want = new Set<string>();
  const folded = foldedRanges(view.state);
  if (folded.size || collapsedIds.size) {
    const byLine = new Map<number, Stmt>();
    if (folded.size)
      for (const s of allStmts(ctl.model.body)) {
        const h = headerLines(s);
        // En preorden, la sentencia más interna pisa a la que la contiene.
        if (h) for (let n = h[0]; n <= h[1]; n++) byLine.set(n, s);
      }
    folded.between(0, view.state.doc.length, (from) => {
      const s = byLine.get(view.state.doc.lineAt(from).number);
      if (s) want.add(s.id);
    });
  }
  ctl.withoutSync(() => {
    for (const id of new Set([...collapsedIds, ...want])) {
      const b = ws.getBlockById(id);
      if (b && b.isCollapsed() !== want.has(id)) b.setCollapsed(want.has(id));
    }
  });
  collapsedIds = want;
}

/** Colapsar o expandir un bloque pliega o despliega su sentencia en el texto. */
export function foldFromBlock(id: string, on: boolean) {
  if (!ctl.modelForText()) return;
  const s = ctl.parsed.get(stmtIdOf(id));
  // Solo los bloques de sentencias (no los de expresiones, `<id>~…`).
  if (!s || s.id !== id) return;
  const r = foldRangeOf(s);
  if (!r) return;
  const effects: StateEffect<unknown>[] = [];
  let already = false;
  foldedRanges(view.state).between(r.from, r.from, (from, to) => {
    if (from !== r.from) return;
    already = true;
    if (!on) effects.push(unfoldEffect.of({ from, to }));
  });
  if (on && !already) effects.push(foldEffect.of(r));
  if (on) collapsedIds.add(id);
  else collapsedIds.delete(id);
  if (effects.length) view.dispatch({ effects, annotations: foldFromBlocks.of(true) });
}

/** Después de redibujar: lo recreado vuelve a estar colapsado si su sentencia sigue plegada. */
export function foldsAfterRender() {
  if (collapsedIds.size || foldedRanges(view.state).size) applyFoldsToBlocks(true);
}

// ------------------------------------------------------------------ breakpoints desde los bloques (SPEC §4.4)

/** Línea (1-based) donde empieza la sentencia del bloque, si se conoce. */
function blockLine(b: Blockly.Block): number | null {
  const s = ctl.parsed.get(b.id);
  if (!s?.range) return null;
  return view.state.doc.lineAt(Math.min(s.range.from, view.state.doc.length)).number;
}

/**
 * F9 (M82): pone o quita el breakpoint de la línea del cursor del texto, o de
 * la sentencia del bloque con el foco en el lienzo (de una expresión, la de
 * su sentencia). Con el foco en otro lado no hace nada, salvo con `orText`
 * (desde el menú, que se lleva el foco): entonces, la línea del cursor.
 */
export function toggleBreakpointHere(orText = false): boolean {
  const line = lineHere(orText);
  if (line === null) return false;
  setBreakpoint(view, line, !breakpointLines(view.state).includes(line));
  return true;
}

/** La línea de «aquí»: la sentencia del bloque con el foco en el lienzo, o la línea del cursor del texto. */
function lineHere(orText: boolean): number | null {
  if (byId('blocks').contains(document.activeElement)) {
    const id = focusedBlockId() ?? Blockly.getSelected()?.id ?? null;
    let b = id ? ws.getBlockById(id) : null;
    while (b && !ctl.parsed.has(b.id)) b = b.getParent();
    return b ? blockLine(b) : null;
  }
  if (view.hasFocus || orText) return view.state.doc.lineAt(view.state.selection.main.head).number;
  return null;
}

/**
 * M24: «Ejecutar hasta el cursor» (Ctrl+F10): hasta la sentencia del cursor,
 * o del bloque con el foco. En una sentencia de varias líneas, su primera; en
 * una línea en blanco, la sentencia que la contiene.
 */
export function runToHere(orText = false): boolean {
  const line = lineHere(orText);
  if (line === null || !runner) return false;
  const at = view.state.doc.line(line);
  const s = stmtAt(ctl.currentModel(), at.from + (/^\s*/.exec(at.text)?.[0].length ?? 0));
  const target = s?.range ? view.state.doc.lineAt(s.range.from).number : null;
  if (target === null) {
    status([{ text: 'El cursor no está en una sentencia: no hay dónde pausar.', cls: 'warn' }]);
    return true;
  }
  runner.runTo(target);
  return true;
}

/**
 * M24: la condición del breakpoint de la línea (y lo pone si no estaba).
 * Vacía, pausa siempre. Se rechaza lo que una expresión vigilada rechaza.
 */
export async function editCondition(line: number) {
  const prev = breakpointConditions(view.state).get(line) ?? '';
  const cond = await askText(
    `Condición del breakpoint de la línea ${line}`,
    'Pausar solo si (vacío: siempre)',
    prev,
    (v) => (v === '' ? null : watchProblem(v)),
    true,
  );
  if (cond === null) return;
  setBreakpoint(view, line, true, cond);
}

/** M24: desde el menú, la condición del breakpoint de aquí. */
export function editConditionHere(orText = false): boolean {
  const line = lineHere(orText);
  if (line === null) return false;
  void editCondition(line);
  return true;
}

/** Un breakpoint se ve en ambas vistas: en el margen del texto y como contorno del bloque. */
/** Bloques marcados con breakpoint: así solo se toca el DOM de los que cambian. */
let bpMarked = new Set<Blockly.BlockSvg>();

export function refreshBreakpointMarks() {
  const lines = new Set(breakpointLines(view.state));
  const next = new Set<Blockly.BlockSvg>();
  // Sin breakpoints (lo habitual al editar) no hace falta recorrer los bloques.
  if (lines.size) {
    for (const b of ws.getAllBlocks(false)) {
      if (!b.previousConnection) continue;
      const l = blockLine(b);
      if (l !== null && lines.has(l)) next.add(b);
    }
  }
  for (const b of bpMarked) if (!next.has(b)) b.getSvgRoot()?.classList.remove('hijitus-breakpoint');
  for (const b of next) if (!bpMarked.has(b)) b.getSvgRoot().classList.add('hijitus-breakpoint');
  bpMarked = next;
}

// ------------------------------------------------------------------ selección cruzada

let selecting = false;

export function selectTextOf(blockId: string | null) {
  if (!blockId || selecting) return;
  // Con el texto adelantado al modelo (una edición o un deshacer todavía sin
  // sincronizar), los rangos son de otro texto y pueden quedar afuera. No se
  // sincroniza acá: esto corre dentro de un evento de Blockly, y redibujar en
  // medio de una operación del lienzo lo deja inconsistente.
  if (ctl.sync.textoAtrasado || ctl.sync.reparseoPendiente) return;
  const s = ctl.parsed.get(stmtIdOf(blockId));
  if (!s?.range || s.range.to > view.state.doc.length) return;
  selecting = true;
  view.dispatch({ selection: { anchor: s.range.from, head: s.range.to }, scrollIntoView: true });
  selecting = false;
}

/** Bloque de la sentencia más interna que contiene `pos`. */
function blockAt(pos: number): Blockly.BlockSvg | null {
  let best: Stmt | null = null;
  for (const stmt of allStmts(ctl.model.body)) {
    if (stmt.range && stmt.range.from <= pos && pos <= stmt.range.to) best = stmt;
  }
  return best && (ws.getBlockById(best.id) as Blockly.BlockSvg | null);
}

export function selectBlockAt(pos: number) {
  if (selecting) return;
  const b = blockAt(pos);
  if (b) showSelected(b);
}

/**
 * Ctrl+Alt+B (M43): del texto al bloque de la línea del cursor, y del bloque
 * con el foco a su sentencia en el texto. Sin mouse, es la forma de pasar de
 * una vista a la otra sin recorrer los paneles con Tab.
 */
export function toggleTextBlocks() {
  const id = focusedBlockId();
  if (byId('blocks').contains(document.activeElement)) {
    const s = id ? ctl.parsed.get(stmtIdOf(id)) : undefined;
    view.focus();
    if (s?.range) view.dispatch({ selection: { anchor: s.range.from }, scrollIntoView: true });
    return;
  }
  dock.show('bloques');
  ctl.flush();
  const b = blockAt(view.state.selection.main.head);
  const fm = Blockly.getFocusManager();
  if (b && !b.isDisposed()) {
    showSelected(null);
    fm.focusNode(b);
  } else fm.focusTree(ws);
}

export function showSelected(b: Blockly.BlockSvg | null) {
  if (textMarked === b) return;
  if (textMarked && !textMarked.isDisposed()) textMarked.removeSelect();
  textMarked = b;
  if (!b) return;
  // Lo que Blockly tenga seleccionado deja de verse como tal: hay una sola selección a la vista.
  const real = Blockly.common.getSelected();
  if (real && real !== b && real instanceof Blockly.BlockSvg && !real.isDisposed()) real.removeSelect();
  b.addSelect();
  // Si quedó fuera de la vista, el lienzo se desplaza hasta su cabecera (M70): sin zoom ni
  // animación, y nunca mientras se arrastra. Con el panel oculto no hay vista que mover.
  if (!ws.isDragging() && byId('blocks').offsetWidth > 0) ws.scrollBoundsIntoView(b.getBoundingRectangleWithoutChildren());
}

/**
 * Ver › Enfocar la función actual (M69): colapsa las sentencias compuestas de
 * arriba del todo salvo la que contiene el cursor del texto. Con el plegado
 * sincronizado (M56), el texto se pliega igual.
 */
export function focusCurrentFunction() {
  const m = ctl.currentModel();
  const pos = view.state.selection.main.head;
  const here = m.body.find((s) => s.range && s.range.from <= pos && pos <= s.range.to);
  for (const s of m.body) {
    if (!childBodies(s).length) continue;
    const b = ws.getBlockById(s.id);
    if (b && b.isCollapsed() !== (s !== here)) b.setCollapsed(s !== here);
  }
  const b = here && ws.getBlockById(here.id);
  if (b instanceof Blockly.BlockSvg) ws.scrollBoundsIntoView(b.getBoundingRectangleWithoutChildren());
}

/** Ver › Expandir todo (M69). */
export function expandAll() {
  for (const b of ws.getAllBlocks(false)) if (b.isCollapsed()) b.setCollapsed(false);
}

/** Destella los bloques que cambió una edición en el texto (M06). */
const FLASH_MS = 900;
export function flash(blocks: Blockly.BlockSvg[]) {
  for (const b of blocks) {
    const g = b.getSvgRoot();
    // Si ya destellaba, se reinicia la animación.
    g.classList.remove('hijitus-destello');
    void g.getBoundingClientRect();
    g.classList.add('hijitus-destello');
    clearTimeout(flashTimers.get(g));
    flashTimers.set(g, window.setTimeout(() => g.classList.remove('hijitus-destello'), FLASH_MS));
  }
}
const flashTimers = new WeakMap<Element, number>();

/** Al cambiar de archivo: nada queda marcado en el lienzo. */
export function resetCanvasMarks() {
  showSelected(null);
  bpMarked = new Set();
}

/** Conecta los servicios de los bloques y los eventos del lienzo. */
export function initCanvas() {
  setBreakpointServices({
    has(b) {
      const l = blockLine(b);
      return l === null ? null : breakpointLines(view.state).includes(l);
    },
    toggle(b) {
      const l = blockLine(b);
      if (l !== null) setBreakpoint(view, l, !breakpointLines(view.state).includes(l));
    },
    condition(b) {
      const l = blockLine(b);
      if (l !== null) void editCondition(l);
    },
  });
  // M24: el botón derecho en el margen del texto edita la condición.
  setConditionEditor((line) => void editCondition(line));
  // Al tocar el lienzo, manda la selección de Blockly (con foco, como siempre).
  document.getElementById('blocks')!.addEventListener('pointerdown', () => showSelected(null), true);
  ws.addChangeListener((e: Blockly.Events.Abstract) => {
    if (ctl.applying) return;
    if (e.type === Blockly.Events.BLOCK_MOVE) scheduleLayoutSave();
    if (e.type === Blockly.Events.BLOCK_CHANGE && (e as Blockly.Events.BlockChange).element === 'collapsed') {
      // Colapsar no cambia el código: no hay nada que sincronizar hacia el texto, salvo el plegado.
      const c = e as Blockly.Events.BlockChange;
      if (c.blockId) foldFromBlock(c.blockId, !!c.newValue);
      return;
    }
    if (e.type === Blockly.Events.SELECTED) {
      canvasSelected((e as Blockly.Events.Selected).newElementId ?? null);
      return;
    }
    if (e.isUiEvent) return;
    ctl.onBlocksChange(e);
  });
  onShapeChange((b) => ctl.onShapeChange(b));
}
