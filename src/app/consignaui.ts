/**
 * La consigna del archivo (M17; §4.3): Markdown con sus enlaces y pistas,
 * descargada de una dirección o abierta de un archivo.
 */
import { setInsignia } from './actividad.js';
import { dock } from './ctx.js';
import { helpDialog, showDialog } from './dialogs.js';
import { renderMarkdown, safeHref, splitFrontMatter } from './markdown.js';
import { consignaAddress, fetchConsigna } from './share.js';
import { activeFile, updateFile } from './project.js';
import { scheduleSave, updateWorkspace, workspace } from './files.js';
import { r } from './ejecucion.js';
import { showGuides } from './guias.js';

/** Consigna del proyecto, en Markdown ('' si no hay). */
export let consigna = '';
/** Dirección de la que se descargó la consigna ('' si vino de un archivo o de un enlace con el texto). */
export let consignaUrl = '';

// ------------------------------------------------------------------ consigna (Markdown) y enlaces

const consignaEl = document.getElementById('consigna')!;

export const openMd = document.getElementById('open-md') as HTMLInputElement;

const consignaSource = document.getElementById('consigna-source')!;

const consignaLink = document.getElementById('consigna-link') as HTMLAnchorElement;

const consignaLinks = document.getElementById('consigna-links')!;

export function consignaMessage(text: string, cls = 'consigna-vacia') {
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text;
  consignaEl.replaceChildren(p);
}

/**
 * Muestra la consigna (o cómo cargar una) y la guarda con el proyecto.
 * `url`: de dónde se descargó, para mostrarla y poder actualizarla.
 */
export function setConsigna(md: string, opts: { show?: boolean; save?: boolean; url?: string } = {}) {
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
    consignaEl.replaceChildren(renderMarkdown(body, document, { ...(base ? { base } : {}), onEntrada: (t) => r.usePreload(t) }));
    setupPistas();
  } else {
    const empty = document.createElement('div');
    empty.className = 'panel-empty consigna-vacia';
    const p = document.createElement('p');
    p.textContent = 'No hay consigna cargada en este archivo.';
    const actions = document.createElement('div');
    actions.className = 'panel-empty-actions';
    const btnGuia = document.createElement('button');
    btnGuia.type = 'button';
    btnGuia.textContent = 'Abrir una guía';
    btnGuia.addEventListener('click', () => void showGuides());
    const btnAbrir = document.createElement('button');
    btnAbrir.type = 'button';
    btnAbrir.textContent = 'Abrir una consigna';
    btnAbrir.addEventListener('click', () => openMd.click());
    actions.append(btnGuia, btnAbrir);
    empty.append(p, actions);
    consignaEl.replaceChildren(empty);
  }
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
        updateWorkspace(updateFile(workspace, f.clave, (e) => ({ ...e, ejercicio: { ...e.ejercicio!, pistas: opened } })));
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
  const prev = consigna;
  const had = consigna.trim() !== '';
  if (!had) consignaMessage(`Descargando la consigna de ${url}…`);
  if (opts.show) r.showTab('consigna');
  try {
    const md = await fetchConsigna(url, location.href);
    setConsigna(md, { show: opts.show ?? false, url });
    if (had && md !== prev && !dock.isShown('consigna')) setInsignia('consigna', '•', 'actualizada');
    return true;
  } catch (e) {
    const msg = `No se pudo cargar la consigna de ${url}: ${(e as Error).message}.`;
    r.print(`(${msg})\n`, 'err');
    if (!had) consignaMessage(msg, 'consigna-error');
    return false;
  }
}

/** Pide la dirección de una consigna en un diálogo. */
export function askConsignaUrl() {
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

/** Conecta la consigna (vacía al arrancar). */
export function initConsigna() {
  document.getElementById('consigna-reload')!.addEventListener('click', () => {
    if (consignaUrl) void loadConsignaUrl(consignaUrl, { show: true });
  });

  setConsigna('', { save: false });

  openMd.addEventListener('change', async () => {
    const file = openMd.files?.[0];
    openMd.value = '';
    if (file) setConsigna(await file.text(), { show: true });
  });

  dock.subscribe(() => {
    if (dock.isShown('consigna')) setInsignia('consigna', null);
  });
}
