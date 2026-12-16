/**
 * Historial de versiones con diferencias (M35). Lista las versiones guardadas en
 * IndexedDB (hasta 50), muestra el diff por líneas contra el texto actual y
 * permite restaurar una versión como una transacción de CodeMirror (deshacible).
 */
import { byId, status, view } from './ctx.js';
import { diffLines } from './diff.js';
import { busy, shownKey, storage } from './files.js';

let listEl: HTMLElement;
let diffEl: HTMLElement;
let restoreBtn: HTMLButtonElement;
let versionsCache: { text: string; savedAt: number }[] = [];
let selectedIndex = -1;

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' });
}

function renderSelected() {
  const v = selectedIndex >= 0 ? versionsCache[selectedIndex] : undefined;
  if (!v) {
    diffEl.textContent = versionsCache.length ? 'Elegí una versión para ver las diferencias.' : 'Todavía no hay versiones guardadas.';
    restoreBtn.disabled = true;
    return;
  }
  const actual = view.state.doc.toString();
  const same = actual === v.text;
  restoreBtn.disabled = same;
  if (same) {
    diffEl.textContent = 'Esta versión es idéntica al código actual.';
    return;
  }
  const lines = diffLines(actual, v.text);
  const pre = document.createElement('pre');
  pre.className = 'historial-pre';
  for (const line of lines) {
    const row = document.createElement('div');
    row.className = `diff-line diff-${line.kind}`;
    const prefix = line.kind === 'del' ? '- ' : line.kind === 'add' ? '+ ' : '  ';
    row.textContent = prefix + line.text;
    pre.append(row);
  }
  diffEl.replaceChildren(pre);
}

function renderList() {
  const items: HTMLElement[] = [];
  versionsCache.forEach((v, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `historial-item${idx === selectedIndex ? ' activo' : ''}`;
    btn.setAttribute('aria-pressed', String(idx === selectedIndex));
    const linesCount = v.text === '' ? 0 : v.text.split('\n').length;
    btn.textContent = `${formatTime(v.savedAt)} · ${linesCount} ${linesCount === 1 ? 'línea' : 'líneas'}`;
    btn.addEventListener('click', () => {
      selectedIndex = idx;
      renderList();
      renderSelected();
    });
    items.push(btn);
  });
  listEl.replaceChildren(...items);
}

export async function refreshHistorial(): Promise<void> {
  if (!listEl || !storage || !shownKey) return;
  const raw = await storage.versions(shownKey).catch(() => []);
  // Más recientes primero.
  versionsCache = [...raw].reverse();
  if (versionsCache.length === 0) {
    selectedIndex = -1;
  } else if (selectedIndex < 0 || selectedIndex >= versionsCache.length) {
    selectedIndex = 0;
  }
  renderList();
  renderSelected();
}

export function initHistorial() {
  const root = byId('historial');
  const bar = document.createElement('div');
  bar.className = 'historial-bar';

  restoreBtn = document.createElement('button');
  restoreBtn.type = 'button';
  restoreBtn.id = 'historial-restore';
  restoreBtn.textContent = 'Restaurar esta versión';
  restoreBtn.disabled = true;
  restoreBtn.addEventListener('click', () => {
    const v = selectedIndex >= 0 ? versionsCache[selectedIndex] : undefined;
    if (!v) return;
    if (busy()) {
      status([{ text: 'Terminá la ejecución antes de restaurar una versión.', cls: 'warn' }]);
      return;
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: v.text },
    });
    view.focus();
    renderSelected();
  });

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.textContent = 'Actualizar';
  refreshBtn.addEventListener('click', () => void refreshHistorial());

  bar.append(restoreBtn, refreshBtn);

  const body = document.createElement('div');
  body.className = 'historial-body';

  listEl = document.createElement('div');
  listEl.className = 'historial-lista';
  listEl.setAttribute('role', 'region');
  listEl.setAttribute('aria-label', 'Versiones guardadas');

  diffEl = document.createElement('div');
  diffEl.className = 'historial-diff';

  body.append(listEl, diffEl);
  root.replaceChildren(bar, body);
  void refreshHistorial();
}
