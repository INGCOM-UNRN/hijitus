/**
 * Panel «Apunte» en el dock de hijitus (SPEC §5.1).
 *
 * Navegación por capítulos y secciones, búsqueda, glosario, modo lectura,
 * ejecución efímera, paso a paso, vista en bloques de solo lectura, memoria,
 * proyecto «Apunte» con nombres estables y ejercicios con soluciones
 * progresivas (desbloqueadas al tener código guardado `◐`).
 */
import { EditorState } from '@codemirror/state';
import { showBlocksReadOnly } from './apunte_blocks.js';
import { renderApuntePagina, type ApunteExerciseState } from './apunte_render.js';
import {
  addNota,
  applyHighlights,
  exportApunteNotasMarkdown,
  isApunteMarcador,
  isApunteNota,
  removeMarcador,
  removeNota,
  toggleMarcador,
  type ApunteMarcador,
  type ApunteNota,
} from './apunte_study.js';
import { ask, el as dlgEl } from './dialogs.js';
import {
  apunteBaseUrl,
  apunteFileName,
  apunteItemKey,
  checkApunteVersion,
  searchApunte,
  type ApunteBancoRef,
  type ApunteIndice,
  type ApuntePagina,
} from './apunte_types.js';
import { setConsigna } from './consignaui.js';
import { dock, status, view } from './ctx.js';
import { diffLines } from './diff.js';
import { runApunteSnippet } from './ejecucion.js';
import { editorExtensions } from './editor.js';
import {
  activate,
  canSwitch,
  createFile,
  downloadBlob,
  fileMeta,
  fileStates,
  fileText,
  openWorkspace,
  scheduleSave,
  storage,
  workspace,
} from './files.js';
import { openBankRef } from './guias.js';
import {
  APUNTE_PROJECT_ID,
  apunteWorkspace,
  findExercise,
  newKey,
  type FileEntry,
  type Workspace,
} from './project.js';

const POS_KEY = 'hijitus-apunte-pos';
const FONT_KEY = 'hijitus-apunte-font';
const MARGIN_KEY = 'hijitus-apunte-margin';
const MIN_FONT = 85;
const MAX_FONT = 140;
/** Niveles de margen: 0 = ancho completo (sin márgenes extra) hasta 4 = márgenes amplios. */
const MARGIN_WIDTHS = ['100%', '96ch', '74ch', '60ch', '48ch'] as const;
const DEFAULT_MARGIN = 2;

const baseUrl = () => apunteBaseUrl(new URL(__HIJITUS_APUNTE__, location.href).href);

let indiceCache: ApunteIndice | null = null;
const paginasCache = new Map<string, ApuntePagina>();
let currentSlug = '';
let currentTitle = '';
let readingMode = false;
let initialized = false;
/** Claves `slug/ejId` que ya tienen código distinto al inicial (`◐`). */
const startedExercises = new Set<string>();
let apunteNotas: ApunteNota[] = [];
let notasLoaded = false;
let apunteMarcadores: ApunteMarcador[] = [];
let marcadoresLoaded = false;

async function ensureMarcadoresLoaded() {
  if (marcadoresLoaded) return;
  marcadoresLoaded = true;
  if (!storage) return;
  try {
    const raw = await storage.loadApunteStudy<unknown>('marcadores');
    if (Array.isArray(raw)) apunteMarcadores = raw.filter(isApunteMarcador);
  } catch {
    apunteMarcadores = [];
  }
}

async function persistMarcadores() {
  if (!storage) return;
  try {
    await storage.saveApunteStudy('marcadores', apunteMarcadores);
  } catch {
    // ignorar si IndexedDB no está disponible
  }
}

function updateBookmarksButtons() {
  const toggle = el<HTMLButtonElement>('apunte-bookmark-toggle');
  const listBtn = el<HTMLButtonElement>('apunte-bookmarks-btn');
  const marked = apunteMarcadores.some((m) => m.slug === currentSlug && m.ancla === '');
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(marked));
    toggle.textContent = marked ? '★' : '☆';
    toggle.title = marked ? 'Quitar marcador de este capítulo' : 'Marcar este capítulo en favoritos';
    toggle.setAttribute('aria-label', toggle.title);
  }
  if (listBtn) {
    listBtn.textContent = apunteMarcadores.length ? `Marcadores (${apunteMarcadores.length})` : 'Marcadores';
  }
}

function renderBookmarksDrawer() {
  const drawer = el('apunte-bookmarks-drawer');
  if (!drawer) return;
  drawer.replaceChildren();
  const header = document.createElement('div');
  header.className = 'apunte-drawer-head';
  const h = document.createElement('strong');
  h.textContent = `Marcadores (${apunteMarcadores.length})`;
  header.append(h);
  drawer.append(header);

  if (!apunteMarcadores.length) {
    const p = document.createElement('p');
    p.className = 'apunte-drawer-empty';
    p.textContent = 'Todavía no guardaste marcadores. Pulsá ☆ para guardar el capítulo actual.';
    drawer.append(p);
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'apunte-notas-list';
  for (const m of apunteMarcadores) {
    const li = document.createElement('li');
    li.className = 'apunte-nota-item';
    const meta = document.createElement('div');
    meta.className = 'apunte-nota-meta';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'apunte-nota-go';
    go.textContent = m.seccion ? `${m.titulo} — ${m.seccion}` : m.titulo;
    go.addEventListener('click', () => {
      drawer.hidden = true;
      el<HTMLButtonElement>('apunte-bookmarks-btn')?.setAttribute('aria-pressed', 'false');
      void loadPage(m.slug, m.ancla);
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'apunte-nota-del';
    del.textContent = 'Quitar';
    del.addEventListener('click', () => {
      apunteMarcadores = removeMarcador(apunteMarcadores, m.id);
      void persistMarcadores();
      updateBookmarksButtons();
      renderBookmarksDrawer();
    });
    meta.append(go, del);
    li.append(meta);
    ul.append(li);
  }
  drawer.append(ul);
}

async function ensureNotasLoaded() {
  if (notasLoaded) return;
  notasLoaded = true;
  if (!storage) return;
  try {
    const raw = await storage.loadApunteStudy<unknown>('notas');
    if (Array.isArray(raw)) apunteNotas = raw.filter(isApunteNota);
  } catch {
    apunteNotas = [];
  }
}

async function persistNotas() {
  if (!storage) return;
  try {
    await storage.saveApunteStudy('notas', apunteNotas);
  } catch {
    // ignorar si IndexedDB no está disponible
  }
}

function updateNotasButton() {
  const btn = el<HTMLButtonElement>('apunte-notas-btn');
  if (!btn) return;
  btn.textContent = apunteNotas.length ? `Notas (${apunteNotas.length})` : 'Notas';
}

function applyCurrentPageHighlights() {
  const body = el('apunte-body');
  if (!body || !currentSlug) return;
  applyHighlights(
    body,
    apunteNotas.filter((n) => n.slug === currentSlug),
  );
}

function renderNotasDrawer() {
  const drawer = el('apunte-notas-drawer');
  if (!drawer) return;
  drawer.replaceChildren();
  const header = document.createElement('div');
  header.className = 'apunte-drawer-head';
  const h = document.createElement('strong');
  h.textContent = `Notas y resaltados (${apunteNotas.length})`;
  const actions = document.createElement('div');
  actions.className = 'apunte-drawer-actions';
  actions.id = 'apunte-notas-actions';
  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.id = 'apunte-notas-export';
  exportBtn.className = 'apunte-nav-btn';
  exportBtn.textContent = 'Exportar .md';
  exportBtn.disabled = apunteNotas.length === 0;
  exportBtn.addEventListener('click', () => {
    const order = indiceCache?.paginas.map((p) => p.slug) ?? [];
    const md = exportApunteNotasMarkdown(apunteNotas, order);
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'notas-apunte.md');
  });
  actions.append(exportBtn);
  header.append(h, actions);
  drawer.append(header);

  if (!apunteNotas.length) {
    const p = document.createElement('p');
    p.className = 'apunte-drawer-empty';
    p.textContent = 'Seleccioná texto en el apunte y pulsá «Resaltar / Nota» para guardar pasajes o notas personales.';
    drawer.append(p);
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'apunte-notas-list';
  for (const n of apunteNotas) {
    const li = document.createElement('li');
    li.className = 'apunte-nota-item';
    li.dataset.notaId = n.id;
    const meta = document.createElement('div');
    meta.className = 'apunte-nota-meta';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'apunte-nota-go';
    go.textContent = n.seccion ? `${n.titulo} — ${n.seccion}` : n.titulo;
    go.addEventListener('click', () => void loadPage(n.slug));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'apunte-nota-del';
    del.textContent = 'Borrar';
    del.addEventListener('click', () => {
      apunteNotas = removeNota(apunteNotas, n.id);
      void persistNotas();
      updateNotasButton();
      applyCurrentPageHighlights();
      renderNotasDrawer();
    });
    meta.append(go, del);
    li.append(meta);
    if (n.pasaje) {
      const bq = document.createElement('blockquote');
      bq.textContent = n.pasaje;
      li.append(bq);
    }
    if (n.nota) {
      const p = document.createElement('p');
      p.textContent = n.nota;
      li.append(p);
    }
    ul.append(li);
  }
  drawer.append(ul);
}

function selectedApuntePassage(): { pasaje: string; seccion: string } {
  const body = el('apunte-body');
  const sel = window.getSelection();
  if (!body || !sel || sel.rangeCount === 0 || sel.isCollapsed) return { pasaje: '', seccion: '' };
  const range = sel.getRangeAt(0);
  if (!body.contains(range.commonAncestorContainer)) return { pasaje: '', seccion: '' };
  const pasaje = sel.toString().replace(/\s+/g, ' ').trim();
  let seccion = '';
  let node: Node | null = range.startContainer;
  while (node && node !== body) {
    if (node instanceof HTMLElement && node.tagName === 'SECTION') {
      const h = node.querySelector('h2, h3');
      if (h?.textContent) {
        seccion = h.textContent.trim();
        break;
      }
    }
    node = node.parentNode;
  }
  return { pasaje, seccion };
}

async function promptAddNota() {
  if (!currentSlug) return;
  await ensureNotasLoaded();
  const { pasaje, seccion } = selectedApuntePassage();
  const pasajeInput = dlgEl('textarea');
  pasajeInput.id = 'apunte-nota-pasaje';
  pasajeInput.rows = 2;
  pasajeInput.value = pasaje;
  pasajeInput.placeholder = 'Pasaje del apunte a resaltar (opcional)';
  const notaInput = dlgEl('textarea');
  notaInput.id = 'apunte-nota-texto';
  notaInput.rows = 3;
  notaInput.placeholder = 'Tu nota personal (opcional)';
  const pLab = dlgEl('label', 'Pasaje a resaltar', 'pref');
  pLab.append(pasajeInput);
  const nLab = dlgEl('label', 'Nota personal', 'pref');
  nLab.append(notaInput);
  const ok = await ask('Resaltar / Nota en el Apunte', [pLab, nLab], 'Guardar');
  if (!ok) return;
  const pText = pasajeInput.value.trim();
  const nText = notaInput.value.trim();
  if (!pText && !nText) return;
  apunteNotas = addNota(apunteNotas, {
    id: crypto.randomUUID(),
    slug: currentSlug,
    titulo: currentTitle || currentSlug,
    seccion,
    pasaje: pText,
    nota: nText,
    fecha: Date.now(),
  });
  await persistNotas();
  updateNotasButton();
  applyCurrentPageHighlights();
  const drawer = el('apunte-notas-drawer');
  if (drawer && !drawer.hidden) renderNotasDrawer();
}

function el<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setReadingMode(on: boolean) {
  readingMode = on;
  document.body.classList.toggle('apunte-reading', on);
  const btn = el<HTMLButtonElement>('apunte-read-mode');
  if (btn) {
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Salir de lectura' : 'Modo lectura';
    btn.title = on ? 'Volver al espacio de trabajo (Escape)' : 'Expandir el apunte a toda la ventana';
  }
}

function applyFontScale(pct: number) {
  const clamped = Math.max(MIN_FONT, Math.min(MAX_FONT, pct));
  const body = el('apunte-body');
  if (body) body.style.fontSize = `${clamped}%`;
  try {
    localStorage.setItem(FONT_KEY, String(clamped));
  } catch {
    // localStorage no disponible
  }
}

function loadFontScale(): number {
  try {
    const raw = Number(localStorage.getItem(FONT_KEY));
    if (Number.isFinite(raw) && raw >= MIN_FONT && raw <= MAX_FONT) return raw;
  } catch {
    // ignorar
  }
  return 100;
}

function applyMarginLevel(level: number) {
  const clamped = Math.max(0, Math.min(MARGIN_WIDTHS.length - 1, Math.round(level)));
  const body = el('apunte-body');
  if (body) body.style.setProperty('--apunte-max-width', MARGIN_WIDTHS[clamped]!);
  const dec = el<HTMLButtonElement>('apunte-margin-dec');
  const inc = el<HTMLButtonElement>('apunte-margin-inc');
  if (dec) dec.disabled = clamped <= 0;
  if (inc) inc.disabled = clamped >= MARGIN_WIDTHS.length - 1;
  try {
    localStorage.setItem(MARGIN_KEY, String(clamped));
  } catch {
    // localStorage no disponible
  }
}

function loadMarginLevel(): number {
  try {
    const raw = localStorage.getItem(MARGIN_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isInteger(n) && n >= 0 && n < MARGIN_WIDTHS.length) return n;
    }
  } catch {
    // ignorar
  }
  return DEFAULT_MARGIN;
}

function savePosition(slug: string, ancla = '', scrollTop = 0) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify({ slug, ancla, scrollTop }));
  } catch {
    // ignorar
  }
}

function loadPosition(): { slug: string; ancla?: string; scrollTop?: number } | null {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { slug?: unknown; ancla?: unknown; scrollTop?: unknown };
    if (typeof p.slug !== 'string' || !p.slug) return null;
    return {
      slug: p.slug,
      ...(typeof p.ancla === 'string' ? { ancla: p.ancla } : {}),
      ...(typeof p.scrollTop === 'number' ? { scrollTop: p.scrollTop } : {}),
    };
  } catch {
    return null;
  }
}

async function fetchJson<T>(relPath: string): Promise<T> {
  const url = new URL(relPath, baseUrl()).href;
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status} al cargar ${relPath}`);
  return (await res.json()) as T;
}

async function ensureIndice(): Promise<ApunteIndice> {
  if (indiceCache) return indiceCache;
  const data = await fetchJson<ApunteIndice>('indice.json');
  const err = checkApunteVersion(data?.version);
  if (err) throw new Error(err);
  indiceCache = data;
  populateSelect(data);
  return data;
}

function populateSelect(indice: ApunteIndice) {
  const sel = el<HTMLSelectElement>('apunte-select');
  if (!sel) return;
  sel.replaceChildren();
  const grupos = new Map<string, HTMLOptGroupElement>();
  for (const p of indice.paginas) {
    let og = grupos.get(p.grupo);
    if (!og) {
      og = document.createElement('optgroup');
      og.label = p.grupo;
      grupos.set(p.grupo, og);
      sel.append(og);
    }
    const opt = document.createElement('option');
    opt.value = p.slug;
    opt.textContent = p.titulo;
    og.append(opt);
  }
}

function updateNavButtons(indice: ApunteIndice, slug: string) {
  const idx = indice.paginas.findIndex((p) => p.slug === slug);
  const prev = el<HTMLButtonElement>('apunte-prev');
  const next = el<HTMLButtonElement>('apunte-next');
  if (prev) {
    prev.disabled = idx <= 0;
    prev.title = idx > 0 ? `Anterior: ${indice.paginas[idx - 1]!.titulo}` : 'Primer capítulo';
  }
  if (next) {
    next.disabled = idx < 0 || idx >= indice.paginas.length - 1;
    next.title = idx >= 0 && idx < indice.paginas.length - 1 ? `Siguiente: ${indice.paginas[idx + 1]!.titulo}` : 'Último capítulo';
  }
  const sel = el<HTMLSelectElement>('apunte-select');
  if (sel && sel.value !== slug) sel.value = slug;
}

function renderToc(pagina: ApuntePagina) {
  const nav = el('apunte-toc');
  if (!nav) return;
  nav.replaceChildren();
  if (pagina.secciones.length === 0) {
    nav.hidden = true;
    return;
  }
  nav.hidden = false;
  const det = document.createElement('details');
  det.className = 'apunte-toc-det';
  const sum = document.createElement('summary');
  sum.textContent = `Secciones (${pagina.secciones.length})`;
  det.append(sum);
  const ul = document.createElement('ul');
  for (const s of pagina.secciones) {
    const li = document.createElement('li');
    if (s.profundidad >= 3) li.className = 'apunte-toc-sub';
    const a = document.createElement('a');
    a.href = `#apunte=${encodeURIComponent(pagina.slug)}&seccion=${encodeURIComponent(s.id)}`;
    a.textContent = s.titulo;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      scrollToAncla(s.id);
      det.open = false;
    });
    li.append(a);
    ul.append(li);
  }
  det.append(ul);
  nav.append(det);
}

function scrollToAncla(ancla: string) {
  if (!ancla) return;
  const body = el('apunte-body');
  if (!body) return;
  const target = body.querySelector<HTMLElement>(`[data-ancla="${CSS.escape(ancla)}"]`);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (target.tabIndex >= -1) target.focus({ preventScroll: true });
    savePosition(currentSlug, ancla, body.scrollTop);
  }
}

async function getApunteWorkspace(): Promise<Workspace | null> {
  if (workspace.id === APUNTE_PROJECT_ID) return workspace;
  const all = (await storage?.listWorkspaces().catch(() => [])) ?? [];
  return all.find((w) => w.id === APUNTE_PROJECT_ID) ?? null;
}

/** Recalcula qué ejercicios del Apunte tienen código guardado distinto al inicial (`◐`). */
export async function refreshApunteProgress() {
  startedExercises.clear();
  const ws = await getApunteWorkspace();
  if (ws) {
    for (const f of ws.archivos) {
      if (f.ejercicio?.banco !== 'apunte') continue;
      let text = '';
      if (workspace.id === APUNTE_PROJECT_ID) {
        text = await fileText(f);
      } else {
        text = (await storage?.loadText(f.clave).catch(() => null)) ?? '';
      }
      if (text.trim() !== '' && text.trim() !== f.ejercicio.inicial.trim()) {
        startedExercises.add(f.ejercicio.id);
      }
    }
  }
  syncExerciseDom();
}

function syncExerciseDom() {
  const body = el('apunte-body');
  if (!body || !currentSlug) return;
  for (const badge of body.querySelectorAll<HTMLElement>('[data-ej-badge]')) {
    const ejId = badge.dataset.ejBadge!;
    const started = startedExercises.has(apunteItemKey(currentSlug, ejId));
    badge.textContent = started ? '◐' : '○';
    badge.className = `apunte-ej-estado apunte-ej-${started ? 'empezado' : 'nuevo'}`;
    badge.title = started ? 'Con código guardado' : 'Sin empezar';
    badge.setAttribute('aria-label', badge.title);
  }
  for (const wrap of body.querySelectorAll<HTMLElement>('[data-sol-ejercicio]')) {
    const ejId = wrap.dataset.solEjercicio!;
    const started = startedExercises.has(apunteItemKey(currentSlug, ejId));
    const locked = wrap.querySelector<HTMLElement>('.apunte-sol-locked');
    const det = wrap.querySelector<HTMLDetailsElement>('.apunte-solucion');
    if (locked) locked.hidden = started;
    if (det) det.hidden = !started;
  }
}

function getExerciseState(slug: string, ejId: string): ApunteExerciseState {
  return startedExercises.has(apunteItemKey(slug, ejId)) ? 'empezado' : 'nuevo';
}

async function openInApunteProject(
  slug: string,
  id: string,
  initialCode: string,
  opts: { consigna?: string; isExercise?: boolean } = {},
) {
  if (!canSwitch()) return;
  setReadingMode(false);
  const itemKey = apunteItemKey(slug, id);
  const fname = apunteFileName(slug, id);
  const meta = { external: false, consigna: opts.consigna ?? '', consignaUrl: '' };
  const target = await getApunteWorkspace();

  if (!target) {
    const file: FileEntry = {
      nombre: fname,
      clave: newKey(),
      ejercicio: { banco: 'apunte', id: itemKey, inicial: initialCode, pistas: 0 },
    };
    fileStates.set(file.clave, EditorState.create({ doc: initialCode, extensions: editorExtensions() }));
    fileMeta.set(file.clave, meta);
    await openWorkspace(apunteWorkspace(file));
    scheduleSave();
    dock.show('editor');
    if (opts.consigna) setConsigna(opts.consigna, { show: true, url: '' });
    view.focus();
    status([{ text: `Abierto en «${file.nombre}» del proyecto «Apunte».` }]);
    return;
  }

  if (target.id !== workspace.id) await openWorkspace(target);
  if (workspace.id !== APUNTE_PROJECT_ID) return;

  const existing = findExercise(workspace, 'apunte', itemKey);
  if (existing) {
    await activate(existing.clave);
    dock.show('editor');
    if (opts.consigna) setConsigna(opts.consigna, { show: true, url: '' });
    view.focus();
    status([{ text: `Se abrió tu versión de «${existing.nombre}» en el proyecto «Apunte».` }]);
    return;
  }

  const ok = await createFile(fname, initialCode, meta, {
    banco: 'apunte',
    id: itemKey,
    inicial: initialCode,
    pistas: 0,
  });
  if (ok) {
    dock.show('editor');
    if (opts.consigna) setConsigna(opts.consigna, { show: true, url: '' });
    view.focus();
    status([{ text: `Abierto en «${fname}» del proyecto «Apunte».` }]);
  }
}

async function compareWithMySolution(slug: string, ejId: string, solCode: string) {
  const itemKey = apunteItemKey(slug, ejId);
  const ws = await getApunteWorkspace();
  const entry = ws ? findExercise(ws, 'apunte', itemKey) : undefined;
  let myCode = '';
  if (entry) {
    if (workspace.id === APUNTE_PROJECT_ID) myCode = await fileText(entry);
    else myCode = (await storage?.loadText(entry.clave).catch(() => null)) ?? '';
  }

  const dlg = document.getElementById('help-dialog') as HTMLDialogElement | null;
  const title = document.getElementById('help-title');
  const body = document.getElementById('help-body');
  if (!dlg || !title || !body) return;

  title.textContent = `Comparar solución (${ejId})`;
  body.replaceChildren();

  const legend = document.createElement('p');
  legend.className = 'apunte-diff-legend';
  legend.textContent = 'Líneas en rojo (−): tu código actual · Líneas en verde (+): solución del apunte.';
  body.append(legend);

  const pre = document.createElement('pre');
  pre.className = 'apunte-diff';
  for (const line of diffLines(myCode, solCode)) {
    const row = document.createElement('div');
    row.className = `apunte-diff-line apunte-diff-${line.kind}`;
    const prefix = line.kind === 'add' ? '+ ' : line.kind === 'del' ? '− ' : '  ';
    row.textContent = `${prefix}${line.text}`;
    pre.append(row);
  }
  body.append(pre);
  if (!dlg.open) dlg.showModal();
}

/** Un error en lugar de la página, con «Reintentar» si se puede. */
function showError(text: string, retry?: () => void) {
  const body = el('apunte-body');
  if (!body) return;
  body.replaceChildren();
  body.removeAttribute('aria-busy');
  const p = document.createElement('p');
  p.className = 'apunte-error';
  p.setAttribute('role', 'alert');
  p.textContent = text;
  body.append(p);
  if (retry) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'apunte-act-btn';
    btn.textContent = 'Reintentar';
    btn.addEventListener('click', retry);
    body.append(btn);
  }
}

/** Cargas de página en curso: solo la última muestra su resultado. */
let loadToken = 0;
/** Hay una carga en curso (para no empezar otra al mostrarse el panel). */
let loadingPage = false;

/** Mientras se descarga y arma la página: un indicador que gira, anunciado al lector de pantalla. */
function showLoading(titulo?: string) {
  const body = el('apunte-body');
  if (!body) return;
  const box = document.createElement('div');
  box.className = 'apunte-loading';
  box.setAttribute('role', 'status');
  const spin = document.createElement('span');
  spin.className = 'apunte-spinner';
  spin.setAttribute('aria-hidden', 'true');
  const msg = document.createElement('span');
  msg.textContent = titulo ? `Cargando «${titulo}»…` : 'Cargando el apunte…';
  box.append(spin, msg);
  body.replaceChildren(box);
  body.setAttribute('aria-busy', 'true');
}

async function loadPage(slug: string, ancla = '', restoreScroll?: number) {
  const token = ++loadToken;
  const stale = () => token !== loadToken;
  loadingPage = true;
  showLoading(indiceCache?.paginas.find((p) => p.slug === slug)?.titulo);
  try {
    const indice = await ensureIndice();
    if (stale()) return;
    const meta = indice.paginas.find((p) => p.slug === slug) ?? indice.paginas[0];
    if (!meta) {
      showError('El índice del apunte no contiene páginas.');
      return;
    }
    let pagina = paginasCache.get(meta.slug);
    if (!pagina) {
      showLoading(meta.titulo);
      pagina = await fetchJson<ApuntePagina>(meta.archivo);
      const err = checkApunteVersion(pagina?.version);
      if (err) throw new Error(err);
      paginasCache.set(meta.slug, pagina);
      if (stale()) return;
    }

    currentSlug = meta.slug;
    currentTitle = meta.titulo;
    await Promise.all([ensureNotasLoaded(), ensureMarcadoresLoaded()]);
    await refreshApunteProgress();
    if (stale()) return;
    updateNavButtons(indice, meta.slug);
    updateNotasButton();
    updateBookmarksButtons();
    renderToc(pagina);

    const body = el('apunte-body');
    if (!body) return;
    body.removeAttribute('aria-busy');
    body.replaceChildren(
      renderApuntePagina(pagina, indice, baseUrl(), document, {
        onNavigate: (p, a) => void loadPage(p, a),
        onOpenBank: (ref: ApunteBancoRef) => {
          setReadingMode(false);
          void openBankRef(ref);
        },
        onRunCode: (code, entrada, opts) => {
          setReadingMode(false);
          void runApunteSnippet(code, opts.mode, {
            ...(entrada ? { inputs: entrada } : {}),
            ...(opts.memory ? { memory: true } : {}),
            ...(opts.label ? { label: opts.label } : {}),
          });
        },
        onToEditor: (s, id, code) => void openInApunteProject(s, id, code),
        onViewBlocks: (code) => showBlocksReadOnly(code),
        onSolveExercise: (s, ejId, enunciado) => {
          const starter = `# Ejercicio ${ejId}\n`;
          const md = `# Ejercicio ${ejId}\n\n${enunciado}`;
          void openInApunteProject(s, ejId, starter, { consigna: md, isExercise: true });
        },
        onCompareSolution: (s, ejId, solCode) => void compareWithMySolution(s, ejId, solCode),
        getExerciseState,
      }),
    );

    applyCurrentPageHighlights();

    if (ancla) {
      scrollToAncla(ancla);
    } else if (restoreScroll !== undefined) {
      body.scrollTop = restoreScroll;
    } else {
      body.scrollTop = 0;
    }
    savePosition(meta.slug, ancla, body.scrollTop);
  } catch (e) {
    if (stale()) return;
    showError(`No se pudo cargar el apunte: ${(e as Error).message}`, () => {
      indiceCache = null;
      void loadPage(slug, ancla);
    });
  } finally {
    if (!stale()) loadingPage = false;
  }
}

/** Abre el panel Apunte en la página y sección indicadas (o la última leída). */
export async function openApunte(slug?: string, seccion?: string) {
  dock.show('apunte');
  if (slug) {
    await loadPage(slug, seccion ?? '');
    return;
  }
  if (!currentSlug) {
    const pos = loadPosition();
    await loadPage(pos?.slug ?? '', pos?.ancla ?? '', pos?.scrollTop);
  } else {
    await refreshApunteProgress();
  }
}

/** Inicializa los controles del panel Apunte. */
export function initApunte() {
  if (initialized) return;
  initialized = true;

  applyFontScale(loadFontScale());
  applyMarginLevel(loadMarginLevel());

  const sel = el<HTMLSelectElement>('apunte-select');
  sel?.addEventListener('change', () => {
    if (sel.value) void loadPage(sel.value);
  });

  el<HTMLButtonElement>('apunte-prev')?.addEventListener('click', () => {
    if (!indiceCache) return;
    const idx = indiceCache.paginas.findIndex((p) => p.slug === currentSlug);
    if (idx > 0) void loadPage(indiceCache.paginas[idx - 1]!.slug);
  });

  el<HTMLButtonElement>('apunte-next')?.addEventListener('click', () => {
    if (!indiceCache) return;
    const idx = indiceCache.paginas.findIndex((p) => p.slug === currentSlug);
    if (idx >= 0 && idx < indiceCache.paginas.length - 1) void loadPage(indiceCache.paginas[idx + 1]!.slug);
  });

  el<HTMLButtonElement>('apunte-font-dec')?.addEventListener('click', () => applyFontScale(loadFontScale() - 10));
  el<HTMLButtonElement>('apunte-font-inc')?.addEventListener('click', () => applyFontScale(loadFontScale() + 10));
  el<HTMLButtonElement>('apunte-margin-dec')?.addEventListener('click', () => applyMarginLevel(loadMarginLevel() - 1));
  el<HTMLButtonElement>('apunte-margin-inc')?.addEventListener('click', () => applyMarginLevel(loadMarginLevel() + 1));

  el<HTMLButtonElement>('apunte-bookmark-toggle')?.addEventListener('click', () => {
    if (!currentSlug) return;
    void ensureMarcadoresLoaded().then(async () => {
      const res = toggleMarcador(apunteMarcadores, {
        slug: currentSlug,
        titulo: currentTitle || currentSlug,
        ancla: '',
        seccion: '',
      });
      apunteMarcadores = res.list;
      await persistMarcadores();
      updateBookmarksButtons();
      const drawer = el('apunte-bookmarks-drawer');
      if (drawer && !drawer.hidden) renderBookmarksDrawer();
    });
  });

  el<HTMLButtonElement>('apunte-bookmarks-btn')?.addEventListener('click', () => {
    const drawer = el('apunte-bookmarks-drawer');
    const btn = el<HTMLButtonElement>('apunte-bookmarks-btn');
    if (!drawer || !btn) return;
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute('aria-pressed', String(open));
    if (open) {
      void ensureMarcadoresLoaded().then(() => {
        updateBookmarksButtons();
        renderBookmarksDrawer();
      });
    }
  });

  el<HTMLButtonElement>('apunte-highlight-btn')?.addEventListener('click', () => void promptAddNota());

  el<HTMLButtonElement>('apunte-notas-btn')?.addEventListener('click', () => {
    const drawer = el('apunte-notas-drawer');
    const btn = el<HTMLButtonElement>('apunte-notas-btn');
    if (!drawer || !btn) return;
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute('aria-pressed', String(open));
    if (open) {
      void ensureNotasLoaded().then(() => {
        updateNotasButton();
        renderNotasDrawer();
      });
    }
  });

  el<HTMLButtonElement>('apunte-read-mode')?.addEventListener('click', () => setReadingMode(!readingMode));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && readingMode) {
      e.preventDefault();
      setReadingMode(false);
    }
  });

  const searchInput = el<HTMLInputElement>('apunte-search');
  const searchResults = el('apunte-search-results');
  searchInput?.addEventListener('input', () => {
    if (!searchResults) return;
    const q = searchInput.value.trim();
    if (!q || !indiceCache) {
      searchResults.hidden = true;
      searchResults.replaceChildren();
      return;
    }
    const hits = searchApunte(indiceCache.busqueda, q);
    searchResults.replaceChildren();
    if (hits.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'apunte-search-empty';
      empty.textContent = 'Sin resultados.';
      searchResults.append(empty);
    } else {
      const ul = document.createElement('ul');
      for (const h of hits) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'apunte-search-hit';
        const tit = document.createElement('strong');
        tit.textContent = h.titulo;
        const snip = document.createElement('span');
        snip.textContent = h.texto.slice(0, 110);
        btn.append(tit, snip);
        btn.addEventListener('click', () => {
          searchResults.hidden = true;
          searchInput.value = '';
          void loadPage(h.pagina, h.ancla);
        });
        li.append(btn);
        ul.append(li);
      }
      searchResults.append(ul);
    }
    searchResults.hidden = false;
  });

  const body = el('apunte-body');
  let scrollTimer: ReturnType<typeof setTimeout> | null = null;
  body?.addEventListener('scroll', () => {
    if (!currentSlug) return;
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => savePosition(currentSlug, '', body.scrollTop), 300);
  });

  // Cargar automáticamente la primera vez que el panel se ve: con un clic o el teclado en su
  // pestaña, o porque la disposición guardada ya lo mostraba al abrir la página.
  const wrap = el('apunte-wrap');
  if (wrap && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (!currentSlug && !loadingPage && wrap.offsetWidth > 0 && wrap.offsetHeight > 0) void openApunte();
    }).observe(wrap);
  }

  // Refrescar progreso (○ → ◐) cuando el estudiante escribe código en el proyecto «Apunte».
  window.addEventListener('hijitus:saved', () => {
    if (workspace.id === APUNTE_PROJECT_ID) void refreshApunteProgress();
  });
}
