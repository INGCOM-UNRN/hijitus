/**
 * Las pestañas de archivos y el panel «Archivos del proyecto» (M17).
 */
import { view } from './ctx.js';
import { openFiles } from './project.js';
import { runner } from './ejecucion.js';
import { refreshTitle } from './titulo.js';
import {
  activate,
  busy,
  closeFileTab,
  createWorkspace,
  deleteFile,
  newFile,
  openInput,
  renameActive,
  showProjects,
  workspace,
} from './files.js';

export const tabsEl = document.getElementById('file-tabs')!;
export const editorPanel = document.getElementById('editor-panel')!;

/** M22: con una ejecución en curso, ¿no se puede ir a este archivo? En una pausa sí a los de la sesión. */
const blocked = (clave: string) => busy() && !(runner?.current === 'paused' && runner.inSession(clave));

/** Pestañas de archivos (patrón `tablist` de ARIA, activación manual). */
export function renderTabs() {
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
    if (!sel && blocked(f.clave)) {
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
  refreshTitle();
}

// ------------------------------------------------------------------ panel «Archivos del proyecto»

export const explorerEl = document.getElementById('explorer')!;

export const explorerToggle = document.getElementById('explorer-toggle') as HTMLButtonElement;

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

/** Pantalla angosta (M111): el explorador va encima de los paneles, así que empieza cerrado y no se guarda. */
let compacto = false;
const explorerPref = () => (localStorage.getItem(EXPLORER_KEY) ?? (window.innerWidth >= 1100 ? '1' : '0')) === '1';

export function setExplorerCompact(on: boolean) {
  if (compacto === on) return;
  compacto = on;
  showExplorer(on ? false : explorerPref(), false);
}

/** M113: abre el explorador si estaba oculto y pasa el foco al archivo activo (o al primero). */
export function focusExplorer() {
  if (explorerEl.hidden) showExplorer(true, !compacto);
  explorerFiles.querySelector<HTMLElement>('.efile[aria-current="true"], .efile')?.focus();
}

/** La lista de archivos del panel (se redibuja junto con las pestañas). */
function renderExplorer() {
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
      if (!sel && blocked(f.clave)) b.setAttribute('aria-disabled', 'true');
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

const tabOf = (e: Event) => (e.target as HTMLElement).closest<HTMLButtonElement>('.ftab');

/** Muestra el panel de archivos como la última vez y conecta las pestañas. */
export function initTabs() {
  if (!compacto) showExplorer(explorerPref(), false);
  explorerToggle.addEventListener('click', () => showExplorer(explorerEl.hidden !== false, !compacto));

  explorerFiles.addEventListener('click', (e) => {
    const b = efileOf(e);
    if (b?.dataset.clave) void activate(b.dataset.clave);
    // En pantalla angosta tapa los paneles: elegido el archivo, se cierra.
    if (b?.dataset.clave && compacto) showExplorer(false, false);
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
}
