/**
 * La pestaña «Guía» (docs/banco-ejercicios.md §4.1): la lista de ejercicios
 * de una guía, con su estado, o el catálogo completo con filtros. Solo arma
 * el DOM (siempre con `textContent`: el catálogo viene de otro sitio); qué
 * hacer al elegir un ejercicio lo decide `guias.ts`.
 */
import {
  familias,
  filterExercises,
  guideExercises,
  MARCAS,
  siteUrl,
  type CatEjercicio,
  type CatGuia,
  type Catalogo,
  type Estado,
  type Filters,
} from './catalog.js';
import { safeHref } from './markdown.js';

export type GuideMode = 'guia' | 'todos';

export interface GuideView {
  cat: Catalogo | null;
  /** Mensaje en lugar de la lista (descargando, o un error). */
  message?: { text: string; error?: boolean };
  guia: CatGuia | null;
  mode: GuideMode;
  filters: Filters;
  /** Id del ejercicio del archivo activo. */
  activeId: string | null;
  estados: Map<string, Estado>;
}

export interface GuideHandlers {
  open(e: CatEjercicio): void;
  setMode(m: GuideMode): void;
  setFilters(f: Filters): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function link(href: string | null, text: string, id?: string): HTMLElement {
  const safe = href ? safeHref(href) : null;
  if (!safe) return el('span', text);
  const a = el('a', text);
  a.href = safe;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (id) a.id = id;
  return a;
}

const minutos = (n: number) => (n ? `~${n} min` : '');

export function renderGuide(root: HTMLElement, v: GuideView, h: GuideHandlers): void {
  const parts: HTMLElement[] = [];
  const { cat } = v;
  const head = el('header', undefined, 'guia-cabecera');
  if (cat && v.guia && v.mode === 'guia') {
    const lista = guideExercises(cat, v.guia);
    head.append(el('h2', v.guia.nombre));
    const info = el('p', [`${lista.length} ${lista.length === 1 ? 'ejercicio' : 'ejercicios'}`, minutos(v.guia.minutos)].filter(Boolean).join(' · '), 'guia-info');
    head.append(info);
    if (v.guia.pagina) {
      const p = el('p', undefined, 'guia-enlaces');
      p.append(link(siteUrl(cat.raiz, v.guia.pagina), 'Ver la guía en el sitio', 'guia-sitio'));
      head.append(p);
    }
  } else if (cat) {
    head.append(el('h2', 'Todos los ejercicios'));
    head.append(el('p', cat.titulo, 'guia-info'));
  }
  if (cat && v.guia) {
    const b = el('button', v.mode === 'guia' ? 'Todos los ejercicios' : 'Volver a la guía', 'guia-modo');
    b.type = 'button';
    b.id = 'guia-modo';
    b.addEventListener('click', () => h.setMode(v.mode === 'guia' ? 'todos' : 'guia'));
    head.append(b);
  }
  if (cat) parts.push(head);

  if (v.message) {
    parts.push(el('p', v.message.text, v.message.error ? 'guia-error' : 'guia-vacia'));
    root.replaceChildren(...parts);
    return;
  }
  if (!cat) {
    root.replaceChildren(el('p', 'Este proyecto no sigue una guía. Abrí una desde el sitio del banco («▶ Trabajar en hijitus») o desde Archivo › Guías.', 'guia-vacia'));
    return;
  }

  let lista: CatEjercicio[];
  if (v.mode === 'guia' && v.guia) lista = guideExercises(cat, v.guia);
  else {
    lista = filterExercises(cat, v.filters);
    parts.push(filtersRow(cat, v.filters, h));
  }

  const ul = el('ul', undefined, 'guia-lista');
  ul.setAttribute('aria-label', v.mode === 'guia' && v.guia ? `Ejercicios de ${v.guia.nombre}` : 'Ejercicios');
  for (const e of lista) {
    const li = el('li');
    if (e.hijitus) {
      const st = MARCAS[v.estados.get(e.id) ?? 'nuevo'];
      const b = el('button', undefined, 'guia-ej');
      b.type = 'button';
      b.dataset.ejercicio = e.id;
      const marca = el('span', st.marca, 'marca');
      marca.setAttribute('aria-hidden', 'true');
      const sr = el('span', ` (${st.texto})`, 'sr-only');
      b.append(marca, el('span', e.titulo, 'titulo'), sr);
      if (e.minutos) b.append(el('span', minutos(e.minutos), 'min'));
      if (e.id === v.activeId) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => h.open(e));
      li.append(b);
    } else {
      li.className = 'guia-solo-sitio';
      li.append(link(e.pagina ? siteUrl(cat.raiz, e.pagina) : null, e.titulo), el('span', ' (se resuelve en el sitio)', 'min'));
    }
    ul.append(li);
  }
  if (!lista.length) parts.push(el('p', 'No hay ejercicios con esos filtros.', 'guia-vacia'));
  else parts.push(ul);
  parts.push(el('p', Object.values(MARCAS).map((m) => `${m.marca} ${m.texto}`).join(' · '), 'guia-leyenda'));
  root.replaceChildren(...parts);
}

function filtersRow(cat: Catalogo, f: Filters, h: GuideHandlers): HTMLElement {
  const row = el('div', undefined, 'guia-filtros');
  const select = (key: keyof Filters, label: string, options: [string, string][]) => {
    if (!options.length) return;
    const l = el('label', `${label} `);
    const s = el('select');
    s.id = `guia-filtro-${key}`;
    s.append(new Option('Todos', ''));
    for (const [v, t] of options) s.append(new Option(t, v));
    s.value = f[key] ?? '';
    s.addEventListener('change', () => {
      const next: Filters = { ...f };
      if (s.value) next[key] = s.value;
      else delete next[key];
      h.setFilters(next);
    });
    l.append(s);
    row.append(l);
  };
  select('unidad', 'Unidad', cat.unidades.map((u) => [u.id, u.titulo]));
  const temas = cat.temas.filter((t) => !f.unidad || t.unidad === f.unidad);
  select('tema', 'Tema', temas.map((t) => [t.id, t.titulo]));
  const fams = familias(cat);
  if (fams.length > 1) select('familia', 'Familia', fams.map((x) => [x, x]));
  return row;
}
