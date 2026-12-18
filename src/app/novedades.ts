/**
 * Novedades de la versión (M118).
 * Cuando la versión SemVer cambia respecto de la última visita (`hijitus-version`
 * en `localStorage`, ignorando metadatos de build `+commit`), muestra una sola
 * vez un aviso discreto con un enlace «Qué cambió» que abre las secciones del
 * CHANGELOG renderizadas con `markdown.ts` (sin `innerHTML`).
 */
import { showDialog } from './dialogs.js';
import { renderMarkdown } from './markdown.js';

const KEY = 'hijitus-version';

export interface ChangelogSection {
  version: string;
  heading: string;
  body: string;
}

/** Versión sin metadato de build (`0.2.0+ee795c1` → `0.2.0`). */
export function baseVersion(v: string): string {
  return (v.split('+')[0] ?? v).trim();
}

/** Secciones del CHANGELOG desde `prev` (excluida) hasta la más reciente. */
export function sectionsSince(prev: string, sections: readonly ChangelogSection[]): ChangelogSection[] {
  const prevBase = baseVersion(prev);
  const idx = sections.findIndex((s) => baseVersion(s.version) === prevBase);
  return idx > 0 ? sections.slice(0, idx) : idx === 0 ? [] : sections.slice(0, 3);
}

export function initNovedades() {
  const cur = baseVersion(__HIJITUS_VERSION__);
  let prev: string | null = null;
  try {
    prev = localStorage.getItem(KEY);
    localStorage.setItem(KEY, cur);
  } catch {
    return;
  }
  if (!prev || baseVersion(prev) === cur) return;

  const sections = sectionsSince(prev, __HIJITUS_CHANGELOG__);
  if (!sections.length) return;

  const bar = document.createElement('div');
  bar.id = 'whats-new';
  bar.className = 'whats-new';
  bar.setAttribute('role', 'status');

  const text = document.createElement('span');
  text.textContent = `hijitus se actualizó a ${cur} · `;

  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'whats-new-link';
  link.textContent = 'Qué cambió';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'whats-new-close';
  closeBtn.setAttribute('aria-label', 'Cerrar aviso de actualización');
  closeBtn.textContent = '×';

  const dismiss = () => {
    bar.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      dismiss();
    }
  };

  link.addEventListener('click', () => {
    dismiss();
    const md = sections.map((s) => `${s.heading}\n\n${s.body}`).join('\n\n');
    const wrap = document.createElement('div');
    wrap.className = 'whats-new-body consigna';
    wrap.append(renderMarkdown(md));
    showDialog(`Novedades de hijitus ${cur}`, [wrap]);
  });
  closeBtn.addEventListener('click', dismiss);

  bar.append(text, link, closeBtn);
  document.body.append(bar);
  document.addEventListener('keydown', onKey);
}
