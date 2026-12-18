/**
 * Guías y ejercicios de un banco (M17; §4.1, §4.2) y los enlaces que los abren
 * (`#banco`, `#guia`, `#codigo`, `#consigna-url`).
 */
import { openApunte } from './apunte_ui.js';
import type { ApunteBancoRef } from './apunte_types.js';
import { EditorState } from '@codemirror/state';
import { dock, view } from './ctx.js';
import { helpDialog, showDialog } from './dialogs.js';
import { splitFrontMatter } from './markdown.js';
import { consignaAddress, fetchConsigna, fetchText, MAX_DECODED, readShareHash, shareHash } from './share.js';
import {
  catalogUrl,
  estado,
  findGuide,
  guideExercises,
  guideWorkspaceId,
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
import { sha256 } from './sha.js';
import {
  activeFile,
  exerciseFileName,
  findExercise,
  guideWorkspace,
  newKey,
  practiceId,
  practiceWorkspace,
  type FileEntry,
} from './project.js';
import { editorExtensions } from './editor.js';
import { setExerciseStates } from './tabs.js';
import {
  activate,
  busy,
  canSwitch,
  createFile,
  fileMeta,
  fileStates,
  fileText,
  openWorkspace,
  pendingNotice,
  scheduleSave,
  storage,
  updateWorkspace,
  workspace,
  type FileMeta,
} from './files.js';
import { r } from './ejecucion.js';
import { consigna, consignaMessage, consignaUrl, setConsigna } from './consignaui.js';
import { entregaFooter } from './entregaui.js';
import { pasaConSha } from './probar.js';

export const shareButton = document.getElementById('share') as HTMLButtonElement;

/**
 * Carga lo que trae el fragmento de la URL (§5: un programa de un enlace es
 * de un tercero, así que se ejecuta aislado). Es una edición más: Ctrl+Z
 * vuelve al programa anterior. Después se limpia el fragmento, para que
 * recargar la página no pise lo que el alumno escriba.
 */
export async function applyShareHash() {
  let shared: Awaited<ReturnType<typeof readShareHash>>;
  try {
    shared = await readShareHash(location.hash);
  } catch (e) {
    r.print(`(El enlace está dañado: ${(e as Error).message}.)\n`, 'err');
    history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  if (!shared) return;
  history.replaceState(null, '', location.pathname + location.search);
  // Apunte del curso (§5.1): `#apunte=<slug>&seccion=<ancla>`.
  if (shared.apunte !== undefined) {
    await openApunte(shared.apunte, shared.seccion);
    return;
  }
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

/**
 * Abre directamente un ejercicio o guía del banco desde un enlace del Apunte,
 * sin pasar por la página HTML de la ficha.
 */
export async function openBankRef(ref: ApunteBancoRef) {
  if (ref.clase === 'guia') {
    await openGuide(ref.raiz, ref.id);
    return;
  }
  const mdUrl = ref.ruta ? new URL(ref.ruta, ref.raiz).href : new URL(`consignas/${ref.id}.md`, ref.raiz).href;
  consignaMessage(`Descargando ejercicio ${ref.id}…`);
  r.showTab('consigna');
  try {
    const md = await fetchConsigna(mdUrl, location.href);
    const meta = splitFrontMatter(md).meta;
    const banco = meta.banco || 'enunciados-python';
    const id = meta.id || ref.id;
    const raiz = bankRoot(meta.sitio) ?? bankRoot(ref.raiz);
    const starter = starterFromFicha(md) ?? '';
    await openExercise(banco, id, md, mdUrl, starter, raiz ? { raiz } : {});
  } catch (e) {
    const msg = `No se pudo abrir el ejercicio ${ref.id}: ${(e as Error).message}.`;
    r.print(`(${msg})\n`, 'err');
    consignaMessage(msg, 'consigna-error');
  }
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
      updateWorkspace({ ...workspace, banco: { id: banco, raiz: opts.raiz } });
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
export async function ensureCatalog(raiz: string): Promise<Catalogo> {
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
export async function refreshGuide() {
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
    setExerciseStates(new Map());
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
  setExerciseStates(estados);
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
export async function showGuides(raiz: string | undefined = import.meta.env.VITE_BANCO_URL) {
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
export function resetToInitial() {
  const e = activeFile(workspace).ejercicio;
  if (!e || busy()) return;
  const doc = view.state.doc.toString();
  if (doc === e.inicial) return;
  view.dispatch({ changes: { from: 0, to: doc.length, insert: e.inicial }, userEvent: 'input.reset' });
  r.print('(Se volvió al código inicial del ejercicio. Ctrl+Z trae lo que tenías.)\n', 'note');
}

/** Conecta los enlaces y el botón de compartir. */
export function initGuias() {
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
}
