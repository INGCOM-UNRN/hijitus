/**
 * Buscar en todo el proyecto (M89): Ctrl+Shift+F abre un diálogo que busca
 * en todos los archivos del proyecto (incluso con pestaña cerrada) cediendo el
 * hilo entre archivos para no trabar la página con archivos grandes.
 */
import { dock, view } from './ctx.js';
import { activate, fileText, workspace } from './files.js';

export interface SearchHit {
  line: number;
  col: number;
  preview: string;
}

const MAX_HITS_PER_FILE = 100;
const MAX_HITS_TOTAL = 500;

/** Busca `query` (sin distinguir mayúsculas) en `text`, devolviendo línea, columna y recorte. */
export function searchInText(text: string, query: string, limit = MAX_HITS_PER_FILE): SearchHit[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const lower = text.toLowerCase();
  const hits: SearchHit[] = [];
  let pos = 0;
  let line = 1;
  let lineStart = 0;
  while (hits.length < limit) {
    const idx = lower.indexOf(q, pos);
    if (idx < 0) break;
    // Avanzamos el contador de líneas desde `pos` hasta `idx`.
    let nl = text.indexOf('\n', pos);
    while (nl >= 0 && nl < idx) {
      line++;
      lineStart = nl + 1;
      nl = text.indexOf('\n', lineStart);
    }
    const lineEnd = nl < 0 ? text.length : nl;
    const col = idx - lineStart + 1;
    const rawLine = text.slice(lineStart, lineEnd);
    const trimmed = rawLine.trim();
    const preview = trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
    hits.push({ line, col, preview });
    pos = idx + q.length;
  }
  return hits;
}

let dialog: HTMLDialogElement | null = null;
let input: HTMLInputElement;
let statusEl: HTMLElement;
let resultsEl: HTMLElement;
let timer: ReturnType<typeof setTimeout> | undefined;
let searchToken = 0;
let returnFocus: HTMLElement | null = null;

function build(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.id = 'search-dialog';
  d.className = 'search-dialog';
  d.setAttribute('aria-label', 'Buscar en todo el proyecto');

  const hdr = document.createElement('div');
  hdr.className = 'search-hdr';
  const title = document.createElement('h2');
  title.textContent = 'Buscar en el proyecto';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Cerrar';
  closeBtn.addEventListener('click', () => d.close());
  hdr.append(title, closeBtn);

  input = document.createElement('input');
  input.id = 'search-input';
  input.type = 'search';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'Texto a buscar en todos los archivos…';
  input.setAttribute('aria-label', 'Texto a buscar en el proyecto');

  statusEl = document.createElement('p');
  statusEl.id = 'search-status';
  statusEl.className = 'search-status';
  statusEl.setAttribute('aria-live', 'polite');

  resultsEl = document.createElement('div');
  resultsEl.id = 'search-results';
  resultsEl.className = 'search-results';

  d.append(hdr, input, statusEl, resultsEl);

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void runSearch(input.value.trim()), 100);
  });
  d.addEventListener('close', () => {
    ++searchToken;
    const back = returnFocus;
    returnFocus = null;
    back?.focus();
  });
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  return d;
}

async function jumpTo(clave: string, line: number, col: number) {
  returnFocus = null;
  dialog?.close();
  if (workspace.activo !== clave) await activate(clave);
  if (workspace.activo !== clave) return; // p. ej. bloqueado por ejecución en curso
  const ln = view.state.doc.line(Math.min(line, view.state.doc.lines));
  const pos = Math.min(ln.from + Math.max(0, col - 1), ln.to);
  dock.show('editor');
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  view.focus();
}

async function runSearch(query: string) {
  const token = ++searchToken;
  resultsEl.replaceChildren();
  if (!query) {
    statusEl.textContent = 'Escribí un texto para buscar en los archivos del proyecto.';
    return;
  }
  statusEl.textContent = 'Buscando…';
  let totalHits = 0;
  let matchedFiles = 0;
  const files = [...workspace.archivos];

  for (const f of files) {
    if (token !== searchToken) return;
    const text = await fileText(f);
    if (token !== searchToken) return;
    const remaining = MAX_HITS_TOTAL - totalHits;
    if (remaining <= 0) break;
    const hits = searchInText(text, query, Math.min(MAX_HITS_PER_FILE, remaining));
    if (hits.length) {
      matchedFiles++;
      totalHits += hits.length;
      const group = document.createElement('section');
      group.className = 'search-file';
      const h = document.createElement('h3');
      h.textContent = `${f.nombre} (${hits.length})`;
      const ul = document.createElement('ul');
      for (const hit of hits) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-hit';
        const loc = document.createElement('span');
        loc.className = 'search-loc';
        loc.textContent = `Lín ${hit.line}: `;
        const pre = document.createElement('span');
        pre.className = 'search-preview';
        pre.textContent = hit.preview;
        btn.append(loc, pre);
        btn.addEventListener('click', () => void jumpTo(f.clave, hit.line, hit.col));
        li.append(btn);
        ul.append(li);
      }
      group.append(h, ul);
      resultsEl.append(group);
    }
    // Cede el hilo entre archivos para no bloquear la interfaz con proyectos grandes.
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  if (token !== searchToken) return;
  statusEl.textContent = totalHits
    ? `${totalHits}${totalHits >= MAX_HITS_TOTAL ? '+' : ''} ${totalHits === 1 ? 'coincidencia' : 'coincidencias'} en ${matchedFiles} ${matchedFiles === 1 ? 'archivo' : 'archivos'}.`
    : 'Sin coincidencias en el proyecto.';
}

export function openProjectSearch() {
  dialog ??= build();
  if (dialog.open) {
    input.focus();
    input.select();
    return;
  }
  returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  dialog.showModal();
  input.focus();
  input.select();
  if (input.value.trim()) void runSearch(input.value.trim());
  else statusEl.textContent = 'Escribí un texto para buscar en los archivos del proyecto.';
}
