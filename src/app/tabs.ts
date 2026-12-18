/**
 * Las pestañas de archivos y el panel «Archivos del proyecto» (M17).
 */
import { view } from './ctx.js';
import { MARCAS, type Estado } from './catalog.js';
import { openFiles } from './project.js';
import { runner } from './ejecucion.js';
import { refreshTitle } from './titulo.js';
import {
  activate,
  busy,
  closeFileTab,
  createWorkspace,
  deleteFile,
  downloadFile,
  duplicateActive,
  isDirty,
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
    if (isDirty(f.clave)) {
      t.classList.add('dirty');
      t.setAttribute('aria-label', `${f.nombre}, sin guardar`);
    }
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

/** M91: actualiza la marca ● y el nombre accesible «sin guardar» sin rehacer las pestañas. */
export function refreshDirtyTabs() {
  for (const t of tabsEl.querySelectorAll<HTMLButtonElement>('.ftab')) {
    const clave = t.dataset.clave;
    if (!clave) continue;
    const dirty = isDirty(clave);
    t.classList.toggle('dirty', dirty);
    const nombre = workspace.archivos.find((f) => f.clave === clave)?.nombre ?? '';
    if (dirty && nombre) t.setAttribute('aria-label', `${nombre}, sin guardar`);
    else t.removeAttribute('aria-label');
  }
}

// ------------------------------------------------------------------ panel «Archivos del proyecto»

export const explorerEl = document.getElementById('explorer')!;

export const explorerToggle = document.getElementById('explorer-toggle') as HTMLButtonElement;

const explorerFiles = document.getElementById('explorer-files')!;
const explorerSplitter = document.getElementById('explorer-splitter')!;

const EXPLORER_KEY = 'hijitus-explorer';
const EXPLORER_WIDTH_KEY = 'hijitus-explorer-width';
const EXPLORER_MIN = 140;
const EXPLORER_MAX = 420;

let exerciseStates: ReadonlyMap<string, Estado> = new Map();

/** M116: actualiza las marcas de ejercicio (○ ◐ ✔ ✉) que muestra el explorador. */
export function setExerciseStates(estados: ReadonlyMap<string, Estado>) {
  exerciseStates = estados;
  renderExplorer();
}

function clampExplorerWidth(w: number): number {
  return Math.max(EXPLORER_MIN, Math.min(EXPLORER_MAX, Math.round(w)));
}

function applyExplorerWidth(w: number, save = false) {
  const clamped = clampExplorerWidth(w);
  explorerEl.style.width = `${clamped}px`;
  explorerSplitter.setAttribute('aria-valuenow', String(clamped));
  if (save) {
    try {
      localStorage.setItem(EXPLORER_WIDTH_KEY, String(clamped));
    } catch {
      // Sin espacio: vale solo en esta sesión.
    }
  }
  view.requestMeasure();
  window.dispatchEvent(new Event('resize'));
}

/** Muestra u oculta el panel; se recuerda en el navegador. Por omisión, visible si la ventana es ancha. */
function showExplorer(on: boolean, save = true) {
  explorerEl.hidden = !on;
  explorerSplitter.hidden = !on || compacto;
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
      b.dataset.clave = f.clave;
      const sel = f.clave === workspace.activo;
      const st = f.ejercicio ? (exerciseStates.get(f.ejercicio.id) ?? 'nuevo') : undefined;
      if (st) {
        const m = document.createElement('span');
        m.className = 'efile-mark';
        m.setAttribute('aria-hidden', 'true');
        m.textContent = MARCAS[st].marca;
        b.append(m, f.nombre);
        b.setAttribute('aria-label', `${f.nombre}, ${MARCAS[st].texto}`);
      } else {
        b.textContent = f.nombre;
      }
      if (sel) b.setAttribute('aria-current', 'true');
      if (sel && locked) b.classList.add('running');
      if (!sel && blocked(f.clave)) b.setAttribute('aria-disabled', 'true');
      // Sin pestaña: el clic la vuelve a abrir.
      if (workspace.cerrados?.includes(f.clave)) b.classList.add('cerrado');
      b.title = f.ejercicio
        ? `${f.nombre}: ejercicio ${f.ejercicio.id} (${MARCAS[st!].texto})`
        : `${f.nombre} (doble clic o F2: renombrar; clic derecho o Shift+F10: menú; Supr: eliminar)`;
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
  const savedW = Number(localStorage.getItem(EXPLORER_WIDTH_KEY));
  if (Number.isFinite(savedW) && savedW >= EXPLORER_MIN) applyExplorerWidth(savedW, false);
  else explorerSplitter.setAttribute('aria-valuenow', String(Math.round(explorerEl.getBoundingClientRect().width || 184)));

  if (!compacto) showExplorer(explorerPref(), false);
  explorerToggle.addEventListener('click', () => showExplorer(explorerEl.hidden !== false, !compacto));

  // M116: borde arrastrable del explorador (mouse y teclado).
  explorerSplitter.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || compacto) return;
    e.preventDefault();
    explorerSplitter.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = explorerEl.getBoundingClientRect().width;
    const onMove = (ev: PointerEvent) => applyExplorerWidth(startW + (ev.clientX - startX), false);
    const onUp = (ev: PointerEvent) => {
      explorerSplitter.removeEventListener('pointermove', onMove);
      explorerSplitter.removeEventListener('pointerup', onUp);
      explorerSplitter.removeEventListener('pointercancel', onUp);
      applyExplorerWidth(startW + (ev.clientX - startX), true);
    };
    explorerSplitter.addEventListener('pointermove', onMove);
    explorerSplitter.addEventListener('pointerup', onUp);
    explorerSplitter.addEventListener('pointercancel', onUp);
  });
  explorerSplitter.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 32 : 12;
    const cur = explorerEl.getBoundingClientRect().width;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      applyExplorerWidth(cur + step, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      applyExplorerWidth(cur - step, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      applyExplorerWidth(EXPLORER_MIN, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      applyExplorerWidth(EXPLORER_MAX, true);
    }
  });

  // M116: menú contextual de cada archivo (clic derecho, Shift+F10, tecla de menú).
  let fileMenuClose: (() => void) | null = null;
  function openFileMenu(btn: HTMLButtonElement, x: number, y: number) {
    fileMenuClose?.();
    const clave = btn.dataset.clave;
    if (!clave) return;
    const locked = busy();
    const menu = document.createElement('div');
    menu.className = 'efile-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Acciones del archivo');

    const close = (refocus = false) => {
      menu.remove();
      document.removeEventListener('pointerdown', onDoc, true);
      window.removeEventListener('resize', onResize);
      fileMenuClose = null;
      if (refocus && document.contains(btn)) btn.focus();
    };
    const onDoc = (e: PointerEvent) => {
      if (e.target && menu.contains(e.target as Node)) return;
      close();
    };
    const onResize = () => close();

    const defs: { label: string; disabled: boolean; run: () => void }[] = [
      { label: 'Renombrar', disabled: locked, run: () => void renameActive(clave) },
      { label: 'Duplicar', disabled: locked, run: () => void duplicateActive(clave) },
      { label: 'Descargar', disabled: false, run: () => void downloadFile(clave) },
      { label: 'Eliminar', disabled: locked || workspace.archivos.length <= 1, run: () => void deleteFile(clave) },
    ];
    const items: HTMLButtonElement[] = [];
    for (const d of defs) {
      const it = document.createElement('button');
      it.type = 'button';
      it.setAttribute('role', 'menuitem');
      it.tabIndex = -1;
      it.textContent = d.label;
      it.disabled = d.disabled;
      it.addEventListener('click', () => {
        close();
        d.run();
      });
      menu.append(it);
      if (!d.disabled) items.push(it);
    }

    menu.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      } else if (e.key === 'Tab') {
        close();
      } else if (e.key === 'ArrowDown' && items.length) {
        e.preventDefault();
        items[(i + 1) % items.length]!.focus();
      } else if (e.key === 'ArrowUp' && items.length) {
        e.preventDefault();
        items[(i - 1 + items.length) % items.length]!.focus();
      } else if (e.key === 'Home' && items.length) {
        e.preventDefault();
        items[0]!.focus();
      } else if (e.key === 'End' && items.length) {
        e.preventDefault();
        items[items.length - 1]!.focus();
      }
    });

    document.body.append(menu);
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - mw - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - mh - 4))}px`;
    document.addEventListener('pointerdown', onDoc, true);
    window.addEventListener('resize', onResize);
    fileMenuClose = () => close(false);
    items[0]?.focus();
  }

  explorerFiles.addEventListener('contextmenu', (e) => {
    const b = efileOf(e);
    if (!b?.dataset.clave) return;
    e.preventDefault();
    openFileMenu(b, e.clientX, e.clientY);
  });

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
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = b.getBoundingClientRect();
      openFileMenu(b, r.left + 12, r.bottom + 2);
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
