/**
 * Paleta de comandos (M96): Ctrl+Shift+P (o F1) abre una lista filtrable con
 * todas las acciones de los menús, con su atajo. Se arma desde los mismos
 * `Menu` que la barra (`menus.ts`), así nunca se desalinean.
 *
 * Patrón `combobox` de ARIA: el foco queda en el campo de búsqueda; ↑/↓
 * recorren las opciones (`aria-activedescendant`), Enter ejecuta y Escape
 * cierra. Una acción deshabilitada se ve deshabilitada y no se ejecuta.
 *
 * `commandList` y `filterCommands` son puras (se prueban en Node); el
 * diálogo se crea la primera vez que se abre.
 */
import type { Menu, MenuItem } from './menubar.js';

export type Item = Exclude<MenuItem, 'sep'>;

export interface Command {
  /** El menú donde está («Archivo»). */
  menu: string;
  item: Item;
}

/** Todas las acciones de los menús, en el orden de los menús. */
export function commandList(menus: readonly Menu[], skip: (it: Item) => boolean = () => false): Command[] {
  return menus.flatMap((m) => m.items.flatMap((it) => (it === 'sep' || skip(it) ? [] : [{ menu: m.label, item: it }])));
}

/** Minúsculas y sin tildes: «Ejecución» se encuentra con «ejecucion». */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Los comandos que tienen todas las palabras de `query` (en su nombre, su
 * menú o su atajo), sin importar mayúsculas ni tildes. Primero los que
 * empiezan con la búsqueda, después los que tienen palabras que empiezan con
 * cada una, y al final el resto; dentro de cada grupo, en el orden de los menús.
 */
export function filterCommands(cmds: readonly Command[], query: string): Command[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...cmds];
  const scored: { c: Command; score: number; i: number }[] = [];
  cmds.forEach((c, i) => {
    const label = normalize(c.item.label);
    const hay = `${normalize(c.menu)} ${label} ${normalize(c.item.shortcut ?? '')}`;
    if (!words.every((w) => hay.includes(w))) return;
    const starts = (w: string) => hay.split(/[\s›…./()+-]+/).some((x) => x.startsWith(w));
    const score = label.startsWith(words.join(' ')) ? 0 : words.every(starts) ? 1 : 2;
    scored.push({ c, score, i });
  });
  return scored.sort((a, b) => a.score - b.score || a.i - b.i).map((x) => x.c);
}

// ------------------------------------------------------------------ el diálogo

let dialog: HTMLDialogElement | null = null;
let input: HTMLInputElement;
let list: HTMLUListElement;
let live: HTMLElement;
let all: Command[] = [];
let fileItems: Command[] = [];
let mode: 'commands' | 'files' = 'commands';
let shown: Command[] = [];
let active = 0;
let returnFocus: HTMLElement | null = null;

const enabled = (c: Command) => !c.item.enabled || c.item.enabled();

function build(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.id = 'cmd-palette';
  d.className = 'cmd-palette';
  d.setAttribute('aria-label', 'Paleta de comandos');
  input = document.createElement('input');
  input.id = 'cmd-input';
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'Buscá un comando…';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', 'Buscar un comando');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'cmd-list');
  input.setAttribute('aria-autocomplete', 'list');
  list = document.createElement('ul');
  list.id = 'cmd-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Comandos');
  live = document.createElement('p');
  live.id = 'cmd-live';
  live.className = 'cmd-live';
  live.setAttribute('aria-live', 'polite');
  d.append(input, list, live);

  input.addEventListener('input', () => render(0));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      if (shown.length) setActive(Math.max(0, Math.min(shown.length - 1, active + (e.key === 'PageDown' ? 8 : -8))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(active);
    }
  });
  list.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]');
    if (li) run(Number(li.dataset.i));
  });
  list.addEventListener('pointermove', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]');
    if (li && Number(li.dataset.i) !== active) setActive(Number(li.dataset.i));
  });
  // El clic en la lista no le saca el foco al campo.
  list.addEventListener('mousedown', (e) => e.preventDefault());
  // Escape: el foco vuelve a donde estaba.
  d.addEventListener('close', () => {
    const back = returnFocus;
    returnFocus = null;
    back?.focus();
  });
  // Un clic fuera del recuadro (en el fondo) cierra.
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  return d;
}

function setActive(i: number) {
  const opts = list.children;
  opts[active]?.setAttribute('aria-selected', 'false');
  active = i;
  const li = opts[active] as HTMLElement | undefined;
  if (!li) {
    input.removeAttribute('aria-activedescendant');
    return;
  }
  li.setAttribute('aria-selected', 'true');
  input.setAttribute('aria-activedescendant', li.id);
  li.scrollIntoView({ block: 'nearest' });
}

function render(sel: number) {
  const isCmd = mode === 'commands' || input.value.startsWith('>');
  const source = isCmd ? all : fileItems;
  const query = mode === 'files' && isCmd ? input.value.slice(1) : input.value;
  shown = filterCommands(source, query);
  list.replaceChildren(
    ...shown.map((c, i) => {
      const li = document.createElement('li');
      li.id = `cmd-opt-${i}`;
      li.dataset.i = String(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      if (!enabled(c)) li.setAttribute('aria-disabled', 'true');
      if (c.item.checked) li.setAttribute('aria-checked', String(c.item.checked()));
      const menu = document.createElement('span');
      menu.className = 'cmd-menu';
      menu.textContent = `${c.menu} › `;
      const label = document.createElement('span');
      label.className = 'cmd-label';
      label.textContent = c.item.label;
      li.append(menu, label);
      if (c.item.shortcut) {
        const k = document.createElement('span');
        k.className = 'menu-key';
        k.textContent = c.item.shortcut;
        li.append(k);
      }
      return li;
    }),
  );
  active = 0;
  setActive(Math.min(sel, Math.max(0, shown.length - 1)));
  const singular = isCmd ? 'comando' : 'resultado';
  const plural = isCmd ? 'comandos' : 'resultados';
  live.textContent = shown.length ? `${shown.length} ${shown.length === 1 ? singular : plural}` : isCmd ? 'Ningún comando coincide.' : 'Ningún archivo o proyecto coincide.';
}

function run(i: number) {
  const c = shown[i];
  if (!c) return;
  if (!enabled(c)) {
    live.textContent = `«${c.item.label}» no está disponible ahora.`;
    return;
  }
  // El foco vuelve antes de la acción, como en los menús: si abre un diálogo, ese se queda con el foco.
  const back = returnFocus;
  returnFocus = null;
  dialog!.close();
  back?.focus();
  c.item.action();
}

/** Abre la paleta con las acciones de `menus` (el estado de cada una se lee al abrir). */
export function openPalette(menus: readonly Menu[], skip?: (it: Item) => boolean) {
  dialog ??= build();
  if (dialog.open) return;
  returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  mode = 'commands';
  all = commandList(menus, skip);
  fileItems = [];
  dialog.setAttribute('aria-label', 'Paleta de comandos');
  input.placeholder = 'Buscá un comando…';
  input.setAttribute('aria-label', 'Buscar un comando');
  input.value = '';
  render(0);
  dialog.showModal();
  input.focus();
}

/** M117: abre la paleta en modo archivos y proyectos (escribir `>` pasa a los comandos). */
export function openQuickOpen(files: readonly Command[], menus: readonly Menu[], skip?: (it: Item) => boolean) {
  dialog ??= build();
  if (dialog.open) return;
  returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  mode = 'files';
  fileItems = [...files];
  all = commandList(menus, skip);
  dialog.setAttribute('aria-label', 'Abrir rápido');
  input.placeholder = 'Abrir archivo o proyecto… (escribí > para comandos)';
  input.setAttribute('aria-label', 'Buscar un archivo o proyecto');
  input.value = '';
  render(0);
  dialog.showModal();
  input.focus();
}
