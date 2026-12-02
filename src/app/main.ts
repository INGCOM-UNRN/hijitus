/**
 * Prototipo F0(a): CodeMirror 6 (fuente de verdad) ⇄ Blockly (vista).
 *
 * - Texto → bloques: debounce de 300 ms, parseo con Tree-sitter, `B`,
 *   reconciliación de IDs y redibujo (SPEC §2.4). Con error de sintaxis se
 *   espera la ventana de 600 ms; si persiste, los bloques quedan atenuados y
 *   en solo lectura (§2.5).
 * - Bloques → texto: el workspace se lee como modelo y se imprime reusando el
 *   texto de lo que no cambió; el diff mínimo entra como una transacción de
 *   CodeMirror (§2.2). Deshacer es siempre el de CodeMirror.
 */
import * as Blockly from 'blockly/core';
import * as Es from 'blockly/msg/es';
import { EditorView, basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import { Annotation, Compartment, StateEffect, StateField, Transaction, type Extension } from '@codemirror/state';
import { accessibleDark } from './darktheme.js';
import { Decoration, type DecorationSet } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';
import grammarUrl from 'tree-sitter-python/tree-sitter-python.wasm?url';
import runtimeUrl from 'web-tree-sitter/web-tree-sitter.wasm?url';

import { defineBlocks, onShapeChange, setBreakpointServices, setNameServices, toolbox } from '../blocks/defs.js';
import { MANUALLY_DISABLED, moduleRuns, setInteriorFn, stackBody, type BState, type RunKind } from '../blocks/convert.js';
import { IncrementalRenderer } from '../blocks/render.js';
import type { Module, Range, Stmt } from '../sync/model.js';
import { walkStmts } from '../sync/model.js';
import { PyParser } from '../sync/parser.js';
import { attachRanges, indexParsed, minimalChange, printModule, stringInteriorLines, type Parsed } from '../sync/print.js';
import { reconcile, stmtKey } from '../sync/reconcile.js';
import { Storage } from './storage.js';
import { formatPython } from './format.js';
import { breakpointGutter, breakpointLines, changesBreakpoints, readOnlyExtension, runMarks, setBreakpoint } from './debugui.js';
import { Runner, type RunState } from './run.js';
import { detectEnv, modeAAvailable, Runtime } from '../runtime/host.js';
import { Cmd, byteColToUtf16 } from '../runtime/protocol.js';
import { analyzeScopes, bindingScope, MODULE_SCOPE, renameInScope, treeBindings, visibleNames, type ScopeInfo } from '../sync/scope.js';
import { toBlocks } from '../sync/toBlocks.js';

const DEBOUNCE_MS = 300;
/**
 * La sincronización en vivo está diseñada para hasta 1000 líneas (§6.2); por
 * encima, los bloques no se actualizan mientras se escribe y se ofrece
 * sincronizar a mano.
 */
const LIVE_SYNC_MAX_LINES = 1000;
const ERROR_WINDOW_MS = 600;
/** Guardado automático tras 2 s sin cambios (SPEC §6.2). */
const AUTOSAVE_MS = 2000;
const PROJECT = 'proyecto';

const SAMPLE = `# Promedio de notas
notas = []
n = int(input("¿Cuántas notas? "))
for i in range(n):
    nota = float(input("Nota: "))
    notas.append(nota)


def promedio(valores):
    """Devuelve el promedio de una lista no vacía."""
    return sum(valores) / len(valores)


if len(notas) > 0:  # hay datos
    print("Promedio:", round(promedio(notas), 2))
else:
    print("No hay notas")
`;

// ------------------------------------------------------------------ estado

const fromBlocks = Annotation.define<boolean>();
let parser: PyParser;
let model: Module = { body: [] };
let parsed: Parsed = new Map();
let idSeq = 0;
const newId = () => `s${(++idSeq).toString(36)}`;
/** Sub-parser para el código de los borradores (SPEC §2.5). */
const snippet = (code: string) => parser.parse(code);
/** Lo que asigna un bloque opaco, según su árbol de Tree-sitter (SPEC §1.3). */
const opaqueBindings = (s: Stmt & { kind: 'opaque' }) => {
  const tree = parser.parse(s.lines.join('\n'));
  try {
    return treeBindings(tree.rootNode);
  } finally {
    tree.delete(); // los árboles viven en la memoria del WASM
  }
};
let scopes: ScopeInfo = analyzeScopes({ body: [] });
/** Las cargas del workspace hechas por la sincronización no se re-sincronizan. */
let rendering = false;
let lastEditAt = 0;
let textTimer: ReturnType<typeof setTimeout> | undefined;
let blocksTimer: ReturnType<typeof setTimeout> | undefined;

const statusEl = document.getElementById('status')!;
function status(parts: { text: string; cls?: string }[]) {
  statusEl.replaceChildren(
    ...parts.map((p) => {
      const s = document.createElement('span');
      s.textContent = p.text;
      if (p.cls) s.className = p.cls;
      return s;
    }),
  );
}

// ------------------------------------------------------------------ CodeMirror

const setMarks = StateEffect.define<{ errors: Range[]; divergences: Range[] }>();
const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue;
      const len = tr.state.doc.length;
      const mk = (r: Range, cls: string) =>
        Decoration.mark({ class: cls }).range(Math.min(r.from, len), Math.min(Math.max(r.to, r.from + 1), len));
      const all = [
        ...e.value.errors.map((r) => mk(r, 'cm-sync-error')),
        ...e.value.divergences.map((r) => mk(r, 'cm-divergence')),
      ].filter((r) => r.from < r.to);
      deco = Decoration.set(all, true);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const syncFromEditor: Extension = EditorView.updateListener.of((u) => {
  if (u.docChanged) scheduleSave();
  if (u.docChanged && !u.transactions.some((t) => t.annotation(fromBlocks))) {
    lastEditAt = performance.now();
    clearTimeout(textTimer);
    if (u.state.doc.lines > LIVE_SYNC_MAX_LINES) {
      // Programa grande: los bloques quedan desactualizados hasta sincronizar a mano.
      textTimer = undefined;
      markBlocksStale(true);
    } else {
      textTimer = setTimeout(syncTextToBlocks, DEBOUNCE_MS);
    }
  }
  if (u.selectionSet && !u.docChanged) selectBlockAt(u.state.selection.main.head);
  if (u.transactions.some(changesBreakpoints)) queueMicrotask(refreshBreakpointMarks);
});

// ------------------------------------------------------------------ tema (SPEC §6.2)

type Theme = 'light' | 'dark';
const THEME_KEY = 'hijitus-theme';
const savedTheme = localStorage.getItem(THEME_KEY);
let theme: Theme =
  savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
const editorTheme = new Compartment();

const view = new EditorView({
  doc: SAMPLE,
  extensions: [
    breakpointGutter,
    basicSetup,
    python(),
    marks,
    runMarks,
    readOnlyExtension,
    syncFromEditor,
    editorTheme.of(theme === 'dark' ? accessibleDark : []),
  ],
  parent: document.getElementById('text')!,
});

// ------------------------------------------------------------------ Blockly

Blockly.setLocale(Es as unknown as Record<string, string>);
defineBlocks();
setInteriorFn(stringInteriorLines);

/** Tema oscuro de Blockly; los colores de los bloques son los de la paleta (AA). */
const darkBlocks = Blockly.Theme.defineTheme('hijitus-dark', {
  name: 'hijitus-dark',
  base: Blockly.Themes.Classic,
  componentStyles: {
    workspaceBackgroundColour: '#1d2127',
    toolboxBackgroundColour: '#262b33',
    toolboxForegroundColour: '#e6e9ee',
    flyoutBackgroundColour: '#262b33',
    flyoutForegroundColour: '#e6e9ee',
    flyoutOpacity: 1,
    scrollbarColour: '#5a6372',
    scrollbarOpacity: 0.7,
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.3,
    cursorColour: '#d0d0d0',
  },
});
const blocksTheme = (t: Theme) => (t === 'dark' ? darkBlocks : Blockly.Themes.Classic);

const ws = Blockly.inject('blocks', {
  theme: blocksTheme(theme),
  toolbox,
  renderer: 'zelos',
  // Medios desde el mismo origen: con COEP no se pueden cargar de otro (§3.2).
  media: '/blockly-media/',
  trashcan: true,
  zoom: { controls: true, wheel: true, startScale: 0.8 },
  move: { scrollbars: true, drag: true, wheel: false },
});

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

ws.addChangeListener((e: Blockly.Events.Abstract) => {
  if (rendering) return;
  if (e.type === Blockly.Events.BLOCK_MOVE) scheduleLayoutSave();
  if (e.type === Blockly.Events.SELECTED) {
    selectTextOf((e as Blockly.Events.Selected).newElementId ?? null);
    return;
  }
  if (e.isUiEvent) return;
  scheduleBlocksToText();
});
onShapeChange(() => {
  if (!rendering) scheduleBlocksToText();
});

function scheduleBlocksToText() {
  if (sessionLocked) return;
  clearTimeout(blocksTimer);
  blocksTimer = setTimeout(syncBlocksToText, 0);
}

// ------------------------------------------------------------------ texto → bloques

const manualSync = document.getElementById('manual-sync') as HTMLButtonElement;
let blocksStale = false;

function markBlocksStale(on: boolean) {
  blocksStale = on;
  manualSync.hidden = !on;
  document.getElementById('blocks')!.classList.toggle('sync-error', on);
  ws.setIsReadOnly(on);
  if (on) {
    status([
      {
        text: `El programa tiene más de ${LIVE_SYNC_MAX_LINES} líneas: los bloques no se actualizan mientras escribís.`,
        cls: 'warn',
      },
    ]);
  }
}

manualSync.addEventListener('click', () => {
  lastEditAt = 0;
  markBlocksStale(false);
  syncTextToBlocks();
});

function syncTextToBlocks() {
  textTimer = undefined;
  if (blocksStale) markBlocksStale(false);
  const text = view.state.doc.toString();
  const t0 = performance.now();
  const r = toBlocks(parser.parse(text), text, newId, snippet);
  if (r.errors.length) {
    const wait = ERROR_WINDOW_MS - (performance.now() - lastEditAt);
    if (wait > 0) {
      textTimer = setTimeout(syncTextToBlocks, wait);
      return;
    }
    // Error persistente: se conserva el árbol previo, atenuado y de solo lectura.
    document.getElementById('blocks')!.classList.add('sync-error');
    ws.setIsReadOnly(true);
    view.dispatch({ effects: setMarks.of({ errors: r.errors, divergences: [] }) });
    const first = r.errors[0]!;
    const line = view.state.doc.lineAt(Math.min(first.from, view.state.doc.length)).number;
    const why = r.issues.find((i) => i.range.from === first.from)?.message;
    status([
      {
        text: `Error de sintaxis en la línea ${line}${why ? `: ${why}` : ''} Los bloques quedan en solo lectura hasta corregirlo.`,
        cls: 'error',
      },
    ]);
    return;
  }
  document.getElementById('blocks')!.classList.remove('sync-error');
  ws.setIsReadOnly(false);
  reconcile(model, r.module);
  model = r.module;
  parsed = indexParsed(model);
  scopes = analyzeScopes(model, opaqueBindings);
  render();
  view.dispatch({ effects: setMarks.of({ errors: [], divergences: r.divergences }) });
  report(performance.now() - t0, r.divergences.length);
  scheduleLayoutSave();
}

function report(ms: number, divergences: number) {
  const n = [...walkStmts(model.body)].length;
  const r = renderer.lastStats();
  const parts = [
    { text: `Sincronizado · ${n} sentencias · ${ms.toFixed(1)} ms (redibujo: ${r.created} nuevos, ${r.reused} reutilizados)` },
  ];
  if (divergences)
    parts.push({
      text: `${divergences} sentencia(s) que Tree-sitter y CPython agrupan distinto quedaron como texto (ver bugs/tree_sitter.md).`,
      cls: 'warn',
    } as { text: string; cls?: string });
  if (saveState) parts.push({ text: saveState === 'guardado' ? 'Guardado en este navegador' : saveState });
  status(parts);
}

/** Posición guardada de cada pila, por ID de su primer bloque (SPEC §2.6). */
const positions = new Map<string, { x: number; y: number }>();

const renderer = new IncrementalRenderer(ws);

function render() {
  rendering = true;
  for (const b of ws.getTopBlocks(false)) positions.set(b.id, b.getRelativeToSurfaceXY());
  Blockly.Events.disable();
  try {
    const stacks = renderer.render(model);
    layout(
      stacks.map((s) => s.kind),
      stacks.map((s) => s.block),
    );
    applyWarnings();
    refreshBreakpointMarks();
  } finally {
    Blockly.Events.enable();
    rendering = false;
  }
}

/**
 * Las pilas se ordenan en el texto por su posición vertical. Se respetan las
 * posiciones guardadas si siguen ese orden; si no, layout automático:
 * funciones a la izquierda, código de módulo a la derecha, en orden de texto.
 */
function layout(kinds: RunKind[], blocks: Blockly.BlockSvg[]) {
  const saved = blocks.map((b) => positions.get(b.id));
  const ordered = saved.every((p, i) => p && (i === 0 || p.y > saved[i - 1]!.y));
  let y = 20;
  blocks.forEach((b, i) => {
    if (ordered) b.moveTo(new Blockly.utils.Coordinate(saved[i]!.x, saved[i]!.y));
    else b.moveTo(new Blockly.utils.Coordinate(kinds[i] === 'def' ? 20 : 460, y));
    y = Math.max(y, b.getRelativeToSurfaceXY().y + b.getHeightWidth().height + 24);
  });
}

// ------------------------------------------------------------------ bloques → texto

function workspaceModel(): Module {
  const tops = ws.getTopBlocks(true).filter((b) => !b.isInsertionMarker());
  const body: Stmt[] = [];
  for (const b of tops) {
    // Un bloque de valor suelto es un borrador (SPEC §2.5): se muestra deshabilitado.
    if (!b.previousConnection && b.isEnabled()) {
      const was = rendering;
      rendering = true;
      b.setDisabledReason(true, MANUALLY_DISABLED);
      rendering = was;
    }
    const st = Blockly.serialization.blocks.save(b, { addCoordinates: false, saveIds: true }) as unknown as BState;
    body.push(...stackBody(st));
  }
  return { body };
}

function syncBlocksToText(override?: Module) {
  if (ws.isDragging()) {
    scheduleBlocksToText();
    return;
  }
  const text = view.state.doc.toString();
  const t0 = performance.now();
  const wsModel = override ?? attachRanges(workspaceModel(), parsed);
  const next = printModule(wsModel, text, parsed);
  const change = minimalChange(text, next);
  if (!change) return;
  view.dispatch({ changes: change, annotations: [fromBlocks.of(true), Transaction.addToHistory.of(true)] });
  // Re-parseo inmediato para actualizar rangos; los IDs vienen del workspace.
  const r = toBlocks(parser.parse(next), next, newId, snippet);
  reconcile(wsModel, r.module);
  const sameShape = JSON.stringify(strip(r.module)) === JSON.stringify(strip(wsModel));
  model = r.module;
  parsed = indexParsed(model);
  scopes = analyzeScopes(model, opaqueBindings);
  // Solo se redibuja si el texto normalizó algo (p. ej. `___`, `...`).
  if (sameShape) {
    renderer.remember(model);
    withoutSync(applyWarnings);
  } else render();
  const ms = performance.now() - t0;
  report(ms, r.divergences.length);
}

function strip(m: Module): unknown {
  return JSON.parse(JSON.stringify(m, (k, v) => (k === 'range' ? undefined : v)), (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}

// ------------------------------------------------------------------ variables y alcance (SPEC §1.5)

function withoutSync(f: () => void) {
  const was = rendering;
  rendering = true;
  Blockly.Events.disable();
  try {
    f();
  } finally {
    Blockly.Events.enable();
    rendering = was;
  }
}

/** La sentencia conocida (del último parseo) más cercana que contiene a `b`. */
function knownStmt(b: Blockly.Block | null): string | null {
  for (let x = b; x; x = x.getParent()) {
    const id = stmtIdOf(x.id);
    if (scopes.scopeOf.has(id)) return id;
  }
  return null;
}

/** Aviso de §1.5: asignar en una función un nombre global crea una variable local nueva. */
function applyWarnings() {
  for (const b of ws.getAllBlocks(false)) {
    if (!b.previousConnection) continue;
    const shadow = scopes.shadowing.get(b.id);
    b.setWarningText(
      shadow
        ? `Esto crea una variable local nueva: ${shadow.map((n) => `«${n}»`).join(', ')} también existe fuera de la función, pero acá adentro es otra variable.`
        : null,
    );
  }
}

setNameServices({
  visible(b) {
    const id = knownStmt(b);
    return id ? visibleNames(scopes, id) : [...(scopes.names.get(MODULE_SCOPE) ?? [])].sort();
  },
  rename(b, from) {
    const to = window.prompt(`Nuevo nombre para «${from}» (solo en su ámbito):`, from)?.trim();
    if (!to || to === from || !/^[A-Za-z_\u00C0-\uFFFF][\w\u00C0-\uFFFF]*$/.test(to)) return;
    const wsModel = attachRanges(workspaceModel(), parsed);
    const info = analyzeScopes(wsModel, opaqueBindings);
    const at = knownStmt(b);
    const scope = (at && bindingScope(info, at, from)) ?? MODULE_SCOPE;
    renameInScope(wsModel, info, scope, from, to);
    syncBlocksToText(wsModel);
  },
});

// ------------------------------------------------------------------ breakpoints desde los bloques (SPEC §4.4)

/** Línea (1-based) donde empieza la sentencia del bloque, si se conoce. */
function blockLine(b: Blockly.Block): number | null {
  const s = parsed.get(b.id);
  if (!s?.range) return null;
  return view.state.doc.lineAt(Math.min(s.range.from, view.state.doc.length)).number;
}

/** Un breakpoint se ve en ambas vistas: en el margen del texto y como contorno del bloque. */
function refreshBreakpointMarks() {
  const lines = new Set(breakpointLines(view.state));
  for (const b of ws.getAllBlocks(false)) {
    if (!b.previousConnection) continue;
    const l = blockLine(b);
    b.getSvgRoot().classList.toggle('hijitus-breakpoint', l !== null && lines.has(l));
  }
}

setBreakpointServices({
  has(b) {
    const l = blockLine(b);
    return l === null ? null : breakpointLines(view.state).includes(l);
  },
  toggle(b) {
    const l = blockLine(b);
    if (l !== null) setBreakpoint(view, l, !breakpointLines(view.state).includes(l));
  },
});

// ------------------------------------------------------------------ selección cruzada

let selecting = false;

function stmtIdOf(blockId: string): string {
  return blockId.split('~')[0]!;
}

function selectTextOf(blockId: string | null) {
  if (!blockId || selecting) return;
  const s = parsed.get(stmtIdOf(blockId));
  if (!s?.range) return;
  selecting = true;
  view.dispatch({ selection: { anchor: s.range.from, head: s.range.to }, scrollIntoView: true });
  selecting = false;
}

function selectBlockAt(pos: number) {
  if (selecting) return;
  let best: Stmt | null = null;
  for (const { stmt } of walkStmts(model.body)) {
    if (stmt.range && stmt.range.from <= pos && pos <= stmt.range.to) best = stmt;
  }
  const b = best && ws.getBlockById(best.id);
  if (!b) return;
  selecting = true;
  rendering = true;
  Blockly.common.setSelected(b);
  rendering = false;
  selecting = false;
}

// ------------------------------------------------------------------ persistencia (SPEC §2.6, §6.2)

let storage: Storage | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let layoutTimer: ReturnType<typeof setTimeout> | undefined;
/** Último estado del guardado, para la barra de estado. */
let saveState = '';

function scheduleSave() {
  if (!storage) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const text = view.state.doc.toString();
    storage!
      .saveText(PROJECT, text, external)
      .then((pruned) => {
        saveState =
          pruned > 0
            ? `guardado (se llenó el espacio del navegador: se borraron ${pruned} versiones viejas del historial)`
            : 'guardado';
      })
      .catch((e: unknown) => (saveState = `no se pudo guardar: ${String(e)}`));
  }, AUTOSAVE_MS);
}

/**
 * Clave estable de cada pila (válida entre sesiones, a diferencia de los IDs
 * de bloque): tipo + hash de la cabecera de su primera sentencia, más el
 * número de aparición para desambiguar repetidas (SPEC §2.4, §2.6).
 */
function stackKeys(m: Module): { id: string; key: string }[] {
  const seen = new Map<string, number>();
  return moduleRuns(m).map((r) => {
    const k = stmtKey(r.stmts[0]!);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { id: r.stmts[0]!.id, key: `${k}#${n}` };
  });
}

function scheduleLayoutSave() {
  if (!storage) return;
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    const positions: Record<string, { x: number; y: number }> = {};
    for (const { id, key } of stackKeys(model)) {
      const b = ws.getBlockById(id);
      if (b && !b.getParent()) {
        const p = b.getRelativeToSurfaceXY();
        positions[key] = { x: p.x, y: p.y };
      }
    }
    void storage!.saveLayout(PROJECT, { positions });
  }, 500);
}

// ------------------------------------------------------------------ ejecución y depuración (SPEC §4)

/**
 * Service Worker (§3.1, §3.2): caché PWA y, en hostings que no envían
 * COOP/COEP, aislamiento entre orígenes. Si la página no está aislada, se
 * recarga una sola vez para que el Service Worker agregue los headers
 * (Modo A); si aun así no queda aislada (p. ej. en un iframe de un LMS),
 * sigue con el Modo B. Sin Service Worker (origen opaco, `file://`), Modo C.
 */
const RELOAD_KEY = 'hijitus-coi-reload';

async function ensureServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const setup = (async () => {
    await sw.register('/hijitus-sw.js');
    await sw.ready;
    if (sw.controller) return;
    // El Service Worker reclama la página al activarse (clients.claim()).
    await new Promise<void>((res) => sw.addEventListener('controllerchange', () => res(), { once: true }));
  })();
  // Si el navegador bloquea los Service Workers, `ready` nunca resuelve: Modo C.
  await Promise.race([setup.catch(() => {}), new Promise((res) => setTimeout(res, 3000))]);
  const wantIsolation = new URLSearchParams(location.search).get('coi') !== '0';
  if (!modeAAvailable() && sw.controller && wantIsolation && !sessionStorage.getItem(RELOAD_KEY)) {
    sessionStorage.setItem(RELOAD_KEY, '1');
    location.reload();
    await new Promise(() => {}); // la página se va
  }
}

/** `?jspi=1`: probar la variante JSPI en lugar del Modo B (en evaluación, §3.2). */
const preferJspi = new URLSearchParams(location.search).get('jspi') === '1';
const runtimePromise: Promise<Runtime | null> = (preferJspi ? Promise.resolve() : ensureServiceWorker()).then(
  () => new Runtime('/pyodide/', { reserve: true, env: detectEnv(preferJspi) }),
);
const MODE_TEXT = {
  A: 'Modo A',
  B: 'Modo B (sin memoria compartida)',
  C: 'Modo C (mínimo: la entrada se escribe antes y no hay paso a paso)',
  J: 'Modo J (JSPI, en evaluación)',
};
const buttons = {
  run: document.getElementById('btn-run') as HTMLButtonElement,
  debug: document.getElementById('btn-debug') as HTMLButtonElement,
  over: document.getElementById('btn-over') as HTMLButtonElement,
  into: document.getElementById('btn-into') as HTMLButtonElement,
  out: document.getElementById('btn-out') as HTMLButtonElement,
  stop: document.getElementById('btn-stop') as HTMLButtonElement,
};
const modeLabel = document.getElementById('run-mode')!;

function onRunState(s: RunState) {
  buttons.run.disabled = !(s === 'idle' || s === 'paused');
  buttons.run.textContent = s === 'paused' ? '▶ Continuar' : '▶ Ejecutar';
  buttons.debug.disabled = s !== 'idle';
  for (const b of [buttons.over, buttons.into, buttons.out]) b.disabled = s !== 'paused';
  buttons.stop.disabled = !(s === 'running' || s === 'paused' || s === 'input');
  const env = runner?.env;
  if (env === 'C') buttons.debug.disabled = true;
  modeLabel.textContent = s === 'unavailable' ? 'Ejecución no disponible' : s === 'loading' ? 'Cargando Python…' : env ? MODE_TEXT[env] : '';
  // Embebido en un LMS sin Modo A: se ofrece abrir en pestaña nueva (§3.2).
  if (env && env !== 'A' && window.top !== window) {
    const a = document.createElement('a');
    a.href = location.href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Abrir en pestaña nueva';
    modeLabel.append(' · ', a);
  }
}

/** El modelo al día con el texto: si hay una sincronización pendiente, se hace ya. */
function currentModel(): Module {
  if (blocksStale && parser) {
    markBlocksStale(false);
    syncTextToBlocks();
  }
  if (textTimer !== undefined && parser) {
    clearTimeout(textTimer);
    textTimer = undefined;
    syncTextToBlocks();
  }
  return model;
}

// eslint-disable-next-line prefer-const
let runner: Runner | undefined;
runner = new Runner({
  view,
  ws,
  runtime: runtimePromise,
  model: currentModel,
  onState: onRunState,
  setLocked: (on) => {
    sessionLocked = on;
  },
});
let sessionLocked = false;

const r = runner;
const continueOrRun = () => (r.current === 'paused' ? r.command(Cmd.CONTINUE) : r.start('run'));
buttons.run.addEventListener('click', continueOrRun);
buttons.debug.addEventListener('click', () => r.start('debug'));
buttons.over.addEventListener('click', () => r.command(Cmd.STEP_OVER));
buttons.into.addEventListener('click', () => r.command(Cmd.STEP_INTO));
buttons.out.addEventListener('click', () => r.command(Cmd.STEP_OUT));
buttons.stop.addEventListener('click', () => r.stop());

// Atajos de VS Code (§6.2), los que el alumno va a encontrar después.
window.addEventListener(
  'keydown',
  (e) => {
    const k = e.key;
    if (k !== 'F5' && k !== 'F10' && k !== 'F11') return;
    e.preventDefault();
    if (k === 'F5') e.shiftKey ? r.stop() : continueOrRun();
    else if (k === 'F10') r.command(Cmd.STEP_OVER);
    else r.command(e.shiftKey ? Cmd.STEP_OUT : Cmd.STEP_INTO);
  },
  { capture: true },
);

// ------------------------------------------------------------------ carga y descarga de .py

document.getElementById('download')!.addEventListener('click', () => {
  const blob = new Blob([view.state.doc.toString()], { type: 'text/x-python' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'programa.py';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
});

document.getElementById('open')!.addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = (await file.text()).replace(/\r\n?/g, '\n');
  // Es una edición más: Ctrl+Z vuelve al programa anterior.
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  // Un archivo de afuera puede ser de un tercero: se ejecuta aislado (§5).
  await setExternal(true);
  view.focus();
});

// ------------------------------------------------------------------ formatear (SPEC §2.2)

const formatButton = document.getElementById('format') as HTMLButtonElement;
formatButton.addEventListener('click', async () => {
  if (sessionLocked) return;
  const text = view.state.doc.toString();
  formatButton.disabled = true;
  const prev = formatButton.textContent;
  formatButton.textContent = 'Formateando…';
  try {
    const formatted = await formatPython(text);
    // Si el texto cambió mientras se cargaba ruff, no se pisa la edición.
    if (view.state.doc.toString() !== text) return;
    const change = minimalChange(text, formatted);
    // Es una edición normal: se puede deshacer y se sincroniza con los bloques.
    if (change) view.dispatch({ changes: change, userEvent: 'format' });
  } catch (err) {
    status([{ text: `No se puede formatear: el programa tiene errores de sintaxis. (${String(err).split('\n')[0]})`, cls: 'error' }]);
  } finally {
    formatButton.disabled = false;
    formatButton.textContent = prev;
  }
});

// ------------------------------------------------------------------ cambio de tema

const themeButton = document.getElementById('theme') as HTMLButtonElement;
function applyTheme(t: Theme) {
  theme = t;
  document.documentElement.dataset.theme = t;
  view.dispatch({ effects: editorTheme.reconfigure(t === 'dark' ? accessibleDark : []) });
  ws.setTheme(blocksTheme(t));
  themeButton.textContent = t === 'dark' ? 'Tema claro' : 'Tema oscuro';
  themeButton.setAttribute('aria-pressed', String(t === 'dark'));
  localStorage.setItem(THEME_KEY, t);
}
themeButton.addEventListener('click', () => applyTheme(theme === 'dark' ? 'light' : 'dark'));
themeButton.textContent = theme === 'dark' ? 'Tema claro' : 'Tema oscuro';
themeButton.setAttribute('aria-pressed', String(theme === 'dark'));

// ------------------------------------------------------------------ archivos externos (SPEC §5)

let external = false;
let sandboxRuntime: Runtime | null = null;
const externalBadge = document.getElementById('external')!;

/**
 * Marca el programa como externo (de terceros) o propio. Un programa externo
 * se ejecuta en un iframe con origen opaco, sin acceso a los proyectos
 * guardados. Si no se puede crear ese entorno, se avisa antes de ejecutar
 * sin aislamiento.
 */
async function setExternal(on: boolean) {
  external = on;
  externalBadge.hidden = !on;
  scheduleSave();
  if (!on) {
    const rt = await runtimePromise;
    if (rt) r.attach(rt);
    return;
  }
  sandboxRuntime ??= new Runtime('/pyodide/', { reserve: true, sandbox: true });
  const sb = sandboxRuntime;
  r.attach(sb);
  sb.ready.catch(async () => {
    if (!external) return;
    const ok = window.confirm(
      'No se pudo crear el entorno aislado para este archivo externo. Si lo ejecutás sin aislamiento, ' +
        'su código podría leer o borrar tus proyectos guardados en este navegador. ¿Ejecutarlo igual, sin aislamiento?',
    );
    if (ok) await setExternal(false);
  });
}

document.getElementById('trust')!.addEventListener('click', () => void setExternal(false));

// ------------------------------------------------------------------ arranque

async function start() {
  try {
    storage = await Storage.open();
  } catch {
    storage = null; // Sin IndexedDB (p. ej. navegación privada estricta): sin persistencia.
  }
  const project = await storage?.loadProject(PROJECT).catch(() => null);
  const saved = project?.text;
  if (project?.external) void setExternal(true);
  if (saved !== null && saved !== undefined && saved !== view.state.doc.toString()) {
    // El texto guardado no entra al historial de deshacer.
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: saved },
      annotations: [Transaction.addToHistory.of(false)],
    });
  }
  parser = await PyParser.create({ grammar: grammarUrl, locateRuntime: () => runtimeUrl });
  // Primer parseo: las posiciones guardadas se asocian a las pilas por clave estable.
  const layoutSaved = await storage?.loadLayout(PROJECT).catch(() => null);
  if (layoutSaved) {
    const text = view.state.doc.toString();
    const first = toBlocks(parser.parse(text), text, newId, snippet).module;
    for (const { id, key } of stackKeys(first)) {
      const p = layoutSaved.positions[key];
      if (p) positions.set(id, p);
    }
    // El primer modelo ya tiene IDs: la reconciliación los conserva.
    model = first;
  }
  lastEditAt = 0;
  clearTimeout(textTimer);
  syncTextToBlocks();
}

start().catch((err: unknown) => status([{ text: `No se pudo iniciar: ${String(err)}`, cls: 'error' }]));

// Gancho para las pruebas de punta a punta (solo en desarrollo).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__hijitus = {
    ws,
    view,
    Blockly,
    /** Workspace leído como modelo vs. modelo del último parseo (sin rangos). */
    snapshot: () => ({ blocks: JSON.stringify(strip(workspaceModel())), text: JSON.stringify(strip(model)) }),
    stats: () => renderer.lastStats(),
    versions: () => storage?.versions(PROJECT) ?? Promise.resolve([]),
    isExternal: () => external,
    setTheme: (t: Theme) => applyTheme(t),
    setBreakpoint: (line: number, on = true) => setBreakpoint(view, line, on),
    blocksStale: () => blocksStale,
    runtime: { Runtime, modeAAvailable, Cmd, byteColToUtf16 },
    runner: () => runner,
    detectEnv,
  };
}
