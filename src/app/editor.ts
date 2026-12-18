/**
 * Comandos del editor de texto (M17): por sentencia (M51–M54, M60), sangría
 * (M55) y nombres por ámbito (M57–M59). Las extensiones van en el `EditorState`
 * de cada archivo.
 */
import * as Blockly from 'blockly/core';
import { basicSetup, EditorView } from 'codemirror';
import { python } from './pylang';
import { HOLE, holesIn, reservedHoles } from './reserved';
import { Compartment, type EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { accessibleDark } from './darktheme.js';
import { Decoration, hoverTooltip, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { foldEffect, indentUnit as cmIndentUnit, syntaxTree, unfoldEffect } from '@codemirror/language';
import { allStmts, type Module } from '../sync/model.js';
import { quickFixesAt, softLint, type QuickFix, type SoftWarning } from '../sync/lint.js';
import { onPrefsChange, prefs } from './prefstore.js';
import { fromBlocks, stmtIdOf, syncMarks } from './sync/controller.js';
import { byId, ctl, status, view, ws } from './ctx.js';
import { askText } from './dialogs.js';
import { breakpointGutter, changesBreakpoints, relocateBreakpoints, runMarks } from './debugui.js';
import {
  duplicateStmt,
  indentForBlankLine,
  mixedIndent,
  moveStmt,
  normalizeIndent,
  reindentPaste,
  toggleDraft,
  toggleDraftLines,
  type Edit,
} from './textcmds.js';
import { INDENT, indentUnit } from '../sync/generate.js';
import { askGoToLine, refreshPos } from './statusbar.js';
import { badIdentifier, definitionOf, FREE, frameOf, nameAt, occurrences, scopeKey, stmtAt, type NameContext } from './names.js';
import { editorTheme, theme } from './theme.js';
import { applyFoldsToBlocks, foldFromBlocks, refreshBreakpointMarks, selectBlockAt } from './canvas.js';
import { renameVariable } from './blockcmds.js';
import { scheduleCursorSave, scheduleSave } from './files.js';
import { runner } from './ejecucion.js';
import { refreshHistory } from './menus.js';

// ------------------------------------------------------------------ comandos por sentencia (M51–M54, M60)

/** Aplica un comando de `textcmds.ts` en un solo paso de deshacer, con los breakpoints detrás de sus líneas. */
export function applyTextEdit(e: Edit, userEvent: string) {
  const changes = view.state.changes(e.changes);
  const bp = relocateBreakpoints(view.state, changes, new Map(e.lineMap));
  view.dispatch({ changes, selection: { anchor: e.anchor, head: e.head }, effects: bp ? [bp] : [], scrollIntoView: true, userEvent });
}

/** Ctrl+Shift+/ o Ctrl+Alt+D (M51): las sentencias seleccionadas pasan a borrador, o vuelven. */
export function draftCommand(): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.doc.toString();
  const m = ctl.modelForText();
  applyTextEdit((m && toggleDraft(text, m, from, to)) ?? toggleDraftLines(text, from, to), 'input.draft');
  return true;
}

/** Alt+↑/↓ (M52) y Alt+Shift+↓ (M53) en la cabecera de una sentencia compuesta; si no, rige lo de siempre (por línea). */
const stmtCommand =
  (f: (text: string, m: Module, pos: number) => Edit | null, userEvent: string) =>
  (v: EditorView): boolean => {
    const sel = v.state.selection.main;
    if (!sel.empty || v.state.selection.ranges.length > 1) return false;
    const m = ctl.modelForText();
    const e = m && f(v.state.doc.toString(), m, sel.head);
    if (!e) return false;
    if (e.changes.length) applyTextEdit(e, userEvent);
    return true;
  };

/** Tab / Shift+Tab (M54): el hueco `___` siguiente o anterior. Sin huecos, Tab hace lo de siempre. */
const holeCommand =
  (dir: 1 | -1) =>
  (v: EditorView): boolean => {
    const holes = holesIn(v.state, 0, v.state.doc.length);
    if (!holes.length) return false;
    const sel = v.state.selection.main;
    const onHole = holes.includes(sel.from) && sel.to === sel.from + HOLE.length;
    const next =
      dir === 1
        ? (holes.find((h) => (onHole ? h > sel.from : h >= sel.head)) ?? holes[0]!)
        : ([...holes].reverse().find((h) => (onHole ? h < sel.from : h + HOLE.length <= sel.head)) ?? holes[holes.length - 1]!);
    v.dispatch({ selection: { anchor: next, head: next + HOLE.length }, scrollIntoView: true });
    return true;
  };

/**
 * Pegar re-sangrando (M60): en una línea vacía (o solo con sangría), lo pegado
 * queda al nivel de esa línea y en la unidad del archivo. En la mitad de una
 * línea, o adentro de un string o un comentario, se pega tal cual.
 */
function pasteReindented(event: ClipboardEvent, v: EditorView): boolean {
  const data = event.clipboardData?.getData('text/plain');
  if (!data || v.state.selection.ranges.length > 1) return false;
  const sel = v.state.selection.main;
  const line = v.state.doc.lineAt(sel.from);
  const before = v.state.sliceDoc(line.from, sel.from);
  const after = v.state.sliceDoc(sel.to, v.state.doc.lineAt(sel.to).to);
  if (before.trim() || after.trim()) return false;
  if (!data.includes('\n') && !/^[ \t]/.test(data)) return false;
  const node = syntaxTree(v.state).resolveInner(sel.from, -1);
  if (/String|Comment/.test(node.name)) return false;
  const text = v.state.doc.toString();
  const unit = indentUnit(text);
  const target = before || indentForBlankLine(text, line.number, unit);
  const out = reindentPaste(data, target, unit);
  v.dispatch({ changes: { from: line.from, to: sel.to, insert: out }, selection: { anchor: line.from + out.length }, scrollIntoView: true, userEvent: 'input.paste' });
  event.preventDefault();
  return true;
}

// ------------------------------------------------------------------ sangría (M55)

/** Unidad de sangría del archivo, mirando el principio (ahí casi siempre está el primer bloque). */
export function fileIndentUnit(state: EditorState): string {
  const doc = state.doc;
  return indentUnit(doc.sliceString(0, doc.line(Math.min(doc.lines, 300)).to));
}

/**
 * La unidad con la que sangra CodeMirror (Enter después de `:`, Ctrl+]) es la
 * del archivo, como la del texto que generan los bloques. Sin esto, CodeMirror
 * usa dos espacios aunque el archivo use cuatro. Una unidad que mezcla tabs y
 * espacios no es válida para CodeMirror: entonces, la de siempre.
 */
const editorIndentUnit = () =>
  cmIndentUnit.compute(['doc'], (s) => {
    const unit = fileIndentUnit(s);
    return /^( +|\t+)$/.test(unit) ? unit : INDENT;
  });
/** Cada archivo tiene su `EditorState`, así que la unidad va en un compartimento. */
export const indentCompartment = new Compartment();

/** La sangría preferida cambió (M99): se recalcula la de un archivo sin bloques sangrados. */
export function refreshIndentUnit() {
  view.dispatch({ effects: indentCompartment.reconfigure(editorIndentUnit()) });
}

const guideMark = Decoration.mark({ class: 'cm-indent-guides' });

/** Guías de sangría: la sangría de cada línea visible lleva rayas cada unidad (el ancho va en `--indent-cols`). */
export const indentGuides = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    cols = '';
    constructor(v: EditorView) {
      this.decorations = this.build(v);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view);
    }
    build(v: EditorView): DecorationSet {
      const unit = fileIndentUnit(v.state);
      this.cols = String(unit === '\t' ? v.state.tabSize : unit.replace(/\t/g, ' '.repeat(v.state.tabSize)).length);
      const marks = [];
      for (const { from, to } of v.visibleRanges) {
        for (let pos = from; pos <= to; ) {
          const line = v.state.doc.lineAt(pos);
          const n = /^[ \t]*/.exec(line.text)![0].length;
          // Solo si hay código después: una línea en blanco no lleva guías.
          if (n > 0 && n < line.length) marks.push(guideMark.range(line.from, line.from + n));
          pos = line.to + 1;
        }
      }
      return Decoration.set(marks);
    }
  },
  {
    decorations: (p) => p.decorations,
    // Por el facet: CodeMirror reescribe los atributos del contenido y borraría un estilo puesto a mano.
    provide: (plugin) => EditorView.contentAttributes.of((v) => ({ style: `--indent-cols: ${v.plugin(plugin)?.cols || 4}` })),
  },
);

const indentWarn = byId('indent-warn');
const indentWarnButton = indentWarn.querySelector('button')!;

/** Muestra u oculta el aviso de tabs y espacios mezclados (después de cada sincronización texto → bloques). */
export function refreshIndentWarn() {
  const text = view.state.doc.toString();
  const mixed = text.includes('\t') && mixedIndent(text);
  indentWarn.hidden = !mixed;
  if (!mixed) return;
  const unit = fileIndentUnit(view.state);
  indentWarnButton.textContent = unit === '\t' ? 'Convertir todo a tabulaciones' : `Convertir todo a ${unit.length} espacios`;
}

/** Lleva toda la sangría a la unidad del archivo, en un solo paso de deshacer y tocando solo la sangría. */
function convertIndent() {
  const doc = view.state.doc;
  const out = normalizeIndent(doc.toString(), fileIndentUnit(view.state)).split('\n');
  if (out.length !== doc.lines) return;
  const changes = [];
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const now = out[i - 1]!;
    if (now === line.text) continue;
    const a = /^[ \t]*/.exec(line.text)![0].length;
    const b = /^[ \t]*/.exec(now)![0].length;
    // Normalmente cambia solo la sangría; si no, la línea entera.
    if (now.slice(b) === line.text.slice(a)) changes.push({ from: line.from, to: line.from + a, insert: now.slice(0, b) });
    else changes.push({ from: line.from, to: line.to, insert: now });
  }
  if (changes.length) view.dispatch({ changes, userEvent: 'input.indent' });
  view.focus();
}

// ------------------------------------------------------------------ nombres por ámbito (M57–M59)

/** Contexto de nombres del texto, si el modelo está al día (`force`: sincroniza antes, para un comando). */
function nameContext(force: boolean): NameContext | null {
  if (force ? !ctl.modelForText() : ctl.sync.texto !== 'al-dia' || ctl.sync.textoAtrasado || ctl.sync.reparseoPendiente) return null;
  return { text: view.state.doc.toString(), tree: syntaxTree(view.state), stmts: allStmts(ctl.model.body), info: ctl.scopes };
}

function warnStatus(text: string) {
  status([{ text, cls: 'warn' }]);
}

/**
 * M83: en una pausa, el mouse sobre un nombre muestra su valor en el frame del
 * ámbito que lo liga. Un nombre de una función que no está en la pila no
 * muestra nada.
 */
const pauseValues = hoverTooltip((_v, pos) => {
  if (runner?.current !== 'paused') return null;
  const c = nameContext(false);
  const r = c && nameAt(c, pos);
  if (!c || !r) return null;
  const frame = frameOf(c, r);
  const text = frame && runner.valueIn(frame, r.name);
  if (!text) return null;
  return {
    pos: r.from,
    end: r.to,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cm-pause-value';
      dom.textContent = `${r.name} = ${text}`;
      return { dom };
    },
  };
});

/** F12 o Ctrl+clic (M57): a la definición del nombre en `pos`, en el texto y en el lienzo. */
export function goToDefinition(pos: number, fromCanvas = false): boolean {
  const c = nameContext(true);
  if (!c) {
    warnStatus('Para ir a la definición, el programa no tiene que tener errores de sintaxis.');
    return true;
  }
  const r = nameAt(c, pos);
  if (!r) return false;
  const d = definitionOf(c, r);
  if (!d) {
    warnStatus(`«${r.name}» no está definido en este programa${BUILTIN_NAMES.has(r.name) ? ': es parte de Python' : ''}.`);
    return true;
  }
  view.dispatch({ selection: { anchor: d.at.from, head: d.at.to }, scrollIntoView: true });
  const b = ws.getBlockById(d.stmt) as Blockly.BlockSvg | null;
  if (b) {
    ws.centerOnBlock(b.id, true);
    if (fromCanvas) Blockly.getFocusManager().focusNode(b);
  }
  if (!fromCanvas) view.focus();
  return true;
}

const BUILTIN_NAMES = new Set(
  'print input int float str bool len range list dict set tuple abs min max sum round sorted reversed enumerate zip open type isinstance map filter any all chr ord divmod pow'.split(
    ' ',
  ),
);

/** F2 en el texto (M59): renombrar la variable del cursor en su ámbito. */
function renameAtCursor(): boolean {
  const c = nameContext(true);
  const r = c && nameAt(c, view.state.selection.main.head);
  if (!c || !r) return false;
  const key = scopeKey(c, r);
  if (key === null || key === FREE) {
    warnStatus(`«${r.name}» no está definido en este programa: no hay nada que renombrar.`);
    return true;
  }
  if (key.includes('@')) {
    // Variable de una comprensión o una lambda: el modelo no la ve, se renombra en el texto.
    const occ = occurrences(c, r);
    void askText(`Renombrar «${r.name}»`, 'Nombre nuevo (solo en su ámbito):', r.name, badIdentifier).then((to) => {
      if (!to || to === r.name || view.state.doc.toString() !== c.text) return;
      view.dispatch({ changes: occ.map((o) => ({ from: o.from, to: o.to, insert: to })), userEvent: 'input.rename' });
      view.focus();
    });
    return true;
  }
  void renameVariable(stmtAt(c.stmts, r.from)?.id ?? null, r.name).then(() => view.focus());
  return true;
}

/** Refresca el resaltado de apariciones (después de una sincronización). */
export const refreshNames = StateEffect.define<null>();
const occurrenceMark = Decoration.mark({ class: 'cm-name-occurrence' });
/** Campos de nombres de los bloques (`NAME`, `CALLEE`, `T0`, `P0`, `N0`…). */
export const NAME_FIELD = /^(NAME|CALLEE|[TPN]\d+)$/;
let markedFields: Blockly.Field[] = [];

/** Marca en el lienzo los campos con el nombre `name` de las sentencias `stmtIds`. */
function markBlockNames(name: string | null, stmtIds: Set<string>) {
  for (const f of markedFields) f.getSvgRoot()?.classList.remove('hijitus-name-occurrence');
  markedFields = [];
  if (!name) return;
  for (const id of stmtIds) {
    const b = ws.getBlockById(id);
    if (!b) continue;
    // Solo los bloques de esa sentencia (sus expresiones), no los de su cuerpo.
    for (const d of b.getDescendants(false)) {
      if (stmtIdOf(d.id) !== id) continue;
      for (const input of d.inputList)
        for (const f of input.fieldRow)
          if (f.name && NAME_FIELD.test(f.name) && f.getValue() === name) {
            f.getSvgRoot()?.classList.add('hijitus-name-occurrence');
            markedFields.push(f);
          }
    }
  }
}

/**
 * Apariciones del nombre del cursor en su ámbito (M58), en el texto y en los
 * bloques. Reemplaza, para las variables, a `highlightSelectionMatches`, que
 * marca el mismo texto en cualquier función.
 */
export const scopedNames = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet = Decoration.none;
    active = false;
    update(u: ViewUpdate) {
      if (u.docChanged) {
        this.set(Decoration.none, false);
        markBlockNames(null, new Set());
        return;
      }
      if (u.selectionSet || u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshNames)))) this.compute(u.view);
    }
    set(d: DecorationSet, active: boolean) {
      this.decorations = d;
      this.active = active;
    }
    compute(v: EditorView) {
      const sel = v.state.selection;
      const c = sel.ranges.length === 1 ? nameContext(false) : null;
      const r = c && nameAt(c, sel.main.head);
      // Con una selección, solo si es exactamente el nombre (un doble clic).
      if (!c || !r || (!sel.main.empty && (sel.main.from !== r.from || sel.main.to !== r.to))) {
        this.set(Decoration.none, false);
        markBlockNames(null, new Set());
        return;
      }
      const occ = occurrences(c, r);
      this.set(Decoration.set(occ.map((o) => occurrenceMark.range(o.from, o.to))), !sel.main.empty);
      const ids = new Set<string>();
      for (const o of occ) {
        const s = stmtAt(c.stmts, o.from);
        if (s) ids.add(s.id);
      }
      markBlockNames(r.name, ids);
    }
  },
  {
    decorations: (p) => p.decorations,
    // Con un nombre seleccionado, el resaltado de `highlightSelectionMatches` no se muestra.
    provide: (plugin) => EditorView.editorAttributes.of((v) => (v.plugin(plugin)?.active ? { class: 'cm-scoped-names' } : null)),
  },
);

function sendSelectionToRepl(v: EditorView): boolean {
  const sel = v.state.selection.main;
  let code = '';
  if (!sel.empty) {
    code = v.state.sliceDoc(sel.from, sel.to);
  } else {
    const stmt = stmtAt(ctl.currentModel().body, sel.head);
    code = stmt?.range ? v.state.sliceDoc(stmt.range.from, stmt.range.to) : v.state.doc.lineAt(sel.head).text;
  }
  runner?.submitSelection(code);
  return true;
}

export const textCommands: Extension = [
  Prec.highest(
    keymap.of([
      { key: 'Shift-Enter', run: sendSelectionToRepl },
      { key: 'Alt-ArrowUp', run: stmtCommand((t, m, p) => moveStmt(t, m, p, -1), 'move.line') },
      { key: 'Alt-ArrowDown', run: stmtCommand((t, m, p) => moveStmt(t, m, p, 1), 'move.line') },
      { key: 'Shift-Alt-ArrowDown', run: stmtCommand(duplicateStmt, 'input.copyline') },
      { key: 'Tab', run: holeCommand(1) },
      { key: 'Shift-Tab', run: holeCommand(-1) },
      { key: 'F12', run: (v) => goToDefinition(v.state.selection.main.head) },
      { key: 'F2', run: renameAtCursor },
      { key: 'Mod-.', run: openQuickFixes },
      // M107: Ir a la línea con el diálogo de hijitus (el searchKeymap de basicSetup lo usa para «buscar siguiente»).
      {
        key: 'Mod-g',
        run: (v) => {
          void askGoToLine(v);
          return true;
        },
      },
    ]),
  ),
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(e) {
        // Ctrl+Shift+/ por la tecla física (antes que el keymap, que lo tomaría como Ctrl+/,
        // comentar). En los teclados en español `/` es Shift+7: ahí Ctrl+Shift+7 sigue siendo
        // comentar, y el borrador es Ctrl+Alt+D (sin AltGr).
        const slash = (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'Slash';
        const altD = e.ctrlKey && e.altKey && !e.shiftKey && !e.getModifierState('AltGraph') && e.code === 'KeyD';
        if (!slash && !altD) return false;
        e.preventDefault();
        return draftCommand();
      },
      paste: pasteReindented,
      mousedown(e, v) {
        // Ctrl+clic (Cmd+clic) sobre un nombre: a su definición (M57). En otro lado, el cursor múltiple de siempre.
        if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null || !goToDefinition(pos)) return false;
        e.preventDefault();
        return true;
      },
    }),
  ),
];

/** `___` escrito a mano: aviso de identificador reservado (§2.5). */
export const reserved = reservedHoles((tr) => tr.annotation(fromBlocks) === true);

// ------------------------------------------------------------------ avisos estáticos suaves (M139)

const setSoftWarnings = StateEffect.define<SoftWarning[]>();

const softWarningState = StateField.define<{ list: SoftWarning[]; decos: DecorationSet }>({
  create: () => ({ list: [], decos: Decoration.none }),
  update(val, tr) {
    let list = val.list;
    let decos = val.decos.map(tr.changes);
    if (tr.docChanged) {
      list = list
        .map((w) => ({ ...w, range: { from: tr.changes.mapPos(w.range.from), to: tr.changes.mapPos(w.range.to) } }))
        .filter((w) => w.range.from < w.range.to);
    }
    for (const e of tr.effects) {
      if (!e.is(setSoftWarnings)) continue;
      list = e.value;
      const len = tr.state.doc.length;
      const marks = list
        .map((w) => {
          const from = Math.max(0, Math.min(w.range.from, len));
          const to = Math.max(from, Math.min(Math.max(w.range.to, from + 1), len));
          return from < to
            ? Decoration.mark({ class: 'cm-soft-warn', attributes: { 'data-warn-kind': w.kind, title: w.message } }).range(from, to)
            : null;
        })
        .filter((m): m is NonNullable<typeof m> => m !== null);
      decos = Decoration.set(marks, true);
    }
    return { list, decos };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

const softWarningHover = hoverTooltip((v, pos) => {
  const hits = v.state.field(softWarningState).list.filter((w) => w.range.from <= pos && pos <= w.range.to);
  if (!hits.length) return null;
  const first = hits[0]!;
  const fixes = resolveQuickFixes(v, pos);
  return {
    pos: first.range.from,
    end: first.range.to,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cm-soft-warn-tip';
      for (const h of hits) {
        const p = document.createElement('div');
        p.textContent = h.message;
        dom.append(p);
      }
      for (const fix of fixes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cm-quickfix-inline';
        btn.textContent = fix.title;
        btn.addEventListener('click', () => applyQuickFix(v, fix));
        dom.append(btn);
      }
      return { dom };
    },
  };
});

// ------------------------------------------------------------------ correcciones rápidas (M140)

function resolveQuickFixes(v: EditorView, pos: number): QuickFix[] {
  const text = v.state.doc.toString();
  const warnings = v.state.field(softWarningState).list;
  const fixes = quickFixesAt(text, pos, warnings);
  const ctx = nameContext(false);
  return fixes.map((f) => {
    if (!f.id.startsWith('rename-builtin:') || !ctx) return f;
    const [, , fresh] = f.id.split(':');
    const target = f.changes[0];
    if (!fresh || !target) return f;
    const ref = nameAt(ctx, target.from);
    if (!ref) return f;
    const occ = occurrences(ctx, ref);
    if (!occ.length) return f;
    return { ...f, changes: occ.map((o) => ({ from: o.from, to: o.to, insert: fresh })) };
  });
}

function applyQuickFix(v: EditorView, fix: QuickFix) {
  v.dispatch({ changes: fix.changes, userEvent: 'input.quickfix' });
  v.focus();
}

let activeQuickFixCleanup: (() => void) | null = null;

function closeQuickFixMenu() {
  activeQuickFixCleanup?.();
  activeQuickFixCleanup = null;
}

/** Ctrl+. (M140): menú de correcciones rápidas en la posición del cursor. */
export function openQuickFixes(v: EditorView): boolean {
  closeQuickFixMenu();
  const pos = v.state.selection.main.head;
  const fixes = resolveQuickFixes(v, pos);
  if (!fixes.length) {
    warnStatus('No hay correcciones rápidas disponibles en esta línea.');
    return true;
  }
  const menu = document.createElement('div');
  menu.id = 'quickfix-menu';
  menu.className = 'cm-quickfix-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Correcciones rápidas');
  const coords = v.coordsAtPos(pos);
  if (coords) {
    menu.style.left = `${Math.max(8, Math.min(coords.left, window.innerWidth - 280))}px`;
    menu.style.top = `${Math.max(8, Math.min(coords.bottom + 4, window.innerHeight - 160))}px`;
  }
  const buttons: HTMLButtonElement[] = [];
  for (const fix of fixes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.fixId = fix.id;
    btn.textContent = fix.title;
    btn.addEventListener('click', () => {
      closeQuickFixMenu();
      applyQuickFix(v, fix);
    });
    menu.append(btn);
    buttons.push(btn);
  }
  const onDocMouseDown = (ev: MouseEvent) => {
    if (!menu.contains(ev.target as Node)) closeQuickFixMenu();
  };
  activeQuickFixCleanup = () => {
    document.removeEventListener('mousedown', onDocMouseDown, true);
    menu.remove();
  };
  menu.addEventListener('keydown', (ev) => {
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeQuickFixMenu();
      v.focus();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      buttons[(idx + 1) % buttons.length]?.focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      buttons[(idx - 1 + buttons.length) % buttons.length]?.focus();
    }
  });
  document.addEventListener('mousedown', onDocMouseDown, true);
  document.body.append(menu);
  buttons[0]?.focus();
  return true;
}

let softWarnedBlocks: Blockly.BlockSvg[] = [];

function markSoftBlockWarnings(warnings: SoftWarning[]) {
  for (const b of softWarnedBlocks) {
    const svg = b.getSvgRoot();
    svg?.classList.remove('hijitus-soft-warn');
    svg?.removeAttribute('data-soft-warn');
  }
  softWarnedBlocks = [];
  if (!warnings.length) return;
  const byStmt = new Map<string, string[]>();
  for (const w of warnings) {
    if (!w.stmtId) continue;
    const arr = byStmt.get(w.stmtId) ?? [];
    arr.push(w.message);
    byStmt.set(w.stmtId, arr);
  }
  for (const [id, msgs] of byStmt) {
    const b = ws.getBlockById(id) as Blockly.BlockSvg | null;
    const svg = b?.getSvgRoot();
    if (!b || !svg) continue;
    svg.classList.add('hijitus-soft-warn');
    svg.setAttribute('data-soft-warn', msgs.join(' '));
    softWarnedBlocks.push(b);
  }
}

export function currentSoftWarnings(): SoftWarning[] {
  return view.state.field(softWarningState).list;
}

export function refreshSoftWarnings() {
  if (!prefs().avisosEstaticos) {
    if (view.state.field(softWarningState).list.length) view.dispatch({ effects: setSoftWarnings.of([]) });
    markSoftBlockWarnings([]);
    return;
  }
  const cur = ctl.parser?.currentTree();
  const text = view.state.doc.toString();
  if (!cur || cur.text !== text || cur.tree.rootNode.hasError) {
    if (view.state.field(softWarningState).list.length) view.dispatch({ effects: setSoftWarnings.of([]) });
    markSoftBlockWarnings([]);
    return;
  }
  const warnings = softLint(cur.tree, text, ctl.model);
  view.dispatch({ effects: setSoftWarnings.of(warnings) });
  markSoftBlockWarnings(warnings);
}

const syncFromEditor: Extension = EditorView.updateListener.of((u) => {
  if (u.docChanged) scheduleSave();
  if (u.docChanged) runner?.noteChanges(u.changes);
  if (u.transactions.length) refreshHistory();
  if (u.docChanged && !u.transactions.some((t) => t.annotation(fromBlocks))) ctl.onTextChange(u);
  if (u.selectionSet && !u.docChanged) selectBlockAt(u.state.selection.main.head);
  // M95: el cursor y el desplazamiento, para después de recargar.
  if (u.selectionSet || u.viewportChanged) scheduleCursorSave();
  // M107: «Lín, Col» de la barra de estado.
  if (u.selectionSet || u.docChanged) refreshPos();
  if (u.transactions.some((tr) => !tr.annotation(foldFromBlocks) && tr.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect))))
    applyFoldsToBlocks();
  if (u.transactions.some(changesBreakpoints)) {
    queueMicrotask(refreshBreakpointMarks);
    runner?.breakpointsChanged();
  }
});

/** Extensiones del editor: cada archivo tiene su `EditorState`, con las mismas. */
export function editorExtensions(): Extension[] {
  return [
    textCommands,
    indentGuides,
    scopedNames,
    pauseValues,
    breakpointGutter,
    basicSetup,
    python(),
    indentCompartment.of(editorIndentUnit()),
    syncMarks,
    softWarningState,
    softWarningHover,
    reserved,
    runMarks,
    syncFromEditor,
    editorTheme.of(theme === 'dark' ? accessibleDark : []),
    // Nombre accesible del área de texto, y foco explícito (axe: el desplazable tiene algo enfocable).
    EditorView.contentAttributes.of({ 'aria-label': 'Código del programa', tabindex: '0' }),
  ];
}

/** Conecta lo que no es una extensión: el botón del aviso de sangría y los avisos estáticos. */
export function initEditor() {
  indentWarnButton.addEventListener('click', convertIndent);
  onPrefsChange(() => refreshSoftWarnings());
}
