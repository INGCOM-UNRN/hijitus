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
import { basicSetup, EditorView } from 'codemirror';
import { python } from './pylang';
import { hasReserved, RESERVED_MESSAGE, reservedHoles } from './reserved';
import { EditorState, type ChangeSet, type Extension } from '@codemirror/state';
import { accessibleDark } from './darktheme.js';
import { foldEffect, unfoldEffect } from '@codemirror/language';
import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import grammarUrl from 'tree-sitter-python/tree-sitter-python.wasm?url';
import runtimeUrl from 'web-tree-sitter/web-tree-sitter.wasm?url';
import { onShapeChange } from '../blocks/defs.js';
import { allStmts } from '../sync/model.js';
import { PyParser } from '../sync/parser.js';
import { minimalChange } from '../sync/print.js';
import { requestPersistence, Storage, storageStatus } from './storage.js';
import { eraseAll } from './datos.js';
import { fromBlocks, LIVE_SYNC_MAX_LINES, SyncController, syncMarks } from './sync/controller.js';
import { provide, status } from './ctx.js';
import { ask, askConfirm, askText, el, helpDialog, showDialog, showHelp, showShortcuts } from './dialogs.js';
import { formatPython } from './format.js';
import { breakpointGutter, breakpointLines, changesBreakpoints, runMarks, setBreakpoint } from './debugui.js';
import { findStmt } from './textcmds.js';
import { Outline, outlineOf } from './outline.js';
import { modeCHint, Runner, type RunState } from './run.js';
import { buildMenubar, type Menu } from './menubar.js';
import { renderMarkdown, safeHref, splitFrontMatter } from './markdown.js';
import { consignaAddress, fetchConsigna, fetchText, MAX_DECODED, readShareHash, shareHash } from './share.js';
import {
  catalogUrl,
  estado,
  findGuide,
  guideExercises,
  guideWorkspaceId,
  MARCAS,
  MAX_CATALOG,
  nextExercise,
  normalizeRoot,
  parseCatalog,
  siteUrl,
  starterFromFicha,
  type Catalogo,
  type CatEjercicio,
  type CatGuia,
  type Estado,
  type Filters,
} from './catalog.js';
import { renderGuide, type GuideMode, type GuideView } from './guide.js';
import { casosDeFicha, MODOS, type Caso, type Modo, type ResultadoCaso } from './casos.js';
import { renderCasos } from './casosui.js';
import { aCasos, cargar, EJEMPLO_PRUEBAS, pruebasDeFicha, resumenPruebas } from './pruebas.js';
import { PruebasEditor } from './pruebasui.js';
import { sha256 } from './sha.js';
import {
  armarEntrega,
  avisos,
  errorAlumno,
  limpio,
  nombreZip,
  resumen,
  type Alumno,
  type DatosEntrega,
  type EjercicioEntrega,
} from './entrega.js';
import {
  activeFile,
  addFile,
  closeTab,
  copyName,
  exerciseFileName,
  fileNameError,
  findExercise,
  guideWorkspace,
  LEGACY_KEY,
  legacyWorkspace,
  MAX_PRUEBAS,
  neighbor,
  newKey,
  newWorkspace,
  openFiles,
  practiceId,
  practiceWorkspace,
  pruebasFileName,
  removeFile,
  renameFile,
  reopenTab,
  sanitizeFileName,
  uniqueFileName,
  updateFile,
  zipName,
  type Ejercicio,
  type FileEntry,
  type Workspace,
} from './project.js';
import { makeZip } from './zip.js';
import { detectEnv, modeAAvailable, Runtime } from '../runtime/host.js';
import { byteColToUtf16, Cmd } from '../runtime/protocol.js';
import { Dock } from './dock.js';
import { group, split } from './docklayout.js';
import { applyTheme, editorTheme, initTheme, onThemeChange, theme, themeButton, themeExtension, type Theme } from './theme.js';
import { draftCommand, indentGuides, initEditor, refreshIndentWarn, refreshNames, scopedNames, textCommands } from './editor.js';
import {
  applyFoldsToBlocks,
  canvasSelected,
  createBlocksWorkspace,
  expandAll,
  flash,
  focusCurrentFunction,
  foldFromBlock,
  foldFromBlocks,
  foldsAfterRender,
  initCanvas,
  refreshBreakpointMarks,
  resetCanvasMarks,
  selectBlockAt,
  showSelected,
  toggleTextBlocks,
} from './canvas.js';
import { initCanvasKeys } from './canvaskeys.js';
import { initBlockCmds } from './blockcmds.js';

/** La versión de este build (vite.config.ts): SemVer, con `+<commit>` si no es la publicada. */
const VERSION = __HIJITUS_VERSION__;

// ------------------------------------------------------------------ paneles (antes que nada: mueven los elementos)

/** La disposición de siempre: código y bloques arriba; la terminal y lo demás abajo. */
const defaultLayout = () =>
  split(
    'col',
    [
      split('row', [group(['editor']), group(['bloques'])], [0.4, 0.6]),
      split('row', [group(['terminal']), group(['guia', 'consigna', 'casos', 'vars', 'lienzo', 'esquema'], 'vars')], [0.4, 0.6]),
    ],
    [0.72, 0.28],
  );
const byId = (id: string) => document.getElementById(id)!;
const dock = new Dock(
  byId('dock'),
  [
    { id: 'editor', title: 'Código', el: byId('text') },
    { id: 'bloques', title: 'Bloques', el: byId('blocks') },
    { id: 'terminal', title: 'Terminal', el: byId('console') },
    { id: 'guia', title: 'Guía', el: byId('guia-wrap'), available: false },
    { id: 'consigna', title: 'Consigna', el: byId('consigna-wrap') },
    { id: 'casos', title: 'Pruebas', el: byId('casos-wrap') },
    { id: 'vars', title: 'Variables', el: byId('vars') },
    { id: 'lienzo', title: 'Lienzo', el: byId('lienzo-wrap') },
    { id: 'esquema', title: 'Esquema', el: byId('esquema') },
  ],
  defaultLayout,
  'hijitus-paneles',
);

/** Guardado automático tras 2 s sin cambios (SPEC §6.2). */
const AUTOSAVE_MS = 2000;
/** Proyecto abierto la última vez (localStorage: la UI lo lee antes de abrir IndexedDB). */
const CURRENT_PROJECT_KEY = 'hijitus-proyecto';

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

/** Proyecto abierto (docs/banco-ejercicios.md §4.2). Se reemplaza al arrancar con el guardado. */
let workspace: Workspace = legacyWorkspace();
/** Clave del archivo que muestra el editor ('' mientras se cambia de archivo). */
let shownKey = LEGACY_KEY;
// Probar casos (§4.4): arriba, porque loadActive puede correr antes de que el módulo llegue a su sección.
const casosEl = document.getElementById('casos')!;
// Pruebas propias (deckard-python §3.5): declaradas acá porque refreshCasos y el
// cambio de tema pueden correr antes de llegar a su sección.
let pruebasEditor: PruebasEditor | null = null;
let pruebasEditing = false;
/** El archivo cuyo YAML está en el editor. */
let pruebasClave = '';
let pruebasTimer: ReturnType<typeof setTimeout> | undefined;
/** El guardado pendiente del YAML (se hace ya si se cambia de archivo). */
let pruebasPendiente: (() => void) | null = null;
/** Los resultados del último «Probar casos» de cada archivo, en esta sesión (por clave). */
const casosResults = new Map<string, ResultadoCaso[]>();
/** Estado del editor de cada archivo ya abierto en esta sesión: conserva su historial de deshacer. */
const fileStates = new Map<string, EditorState>();
/** Marca de externo y consigna de cada archivo ya abierto en esta sesión. */
interface FileMeta {
  external: boolean;
  consigna: string;
  consignaUrl: string;
}
const fileMeta = new Map<string, FileMeta>();
/** Cada cambio de archivo invalida los anteriores que todavía esperan a IndexedDB. */
let switchToken = 0;
const tabsEl = document.getElementById('file-tabs')!;
const editorPanel = document.getElementById('editor-panel')!;

// ------------------------------------------------------------------ CodeMirror

/** `___` escrito a mano: aviso de identificador reservado (§2.5). */
const reserved = reservedHoles((tr) => tr.annotation(fromBlocks) === true);

/** Aviso de cambios del texto para la sesión de depuración (se conecta al crear el Runner). */
let onDocChange: ((changes: ChangeSet) => void) | null = null;
let onBreakpointsChange: (() => void) | null = null;
/** Estado de Deshacer/Rehacer en la barra de herramientas. */
let onHistoryChange: (() => void) | null = null;

const syncFromEditor: Extension = EditorView.updateListener.of((u) => {
  if (u.docChanged) scheduleSave();
  if (u.docChanged) onDocChange?.(u.changes);
  if (u.transactions.length) onHistoryChange?.();
  if (u.docChanged && !u.transactions.some((t) => t.annotation(fromBlocks))) ctl.onTextChange(u);
  if (u.selectionSet && !u.docChanged) selectBlockAt(u.state.selection.main.head);
  if (u.transactions.some((tr) => !tr.annotation(foldFromBlocks) && tr.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect))))
    applyFoldsToBlocks();
  if (u.transactions.some(changesBreakpoints)) {
    queueMicrotask(refreshBreakpointMarks);
    onBreakpointsChange?.();
  }
});

initEditor();

/** Extensiones del editor: cada archivo tiene su `EditorState`, con las mismas. */
function editorExtensions(): Extension[] {
  return [
    textCommands,
    indentGuides,
    scopedNames,
    breakpointGutter,
    basicSetup,
    python(),
    syncMarks,
    reserved,
    runMarks,
    syncFromEditor,
    editorTheme.of(theme === 'dark' ? accessibleDark : []),
  ];
}

const view = new EditorView({
  doc: SAMPLE,
  extensions: editorExtensions(),
  parent: editorPanel,
});

// ------------------------------------------------------------------ Blockly

provide({ view });
const ws = createBlocksWorkspace();
/** La sincronización texto ⇄ bloques (M17, `sync/controller.ts`). */
const ctl = new SyncController(
  view,
  ws,
  {
    status,
    dim: (on) => byId('blocks').classList.toggle('sync-error', on),
    stale(on) {
      manualSync.hidden = !on;
      if (on)
        status([{ text: `El programa tiene más de ${LIVE_SYNC_MAX_LINES} líneas: los bloques no se actualizan mientras escribís.`, cls: 'warn' }]);
    },
    report,
    decorate: () => refreshBreakpointMarks(),
    afterRender: foldsAfterRender,
    flash,
    afterTextSync() {
      refreshIndentWarn();
      queueMicrotask(() => view.dispatch({ effects: refreshNames.of(null) }));
    },
    layoutChanged: () => scheduleLayoutSave(),
  },
  import.meta.env.DEV,
);
provide({ ws, ctl, dock });
initCanvas();
initBlockCmds();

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
initCanvasKeys();

// ------------------------------------------------------------------ texto → bloques

const manualSync = document.getElementById('manual-sync') as HTMLButtonElement;

manualSync.addEventListener('click', () => ctl.syncNow());

// ------------------------------------------------------------------ esquema (M68)

/** Del esquema al texto: el cursor va a la cabecera; la selección cruzada lleva al bloque (y M70 lo muestra). */
function goToStmt(id: string) {
  const f = findStmt(ctl.currentModel(), id);
  if (!f?.stmt.range) return;
  const at = f.stmt.range.from;
  view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
  view.focus();
}
const outline = new Outline(byId('esquema'), goToStmt);

function report(ms: number, divergences: number) {
  outline.update(outlineOf(ctl.model));
  const n = allStmts(ctl.model.body).length;
  const r = ctl.renderer.lastStats();
  const parts: { text: string; cls?: string }[] = [
    { text: `Sincronizado · ${n} sentencias · ${ms.toFixed(1)} ms (redibujo: ${r.created} nuevos, ${r.patched} actualizados, ${r.reused} reutilizados)` },
  ];
  if (divergences)
    parts.push({
      text: `${divergences} sentencia(s) que Tree-sitter y CPython agrupan distinto quedaron como texto (ver bugs/tree_sitter.md).`,
      cls: 'warn',
    });
  if (hasReserved(view.state, reserved)) parts.push({ text: RESERVED_MESSAGE, cls: 'warn' });
  if (saveState) parts.push({ text: saveState === 'guardado' ? 'Guardado en este navegador' : saveState });
  status(parts);
}

// ------------------------------------------------------------------ persistencia (SPEC §2.6, §6.2)

let storage: Storage | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let layoutTimer: ReturnType<typeof setTimeout> | undefined;
/** Último estado del guardado, para la barra de estado. */
let saveState = '';
/** Consigna del proyecto, en Markdown ('' si no hay). */
let consigna = '';
/** Dirección de la que se descargó la consigna ('' si vino de un archivo o de un enlace con el texto). */
let consignaUrl = '';

function scheduleSave() {
  if (!storage || !shownKey) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), AUTOSAVE_MS);
}

/** Guarda ya el archivo activo, si tiene cambios sin guardar (antes de cambiar de archivo). */
async function saveNow(): Promise<void> {
  if (saveTimer === undefined || !storage || !shownKey) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const text = view.state.doc.toString();
  await storage
    .saveText(shownKey, text, external, consigna, consignaUrl)
    .then((pruned) => {
      saveState =
        pruned > 0 ? `guardado (se llenó el espacio del navegador: se borraron ${pruned} versiones viejas del historial)` : 'guardado';
      // Después del primer guardado, una sola vez por navegador (M49).
      void requestPersistence();
      // La marca ◐ de la pestaña Guía depende del código guardado.
      if (workspace.banco) void refreshGuide();
      if (casosResults.has(shownKey)) void refreshCasos();
    })
    .catch((e: unknown) => (saveState = `no se pudo guardar: ${String(e)}`));
}

function scheduleLayoutSave() {
  if (!storage || !shownKey) return;
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(saveLayoutNow, 500);
}

/** Guarda ya el layout del archivo activo, si había un guardado pendiente. */
function saveLayoutNow() {
  if (layoutTimer === undefined || !storage || !shownKey) return;
  clearTimeout(layoutTimer);
  layoutTimer = undefined;
  void storage.saveLayout(shownKey, { positions: ctl.layout() });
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
/** Pyodide, servido desde el mismo origen y bajo la ruta de publicación. */
const PYODIDE_URL = `${import.meta.env.BASE_URL}pyodide/`;

async function ensureServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const setup = (async () => {
    await sw.register(`${import.meta.env.BASE_URL}hijitus-sw.js`);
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
/**
 * Pyodide (≈10 MB) empieza a bajar recién cuando el editor es usable: en la
 * primera visita con poco ancho de banda, no le compite al editor (§6.1).
 */
let markEditorReady: () => void = () => {};
const editorReady = new Promise<void>((res) => (markEditorReady = res));
const runtimePromise: Promise<Runtime | null> = Promise.all([preferJspi ? Promise.resolve() : ensureServiceWorker(), editorReady]).then(
  () => new Runtime(PYODIDE_URL, { reserve: true, env: detectEnv(preferJspi) }),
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
  casos: document.getElementById('btn-casos') as HTMLButtonElement,
};
const modeLabel = document.getElementById('run-mode')!;
const runLabel = buttons.run.querySelector('.lbl')!;

function onRunState(s: RunState) {
  buttons.run.disabled = !(s === 'idle' || s === 'paused');
  // En pausa, el mismo botón continúa (F5), como en VS Code.
  buttons.run.classList.toggle('paused', s === 'paused');
  runLabel.textContent = s === 'paused' ? 'Continuar' : 'Ejecutar';
  buttons.run.title = s === 'paused' ? 'Continuar hasta el próximo breakpoint (F5)' : 'Ejecutar (F5)';
  buttons.debug.disabled = s !== 'idle';
  for (const b of [buttons.over, buttons.into, buttons.out]) b.disabled = s !== 'paused';
  buttons.stop.disabled = !(s === 'running' || s === 'paused' || s === 'input');
  buttons.casos.disabled = s !== 'idle';
  const env = runner?.env;
  if (env === 'C') buttons.debug.disabled = true;
  renderTabs();
  modeLabel.textContent = s === 'unavailable' ? 'Ejecución no disponible' : s === 'loading' ? 'Cargando Python…' : env ? MODE_TEXT[env] : '';
  if (env === 'C') modeLabel.title = modeCHint();
  else modeLabel.removeAttribute('title');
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

// eslint-disable-next-line prefer-const
let runner: Runner | undefined;
runner = new Runner({
  view,
  ws,
  runtime: runtimePromise,
  model: () => ctl.currentModel(),
  onState: onRunState,
  showSelected,
  showPanel: (t) => dock.show(t),
});
// Durante una sesión se sigue editando: el Runner traslada sus posiciones con estos cambios.
onDocChange = (changes) => runner?.noteChanges(changes);
onBreakpointsChange = () => runner?.breakpointsChanged();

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

function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

document.getElementById('download')!.addEventListener('click', () => {
  downloadBlob(new Blob([view.state.doc.toString()], { type: 'text/x-python' }), activeFile(workspace).nombre);
});

/** Texto actual de un archivo del proyecto (abierto o no en esta sesión). */
async function fileText(f: FileEntry): Promise<string> {
  if (f.clave === shownKey) return view.state.doc.toString();
  const st = fileStates.get(f.clave);
  if (st) return st.doc.toString();
  return (await storage?.loadText(f.clave).catch(() => null)) ?? '';
}

async function downloadProject() {
  const enc = new TextEncoder();
  const entries = await Promise.all(workspace.archivos.map(async (f) => ({ nombre: f.nombre, datos: enc.encode(await fileText(f)) })));
  // Las pruebas propias de cada programa, al lado (deckard-python §3.5).
  for (const f of workspace.archivos) if (f.pruebas?.trim()) entries.push({ nombre: pruebasFileName(f.nombre), datos: enc.encode(f.pruebas) });
  downloadBlob(new Blob([(await makeZip(entries)) as BlobPart], { type: 'application/zip' }), zipName(workspace));
}

document.getElementById('open')!.addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  if (!files.length || !canSwitch()) return;
  for (const file of files) {
    const text = (await file.text()).replace(/\r\n?/g, '\n');
    // Cada .py se agrega como archivo del proyecto. Uno de afuera puede ser de
    // un tercero: se ejecuta aislado (§5).
    if (!(await createFile(sanitizeFileName(file.name), text, { external: true, consigna: '', consignaUrl: '' }))) break;
  }
  view.focus();
});

// ------------------------------------------------------------------ formatear (SPEC §2.2)

const formatButton = document.getElementById('format') as HTMLButtonElement;
formatButton.addEventListener('click', async () => {
  const text = view.state.doc.toString();
  formatButton.disabled = true;
  formatButton.setAttribute('aria-busy', 'true');
  status([{ text: 'Formateando…' }]);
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
    formatButton.removeAttribute('aria-busy');
  }
});

// ------------------------------------------------------------------ cambio de tema

initTheme();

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
/**
 * Límite del watchdog (§5), configurable por sesión: se recuerda en
 * sessionStorage (no entre sesiones) y se aplica a los dos runtimes.
 */
const watchdogSelect = document.getElementById('watchdog') as HTMLSelectElement;
watchdogSelect.value = sessionStorage.getItem('hijitus-watchdog') ?? '10';
if (!watchdogSelect.value) watchdogSelect.value = '10';
function applyWatchdog(rt: Runtime | null) {
  if (rt) rt.watchdogSeconds = Number(watchdogSelect.value);
}
watchdogSelect.addEventListener('change', () => {
  sessionStorage.setItem('hijitus-watchdog', watchdogSelect.value);
  void runtimePromise.then(applyWatchdog);
  applyWatchdog(sandboxRuntime);
});
void runtimePromise.then(applyWatchdog);

/**
 * Archivos externos recién abiertos: su aviso de aislamiento se muestra una
 * sola vez, al abrirlos (no al cambiar de archivo ni al recargar).
 */
const pendingNotice = new Set<string>();

async function setExternal(on: boolean, save = true, notice = false) {
  external = on;
  externalBadge.hidden = !(on && notice);
  if (save) scheduleSave();
  if (!on) {
    const rt = await runtimePromise;
    // Mientras se esperaba, otro archivo pudo pasar a ser externo.
    if (rt && !external) r.attach(rt);
    return;
  }
  sandboxRuntime ??= new Runtime(PYODIDE_URL, { reserve: true, sandbox: true });
  const sb = sandboxRuntime;
  applyWatchdog(sb);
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
document.getElementById('external-ok')!.addEventListener('click', () => {
  externalBadge.hidden = true;
  view.focus();
});

// ------------------------------------------------------------------ barra de menús y herramientas

const undoButton = document.getElementById('undo') as HTMLButtonElement;
const redoButton = document.getElementById('redo') as HTMLButtonElement;
const openInput = document.getElementById('open') as HTMLInputElement;
const downloadButton = document.getElementById('download') as HTMLButtonElement;
const memToggle = document.getElementById('mem-toggle') as HTMLButtonElement;
undoButton.addEventListener('click', () => {
  undo(view);
  view.focus();
});
redoButton.addEventListener('click', () => {
  redo(view);
  view.focus();
});
onHistoryChange = () => {
  undoButton.disabled = undoDepth(view.state) === 0;
  redoButton.disabled = redoDepth(view.state) === 0;
};
onHistoryChange();

/** Ítem de menú que repite un botón: mismo efecto y mismo estado habilitado. */
const viaButton = (b: HTMLButtonElement) => ({ action: () => b.click(), enabled: () => !b.disabled });

// ------------------------------------------------------------------ consigna (Markdown) y enlaces

const consignaEl = document.getElementById('consigna')!;
const openMd = document.getElementById('open-md') as HTMLInputElement;
const shareButton = document.getElementById('share') as HTMLButtonElement;

const consignaSource = document.getElementById('consigna-source')!;
const consignaLink = document.getElementById('consigna-link') as HTMLAnchorElement;
const consignaLinks = document.getElementById('consigna-links')!;

function consignaMessage(text: string, cls = 'consigna-vacia') {
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text;
  consignaEl.replaceChildren(p);
}

/**
 * Muestra la consigna (o cómo cargar una) y la guarda con el proyecto.
 * `url`: de dónde se descargó, para mostrarla y poder actualizarla.
 */
function setConsigna(md: string, opts: { show?: boolean; save?: boolean; url?: string } = {}) {
  consigna = md;
  consignaUrl = opts.url ?? '';
  const { meta, body } = splitFrontMatter(md);
  let base: string | undefined;
  try {
    if (consignaUrl) base = consignaAddress(consignaUrl, location.href).href;
  } catch {
    base = undefined;
  }
  if (md.trim()) {
    consignaEl.replaceChildren(renderMarkdown(body, document, base ? { base } : {}));
    setupPistas();
  } else consignaMessage('No hay consigna. Se carga desde Archivo › Abrir consigna, o con un enlace que la traiga.');
  showConsignaLinks(meta);
  showConsignaSource();
  if (opts.show && md.trim()) r.showTab('consigna');
  if (opts.save !== false) scheduleSave();
}

/** Enlaces del front matter (§4.3): el ejercicio en el sitio, en el repositorio y la entrega. */
function showConsignaLinks(meta: Record<string, string>) {
  const links: [string, string | undefined, string][] = [
    ['Ver en el sitio', meta.pagina, 'consigna-pagina'],
    ['Ver en el repositorio', meta.repositorio, 'consigna-repositorio'],
    ['Ir a la entrega', meta.entrega, 'consigna-entrega'],
  ];
  const as = links.flatMap(([label, url, id]) => {
    const href = url ? safeHref(url) : null;
    if (!href) return [];
    const a = document.createElement('a');
    a.id = id;
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    return [a];
  });
  consignaLinks.replaceChildren(...as);
  consignaLinks.hidden = as.length === 0;
}

/**
 * Pistas progresivas (§4.3): los `<details>` «Pista N» se muestran de a uno.
 * Abrir la última visible muestra la siguiente; en un archivo de un ejercicio,
 * cuántas se abrieron se guarda con el archivo.
 */
function setupPistas() {
  const pistas = [...consignaEl.querySelectorAll<HTMLDetailsElement>(':scope > details.pista')].sort((a, b) => Number(a.dataset.pista) - Number(b.dataset.pista));
  if (!pistas.length) return;
  // Se ve la pista k+1 si ya se abrieron k (`opened`).
  let opened = Math.min(activeFile(workspace).ejercicio?.pistas ?? 0, pistas.length);
  const refresh = () => pistas.forEach((d, k) => (d.hidden = k > opened));
  pistas.forEach((d, k) => {
    d.addEventListener('toggle', () => {
      if (!d.open || k + 1 <= opened) return;
      opened = k + 1;
      const f = activeFile(workspace);
      if (f.ejercicio && opened > f.ejercicio.pistas) {
        workspace = updateFile(workspace, f.clave, (e) => ({ ...e, ejercicio: { ...e.ejercicio!, pistas: opened } }));
        persistWorkspace();
      }
      refresh();
    });
  });
  refresh();
}

function showConsignaSource() {
  consignaSource.hidden = !consignaUrl;
  if (!consignaUrl) return;
  try {
    consignaLink.href = consignaAddress(consignaUrl, location.href).href;
  } catch {
    consignaLink.removeAttribute('href');
  }
  consignaLink.textContent = consignaUrl;
}

/**
 * Descarga la consigna de `url`. Si falla, se avisa y se conserva la que
 * había (por ejemplo, sin conexión).
 */
async function loadConsignaUrl(url: string, opts: { show?: boolean } = {}): Promise<boolean> {
  const had = consigna.trim() !== '';
  if (!had) consignaMessage(`Descargando la consigna de ${url}…`);
  if (opts.show) r.showTab('consigna');
  try {
    const md = await fetchConsigna(url, location.href);
    setConsigna(md, { show: opts.show ?? false, url });
    return true;
  } catch (e) {
    const msg = `No se pudo cargar la consigna de ${url}: ${(e as Error).message}.`;
    r.print(`(${msg})\n`, 'err');
    if (!had) consignaMessage(msg, 'consigna-error');
    return false;
  }
}

document.getElementById('consigna-reload')!.addEventListener('click', () => {
  if (consignaUrl) void loadConsignaUrl(consignaUrl, { show: true });
});

/** Pide la dirección de una consigna en un diálogo. */
function askConsignaUrl() {
  const form = document.createElement('form');
  form.className = 'ask-url';
  const label = document.createElement('label');
  label.textContent = 'Dirección del .md (https, o relativa al IDE):';
  const field = document.createElement('input');
  field.id = 'consigna-url-field';
  field.type = 'url';
  field.required = true;
  field.placeholder = 'https://ejemplo.edu.ar/consignas/ejercicio1.md';
  label.append(field);
  const ok = document.createElement('button');
  ok.type = 'submit';
  ok.textContent = 'Cargar';
  form.append(label, ok);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = field.value.trim();
    if (!url) return;
    helpDialog.close();
    void loadConsignaUrl(url, { show: true });
  });
  showDialog('Abrir consigna desde una dirección', [form]);
  field.focus();
}
setConsigna('', { save: false });

openMd.addEventListener('change', async () => {
  const file = openMd.files?.[0];
  openMd.value = '';
  if (file) setConsigna(await file.text(), { show: true });
});

/**
 * Carga lo que trae el fragmento de la URL (§5: un programa de un enlace es
 * de un tercero, así que se ejecuta aislado). Es una edición más: Ctrl+Z
 * vuelve al programa anterior. Después se limpia el fragmento, para que
 * recargar la página no pise lo que el alumno escriba.
 */
async function applyShareHash() {
  let shared;
  try {
    shared = await readShareHash(location.hash);
  } catch (e) {
    r.print(`(El enlace está dañado: ${(e as Error).message}.)\n`, 'err');
    history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  if (!shared) return;
  history.replaceState(null, '', location.pathname + location.search);
  // Una guía de un banco (§4.1): `#banco=<raíz del sitio>&guia=<id>`.
  if (shared.banco !== undefined) {
    if (shared.guia !== undefined) await openGuide(shared.banco, shared.guia);
    else await showGuides(shared.banco);
    return;
  }
  // La consigna por dirección se descarga antes: si su front matter nombra
  // `banco` e `id`, es un ejercicio de un banco (§4.3) y va a su archivo.
  let md = shared.consigna;
  const url = shared.consignaUrl;
  if (md === undefined && url !== undefined) {
    consignaMessage(`Descargando la consigna de ${url}…`);
    r.showTab('consigna');
    try {
      md = await fetchConsigna(url, location.href);
    } catch (e) {
      const msg = `No se pudo cargar la consigna de ${url}: ${(e as Error).message}.`;
      r.print(`(${msg})\n`, 'err');
      if (!consigna.trim()) consignaMessage(msg, 'consigna-error');
      else setConsigna(consigna, { save: false, url: consignaUrl });
    }
    const meta = md !== undefined ? splitFrontMatter(md).meta : {};
    if (md !== undefined && meta.banco && meta.id) {
      const raiz = bankRoot(meta.sitio);
      await openExercise(meta.banco, meta.id, md, url, shared.codigo ?? '', raiz ? { raiz } : {});
      return;
    }
  }
  // El programa del enlace va en un archivo nuevo del proyecto: no pisa el que
  // estaba abierto. Es de un tercero: se ejecuta aislado (§5).
  if (shared.codigo !== undefined && shared.codigo !== view.state.doc.toString()) {
    const ok = await createFile('compartido.py', shared.codigo, { external: true, consigna: '', consignaUrl: '' });
    if (ok) r.print(`(El programa del enlace se abrió en «${activeFile(workspace).nombre}». Lo que tenías sigue en su pestaña.)\n`, 'note');
  }
  if (md !== undefined) setConsigna(md, { show: true, url: shared.consigna === undefined ? (url ?? '') : '' });
}

/** Raíz de un sitio de banco si es una dirección permitida (las de las consignas); si no, undefined. */
function bankRoot(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return normalizeRoot(consignaAddress(url, location.href).href);
  } catch {
    return undefined;
  }
}

/**
 * Abre el ejercicio `id` del banco `banco` (§4.2) en su archivo `<id>.py`.
 * Sin `here`, en el proyecto «Práctica — banco»; con `here`, en el proyecto
 * actual (el de una guía). Si el archivo ya existe se abre con el código del
 * alumno, y la consigna se actualiza (si se pudo descargar: `md`). El código
 * inicial se pide solo si hay que crear el archivo.
 */
async function openExercise(
  banco: string,
  id: string,
  md: string | undefined,
  url: string,
  codigo: string | (() => Promise<string>),
  opts: { raiz?: string; here?: boolean } = {},
) {
  if (!canSwitch()) return;
  const getCode = typeof codigo === 'string' ? async () => codigo : codigo;
  const meta = (): FileMeta => ({ external: true, consigna: md ?? '', consignaUrl: url });
  if (!opts.here) {
    const pid = practiceId(banco);
    const target = workspace.id === pid ? workspace : (((await storage?.listWorkspaces().catch(() => [])) ?? []).find((w) => w.id === pid) ?? null);
    if (!target) {
      if (md === undefined) return;
      const code = await getCode();
      const file: FileEntry = { nombre: exerciseFileName(id), clave: newKey(), ejercicio: { banco, id, inicial: code, pistas: 0 } };
      fileStates.set(file.clave, EditorState.create({ doc: code, extensions: editorExtensions() }));
      fileMeta.set(file.clave, meta());
      pendingNotice.add(file.clave);
      await openWorkspace(practiceWorkspace(banco, file, opts.raiz));
      scheduleSave();
      r.print(`(El ejercicio se abrió en «${file.nombre}», en el proyecto «${workspace.nombre}».)\n`, 'note');
      return;
    }
    if (target.id !== workspace.id) await openWorkspace(target);
    if (workspace.id !== pid) return;
    if (opts.raiz && !workspace.banco) {
      workspace = { ...workspace, banco: { id: banco, raiz: opts.raiz } };
      persistWorkspace();
      void refreshGuide();
    }
  }
  const f = findExercise(workspace, banco, id);
  if (f) {
    if (!(await activate(f.clave))) return;
    if (md !== undefined) setConsigna(md, { show: true, url });
    else r.showTab('consigna');
    if (!opts.here) r.print(`(Se abrió tu código de «${f.nombre}». Archivo › Volver al código inicial trae el del ejercicio.)\n`, 'note');
  } else {
    if (md === undefined) return;
    const code = await getCode();
    if (await createFile(exerciseFileName(id), code, meta(), { banco, id, inicial: code, pistas: 0 })) {
      r.showTab('consigna');
      if (!opts.here) r.print(`(El ejercicio se abrió en «${activeFile(workspace).nombre}», en el proyecto «${workspace.nombre}».)\n`, 'note');
    }
  }
  void refreshGuide();
}

// ------------------------------------------------------------------ Probar casos (§4.4)

/** ¿El código con ese sha256 es el que pasó todos los casos en el último «Probar casos»? */
function pasaConSha(e: Ejercicio, sha: string): boolean {
  const p = e.probado;
  return !!p && p.total > 0 && p.bien === p.total && p.sha256 === sha;
}

/**
 * La ficha `<id>.json` del ejercicio: la del catálogo del banco del proyecto, o
 * si no la hay, la que deckard publica al lado del `.hijitus.md` de la consigna.
 */
async function fichaUrl(f: FileEntry): Promise<string | null> {
  const e = f.ejercicio!;
  if (workspace.banco?.id === e.banco) {
    try {
      const cat = await ensureCatalog(workspace.banco.raiz);
      const ce = cat.ejercicios.find((x) => x.id === e.id);
      if (ce?.ficha) return siteUrl(cat.raiz, ce.ficha);
    } catch {
      // Sin catálogo: se prueba con la dirección de la consigna.
    }
  }
  const url = fileMeta.get(f.clave)?.consignaUrl;
  return url && /\.hijitus\.md$/.test(url) ? url.replace(/\.hijitus\.md$/, '.json') : null;
}

/**
 * Los casos del ejercicio, de la ficha (al día con el banco). Se guardan en el
 * archivo, y sin conexión se usan los guardados.
 */
async function loadCasos(f: FileEntry): Promise<{ comparar: Modo; lista: Caso[] } | string> {
  const e = f.ejercicio!;
  const url = await fichaUrl(f);
  if (!url) return e.casos ?? 'No se sabe de dónde bajar los casos de este ejercicio: abrilo de nuevo desde el sitio del banco.';
  try {
    const json = JSON.parse(await fetchText(url, location.href, { accept: 'application/json', max: MAX_DECODED, what: 'los casos del ejercicio' })) as unknown;
    const ficha = casosDeFicha(json);
    const c = (json as { comparar?: unknown } | null)?.comparar;
    const comparar = ficha?.comparar ?? (MODOS.includes(c as Modo) ? (c as Modo) : 'lineas');
    // Las de pruebas.yaml del ejercicio (deckard-python §3.5), después de los casos.
    let extra: Caso[];
    try {
      extra = aCasos(pruebasDeFicha(json, comparar));
    } catch (err) {
      return `La ficha del ejercicio trae pruebas que no son válidas (${(err as Error).message}).`;
    }
    if (!ficha && !extra.length) return 'La ficha del ejercicio no trae casos.';
    const casos = { comparar, lista: [...(ficha?.casos ?? []), ...extra] };
    if (JSON.stringify(casos) !== JSON.stringify(e.casos)) updateEjercicio(f.clave, { casos });
    return casos;
  } catch (err) {
    return e.casos ?? `No se pudieron bajar los casos: ${(err as Error).message}.`;
  }
}

/** Cambia el ejercicio de un archivo y lo guarda. */
function updateEjercicio(clave: string, cambios: Partial<Ejercicio>) {
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f?.ejercicio) return;
  workspace = updateFile(workspace, clave, (e) => ({ ...e, ejercicio: { ...e.ejercicio!, ...cambios } }));
  persistWorkspace();
}

/** sha256 del código de la última prueba de cada archivo (en esta sesión), para avisar si cambió. */
const probadoSha = new Map<string, string>();

/** El botón: en un archivo que resuelve un ejercicio del banco o que tiene pruebas propias. */
async function refreshCasos() {
  const f = activeFile(workspace);
  const e = f.ejercicio;
  syncPruebasEditor(f);
  const propias = (f.pruebas ?? '').trim() !== '';
  buttons.casos.hidden = !e && !propias;
  const rs = casosResults.get(f.clave);
  if (!rs) {
    const p = e?.probado;
    renderCasos(casosEl, {
      message: {
        text: p
          ? `Última prueba: ${p.bien} de ${p.total} casos bien (${new Date(p.fecha).toLocaleString('es-AR')}). Volvé a probar para ver el detalle.`
          : e || propias
            ? 'Probá el programa con «Probar casos»: corre cada prueba y compara lo que hace el programa con lo esperado.'
            : 'Este programa no tiene pruebas. Con «Editar pruebas» podés escribir las tuyas, de entrada y salida o de funciones (es opcional).',
      },
    });
    return;
  }
  const clave = f.clave;
  const sha = probadoSha.get(clave) ?? e?.probado?.sha256;
  const desactualizado = sha !== (await sha256(await fileText(f)));
  if (activeFile(workspace).clave === clave) renderCasos(casosEl, { resultados: rs, desactualizado });
}

async function probarCasos() {
  const f = activeFile(workspace);
  const propias = (f.pruebas ?? '').trim();
  if ((!f.ejercicio && !propias) || buttons.casos.disabled) return;
  r.showTab('casos');
  let lista: Caso[] = [];
  let comparar: Modo = 'lineas';
  if (f.ejercicio) {
    renderCasos(casosEl, { message: { text: 'Bajando los casos…' } });
    const casos = await loadCasos(f);
    if (typeof casos === 'string') {
      renderCasos(casosEl, { message: { text: casos, error: true } });
      return;
    }
    lista = casos.lista;
    comparar = casos.comparar;
  }
  if (propias) {
    try {
      // Sin `comparar`, las propias usan el del ejercicio (deckard-python §3.5).
      lista = [...lista, ...aCasos(cargar(propias, comparar)).map((c) => ({ ...c, propia: true }))];
    } catch (err) {
      renderCasos(casosEl, { message: { text: `Tus pruebas tienen un error: ${(err as Error).message}. Corregilo con «Editar pruebas».`, error: true } });
      return;
    }
  }
  if (!lista.length) {
    renderCasos(casosEl, { message: { text: 'No hay pruebas para correr.' } });
    return;
  }
  const texto = view.state.doc.toString();
  renderCasos(casosEl, { message: { text: `Probando ${lista.length} ${lista.length === 1 ? 'prueba' : 'pruebas'}…` } });
  const rs = await r.probarCasos(lista, comparar);
  if (!rs) {
    void refreshCasos();
    return;
  }
  casosResults.set(f.clave, rs);
  const sha = await sha256(texto);
  probadoSha.set(f.clave, sha);
  // La marca ✔ de la guía es por las pruebas del ejercicio, no por las propias.
  const delEjercicio = rs.filter((x) => !x.caso.propia);
  if (f.ejercicio && delEjercicio.length) {
    updateEjercicio(f.clave, {
      probado: {
        sha256: sha,
        bien: delEjercicio.filter((x) => x.veredicto === 'ok').length,
        total: delEjercicio.length,
        fecha: Date.now(),
        veredictos: delEjercicio.map((x) => ({ nombre: x.caso.nombre, veredicto: x.veredicto, ...(x.caso.huella !== undefined ? { verificacion: true } : {}) })),
      },
    });
  }
  if (activeFile(workspace).clave === f.clave) {
    r.showTab('casos');
    void refreshCasos();
  }
  void refreshGuide();
}

// ------------------------------------------------------------------ pruebas propias (deckard-python §3.5)

const pruebasBtn = document.getElementById('pruebas-editar') as HTMLButtonElement;
const pruebasEstado = document.getElementById('pruebas-estado')!;
const pruebasEjemplo = document.getElementById('pruebas-ejemplo') as HTMLButtonElement;
const pruebasWrap = document.getElementById('pruebas-editor-wrap')!;
pruebasEditor = new PruebasEditor(pruebasWrap, onPruebasChange, themeExtension());
onThemeChange((ext) => pruebasEditor?.setTheme(ext));

function showPruebasEstado(texto: string) {
  const r0 = resumenPruebas(texto);
  pruebasEstado.textContent = r0.ok ? r0.texto || (pruebasEditing ? 'Sin pruebas propias' : '') : r0.texto;
  pruebasEstado.classList.toggle('error', !r0.ok);
  pruebasEjemplo.hidden = !pruebasEditing || texto.trim() !== '';
}

/** El editor muestra el YAML del archivo activo (solo si cambió de archivo: no pisa lo que se escribe). */
function syncPruebasEditor(f: FileEntry) {
  if (!pruebasEditor || pruebasClave === f.clave) return;
  clearTimeout(pruebasTimer);
  pruebasPendiente?.();
  pruebasClave = f.clave;
  pruebasEditor.setText(f.pruebas ?? '', themeExtension());
  showPruebasEstado(f.pruebas ?? '');
}

function onPruebasChange(texto: string) {
  const clave = pruebasClave;
  clearTimeout(pruebasTimer);
  if (texto.length > MAX_PRUEBAS) {
    pruebasEstado.textContent = `Las pruebas son muy largas (más de ${MAX_PRUEBAS / 1024} KB): no se guardan.`;
    pruebasEstado.classList.add('error');
    return;
  }
  pruebasPendiente = () => {
    pruebasPendiente = null;
    workspace = updateFile(workspace, clave, (f) => {
      const { pruebas: _p, ...resto } = f;
      void _p;
      return texto.trim() ? { ...resto, pruebas: texto } : resto;
    });
    persistWorkspace();
    if (pruebasClave === clave) showPruebasEstado(texto);
    // Los resultados eran de otras pruebas.
    casosResults.delete(clave);
    if (activeFile(workspace).clave === clave) void refreshCasos();
  };
  pruebasTimer = setTimeout(() => pruebasPendiente?.(), 300);
}

function setPruebasEditing(on: boolean) {
  pruebasEditing = on;
  pruebasBtn.setAttribute('aria-pressed', String(on));
  pruebasWrap.hidden = !on;
  showPruebasEstado(pruebasEditor!.view.state.doc.toString());
  if (on) pruebasEditor!.view.focus();
}
pruebasBtn.addEventListener('click', () => {
  r.showTab('casos');
  setPruebasEditing(!pruebasEditing);
});
pruebasEjemplo.addEventListener('click', () => {
  pruebasEditor!.replace(EJEMPLO_PRUEBAS);
  pruebasEditor!.view.focus();
});

buttons.casos.addEventListener('click', () => void probarCasos());

// ------------------------------------------------------------------ entregar la guía (§6)

/** El nombre y el legajo se recuerdan en este navegador (solo viajan en el zip). */
const ALUMNO_KEY = 'hijitus-alumno';

function savedAlumno(): Alumno {
  try {
    const o = JSON.parse(localStorage.getItem(ALUMNO_KEY) ?? '{}') as Record<string, unknown>;
    return { nombre: typeof o.nombre === 'string' ? o.nombre : '', legajo: typeof o.legajo === 'string' ? o.legajo : '' };
  } catch {
    return { nombre: '', legajo: '' };
  }
}

/** La dirección de la entrega: el `entrega:` de la consigna (§4.3), primero la del archivo abierto. */
function entregaUrl(): string | null {
  // La del archivo abierto está en `consigna`; las demás, en `fileMeta`.
  const textos = [consigna, ...workspace.archivos.map((f) => fileMeta.get(f.clave)?.consigna)];
  for (const md of textos) {
    const u = md ? splitFrontMatter(md).meta.entrega : undefined;
    const href = u ? safeHref(u) : null;
    if (href) return href;
  }
  return null;
}

function entregaLink(href: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.id = 'ir-a-la-entrega';
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = 'Ir a la entrega';
  return a;
}

/** Los ejercicios de la guía (los que se resuelven en hijitus) con el código del proyecto. */
async function datosEntrega(alumno: Alumno): Promise<DatosEntrega | string> {
  const b = workspace.banco;
  const gi = workspace.guia;
  if (!b || !gi) return 'Este proyecto no es el de una guía: abrí una desde Archivo › Guías….';
  let cat: Catalogo;
  try {
    cat = await ensureCatalog(b.raiz);
  } catch (e) {
    return `No se pudo cargar el catálogo del banco: ${(e as Error).message}.`;
  }
  const g = findGuide(cat, gi.id);
  if (!g) return 'La guía ya no está en el catálogo del banco.';
  const ejercicios: EjercicioEntrega[] = [];
  for (const e of guideExercises(cat, g)) {
    if (!e.hijitus) continue;
    const f = findExercise(workspace, cat.banco, e.id);
    const ej = f?.ejercicio;
    ejercicios.push({
      id: e.id,
      titulo: e.titulo,
      codigo: f ? await fileText(f) : null,
      inicial: ej?.inicial ?? '',
      pistas: ej?.pistas ?? 0,
      ...(ej?.probado ? { probado: ej.probado } : {}),
    });
  }
  return { banco: cat.banco, guia: { id: g.id, nombre: g.nombre }, alumno, fecha: new Date(), ejercicios };
}

/** Archivo › Entregar la guía… (§6): el diálogo y el zip para la tarea del campus. */
async function entregarGuia() {
  if (busy()) return;
  const pre = await datosEntrega(savedAlumno());
  if (typeof pre === 'string') {
    showDialog('Entregar la guía', [el('p', pre)]);
    return;
  }
  const { json } = await armarEntrega(pre);
  const lista = el('ul', undefined, 'entrega-lista');
  for (const e of json.ejercicios) {
    const li = el('li');
    const marca = el('span', MARCAS[e.estado].marca, 'marca');
    marca.setAttribute('aria-hidden', 'true');
    const pr = e.pruebas ? ` — pruebas: ${e.pruebas.bien} de ${e.pruebas.total}${e.pruebas.al_dia ? '' : ' (de otra versión del código)'}` : '';
    li.append(marca, el('span', `${e.titulo}`), el('span', ` (${MARCAS[e.estado].texto})${pr}`, 'entrega-detalle'));
    lista.append(li);
  }
  const body: Node[] = [el('p', `Se descarga un .zip con tu código de cada ejercicio, para subirlo a la tarea del campus.`), lista];
  const av = avisos(json);
  if (av.length) {
    const ul = el('ul', undefined, 'entrega-avisos');
    for (const a of av) ul.append(el('li', a));
    body.push(el('p', 'Podés entregar igual, pero fijate:', 'entrega-avisos-titulo'), ul);
  }
  const campo = (id: string, label: string, value: string, autocomplete: string) => {
    const l = el('label', label);
    const i = el('input');
    i.id = id;
    i.value = value;
    i.setAttribute('autocomplete', autocomplete);
    i.setAttribute('aria-required', 'true');
    l.append(i);
    return { l, i };
  };
  const nombre = campo('entrega-nombre', 'Nombre y apellido', pre.alumno.nombre, 'name');
  const legajo = campo('entrega-legajo', 'Legajo', pre.alumno.legajo, 'off');
  const campos = el('div', undefined, 'entrega-campos');
  campos.append(nombre.l, legajo.l);
  body.push(campos, el('p', 'El nombre y el legajo se recuerdan en este navegador y van solo dentro del zip.', 'entrega-nota'));
  setTimeout(() => (pre.alumno.nombre ? legajo.i : nombre.i).focus());
  const ok = await ask(`Entregar la guía «${pre.guia.nombre}»`, body, 'Descargar la entrega', () => errorAlumno({ nombre: nombre.i.value, legajo: legajo.i.value }));
  if (!ok) return;
  const alumno = { nombre: limpio(nombre.i.value), legajo: limpio(legajo.i.value) };
  try {
    localStorage.setItem(ALUMNO_KEY, JSON.stringify(alumno));
  } catch {
    // Sin espacio: se vuelve a pedir la próxima vez.
  }
  const fecha = new Date();
  const { json: j, archivos } = await armarEntrega({ ...pre, alumno, fecha });
  const enc = new TextEncoder();
  const zip = await makeZip([
    ...archivos.map((a) => ({ nombre: a.nombre, datos: enc.encode(a.texto), fecha })),
    { nombre: 'resumen.md', datos: enc.encode(resumen(j)), fecha },
    { nombre: 'entrega.json', datos: enc.encode(JSON.stringify(j, null, 2) + '\n'), fecha },
  ]);
  const name = nombreZip(j.guia.id, alumno.legajo);
  downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), name);
  workspace = { ...workspace, entrega: { fecha: fecha.getTime(), sha256: Object.fromEntries(j.ejercicios.flatMap((e) => (e.sha256 ? [[e.id, e.sha256]] : []))) } };
  persistWorkspace();
  void refreshGuide();
  const fin: Node[] = [el('p', `Se descargó ${name}. Subilo a la tarea del campus: la entrega es ese archivo.`)];
  const url = entregaUrl();
  if (url) {
    const p = el('p');
    p.append(entregaLink(url));
    fin.push(p);
  } else fin.push(el('p', 'La consigna no dice dónde se entrega: seguí el enlace que te dio la cátedra.'));
  showDialog('Entrega lista', fin);
}

/** Al pie de la guía: entregar, y cuándo fue la última entrega. */
function entregaFooter(): HTMLElement {
  const p = el('p', undefined, 'guia-entrega');
  const btn = el('button', 'Entregar la guía…');
  btn.type = 'button';
  btn.id = 'entregar-guia';
  btn.addEventListener('click', () => void entregarGuia());
  p.append(btn);
  if (workspace.entrega) p.append(el('span', ` ✉ Última entrega: ${new Date(workspace.entrega.fecha).toLocaleString('es-AR')}.`, 'guia-entregada'));
  const url = entregaUrl();
  if (url) p.append(' ', entregaLink(url));
  return p;
}

// ------------------------------------------------------------------ guías de un banco (§4.1)

const guiaEl = document.getElementById('guia')!;
const consignaNext = document.getElementById('consigna-next')!;
/** Catálogos ya descargados, por raíz del sitio. */
const catalogs = new Map<string, Catalogo>();
/** Copia del último catálogo de cada banco, para trabajar sin conexión. */
const CATALOG_CACHE = 'hijitus-catalogo:';
let guideMode: GuideMode = 'guia';
let guideFilters: Filters = {};
let guideToken = 0;

/** El catálogo del banco con raíz `raiz` (de la memoria, de la red o de la copia guardada). */
async function ensureCatalog(raiz: string): Promise<Catalogo> {
  const root = normalizeRoot(consignaAddress(raiz, location.href).href);
  const have = catalogs.get(root);
  if (have) return have;
  const parse = (text: string) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('el catálogo no es JSON válido');
    }
    return parseCatalog(json, root);
  };
  let cat: Catalogo;
  try {
    const text = await fetchText(catalogUrl(root), location.href, { accept: 'application/json', max: MAX_CATALOG, what: 'el catálogo' });
    cat = parse(text);
    try {
      localStorage.setItem(CATALOG_CACHE + root, text);
    } catch {
      // Sin espacio: queda solo en memoria.
    }
  } catch (e) {
    const cached = localStorage.getItem(CATALOG_CACHE + root);
    if (!cached) throw e;
    cat = parse(cached);
  }
  catalogs.set(root, cat);
  return cat;
}

/** Código inicial de un ejercicio del catálogo (de su ficha); '' si no tiene o no se pudo bajar. */
async function starterOf(cat: Catalogo, e: CatEjercicio): Promise<string> {
  if (!e.ficha) return '';
  try {
    const text = await fetchText(siteUrl(cat.raiz, e.ficha), location.href, { accept: 'application/json', max: MAX_DECODED, what: 'la ficha del ejercicio' });
    return starterFromFicha(JSON.parse(text));
  } catch (err) {
    r.print(`(No se pudo bajar el código inicial de «${e.titulo}»: ${(err as Error).message}. El archivo empieza vacío.)\n`, 'err');
    return '';
  }
}

/** Abre un ejercicio elegido en la pestaña Guía o en «Siguiente ejercicio». */
async function openFromCatalog(cat: Catalogo, g: CatGuia | null, e: CatEjercicio) {
  if (!e.hijitus || !e.hijitusMd || !canSwitch()) return;
  const url = siteUrl(cat.raiz, e.hijitusMd);
  let md: string | undefined;
  try {
    md = await fetchConsigna(url, location.href);
  } catch (err) {
    r.print(`(No se pudo cargar la consigna de «${e.titulo}»: ${(err as Error).message}.)\n`, 'err');
  }
  // En el proyecto de la guía van los ejercicios de la guía; los demás, a la práctica del banco.
  const here = workspace.banco !== undefined && normalizeRoot(workspace.banco.raiz) === cat.raiz && (!workspace.guia || (g?.ejercicios.includes(e.id) ?? false));
  await openExercise(cat.banco, e.id, md, url, () => starterOf(cat, e), { raiz: cat.raiz, here });
}

/** Redibuja la pestaña Guía y «Siguiente ejercicio» para el proyecto y el archivo activos. */
async function refreshGuide() {
  const token = ++guideToken;
  const b = workspace.banco;
  dock.setAvailable('guia', !!b);
  const base: Omit<GuideView, 'cat'> = { guia: null, mode: guideMode, filters: guideFilters, activeId: activeFile(workspace).ejercicio?.id ?? null, estados: new Map() };
  const handlers = (cat: Catalogo, g: CatGuia | null) => ({
    open: (e: CatEjercicio) => void openFromCatalog(cat, g, e),
    setMode: (m: GuideMode) => {
      guideMode = m;
      void refreshGuide();
    },
    setFilters: (f: Filters) => {
      guideFilters = f;
      void refreshGuide();
    },
  });
  if (!b) {
    consignaNext.replaceChildren();
    renderGuide(guiaEl, { ...base, cat: null }, { open() {}, setMode() {}, setFilters() {} });
    return;
  }
  let cat = catalogs.get(normalizeRoot(b.raiz)) ?? null;
  if (!cat) {
    renderGuide(guiaEl, { ...base, cat: null, message: { text: `Descargando el catálogo de ${b.raiz}…` } }, { open() {}, setMode() {}, setFilters() {} });
    try {
      cat = await ensureCatalog(b.raiz);
    } catch (e) {
      if (token === guideToken)
        renderGuide(guiaEl, { ...base, cat: null, message: { text: `No se pudo cargar el catálogo de ${b.raiz}: ${(e as Error).message}.`, error: true } }, { open() {}, setMode() {}, setFilters() {} });
      return;
    }
    if (token !== guideToken) return;
  }
  const g = workspace.guia ? (findGuide(cat, workspace.guia.id) ?? null) : null;
  const estados = new Map<string, Estado>();
  for (const f of workspace.archivos) {
    if (f.ejercicio?.banco !== cat.banco) continue;
    const texto = await fileText(f);
    const sha = await sha256(texto);
    estados.set(f.ejercicio.id, estado(texto, f.ejercicio.inicial, pasaConSha(f.ejercicio, sha), workspace.entrega?.sha256[f.ejercicio.id] === sha));
  }
  if (token !== guideToken) return;
  const focused = guiaEl.contains(document.activeElement) ? ((document.activeElement as HTMLElement).dataset.ejercicio ?? (document.activeElement as HTMLElement).id) : null;
  renderGuide(guiaEl, { ...base, cat, guia: g, mode: g ? guideMode : 'todos', estados }, handlers(cat, g));
  if (g) guiaEl.append(entregaFooter());
  if (focused) (guiaEl.querySelector<HTMLElement>(`[data-ejercicio="${CSS.escape(focused)}"]`) ?? document.getElementById(focused))?.focus();
  // «Siguiente ejercicio», al pie de la consigna.
  consignaNext.replaceChildren();
  const ej = activeFile(workspace).ejercicio;
  const next = g && ej ? nextExercise(guideExercises(cat, g), ej.id) : undefined;
  if (next) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'siguiente-ejercicio';
    btn.textContent = `Siguiente ejercicio: ${next.titulo} →`;
    btn.addEventListener('click', () => void openFromCatalog(cat, g, next));
    consignaNext.append(btn);
  }
}

/**
 * Abre la guía `guiaId` del banco con raíz `raiz` (§4.1): su proyecto, o uno
 * nuevo con el primer ejercicio. La pestaña Guía muestra la lista.
 */
async function openGuide(raiz: string, guiaId: string) {
  if (!canSwitch()) return;
  let cat: Catalogo;
  try {
    cat = await ensureCatalog(raiz);
  } catch (e) {
    r.print(`(No se pudo cargar el catálogo de ${raiz}: ${(e as Error).message}.)\n`, 'err');
    return;
  }
  const g = findGuide(cat, guiaId);
  if (!g) {
    r.print(`(La guía «${guiaId}» no está en el catálogo de ${cat.raiz}.)\n`, 'err');
    return;
  }
  guideMode = 'guia';
  const wid = guideWorkspaceId(cat.banco, g.id);
  const stored = workspace.id === wid ? workspace : (((await storage?.listWorkspaces().catch(() => [])) ?? []).find((w) => w.id === wid) ?? null);
  if (stored) {
    if (stored.id !== workspace.id) await openWorkspace(stored);
    r.showTab('guia');
    void refreshGuide();
    return;
  }
  const first = guideExercises(cat, g).find((e) => e.hijitus && e.hijitusMd);
  if (!first) {
    r.print(`(La guía «${g.nombre}» no tiene ejercicios para resolver en hijitus.)\n`, 'err');
    return;
  }
  const url = siteUrl(cat.raiz, first.hijitusMd!);
  let md: string;
  try {
    md = await fetchConsigna(url, location.href);
  } catch (e) {
    r.print(`(No se pudo cargar la consigna de «${first.titulo}»: ${(e as Error).message}.)\n`, 'err');
    return;
  }
  const code = await starterOf(cat, first);
  const file: FileEntry = { nombre: exerciseFileName(first.id), clave: newKey(), ejercicio: { banco: cat.banco, id: first.id, inicial: code, pistas: 0 } };
  fileStates.set(file.clave, EditorState.create({ doc: code, extensions: editorExtensions() }));
  fileMeta.set(file.clave, { external: true, consigna: md, consignaUrl: url });
  pendingNotice.add(file.clave);
  await openWorkspace(guideWorkspace({ id: cat.banco, raiz: cat.raiz }, { id: g.id, nombre: g.nombre }, file));
  scheduleSave();
  r.showTab('guia');
  r.print(`(Se abrió la guía «${g.nombre}». Los ejercicios están en la pestaña Guía.)\n`, 'note');
}

/**
 * Archivo › Guías…: las guías que ya se abrieron y las del banco por omisión
 * (`VITE_BANCO_URL`) o el de un enlace `#banco=` sin guía.
 */
async function showGuides(raiz: string | undefined = import.meta.env.VITE_BANCO_URL) {
  const list = (await storage?.listWorkspaces().catch(() => [])) ?? [];
  if (!list.some((w) => w.id === workspace.id)) list.unshift(workspace);
  const mine = list.map((w) => (w.id === workspace.id ? workspace : w)).filter((w) => w.guia && w.banco);
  const nodes: Node[] = [];
  const button = (label: string, aria: string, f: () => void, disabled = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.disabled = disabled;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', () => {
      helpDialog.close();
      f();
    });
    return b;
  };
  const para = (text: string) => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  };
  if (mine.length) {
    const ul = document.createElement('ul');
    ul.className = 'proyectos';
    for (const w of mine) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'proy-nombre' + (w.id === workspace.id ? ' proy-actual' : '');
      name.textContent = `${w.nombre} · ${w.banco!.id}`;
      li.append(
        name,
        button('Abrir', `Abrir la guía «${w.nombre}»`, () => {
          guideMode = 'guia';
          void (w.id === workspace.id ? Promise.resolve() : openWorkspace(w)).then(() => {
            r.showTab('guia');
            void refreshGuide();
          });
        }),
      );
      ul.append(li);
    }
    nodes.push(para('Tus guías:'), ul);
  }
  const root = bankRoot(raiz);
  if (root) {
    try {
      const cat = await ensureCatalog(root);
      const opened = new Set(mine.map((w) => w.id));
      const others = cat.guias.filter((g) => !opened.has(guideWorkspaceId(cat.banco, g.id)) && guideExercises(cat, g).some((e) => e.hijitus));
      if (others.length) {
        const ul = document.createElement('ul');
        ul.className = 'proyectos';
        for (const g of others) {
          const li = document.createElement('li');
          const name = document.createElement('span');
          name.className = 'proy-nombre';
          name.textContent = g.nombre;
          li.append(name, button('Abrir', `Abrir la guía «${g.nombre}»`, () => void openGuide(cat.raiz, g.id)));
          ul.append(li);
        }
        nodes.push(para(`Guías de ${cat.titulo}:`), ul);
      }
    } catch (e) {
      nodes.push(para(`No se pudo cargar el catálogo de ${root}: ${(e as Error).message}.`));
    }
  }
  if (!nodes.length) nodes.push(para('Todavía no abriste ninguna guía. Se abren desde el sitio del banco, con «▶ Trabajar en hijitus».'));
  showDialog('Guías', nodes);
}

/** Archivo › Volver al código inicial: el del ejercicio, como una edición más (se puede deshacer). */
function resetToInitial() {
  const e = activeFile(workspace).ejercicio;
  if (!e || busy()) return;
  const doc = view.state.doc.toString();
  if (doc === e.inicial) return;
  view.dispatch({ changes: { from: 0, to: doc.length, insert: e.inicial }, userEvent: 'input.reset' });
  r.print('(Se volvió al código inicial del ejercicio. Ctrl+Z trae lo que tenías.)\n', 'note');
}
window.addEventListener('hashchange', () => void applyShareHash());

shareButton.addEventListener('click', async () => {
  // Si la consigna se descargó de una dirección, el enlace lleva la dirección:
  // es más corto y sigue las correcciones del docente.
  const hash = await shareHash(consignaUrl ? { codigo: view.state.doc.toString(), consignaUrl } : { codigo: view.state.doc.toString(), consigna });
  const url = `${location.origin}${location.pathname}${location.search}#${hash}`;
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch {
    // Sin permiso para el portapapeles: queda el campo para copiar a mano.
  }
  const p = document.createElement('p');
  p.textContent = copied
    ? `Se copió el enlace (${url.length} caracteres). Quien lo abra ve ${consigna ? 'este programa y la consigna' : 'este programa'}.`
    : 'Copiá el enlace:';
  const field = document.createElement('input');
  field.id = 'share-url';
  field.readOnly = true;
  field.value = url;
  field.setAttribute('aria-label', 'Enlace para compartir');
  field.addEventListener('focus', () => field.select());
  showDialog('Compartir', [p, field]);
  field.focus();
});

const menus: Menu[] = [
  {
    label: 'Archivo',
    items: [
      { label: 'Nuevo archivo…', shortcut: 'Ctrl+Alt+N', action: () => void newFile(), enabled: () => !busy() },
      { label: 'Abrir .py…', shortcut: 'Ctrl+O', action: () => openInput.click(), enabled: () => !busy() },
      { label: 'Renombrar archivo…', shortcut: 'F2', action: () => void renameActive(), enabled: () => !busy() },
      { label: 'Cerrar la pestaña', action: () => void closeFileTab(), enabled: () => !busy() && openFiles(workspace).length > 1 },
      { label: 'Duplicar archivo', action: () => void duplicateActive(), enabled: () => !busy() },
      {
        label: 'Volver al código inicial',
        action: resetToInitial,
        enabled: () => !busy() && activeFile(workspace).ejercicio !== undefined,
      },
      { label: 'Eliminar archivo…', action: () => void deleteFile(), enabled: () => !busy() && workspace.archivos.length > 1 },
      'sep',
      { label: 'Descargar el archivo', shortcut: 'Ctrl+S', ...viaButton(downloadButton) },
      { label: 'Descargar el proyecto (.zip)', action: () => void downloadProject() },
      'sep',
      { label: 'Proyectos…', action: () => void showProjects() },
      { label: 'Guías…', action: () => void showGuides(), enabled: () => !busy() },
      { label: 'Entregar la guía…', action: () => void entregarGuia(), enabled: () => !busy() && workspace.guia !== undefined },
      'sep',
      { label: 'Abrir consigna (.md)…', action: () => openMd.click() },
      { label: 'Abrir consigna desde una dirección…', action: askConsignaUrl },
      { label: 'Quitar la consigna', action: () => setConsigna(''), enabled: () => consigna !== '' },
      'sep',
      { label: 'Copiar enlace para compartir', ...viaButton(shareButton) },
    ],
  },
  {
    label: 'Editar',
    items: [
      { label: 'Deshacer', shortcut: 'Ctrl+Z', ...viaButton(undoButton) },
      { label: 'Rehacer', shortcut: 'Ctrl+Y', ...viaButton(redoButton) },
      'sep',
      { label: 'Formatear', shortcut: 'Shift+Alt+F', ...viaButton(formatButton) },
      'sep',
      {
        label: 'Convertir en borrador o volver',
        shortcut: 'Ctrl+Shift+/',
        action: () => {
          view.focus();
          draftCommand();
        },
      },
    ],
  },
  {
    label: 'Ver',
    items: [
      { label: 'Tema oscuro', action: () => themeButton.click(), checked: () => theme === 'dark' },
      { label: 'Archivos del proyecto', action: () => explorerToggle.click(), checked: () => explorerEl.hidden === false },
      { label: 'Vista de memoria', action: () => memToggle.click(), checked: () => memToggle.getAttribute('aria-pressed') === 'true' },
      'sep',
      { label: 'Consigna', action: () => dock.show('consigna') },
      { label: 'Variables', action: () => dock.show('vars') },
      { label: 'Lienzo', action: () => dock.show('lienzo') },
      { label: 'Restablecer los paneles', action: () => dock.reset() },
      'sep',
      { label: 'Ir a la terminal', shortcut: 'Ctrl+`', action: () => r.focusRepl() },
      { label: 'Alternar texto y bloques', shortcut: 'Ctrl+Alt+B', action: () => toggleTextBlocks() },
      { label: 'Enfocar la función actual', action: () => focusCurrentFunction() },
      { label: 'Expandir todo', action: () => expandAll() },
      { label: 'Limpiar la terminal', shortcut: 'Ctrl+L', action: () => r.clearConsole() },
    ],
  },
  {
    label: 'Ejecutar',
    items: [
      { label: 'Ejecutar / Continuar', shortcut: 'F5', ...viaButton(buttons.run) },
      { label: 'Depurar paso a paso', ...viaButton(buttons.debug) },
      { label: 'Probar casos', ...viaButton(buttons.casos), enabled: () => !buttons.casos.disabled && !buttons.casos.hidden },
      'sep',
      { label: 'Paso', shortcut: 'F10', ...viaButton(buttons.over) },
      { label: 'Entrar', shortcut: 'F11', ...viaButton(buttons.into) },
      { label: 'Salir', shortcut: 'Shift+F11', ...viaButton(buttons.out) },
      'sep',
      { label: 'Terminar', shortcut: 'Shift+F5', ...viaButton(buttons.stop) },
      'sep',
      { label: 'Ejecutar sin aislar (el archivo es mío)', action: () => void setExternal(false), enabled: () => external && !busy() },
    ],
  },
  {
    label: 'Ayuda',
    items: [
      { label: 'Atajos de teclado', action: () => showShortcuts() },
      { label: 'Restablecer los paneles', action: () => dock.reset() },
      { label: 'Tus datos en este navegador…', action: () => void showDataHelp() },
      { label: 'Borrar todos mis datos…', action: () => void eraseEverything() },
      {
        label: 'Acerca de hijitus',
        action: () =>
          showHelp(
            'hijitus',
            [
              ['Qué es', 'Un IDE de Python con texto y bloques sincronizados'],
              ['Versión', VERSION],
              ['Python', runner?.pythonVersion ?? 'cargando…'],
              ['Modo', runner?.env ? MODE_TEXT[runner.env] : '—'],
            ],
            'El texto es la fuente de verdad: los bloques se derivan de él, y todo lo que se arma con bloques es Python válido.',
          ),
      },
    ],
  },
];
buildMenubar(document.getElementById('menubar')!, menus);

// La versión en la barra de estado (AGENTS.md, «Versiones y lanzamientos»).
{
  const v = document.getElementById('version')!;
  v.textContent = `hijitus ${VERSION}`;
  v.title = VERSION.includes('+') ? `Versión ${VERSION.split('+')[0]}, en el commit ${VERSION.split('+')[1]}: no es una versión publicada` : `Versión publicada ${VERSION}`;
}

// Atajos globales de la barra (los de ejecución están más arriba).
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    openInput.click();
  } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    downloadButton.click();
  } else if (e.shiftKey && e.altKey && !mod && e.code === 'KeyF') {
    e.preventDefault();
    if (!formatButton.disabled) formatButton.click();
  } else if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    if (!busy()) void newFile();
  } else if (e.ctrlKey && e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
    e.preventDefault();
    void activate(neighbor(workspace, workspace.activo, e.key === 'PageDown' ? 1 : -1).clave);
  } else if (e.ctrlKey && e.altKey && !e.shiftKey && !e.getModifierState('AltGraph') && e.code === 'KeyB') {
    e.preventDefault();
    toggleTextBlocks();
  } else if (e.ctrlKey && (e.key === '`' || e.code === 'Backquote')) {
    e.preventDefault();
    r.focusRepl();
  }
});

// ------------------------------------------------------------------ proyectos con varios archivos (docs/banco-ejercicios.md §4.2)

function persistWorkspace() {
  localStorage.setItem(CURRENT_PROJECT_KEY, workspace.id);
  void storage?.saveWorkspace(workspace).catch(() => {});
  document.getElementById('project-name')!.textContent = workspace.nombre;
}

/** ¿Hay una ejecución o depuración en curso? La sesión queda atada a su archivo. */
function busy(): boolean {
  const s = runner?.current;
  return s === 'running' || s === 'paused' || s === 'input';
}

/** Si hay una ejecución en curso, avisa y devuelve false. */
function canSwitch(): boolean {
  if (!busy()) return true;
  r.print('(Terminá la ejecución antes de cambiar de archivo o de proyecto.)\n', 'note');
  return false;
}

/** Guarda en memoria el estado del archivo que se está mostrando. */
function stash() {
  if (!shownKey) return;
  fileStates.set(shownKey, view.state);
  fileMeta.set(shownKey, { external, consigna, consignaUrl });
}

/** Deja la sincronización como al arrancar: el archivo nuevo se sincroniza desde cero. */
function resetSync() {
  ctl.reset();
  resetCanvasMarks();
}

/** Muestra en el editor el archivo activo de `workspace` (lo carga de IndexedDB si hace falta). */
async function loadActive(token: number, opts: { showConsigna?: boolean } = {}) {
  const key = workspace.activo;
  let st = fileStates.get(key);
  let meta = fileMeta.get(key);
  if (!st || !meta) {
    const saved = await storage?.loadProject(key).catch(() => null);
    if (token !== switchToken) return;
    // El primer archivo, sin nada guardado, muestra el ejemplo.
    const text = saved?.text ?? (key === LEGACY_KEY ? SAMPLE : '');
    st = EditorState.create({ doc: text, extensions: editorExtensions() });
    meta = { external: saved?.external ?? false, consigna: saved?.consigna ?? '', consignaUrl: saved?.consignaUrl ?? '' };
  }
  shownKey = key;
  view.setState(st);
  // El tema pudo cambiar mientras el archivo no se veía.
  view.dispatch({ effects: editorTheme.reconfigure(theme === 'dark' ? accessibleDark : []) });
  resetSync();
  void setExternal(meta.external, false, pendingNotice.delete(shownKey) && meta.external);
  setConsigna(meta.consigna, { save: false, url: meta.consignaUrl, show: opts.showConsigna === true });
  renderTabs();
  void refreshGuide();
  void refreshCasos();
  onHistoryChange?.();
  if (ctl.parser) await syncWithLayout(token);
}

/** Primer parseo del archivo: las posiciones guardadas se asocian a las pilas por clave estable. */
async function syncWithLayout(token: number) {
  const key = shownKey;
  ctl.cancelFlash();
  const layoutSaved = await storage?.loadLayout(key).catch(() => null);
  if (token !== switchToken || key !== shownKey) return;
  ctl.load(layoutSaved?.positions ?? null);
}

/** Cambia al archivo `clave` del proyecto. */
async function activate(clave: string): Promise<boolean> {
  if (clave === shownKey) return true;
  if (!canSwitch()) return false;
  await saveNow();
  saveLayoutNow();
  stash();
  shownKey = '';
  workspace = reopenTab({ ...workspace, activo: clave }, clave);
  persistWorkspace();
  await loadActive(++switchToken);
  return true;
}

/** Cierra la pestaña del archivo (sigue en el proyecto). La última pestaña abierta no se cierra. */
async function closeFileTab(clave = workspace.activo): Promise<void> {
  const next = closeTab(workspace, clave);
  if (!next) return;
  if (next.activo === workspace.activo) {
    workspace = next;
    persistWorkspace();
    renderTabs();
    return;
  }
  if (!canSwitch()) return;
  await saveNow();
  saveLayoutNow();
  stash();
  shownKey = '';
  workspace = next;
  persistWorkspace();
  await loadActive(++switchToken);
}

/** Agrega un archivo al proyecto con `text` y lo abre. */
async function createFile(nombre: string, text: string, meta: FileMeta, ejercicio?: Ejercicio): Promise<boolean> {
  if (!canSwitch()) return false;
  let added;
  try {
    added = addFile(workspace, nombre, undefined, ejercicio);
  } catch (e) {
    r.print(`(${(e as Error).message})\n`, 'err');
    return false;
  }
  await saveNow();
  saveLayoutNow();
  stash();
  fileStates.set(added.file.clave, EditorState.create({ doc: text, extensions: editorExtensions() }));
  fileMeta.set(added.file.clave, meta);
  if (meta.external) pendingNotice.add(added.file.clave);
  shownKey = '';
  workspace = added.ws;
  persistWorkspace();
  await loadActive(++switchToken);
  // Un archivo nuevo se guarda aunque no se edite.
  scheduleSave();
  return true;
}

async function newFile() {
  // Se propone un nombre libre: con uno ocupado, Aceptar solo mostraría el error.
  const nombre = await askText('Nuevo archivo', 'Nombre del archivo:', uniqueFileName('programa.py', workspace), (v) => fileNameError(v, workspace));
  if (nombre) await createFile(nombre, '', { external: false, consigna: '', consignaUrl: '' });
}

async function renameActive(clave = workspace.activo) {
  if (busy()) return void canSwitch();
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const nombre = await askText('Renombrar archivo', 'Nombre nuevo:', f.nombre, (v) => fileNameError(v, workspace, clave));
  if (!nombre || nombre === f.nombre) return;
  workspace = renameFile(workspace, clave, nombre);
  persistWorkspace();
  renderTabs();
}

async function duplicateActive() {
  const f = activeFile(workspace);
  if (!(await createFile(copyName(f.nombre, workspace), view.state.doc.toString(), { external, consigna, consignaUrl }))) return;
  // La copia lleva también las pruebas propias.
  if (f.pruebas) {
    const pruebas = f.pruebas;
    workspace = updateFile(workspace, workspace.activo, (x) => ({ ...x, pruebas }));
    persistWorkspace();
    void refreshCasos();
  }
}

async function deleteFile(clave = workspace.activo) {
  if (!canSwitch() || workspace.archivos.length <= 1) return;
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const ok = await askConfirm('Eliminar archivo', `¿Eliminar «${f.nombre}» del proyecto? Se borran también su historial de versiones y la disposición de sus bloques. No se puede deshacer.`, 'Eliminar');
  if (!ok) return;
  const wasShown = clave === shownKey;
  if (wasShown) {
    // Lo pendiente de guardar es de este archivo: se descarta.
    clearTimeout(saveTimer);
    saveTimer = undefined;
    clearTimeout(layoutTimer);
    layoutTimer = undefined;
    shownKey = '';
  }
  fileStates.delete(clave);
  fileMeta.delete(clave);
  workspace = removeFile(workspace, clave);
  persistWorkspace();
  await storage?.deleteFile(clave).catch(() => {});
  if (wasShown) await loadActive(++switchToken);
  else renderTabs();
}

/** Abre otro proyecto (guardando antes lo pendiente del actual). */
async function openWorkspace(w: Workspace) {
  if (w.id === workspace.id || !canSwitch()) return;
  await saveNow();
  saveLayoutNow();
  stash();
  shownKey = '';
  workspace = { ...w, abierto: Date.now() };
  persistWorkspace();
  await loadActive(++switchToken, { showConsigna: true });
}

/** Diálogo de proyectos: abrir, crear, renombrar y eliminar. */
async function showProjects() {
  const list = (await storage?.listWorkspaces().catch(() => [])) ?? [];
  if (!list.some((w) => w.id === workspace.id)) list.unshift(workspace);
  const ul = document.createElement('ul');
  ul.className = 'proyectos';
  const fmt = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  for (const w of list) {
    const cur = w.id === workspace.id ? workspace : w;
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'proy-nombre' + (cur.id === workspace.id ? ' proy-actual' : '');
    name.textContent = cur.nombre;
    const info = document.createElement('span');
    info.className = 'proy-info';
    info.textContent = ` · ${cur.archivos.length} ${cur.archivos.length === 1 ? 'archivo' : 'archivos'} · ${fmt.format(cur.abierto)}`;
    name.append(info);
    const btn = (label: string, f: () => void, disabled = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.disabled = disabled;
      b.setAttribute('aria-label', `${label} «${cur.nombre}»`);
      b.addEventListener('click', f);
      return b;
    };
    li.append(
      name,
      btn('Abrir', () => {
        helpDialog.close();
        void openWorkspace(cur);
      }, cur.id === workspace.id),
      btn('Renombrar', () => {
        helpDialog.close();
        void renameWorkspace(cur);
      }),
      btn('Eliminar', () => {
        helpDialog.close();
        void deleteWorkspace(cur);
      }, cur.id === workspace.id),
    );
    ul.append(li);
  }
  const nuevo = document.createElement('button');
  nuevo.type = 'button';
  nuevo.id = 'project-new';
  nuevo.textContent = 'Nuevo proyecto…';
  nuevo.addEventListener('click', () => {
    helpDialog.close();
    void createWorkspace();
  });
  const p = document.createElement('p');
  p.append(nuevo);
  showDialog('Proyectos', [ul, p]);
}

const projectNameError = (v: string) => (!v.trim() ? 'Escribí un nombre.' : v.length > 60 ? 'El nombre es demasiado largo.' : null);

async function createWorkspace() {
  if (!canSwitch()) return;
  const nombre = await askText('Nuevo proyecto', 'Nombre del proyecto:', '', projectNameError);
  if (!nombre) return;
  const w = newWorkspace(nombre.trim());
  fileStates.set(w.activo, EditorState.create({ doc: '', extensions: editorExtensions() }));
  fileMeta.set(w.activo, { external: false, consigna: '', consignaUrl: '' });
  await openWorkspace(w);
  scheduleSave();
}

async function renameWorkspace(w: Workspace) {
  const nombre = await askText('Renombrar proyecto', 'Nombre nuevo:', w.nombre, projectNameError);
  if (!nombre || nombre.trim() === w.nombre) return;
  if (w.id === workspace.id) {
    workspace = { ...workspace, nombre: nombre.trim() };
    persistWorkspace();
  } else await storage?.saveWorkspace({ ...w, nombre: nombre.trim() });
}

async function deleteWorkspace(w: Workspace) {
  if (w.id === workspace.id) return;
  const ok = await askConfirm('Eliminar proyecto', `¿Eliminar el proyecto «${w.nombre}» y sus ${w.archivos.length} archivo(s)? No se puede deshacer.`, 'Eliminar');
  if (!ok) return;
  for (const f of w.archivos) {
    fileStates.delete(f.clave);
    fileMeta.delete(f.clave);
  }
  await storage?.deleteWorkspace(w).catch(() => {});
}

document.getElementById('project-btn')!.addEventListener('click', () => void showProjects());
document.getElementById('file-new')!.addEventListener('click', () => void newFile());

/** Pestañas de archivos (patrón `tablist` de ARIA, activación manual). */
function renderTabs() {
  const locked = busy();
  const open = openFiles(workspace);
  const tabs = open.map((f, i) => {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'ftab';
    t.id = `ftab-${i}`;
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-controls', 'editor-panel');
    const sel = f.clave === workspace.activo;
    t.setAttribute('aria-selected', String(sel));
    t.tabIndex = sel ? 0 : -1;
    t.textContent = f.nombre;
    t.dataset.clave = f.clave;
    // El × es parte de la pestaña (no otro botón dentro de un tab): con el teclado se cierra con Archivo › Cerrar la pestaña.
    if (open.length > 1 && !(locked && sel)) {
      const x = document.createElement('span');
      x.className = 'ftab-close';
      x.setAttribute('aria-hidden', 'true');
      x.title = `Cerrar la pestaña de ${f.nombre} (sigue en el proyecto)`;
      t.append(x);
    }
    if (sel && locked) t.classList.add('running');
    if (locked && !sel) {
      t.setAttribute('aria-disabled', 'true');
      t.title = 'Terminá la ejecución para cambiar de archivo';
    } else t.title = `${f.nombre} (doble clic o F2: renombrar)`;
    if (sel) editorPanel.setAttribute('aria-labelledby', t.id);
    return t;
  });
  // Si el foco estaba en las pestañas, sigue en la seleccionada (se redibujan todas).
  const hadFocus = tabsEl.contains(document.activeElement);
  tabsEl.replaceChildren(...tabs);
  const sel = tabsEl.querySelector<HTMLElement>('[aria-selected="true"]');
  sel?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (hadFocus) sel?.focus();
  renderExplorer();
}

// ------------------------------------------------------------------ panel «Archivos del proyecto»

const explorerEl = document.getElementById('explorer')!;
const explorerToggle = document.getElementById('explorer-toggle') as HTMLButtonElement;
const explorerFiles = document.getElementById('explorer-files')!;
const EXPLORER_KEY = 'hijitus-explorer';

/** Muestra u oculta el panel; se recuerda en el navegador. Por omisión, visible si la ventana es ancha. */
function showExplorer(on: boolean, save = true) {
  explorerEl.hidden = !on;
  explorerToggle.setAttribute('aria-pressed', String(on));
  if (save) localStorage.setItem(EXPLORER_KEY, on ? '1' : '0');
  // CodeMirror y Blockly miden su contenedor.
  view.requestMeasure();
  window.dispatchEvent(new Event('resize'));
}
showExplorer((localStorage.getItem(EXPLORER_KEY) ?? (window.innerWidth >= 1100 ? '1' : '0')) === '1', false);
explorerToggle.addEventListener('click', () => showExplorer(explorerEl.hidden !== false));

/** La lista de archivos del panel (se redibuja junto con las pestañas). */
function renderExplorer() {
  // Se busca cada vez: renderTabs puede correr antes de que este módulo llegue a esta sección.
  const explorerFiles = document.getElementById('explorer-files')!;
  const locked = busy();
  document.getElementById('explorer-project')!.textContent = workspace.nombre;
  const hadFocus = explorerFiles.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.clave : undefined;
  explorerFiles.replaceChildren(
    ...workspace.archivos.map((f) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'efile';
      b.textContent = f.nombre;
      b.dataset.clave = f.clave;
      const sel = f.clave === workspace.activo;
      if (sel) b.setAttribute('aria-current', 'true');
      if (locked && !sel) b.setAttribute('aria-disabled', 'true');
      // Sin pestaña: el clic la vuelve a abrir.
      if (workspace.cerrados?.includes(f.clave)) b.classList.add('cerrado');
      b.title = f.ejercicio ? `${f.nombre}: ejercicio ${f.ejercicio.id} (${f.ejercicio.banco})` : `${f.nombre} (doble clic o F2: renombrar; Supr: eliminar)`;
      li.append(b);
      return li;
    }),
  );
  if (hadFocus) explorerFiles.querySelector<HTMLElement>(`[data-clave="${CSS.escape(hadFocus)}"]`)?.focus();
  for (const id of ['explorer-new', 'explorer-open', 'explorer-new-project']) (document.getElementById(id) as HTMLButtonElement).disabled = locked;
}

const efileOf = (e: Event) => (e.target as HTMLElement).closest<HTMLButtonElement>('.efile');
explorerFiles.addEventListener('click', (e) => {
  const b = efileOf(e);
  if (b?.dataset.clave) void activate(b.dataset.clave);
});
explorerFiles.addEventListener('dblclick', (e) => {
  const b = efileOf(e);
  if (b?.dataset.clave) void renameActive(b.dataset.clave);
});
explorerFiles.addEventListener('keydown', (e) => {
  const b = efileOf(e);
  if (!b?.dataset.clave) return;
  if (e.key === 'F2') {
    e.preventDefault();
    void renameActive(b.dataset.clave);
  } else if (e.key === 'Delete') {
    e.preventDefault();
    void deleteFile(b.dataset.clave);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const all = [...explorerFiles.querySelectorAll<HTMLButtonElement>('.efile')];
    const i = all.indexOf(b);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  }
});
document.getElementById('explorer-project')!.addEventListener('click', () => void showProjects());
document.getElementById('explorer-new')!.addEventListener('click', () => void newFile());
document.getElementById('explorer-open')!.addEventListener('click', () => openInput.click());
document.getElementById('explorer-new-project')!.addEventListener('click', () => void createWorkspace());

const tabOf = (e: Event) => (e.target as HTMLElement).closest<HTMLButtonElement>('.ftab');
tabsEl.addEventListener('click', (e) => {
  const t = tabOf(e);
  if (!t?.dataset.clave) return;
  if ((e.target as Element).closest('.ftab-close')) void closeFileTab(t.dataset.clave);
  else void activate(t.dataset.clave);
});
// Clic del medio: cierra la pestaña, como en los navegadores.
tabsEl.addEventListener('auxclick', (e) => {
  const t = tabOf(e);
  if (e.button === 1 && t?.dataset.clave) void closeFileTab(t.dataset.clave);
});
tabsEl.addEventListener('dblclick', (e) => {
  const t = tabOf(e);
  if (t?.dataset.clave === workspace.activo) void renameActive();
});
tabsEl.addEventListener('keydown', (e) => {
  const t = tabOf(e);
  if (!t) return;
  const all = [...tabsEl.querySelectorAll<HTMLButtonElement>('.ftab')];
  const i = all.indexOf(t);
  let to: HTMLButtonElement | undefined;
  if (e.key === 'ArrowRight') to = all[(i + 1) % all.length];
  else if (e.key === 'ArrowLeft') to = all[(i - 1 + all.length) % all.length];
  else if (e.key === 'Home') to = all[0];
  else if (e.key === 'End') to = all[all.length - 1];
  else if (e.key === 'F2' && t.dataset.clave) {
    e.preventDefault();
    void renameActive(t.dataset.clave);
    return;
  } else if (e.key === 'Delete' && t.dataset.clave) {
    e.preventDefault();
    void deleteFile(t.dataset.clave);
    return;
  } else return;
  e.preventDefault();
  for (const x of all) x.tabIndex = x === to ? 0 : -1;
  to?.focus();
});

/** Megabytes con un decimal, en castellano. */
const mb = (n: number) => `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;

/** Ayuda › Tus datos en este navegador (M49, M50). */
async function showDataHelp() {
  const st = await storageStatus();
  const persist =
    st.persisted === null
      ? 'Este navegador no lo informa.'
      : st.persisted
        ? 'Sí: el navegador no los borra para liberar espacio.'
        : 'No: si falta espacio, el navegador podría borrarlos. Descargá el proyecto (.zip) de vez en cuando.';
  const rows: [string, string][] = [
    [
      'Qué se guarda',
      'Tus proyectos y sus archivos, el historial de versiones de cada archivo (hasta 50), la posición de los bloques, ' +
        'tus pruebas, el avance en las guías y tus preferencias (tema, paneles, entrada precargada, límite de tiempo, los últimos bloques que usaste). ' +
        'Si entregaste una guía, también el nombre y el legajo que escribiste.',
    ],
    [
      'Dónde',
      'Solo en este navegador, en este equipo (IndexedDB y localStorage). hijitus no tiene un servidor que los reciba: ' +
        'sale de acá solo lo que vos compartís con un enlace o descargás.',
    ],
    ['Almacenamiento persistente', persist],
    ['Espacio usado', st.usage === null ? '—' : st.quota ? `${mb(st.usage)} de ${mb(st.quota)}` : mb(st.usage)],
  ];
  showHelp('Tus datos en este navegador', rows, 'Son tus datos personales (Ley 25.326): podés borrarlos cuando quieras.');
  const erase = document.createElement('button');
  erase.type = 'button';
  erase.id = 'erase-data';
  erase.textContent = 'Borrar todos mis datos…';
  erase.addEventListener('click', () => {
    helpDialog.close();
    void eraseEverything();
  });
  document.getElementById('help-body')!.append(erase);
}

/** Borra todo lo guardado en este navegador y recarga (M50). */
async function eraseEverything() {
  const ok = await askConfirm(
    'Borrar todos mis datos',
    'Se borran de este navegador todos los proyectos, su historial y tus preferencias, y hijitus vuelve a empezar como la primera vez. ' +
      'No se puede deshacer: si querés conservar algo, descargá antes el proyecto (.zip). Si hijitus está abierto en otras pestañas, cerralas.',
    'Borrar todo',
  );
  if (!ok) return;
  // Nada más se guarda: los temporizadores pendientes y la conexión se descartan.
  clearTimeout(saveTimer);
  clearTimeout(layoutTimer);
  saveTimer = layoutTimer = undefined;
  storage?.close();
  storage = null;
  status([{ text: 'Borrando tus datos…' }]);
  try {
    await eraseAll(undefined, () => status([{ text: 'Esperando que las otras pestañas de hijitus suelten los datos…', cls: 'error' }]));
  } catch (e) {
    status([{ text: `No se pudieron borrar todos los datos: ${String(e)}`, cls: 'error' }]);
    return;
  }
  location.reload();
}

// ------------------------------------------------------------------ arranque

async function start() {
  try {
    storage = await Storage.open();
  } catch {
    storage = null; // Sin IndexedDB (p. ej. navegación privada estricta): sin persistencia.
  }
  // Proyectos (§4.2). La primera vez, lo guardado antes queda como `programa.py`
  // de «Mi proyecto», con la misma clave: no se copia nada.
  const list = (await storage?.listWorkspaces().catch(() => [])) ?? [];
  if (list.length) {
    const want = localStorage.getItem(CURRENT_PROJECT_KEY);
    workspace = list.find((w) => w.id === want) ?? list[0]!;
  }
  workspace = { ...workspace, abierto: Date.now() };
  persistWorkspace();
  shownKey = '';
  await loadActive(++switchToken, { showConsigna: true });
  ctl.parser = await PyParser.create({ grammar: grammarUrl, locateRuntime: () => runtimeUrl });
  await syncWithLayout(switchToken);
  markEditorReady();
  // Un enlace con el programa o la consigna (#codigo=…&consigna=…).
  await applyShareHash();
}

start().catch((err: unknown) => status([{ text: `No se pudo iniciar: ${String(err)}`, cls: 'error' }]));

// Gancho para las pruebas de punta a punta (solo en desarrollo).
if (import.meta.env.DEV || __HIJITUS_HOOK__) {
  (window as unknown as Record<string, unknown>).__hijitus = {
    ws,
    view,
    pruebasEditor: () => pruebasEditor,
    Blockly,
    /** Workspace leído como modelo vs. modelo del último parseo (sin rangos). */
    /** Workspace leído como modelo vs. modelo del último parseo (sin rangos). */
    snapshot: () => ctl.snapshot(),
    /**
     * El workspace impreso desde cero (sin caché de pilas ni sentencias de
     * confianza): tiene que dar el texto actual si la sincronización está al día.
     */
    reprint: () => ctl.reprint(),
    history: { undo: () => undo(view), redo: () => redo(view), depth: () => [undoDepth(view.state), redoDepth(view.state)] },
    stats: () => ctl.renderer.lastStats(),
    versions: () => storage?.versions(workspace.activo) ?? Promise.resolve([]),
    project: () => structuredClone(workspace),
    isExternal: () => external,
    setTheme: (t: Theme) => applyTheme(t),
    setBreakpoint: (line: number, on = true) => setBreakpoint(view, line, on),
    breakpoints: () => breakpointLines(view.state),
    blocksStale: () => ctl.sync.texto === 'grande',
    syncState: () => ({ texto: ctl.sync.texto, bloques: ctl.sync.bloques, reparseo: ctl.sync.reparseoPendiente }),
    profile: () => JSON.parse(JSON.stringify(ctl.profile)),
    runtime: { Runtime, modeAAvailable, Cmd, byteColToUtf16 },
    runner: () => runner,
    runtimePromise,
    detectEnv,
  };
}
