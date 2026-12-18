/**
 * hijitus: arma la página (M17). Crea los paneles, la vista del texto (la
 * fuente de verdad), el lienzo de bloques y la sincronización entre los dos,
 * conecta cada módulo de la interfaz (`init*`) y arranca con el proyecto de la
 * última vez. Lo que comparten los módulos va por `ctx.ts`.
 */
import { initEntradas } from './entradasui.js';
import * as Blockly from 'blockly/core';
import { EditorView } from 'codemirror';
import { hasReserved, RESERVED_MESSAGE } from './reserved';
import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import grammarUrl from 'tree-sitter-python/tree-sitter-python.wasm?url';
import runtimeUrl from 'web-tree-sitter/web-tree-sitter.wasm?url';
import { allStmts } from '../sync/model.js';
import { PyParser } from '../sync/parser.js';
import { LIVE_SYNC_MAX_LINES, SyncController } from './sync/controller.js';
import { provide, status } from './ctx.js';
import { breakpointLines, setBreakpoint } from './debugui.js';
import { findStmt } from './textcmds.js';
import { Outline, outlineOf } from './outline.js';
import { detectEnv, modeAAvailable, Runtime } from '../runtime/host.js';
import { byteColToUtf16, Cmd } from '../runtime/protocol.js';
import { Dock } from './dock.js';
import { getLayoutProfile, detectLayoutProfile } from './layoutprofiles.js';
import { initPrefs, showPrefs } from './prefsui.js';
import { initTheme, type Theme } from './theme.js';
import { setPrefs } from './prefstore.js';
import { editorExtensions, initEditor, refreshIndentWarn, refreshNames, refreshSoftWarnings, reserved } from './editor.js';
import { createBlocksWorkspace, flash, foldsAfterRender, initCanvas, refreshBreakpointMarks } from './canvas.js';
import { initCanvasKeys } from './canvaskeys.js';
import { initBlockCmds } from './blockcmds.js';
import { busy, hasPendingSave, initFiles, openProject, rememberCursor, SAMPLE, saveState, scheduleLayoutSave, storage, switchToken, syncWithLayout, workspace } from './files.js';
import { editorPanel, initTabs } from './tabs.js';
import { external, initRun, markEditorReady, runner, runtimePromise } from './ejecucion.js';
import { initConsigna } from './consignaui.js';
import { initApunte, openApunte } from './apunte_ui.js';
import { initStatusLog } from './statusui.js';
import { initVista } from './vista.js';
import { initActividad } from './actividad.js';
import { contarApartes, initStatusBar, refreshIndent, refreshPos, setSync } from './statusbar.js';
import { initTitulo } from './titulo.js';
import { initRegiones } from './regiones.js';
import { initNovedades } from './novedades.js';
import { applyShareHash, initGuias } from './guias.js';
import { initHistorial } from './historial.js';
import { initProbar, pruebasEditor } from './probar.js';
import { applyLayoutProfile, initMenus, menuModel, showAbout } from './menus.js';

// ------------------------------------------------------------------ errores inesperados de la UI (M119)

function reportUnexpectedError(kind: string, message: string, stack?: string) {
  const mode = document.getElementById('run-mode')?.textContent?.trim() || 'desconocido';
  const detalles = [
    `Versión: ${__HIJITUS_VERSION__}`,
    `Navegador: ${navigator.userAgent}`,
    `Modo: ${mode}`,
    `Tipo: ${kind}`,
    `Error: ${message}`,
    ...(stack ? [`Pila:\n${stack}`] : []),
  ].join('\n');
  status([{ text: `Error inesperado de la interfaz: ${message}`, cls: 'error' }], { detalles });
}

window.addEventListener('error', (e) => {
  const err = e.error as Error | undefined;
  const msg = err?.message || e.message || 'Error desconocido';
  const stack = err?.stack ?? (e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : undefined);
  reportUnexpectedError('error', msg, stack);
});

window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  const msg = r instanceof Error ? r.message : String(r ?? 'Promesa rechazada');
  const stack = r instanceof Error ? r.stack : undefined;
  reportUnexpectedError('unhandledrejection', msg, stack);
});

// ------------------------------------------------------------------ paneles (antes que nada: mueven los elementos)

/** La disposición de siempre (perfil «Inicial»): código y bloques arriba; la terminal y lo demás abajo. */
const defaultLayout = () => getLayoutProfile('inicial').build();
const byId = (id: string) => document.getElementById(id)!;
const dock = new Dock(
  byId('dock'),
  [
    { id: 'editor', title: 'Código', el: byId('text') },
    { id: 'bloques', title: 'Bloques', el: byId('blocks') },
    { id: 'terminal', title: 'Terminal', el: byId('console') },
    { id: 'apunte', title: 'Apunte', el: byId('apunte-wrap') },
    { id: 'guia', title: 'Guía', el: byId('guia-wrap'), available: false },
    { id: 'consigna', title: 'Consigna', el: byId('consigna-wrap') },
    { id: 'casos', title: 'Pruebas', el: byId('casos-wrap') },
    { id: 'vars', title: 'Variables', el: byId('vars') },
    { id: 'lienzo', title: 'Lienzo', el: byId('lienzo-wrap') },
    { id: 'esquema', title: 'Esquema', el: byId('esquema') },
    { id: 'historial', title: 'Historial', el: byId('historial') },
  ],
  defaultLayout,
  'hijitus-paneles',
);

// ------------------------------------------------------------------ CodeMirror

initEditor();
// Antes de crear el editor: la sangría preferida rige desde el primer estado.
initPrefs();

const view = new EditorView({
  doc: SAMPLE,
  extensions: editorExtensions(),
  parent: editorPanel,
});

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
const outline = new Outline(byId('esquema'), goToStmt, () => {
  dock.show('editor');
  view.focus();
});

const PERF = new URLSearchParams(location.search).get('perf') === '1';

function report(ms: number, divergences: number) {
  outline.update(outlineOf(ctl.model));
  const n = allStmts(ctl.model.body).length;
  const r = ctl.renderer.lastStats();
  // M107: el aviso, corto; los tiempos y el redibujo, solo con ?perf=1 (el benchmark los lee).
  const parts: { text: string; cls?: string }[] = [
    { text: PERF ? `Sincronizado · ${n} sentencias · ${ms.toFixed(1)} ms (redibujo: ${r.created} nuevos, ${r.patched} actualizados, ${r.reused} reutilizados)` : `Sincronizado · ${n} sentencias` },
  ];
  setSync(contarApartes(ctl.model.body, (pos) => view.state.doc.lineAt(Math.min(pos, view.state.doc.length)).number));
  refreshPos();
  refreshIndent();
  if (divergences)
    parts.push({
      text: `${divergences} sentencia(s) que Tree-sitter y CPython agrupan distinto quedaron como texto (ver bugs/tree_sitter.md).`,
      cls: 'warn',
    });
  if (hasReserved(view.state, reserved)) parts.push({ text: RESERVED_MESSAGE, cls: 'warn' });
  if (saveState) parts.push({ text: saveState === 'guardado' ? 'Guardado en este navegador' : saveState });
  status(parts, { rutina: true });
}

// ------------------------------------------------------------------ Blockly y la sincronización

provide({ view });
const ws = createBlocksWorkspace();
/** La sincronización texto ⇄ bloques (M17, `sync/controller.ts`). */
const ctl = new SyncController(
  view,
  ws,
  {
    status: (parts) => status(parts, { rutina: true }),
    dim: (on) => byId('blocks').classList.toggle('sync-error', on),
    syntaxError: (line) => setSync({ kind: 'error', line }),
    stale(on) {
      manualSync.hidden = !on;
      if (on) setSync({ kind: 'grande' });
      if (on)
        status([{ text: `El programa tiene más de ${LIVE_SYNC_MAX_LINES} líneas: los bloques no se actualizan mientras escribís.`, cls: 'warn' }], { rutina: true });
    },
    report,
    decorate: () => refreshBreakpointMarks(),
    afterRender: foldsAfterRender,
    flash,
    afterTextSync() {
      refreshIndentWarn();
      refreshSoftWarnings();
      queueMicrotask(() => view.dispatch({ effects: refreshNames.of(null) }));
    },
    layoutChanged: () => scheduleLayoutSave(),
  },
  import.meta.env.DEV,
);
provide({ ws, ctl, dock });

// ------------------------------------------------------------------ módulos de la interfaz

initCanvas();
initBlockCmds();
initCanvasKeys();
initRun();
initFiles();
initEntradas();
initTheme();
initConsigna();
initApunte();
initProbar();
initGuias();
initMenus();
initTabs();
initHistorial();
initStatusLog();
initVista();
initActividad();
initStatusBar(view, { syncNow: () => ctl.syncNow(), prefs: () => void showPrefs(), about: showAbout });
initTitulo();
initRegiones();
initNovedades();

// Aviso antes de cerrar si hay una ejecución en curso o un guardado pendiente (M46).
window.addEventListener('beforeunload', (e) => {
  if (!busy() && !hasPendingSave()) return;
  e.preventDefault();
  e.returnValue = '';
});

// M95: al irse, el cursor de lo que se ve (si no, se guarda medio segundo después de moverlo).
window.addEventListener('pagehide', () => rememberCursor());

// ------------------------------------------------------------------ arranque

async function start() {
  await openProject();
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
    status,
    triggerUiError: (msg: string) => window.dispatchEvent(new ErrorEvent('error', { message: msg, error: new Error(msg) })),
    menuButtons: () =>
      menuModel.flatMap((m) =>
        m.items.flatMap((it) =>
          it !== 'sep' && it.button && it.shortcut
            ? [
                {
                  label: it.label,
                  shortcut: it.shortcut,
                  title: it.button.title,
                  ariaKeyshortcuts: it.button.getAttribute('aria-keyshortcuts'),
                },
              ]
            : [],
        ),
      ),
    setTheme: (t: Theme) => setPrefs({ tema: t === 'dark' ? 'oscuro' : 'claro' }),
    setBreakpoint: (line: number, on = true, cond?: string) => setBreakpoint(view, line, on, cond),
    breakpoints: () => breakpointLines(view.state),
    blocksStale: () => ctl.sync.texto === 'grande',
    syncState: () => ({ texto: ctl.sync.texto, bloques: ctl.sync.bloques, reparseo: ctl.sync.reparseoPendiente }),
    profile: () => JSON.parse(JSON.stringify(ctl.profile)),
    runtime: { Runtime, modeAAvailable, Cmd, byteColToUtf16 },
    runner: () => runner,
    openApunte,
    applyLayoutProfile,
    layout: () => dock.layout(),
    layoutProfile: () => detectLayoutProfile(dock.layout()),
    runtimePromise,
    detectEnv,
  };
}
