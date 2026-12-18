/**
 * Proyectos y archivos (M17; docs/banco-ejercicios.md §4.2): el proyecto abierto,
 * el archivo del editor, el guardado en IndexedDB (SPEC §2.6, §6.2) y los
 * diálogos de proyectos.
 */
import type { Command } from './commands.js';
import { EditorState, type StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { clampCursor, loadCursores, saveCursor } from './cursores.js';
import { conMarcaDeTiempo } from './descarga.js';
import { accessibleDark } from './darktheme.js';
import { requestPersistence, Storage, storageStatus } from './storage.js';
import { eraseAll } from './datos.js';
import { ctl, status, view } from './ctx.js';
import { ask, askConfirm, askText, helpDialog, showDialog, showHelp } from './dialogs.js';
import { TEMPLATES, templateCode } from './templates.js';
import { daysLeft, keysOfTrashItem, loadTrash, saveTrash, splitExpired, type TrashItem } from './papelera.js';
import {
  addFile,
  closeTab,
  copyName,
  duplicateWorkspace,
  fileNameError,
  LEGACY_KEY,
  legacyWorkspace,
  newKey,
  newWorkspace,
  pruebasFileName,
  entradasFileName,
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
import { makeZip, readZip } from './zip.js';
import { editorTheme, theme } from './theme.js';
import { editorExtensions, refreshIndentUnit } from './editor.js';
import { resetCanvasMarks } from './canvas.js';
import { refreshDirtyTabs, renderTabs } from './tabs.js';
import { refreshTitle } from './titulo.js';
import { external, r, runner, setExternal } from './ejecucion.js';
import { refreshEntradas } from './entradasui.js';
import { consigna, consignaUrl, setConsigna } from './consignaui.js';
import { refreshGuide } from './guias.js';
import { refreshCasos, casosResults } from './probar.js';
import { refreshHistorial } from './historial.js';
import { refreshHistory } from './menus.js';

/** Guardado automático tras 2 s sin cambios (SPEC §6.2). */
const AUTOSAVE_MS = 2000;
/** Proyecto abierto la última vez (localStorage: la UI lo lee antes de abrir IndexedDB). */
const CURRENT_PROJECT_KEY = 'hijitus-proyecto';

export const SAMPLE = `# Promedio de notas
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

/** Proyecto abierto (docs/banco-ejercicios.md §4.2). Se reemplaza al arrancar con el guardado. */
export let workspace: Workspace = legacyWorkspace();
/** Clave del archivo que muestra el editor ('' mientras se cambia de archivo). */
export let shownKey = LEGACY_KEY;

/** Estado del editor de cada archivo ya abierto en esta sesión: conserva su historial de deshacer. */
export const fileStates = new Map<string, EditorState>();
/** Marca de externo y consigna de cada archivo ya abierto en esta sesión. */
export interface FileMeta {
  external: boolean;
  consigna: string;
  consignaUrl: string;
}
export const fileMeta = new Map<string, FileMeta>();
/** Cada cambio de archivo invalida los anteriores que todavía esperan a IndexedDB. */
export let switchToken = 0;

/**
 * Archivos externos recién abiertos: su aviso de aislamiento se muestra una
 * sola vez, al abrirlos (no al cambiar de archivo ni al recargar).
 */
export const pendingNotice = new Set<string>();

export const openInput = document.getElementById('open') as HTMLInputElement;
export const downloadButton = document.getElementById('download') as HTMLButtonElement;

// ------------------------------------------------------------------ persistencia (SPEC §2.6, §6.2)

export let storage: Storage | null = null;

let saveTimer: ReturnType<typeof setTimeout> | undefined;

let layoutTimer: ReturnType<typeof setTimeout> | undefined;

/** Último estado del guardado, para la barra de estado. */
export let saveState = '';
let saving = false;

export function hasPendingSave(): boolean {
  return saveTimer !== undefined || saving;
}

/** M91: ¿este archivo tiene cambios pendientes de guardar en el navegador? */
export function isDirty(clave: string): boolean {
  return clave === shownKey && hasPendingSave();
}

export function scheduleSave() {
  if (!storage || !shownKey) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), AUTOSAVE_MS);
  refreshTitle();
  refreshDirtyTabs();
}

/** Guarda ya el archivo activo, si tiene cambios sin guardar (antes de cambiar de archivo). */
async function saveNow(): Promise<void> {
  if (saveTimer === undefined || !storage || !shownKey) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  saving = true;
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
      window.dispatchEvent(new CustomEvent('hijitus:saved'));
      if (casosResults.has(shownKey)) void refreshCasos();
      void refreshHistorial();
    })
    .catch((e: unknown) => (saveState = `no se pudo guardar: ${String(e)}`))
    .finally(() => {
      saving = false;
      refreshTitle();
      refreshDirtyTabs();
    });
}

export function scheduleLayoutSave() {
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

// ------------------------------------------------------------------ carga y descarga de .py

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

/** Texto actual de un archivo del proyecto (abierto o no en esta sesión). */
export async function fileText(f: FileEntry): Promise<string> {
  if (f.clave === shownKey) return view.state.doc.toString();
  const st = fileStates.get(f.clave);
  if (st) return st.doc.toString();
  return (await storage?.loadText(f.clave).catch(() => null)) ?? '';
}

export async function downloadProject() {
  const enc = new TextEncoder();
  const entries = await Promise.all(workspace.archivos.map(async (f) => ({ nombre: f.nombre, datos: enc.encode(await fileText(f)) })));
  // Las pruebas propias de cada programa, al lado (deckard-python §3.5).
  for (const f of workspace.archivos) if (f.pruebas?.trim()) entries.push({ nombre: pruebasFileName(f.nombre), datos: enc.encode(f.pruebas) });
  // M76: y sus entradas guardadas, en JSON.
  for (const f of workspace.archivos)
    if (f.entradas?.length) entries.push({ nombre: entradasFileName(f.nombre), datos: enc.encode(`${JSON.stringify(f.entradas, null, 2)}\n`) });
  downloadBlob(new Blob([(await makeZip(entries)) as BlobPart], { type: 'application/zip' }), zipName(workspace));
}

// ------------------------------------------------------------------ proyectos con varios archivos (docs/banco-ejercicios.md §4.2)

function persistWorkspace() {
  localStorage.setItem(CURRENT_PROJECT_KEY, workspace.id);
  void storage?.saveWorkspace(workspace).catch(() => {});
  document.getElementById('project-name')!.textContent = workspace.nombre;
}

/** ¿Hay una ejecución o depuración en curso? La sesión queda atada a su archivo. */
export function busy(): boolean {
  const s = runner?.current;
  return s === 'running' || s === 'paused' || s === 'input';
}

/**
 * Si hay una ejecución en curso, avisa y devuelve false. M22: en una pausa sí
 * se puede ir a los archivos de la sesión (el que corre y los que puede importar).
 */
export function canSwitch(target?: string): boolean {
  if (!busy() || (target !== undefined && r.current === 'paused' && r.inSession(target))) return true;
  r.print('(Terminá la ejecución antes de cambiar de archivo o de proyecto.)\n', 'note');
  return false;
}

/**
 * M22: el texto de los archivos que no se abrieron en esta sesión, leído al
 * cargar el proyecto: así el Runner tiene los que se importan sin esperar a
 * IndexedDB. Un archivo que no se abrió no cambia, así que no queda viejo.
 */
const textCache = new Map<string, string>();

function prefetchTexts() {
  for (const f of workspace.archivos) {
    if (f.clave === shownKey || fileStates.has(f.clave) || textCache.has(f.clave)) continue;
    void storage
      ?.loadText(f.clave)
      .then((t) => {
        if (t !== null && t !== undefined) textCache.set(f.clave, t);
      })
      .catch(() => {});
  }
}

/** M22: los otros archivos `.py` del proyecto, con su texto de ahora, para que el programa los importe. */
export function projectSources(except: string): { clave: string; name: string; code: string }[] {
  const out: { clave: string; name: string; code: string }[] = [];
  for (const f of workspace.archivos) {
    if (f.clave === except || !f.nombre.endsWith('.py')) continue;
    const code = f.clave === shownKey ? view.state.doc.toString() : (fileStates.get(f.clave)?.doc.toString() ?? textCache.get(f.clave));
    if (code !== undefined) out.push({ clave: f.clave, name: f.nombre, code });
  }
  return out;
}

/** M22: el estado del editor de un archivo (el que se ve, o el guardado en memoria), o null. */
export function editorStateOf(clave: string): EditorState | null {
  return clave === shownKey ? view.state : (fileStates.get(clave) ?? null);
}

/** M95: el desplazamiento de cada archivo en esta sesión (el cursor ya va en su `EditorState`). */
const scrollSnapshots = new Map<string, StateEffect<unknown>>();
let cursorTimer: ReturnType<typeof setTimeout> | undefined;

/** M95: guarda el cursor y la primera línea visible del archivo que se ve, para después de recargar. */
export function rememberCursor() {
  clearTimeout(cursorTimer);
  cursorTimer = undefined;
  if (!shownKey) return;
  const sel = view.state.selection.main;
  const block = view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop - view.documentPadding.top));
  const top = view.state.doc.lineAt(Math.min(block.from, view.state.doc.length)).number;
  // Arriba de todo y sin nada guardado: es como abrirlo por primera vez, no hace falta escribir.
  if (sel.anchor === 0 && sel.head === 0 && top === 1 && !loadCursores(localStorage).has(shownKey)) return;
  saveCursor(localStorage, shownKey, { anchor: sel.anchor, head: sel.head, top });
}

/** Lo mismo, medio segundo después de que el cursor o el desplazamiento dejan de cambiar. */
export function scheduleCursorSave() {
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(rememberCursor, 500);
}

/** Guarda en memoria el estado del archivo que se está mostrando. */
function stash() {
  if (!shownKey) return;
  scrollSnapshots.set(shownKey, view.scrollSnapshot());
  rememberCursor();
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
  // M95: un archivo que no se abrió en esta sesión vuelve al cursor y a la línea de la última vez.
  let top: number | null = null;
  if (!st || !meta) {
    const saved = await storage?.loadProject(key).catch(() => null);
    if (token !== switchToken) return;
    // El primer archivo, sin nada guardado, muestra el ejemplo.
    const text = saved?.text ?? (key === LEGACY_KEY ? SAMPLE : '');
    const doc = EditorState.create({ doc: text }).doc;
    const c = loadCursores(localStorage).get(key);
    const at = c ? clampCursor(c, doc.length, doc.lines) : null;
    st = EditorState.create({ doc, extensions: editorExtensions(), ...(at ? { selection: { anchor: at.anchor, head: at.head } } : {}) });
    top = at?.top ?? null;
    meta = { external: saved?.external ?? false, consigna: saved?.consigna ?? '', consignaUrl: saved?.consignaUrl ?? '' };
  }
  shownKey = key;
  view.setState(st);
  const snap = scrollSnapshots.get(key);
  if (snap && fileStates.get(key) === st) view.dispatch({ effects: snap });
  else if (top !== null) view.dispatch({ effects: EditorView.scrollIntoView(st.doc.line(top).from, { y: 'start' }) });
  // El tema y la sangría preferida pudieron cambiar mientras el archivo no se veía.
  view.dispatch({ effects: editorTheme.reconfigure(theme === 'dark' ? accessibleDark : []) });
  refreshIndentUnit();
  resetSync();
  void setExternal(meta.external, false, pendingNotice.delete(shownKey) && meta.external);
  setConsigna(meta.consigna, { save: false, url: meta.consignaUrl, show: opts.showConsigna === true });
  r?.setProject(workspace.id);
  r?.setWatchFile(key);
  refreshEntradas();
  renderTabs();
  void refreshGuide();
  void refreshCasos();
  void refreshHistorial();
  refreshHistory();
  prefetchTexts();
  if (ctl.parser) await syncWithLayout(token);
  // M22: con los bloques ya dibujados, el Runner vuelve a marcar la pausa si es de este archivo.
  if (token === switchToken) r?.fileLoaded(key);
}

/** Primer parseo del archivo: las posiciones guardadas se asocian a las pilas por clave estable. */
export async function syncWithLayout(token: number) {
  const key = shownKey;
  ctl.cancelFlash();
  const layoutSaved = await storage?.loadLayout(key).catch(() => null);
  if (token !== switchToken || key !== shownKey) return;
  ctl.load(layoutSaved?.positions ?? null);
}

/** Cambia al archivo `clave` del proyecto. */
export async function activate(clave: string): Promise<boolean> {
  if (clave === shownKey) return true;
  if (!canSwitch(clave)) return false;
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
export async function closeFileTab(clave = workspace.activo): Promise<void> {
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
export async function createFile(nombre: string, text: string, meta: FileMeta, ejercicio?: Ejercicio): Promise<boolean> {
  if (!canSwitch()) return false;
  let added: ReturnType<typeof addFile>;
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

export async function newFile() {
  // M88: pregunta el nombre y el punto de partida (vacío por omisión).
  const initial = uniqueFileName('programa.py', workspace);
  const nameLabel = document.createElement('label');
  nameLabel.textContent = 'Nombre del archivo:';
  const input = document.createElement('input');
  input.id = 'ask-field';
  input.type = 'text';
  input.value = initial;
  input.autocomplete = 'off';
  input.spellcheck = false;
  nameLabel.append(input);

  const tplLabel = document.createElement('label');
  tplLabel.textContent = 'Punto de partida:';
  const sel = document.createElement('select');
  sel.id = 'ask-template';
  for (const t of TEMPLATES) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.label;
    sel.append(opt);
  }
  tplLabel.append(sel);

  queueMicrotask(() => {
    input.focus();
    input.select();
  });
  const ok = await ask('Nuevo archivo', [nameLabel, tplLabel], 'Aceptar', () => fileNameError(input.value.trim(), workspace));
  if (!ok) return;
  const nombre = input.value.trim();
  const code = templateCode(sel.value);
  await createFile(nombre, code, { external: false, consigna: '', consignaUrl: '' });
}

export async function renameActive(clave = workspace.activo) {
  if (busy()) return void canSwitch();
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const nombre = await askText('Renombrar archivo', 'Nombre nuevo:', f.nombre, (v) => fileNameError(v, workspace, clave));
  if (!nombre || nombre === f.nombre) return;
  workspace = renameFile(workspace, clave, nombre);
  persistWorkspace();
  renderTabs();
}

export async function duplicateActive(clave = workspace.activo) {
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const text = clave === workspace.activo ? view.state.doc.toString() : await fileText(f);
  const meta = clave === workspace.activo ? { external, consigna, consignaUrl } : (fileMeta.get(clave) ?? { external: false, consigna: '', consignaUrl: '' });
  if (!(await createFile(copyName(f.nombre, workspace), text, meta))) return;
  // La copia lleva también las pruebas propias y las entradas guardadas (M76).
  if (f.pruebas || f.entradas) {
    const { pruebas, entradas } = f;
    workspace = updateFile(workspace, workspace.activo, (x) => ({ ...x, ...(pruebas ? { pruebas } : {}), ...(entradas ? { entradas } : {}) }));
    persistWorkspace();
    if (pruebas) void refreshCasos();
  }
  refreshEntradas();
}

export async function downloadFile(clave = workspace.activo) {
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const raw = clave === workspace.activo ? view.state.doc.toString() : await fileText(f);
  // Con la fecha y la hora arriba, en un comentario (el texto del editor no cambia).
  const text = conMarcaDeTiempo(raw, new Date());
  downloadBlob(new Blob([text], { type: 'text/x-python' }), f.nombre);
}

export async function deleteFile(clave = workspace.activo) {
  if (!canSwitch() || workspace.archivos.length <= 1) return;
  const f = workspace.archivos.find((x) => x.clave === clave);
  if (!f) return;
  const ok = await askConfirm('Eliminar archivo', `¿Mover «${f.nombre}» a la papelera? Vas a poder restaurarlo durante 30 días desde Archivo › Papelera…`, 'Eliminar');
  if (!ok) return;
  const wasShown = clave === shownKey;
  if (wasShown) {
    // M90: guardamos lo último antes de mandarlo a la papelera para poder restaurarlo entero.
    await saveNow();
    saveLayoutNow();
    clearTimeout(saveTimer);
    saveTimer = undefined;
    clearTimeout(layoutTimer);
    layoutTimer = undefined;
    shownKey = '';
  }
  const trash = loadTrash();
  trash.unshift({ kind: 'file', id: newKey(), workspaceId: workspace.id, workspaceName: workspace.nombre, file: f, deletedAt: Date.now() });
  saveTrash(trash);
  fileStates.delete(clave);
  fileMeta.delete(clave);
  scrollSnapshots.delete(clave);
  workspace = removeFile(workspace, clave);
  persistWorkspace();
  if (wasShown) await loadActive(++switchToken);
  else renderTabs();
}

/** M117: lista de archivos del proyecto y proyectos recientes para Abrir rápido (Ctrl+P). */
export async function quickOpenItems(): Promise<Command[]> {
  const files: Command[] = workspace.archivos.map((f) => ({
    menu: 'Archivo',
    item: {
      label: f.nombre,
      ...(f.clave === workspace.activo ? { shortcut: 'actual' } : {}),
      enabled: () => f.clave === workspace.activo || !busy(),
      action: () => void activate(f.clave),
    },
  }));
  const projects = ((await storage?.listWorkspaces().catch(() => [])) ?? [])
    .filter((w) => w.id !== workspace.id)
    .map<Command>((w) => ({
      menu: 'Proyecto',
      item: {
        label: w.nombre,
        shortcut: `${w.archivos.length} ${w.archivos.length === 1 ? 'archivo' : 'archivos'}`,
        enabled: () => !busy(),
        action: () => void openWorkspace(w),
      },
    }));
  return [...files, ...projects];
}

/** Abre otro proyecto (guardando antes lo pendiente del actual). */
export async function openWorkspace(w: Workspace) {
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
export async function showProjects() {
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
      btn('Duplicar', () => {
        helpDialog.close();
        void duplicateWorkspaceAction(cur);
      }, busy()),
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
  const papeleraBtn = document.createElement('button');
  papeleraBtn.type = 'button';
  papeleraBtn.id = 'project-trash';
  const trashCount = loadTrash().length;
  papeleraBtn.textContent = trashCount ? `Papelera (${trashCount})…` : 'Papelera…';
  papeleraBtn.addEventListener('click', () => {
    helpDialog.close();
    showTrash();
  });
  const p = document.createElement('p');
  p.append(nuevo, ' ', papeleraBtn);
  showDialog('Proyectos', [ul, p]);
}

const projectNameError = (v: string) => (!v.trim() ? 'Escribí un nombre.' : v.length > 60 ? 'El nombre es demasiado largo.' : null);

/** M86: duplica un proyecto (archivos, layouts y pruebas) con claves nuevas, sin marca de guía. */
async function duplicateWorkspaceAction(src: Workspace) {
  if (!canSwitch()) return;
  if (src.id === workspace.id) {
    await saveNow();
    saveLayoutNow();
  }
  const nombre = await askText('Duplicar proyecto', 'Nombre de la copia:', `${src.nombre} (copia)`, projectNameError);
  if (!nombre) return;
  const { workspace: copy, keyMap } = duplicateWorkspace(src, nombre.trim());
  for (const [oldKey, nk] of keyMap) {
    const isShown = oldKey === shownKey;
    const saved = isShown ? null : await storage?.loadProject(oldKey).catch(() => null);
    const text = isShown ? view.state.doc.toString() : (fileStates.get(oldKey)?.doc.toString() ?? saved?.text ?? '');
    const meta = isShown
      ? { external, consigna, consignaUrl }
      : (fileMeta.get(oldKey) ?? { external: saved?.external ?? false, consigna: saved?.consigna ?? '', consignaUrl: saved?.consignaUrl ?? '' });
    await storage?.saveText(nk, text, meta.external, meta.consigna, meta.consignaUrl).catch(() => {});
    const layout = isShown ? { positions: ctl.layout() } : await storage?.loadLayout(oldKey).catch(() => null);
    if (layout) await storage?.saveLayout(nk, layout).catch(() => {});
  }
  await storage?.saveWorkspace(copy).catch(() => {});
  await openWorkspace(copy);
}

export async function createWorkspace() {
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
  const ok = await askConfirm(
    'Eliminar proyecto',
    `¿Mover el proyecto «${w.nombre}» (${w.archivos.length} archivo(s)) a la papelera? Vas a poder restaurarlo durante 30 días.`,
    'Eliminar',
  );
  if (!ok) return;
  for (const f of w.archivos) {
    fileStates.delete(f.clave);
    fileMeta.delete(f.clave);
  }
  const trash = loadTrash();
  trash.unshift({ kind: 'workspace', id: newKey(), workspace: w, deletedAt: Date.now() });
  saveTrash(trash);
  await storage?.removeWorkspaceRecord(w.id).catch(() => {});
}

/** M90: purga los elementos de la papelera con más de 30 días, borrando sus datos de IndexedDB. */
export async function purgeExpiredTrash(now = Date.now()) {
  const { kept, expired } = splitExpired(loadTrash(), now);
  if (!expired.length) return;
  for (const item of expired) {
    for (const k of keysOfTrashItem(item)) await storage?.deleteFile(k).catch(() => {});
  }
  saveTrash(kept);
}

/** M90: restaura un archivo o proyecto desde la papelera (conservando texto, historial y layout). */
async function restoreTrashItem(item: TrashItem) {
  if (!canSwitch()) return;
  const rest = loadTrash().filter((x) => x.id !== item.id);
  saveTrash(rest);
  if (item.kind === 'workspace') {
    await storage?.saveWorkspace(item.workspace).catch(() => {});
    await openWorkspace(item.workspace);
    return;
  }
  const nombre = uniqueFileName(item.file.nombre, workspace);
  const restored: FileEntry = { ...item.file, nombre };
  workspace = { ...workspace, archivos: [...workspace.archivos, restored] };
  persistWorkspace();
  await activate(restored.clave);
}

/** M90: borra definitivamente un elemento de la papelera (texto, historial y layout en IndexedDB). */
async function eraseTrashItem(item: TrashItem) {
  for (const k of keysOfTrashItem(item)) await storage?.deleteFile(k).catch(() => {});
  saveTrash(loadTrash().filter((x) => x.id !== item.id));
  showTrash();
}

/** M90: diálogo de Papelera (restaurar o borrar definitivamente archivos y proyectos). */
export function showTrash() {
  const items = loadTrash();
  if (!items.length) {
    const p = document.createElement('p');
    p.textContent = 'La papelera está vacía. Los archivos y proyectos eliminados se guardan acá durante 30 días.';
    showDialog('Papelera', [p]);
    return;
  }
  const now = Date.now();
  const fmt = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  const ul = document.createElement('ul');
  ul.className = 'proyectos';
  for (const item of items) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'proy-nombre';
    const label = item.kind === 'file' ? `${item.file.nombre} (${item.workspaceName})` : `Proyecto: ${item.workspace.nombre}`;
    name.textContent = label;
    const info = document.createElement('span');
    info.className = 'proy-info';
    const left = daysLeft(item, now);
    info.textContent = ` · eliminado ${fmt.format(item.deletedAt)} · quedan ${left} ${left === 1 ? 'día' : 'días'}`;
    name.append(info);
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.textContent = 'Restaurar';
    restoreBtn.disabled = busy();
    restoreBtn.addEventListener('click', () => {
      helpDialog.close();
      void restoreTrashItem(item);
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Borrar ya';
    delBtn.addEventListener('click', () => void eraseTrashItem(item));
    li.append(name, restoreBtn, delBtn);
    ul.append(li);
  }
  const emptyBtn = document.createElement('button');
  emptyBtn.type = 'button';
  emptyBtn.id = 'trash-empty';
  emptyBtn.textContent = 'Vaciar papelera';
  emptyBtn.addEventListener('click', async () => {
    for (const item of loadTrash()) {
      for (const k of keysOfTrashItem(item)) await storage?.deleteFile(k).catch(() => {});
    }
    saveTrash([]);
    showTrash();
  });
  const p = document.createElement('p');
  p.append(emptyBtn);
  showDialog('Papelera', [ul, p]);
}

/** Reemplaza el proyecto abierto (con lo que cambió) y lo guarda. */
export function updateWorkspace(w: Workspace) {
  workspace = w;
  persistWorkspace();
}

/** Abre el proyecto de la última vez y muestra su archivo activo. */
export async function openProject() {
  try {
    storage = await Storage.open();
  } catch {
    storage = null; // Sin IndexedDB (p. ej. navegación privada estricta): sin persistencia.
  }
  await purgeExpiredTrash();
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
}

/** Megabytes con un decimal, en castellano. */
const mb = (n: number) => `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;

/** Ayuda › Tus datos en este navegador (M49, M50). */
export async function showDataHelp() {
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
        'dónde quedó el cursor en cada archivo, tus pruebas, el avance en las guías y tus preferencias (tema, tamaño de letra, paneles, entrada precargada, límite de tiempo, los últimos bloques que usaste). ' +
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
export async function eraseEverything() {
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

/** Conecta abrir y descargar archivos, y los botones de proyectos. */
export function initFiles() {
  document.getElementById('download')!.addEventListener('click', () => void downloadFile());

  document.getElementById('open')!.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    await importPyFiles(files);
  });

  // M87: arrastrar .py o .zip sobre la ventana.
  const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('drop-active');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) document.body.classList.remove('drop-active');
  });
  window.addEventListener('drop', (e) => {
    document.body.classList.remove('drop-active');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    const zips = files.filter((f) => f.name.toLowerCase().endsWith('.zip'));
    const pys = files.filter((f) => f.name.toLowerCase().endsWith('.py'));
    if (zips.length) {
      void importZipFile(zips[0]!);
    } else if (pys.length) {
      void importPyFiles(pys);
    } else {
      status([{ text: 'Solo se pueden soltar archivos .py o proyectos .zip.', cls: 'warn' }]);
    }
  });

  document.getElementById('project-btn')!.addEventListener('click', () => void showProjects());
  document.getElementById('file-new')!.addEventListener('click', () => void newFile());
}

/** Agrega uno o varios archivos .py al proyecto actual, marcados como externos (§5). */
async function importPyFiles(files: File[]) {
  if (!files.length || !canSwitch()) return;
  for (const file of files) {
    const text = (await file.text()).replace(/\r\n?/g, '\n');
    if (!(await createFile(sanitizeFileName(file.name), text, { external: true, consigna: '', consignaUrl: '' }))) break;
  }
  view.focus();
}

/** M87: abre un .zip de proyecto (los .py, sus .pruebas.yaml y .entradas.json) como proyecto nuevo. */
async function importZipFile(file: File) {
  if (!canSwitch()) return;
  try {
    const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
    const dec = new TextDecoder();
    const byName = new Map<string, string>();
    for (const e of entries) {
      const base = e.nombre.split('/').pop() ?? e.nombre;
      if (!base || base.startsWith('.')) continue;
      byName.set(base, dec.decode(e.datos).replace(/\r\n?/g, '\n'));
    }
    const pyEntries = [...byName.entries()].filter(([n]) => n.toLowerCase().endsWith('.py'));
    if (!pyEntries.length) {
      status([{ text: `«${file.name}» no contiene archivos .py.`, cls: 'warn' }]);
      return;
    }
    const projName = file.name.replace(/\.zip$/i, '').trim().slice(0, 60) || 'Proyecto importado';
    let w = newWorkspace(projName);
    const first = pyEntries[0]!;
    const firstName = sanitizeFileName(first[0]);
    w = renameFile(w, w.activo, firstName);
    const applyExtras = (ws: Workspace, clave: string, rawName: string): Workspace => {
      const pruebas = byName.get(pruebasFileName(rawName));
      let entradas: { nombre: string; texto: string }[] | undefined;
      const rawEnt = byName.get(entradasFileName(rawName));
      if (rawEnt) {
        try {
          const parsed: unknown = JSON.parse(rawEnt);
          if (Array.isArray(parsed) && parsed.every((x) => x && typeof x.nombre === 'string' && typeof x.texto === 'string')) {
            entradas = parsed as { nombre: string; texto: string }[];
          }
        } catch {
          // Entradas inválidas: se ignoran.
        }
      }
      if (!pruebas && !entradas) return ws;
      return updateFile(ws, clave, (f) => ({
        ...f,
        ...(pruebas ? { pruebas } : {}),
        ...(entradas ? { entradas } : {}),
      }));
    };
    w = applyExtras(w, w.activo, first[0]);
    const texts = new Map<string, string>([[w.activo, first[1]]]);
    for (const [rawName, content] of pyEntries.slice(1)) {
      const name = uniqueFileName(sanitizeFileName(rawName), w);
      const added = addFile(w, name);
      if (!added) break;
      w = applyExtras(added.ws, added.file.clave, rawName);
      texts.set(added.file.clave, content);
    }
    for (const [clave, content] of texts) {
      await storage?.saveText(clave, content, true, '', '').catch(() => {});
    }
    await storage?.saveWorkspace(w).catch(() => {});
    status([{ text: `Proyecto «${w.nombre}» abierto (${w.archivos.length} ${w.archivos.length === 1 ? 'archivo' : 'archivos'}).` }]);
    await openWorkspace(w);
  } catch (err) {
    status([{ text: `No se pudo abrir «${file.name}»: ${(err as Error).message}`, cls: 'error' }]);
  }
}
