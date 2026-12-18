/**
 * Barra de actividad, a la izquierda, como la de VS Code.
 *
 * - Explorador muestra u oculta los archivos del proyecto (`tabs.ts`), y
 *   Proyectos abre la lista de proyectos.
 * - Un botón por panel: si está cerrado lo abre; si se ve, lo cierra; si está
 *   abierto pero detrás de otra pestaña, lo trae al frente. `aria-pressed`
 *   dice si está abierto. Los que no tienen sentido ahora (la guía sin guía,
 *   los que oculta el modo proyector) no aparecen.
 * - Abajo, Configuración (el diálogo de `prefsui.ts`).
 *
 * Es una barra de herramientas vertical: un solo botón alcanzable con Tab, y
 * las flechas (y Inicio/Fin) recorren los demás.
 *
 * En pantalla angosta (M111, menos de 40rem) se ve un panel por vez
 * (`dock.setCompact`) y la barra pasa abajo, horizontal, como la de una
 * aplicación del teléfono: cada botón pasa a su panel.
 */
import { dock } from './ctx.js';
import type { PanelId } from './docklayout.js';
import { showPrefs } from './prefsui.js';
import { ariaKeyShortcut } from './shortcuts.js';
import { setExplorerCompact } from './tabs.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Trazos de 24×24 (sin relleno), uno por ícono. */
const ICONOS: Record<string, string> = {
  explorador: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5',
  proyectos: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  configuracion:
    'M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6 M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  editor: 'M9 7l-5 5 5 5 M15 7l5 5-5 5',
  bloques: 'M4 4h8v3h2v-3h6v6H4z M4 14h12v6H4z',
  terminal: 'M3 5h18v14H3z M7 10l3 2-3 2 M12 15h5',
  apunte: 'M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2a2 2 0 0 0 2 2h14',
  guia: 'M9 6h11 M9 12h11 M9 18h11 M4 6h1 M4 12h1 M4 18h1',
  consigna: 'M6 3h9l4 4v14H6z M9 11h7 M9 15h7',
  casos: 'M4 12l5 5L20 6',
  vars: 'M4 8l6 8 M10 8l-6 8 M13 10h7 M13 14h7',
  lienzo: 'M4 4h16v11H4z M8 20l4-5 4 5',
  esquema: 'M5 5h6 M8 5v14 M8 12h9 M8 19h9',
  historial: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M12 7v5l3 2',
};

function icono(nombre: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ab-ico');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONOS[nombre] ?? '');
  svg.append(path);
  return svg;
}

const list = () => document.querySelector<HTMLElement>('#activity-bar .ab-list')!;
const buttons = () => [...list().querySelectorAll<HTMLButtonElement>('.ab-btn')].filter((b) => !b.hidden);

/** Lógica del botón de un panel en la barra de actividad (también desde Ctrl+J, M113). */
export function togglePanel(id: PanelId) {
  // En pantalla angosta (M111), un panel por vez: el botón pasa a él y nunca lo cierra.
  if (dock.isCompact()) dock.show(id);
  // Con un panel maximizado (M109), elegir otro lo maximiza a él.
  else if (dock.maximized() !== null && !dock.isShown(id)) dock.maximize(id);
  else if (!dock.isOpen(id) || !dock.isShown(id)) dock.show(id);
  else dock.close(id);
}

const PANEL_SHORTCUT: Partial<Record<PanelId, string>> = {
  terminal: 'Ctrl+J',
};

const insignias = new Map<PanelId, { texto: string; etiqueta: string }>();

/** Muestra o quita la insignia sobre el ícono de un panel en la barra de actividad (M115). */
export function setInsignia(id: PanelId, texto: string | null, etiqueta = '') {
  if (!texto) insignias.delete(id);
  else insignias.set(id, { texto, etiqueta });
  applyInsignia(id);
}

function applyInsignia(id: PanelId) {
  const b = document.getElementById(`ab-${id}`) as HTMLButtonElement | null;
  if (!b) return;
  const title = b.dataset.title ?? '';
  const lbl = b.querySelector<HTMLElement>('.ab-lbl');
  const badge = b.querySelector<HTMLElement>('.ab-badge');
  const ins = insignias.get(id);
  if (lbl) lbl.textContent = ins?.etiqueta ? `${title}, ${ins.etiqueta}` : title;
  if (badge) {
    badge.hidden = !ins;
    const isDot = ins?.texto === '•';
    badge.classList.toggle('ab-badge-dot', isDot);
    badge.textContent = ins && !isDot ? ins.texto : '';
  }
  const open = dock.isOpen(id);
  const front = open && dock.isShown(id);
  const sc = PANEL_SHORTCUT[id];
  b.title = `${title}${ins?.etiqueta ? ` (${ins.etiqueta})` : ''}: ${!open ? 'abrir' : front ? 'cerrar' : 'traer al frente'}${sc ? ` (${sc})` : ''}`;
  if (sc) b.setAttribute('aria-keyshortcuts', ariaKeyShortcut(sc));
}

/** Un botón por panel. */
function panelButton(id: PanelId, title: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ab-btn';
  b.id = `ab-${id}`;
  b.dataset.panel = id;
  b.dataset.title = title;
  b.append(icono(id));
  const sr = document.createElement('span');
  sr.className = 'sr-only ab-lbl';
  sr.textContent = title;
  b.append(sr);
  const badge = document.createElement('span');
  badge.className = 'ab-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.hidden = true;
  b.append(badge);
  b.addEventListener('click', () => togglePanel(id));
  return b;
}

/** `aria-pressed`, el título y si se ve cada botón, según el dock. */
function refresh() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#ab-panels .ab-btn')) {
    const id = b.dataset.panel as PanelId;
    const open = dock.isOpen(id);
    const front = open && dock.isShown(id);
    b.hidden = !dock.isAvailable(id);
    b.setAttribute('aria-pressed', String(open));
    b.classList.toggle('al-frente', front);
    applyInsignia(id);
  }
  // El que se alcanza con Tab sigue siendo uno solo, y visible.
  const all = buttons();
  if (!all.some((x) => x.tabIndex === 0)) all[0]!.tabIndex = 0;
}

export function initActividad() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#activity-bar [data-icono]')) b.prepend(icono(b.dataset.icono!));
  const panels = document.getElementById('ab-panels')!;
  panels.append(...dock.panels().map((p) => panelButton(p.id, p.title)));
  for (const b of list().querySelectorAll<HTMLButtonElement>('.ab-btn')) b.tabIndex = -1;
  document.getElementById('explorer-toggle')!.tabIndex = 0;
  document.getElementById('ab-config')!.addEventListener('click', () => void showPrefs());

  // Barra de herramientas vertical: flechas, Inicio y Fin.
  list().addEventListener('keydown', (e) => {
    const all = buttons();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const to =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? (i + 1) % all.length
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? (i - 1 + all.length) % all.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? all.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    for (const b of all) b.tabIndex = -1;
    all[to]!.tabIndex = 0;
    all[to]!.focus();
  });
  list().addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains('ab-btn')) return;
    for (const b of buttons()) b.tabIndex = b === t ? 0 : -1;
  });

  dock.subscribe(refresh);
  // M111: un panel por vez en pantalla angosta. `compacto` en el body acomoda la barra y la de herramientas.
  const angosta = matchMedia('(max-width: 40rem)');
  const compacto = () => {
    document.body.classList.toggle('compacto', angosta.matches);
    list().setAttribute('aria-orientation', angosta.matches ? 'horizontal' : 'vertical');
    dock.setCompact(angosta.matches);
    setExplorerCompact(angosta.matches);
  };
  angosta.addEventListener('change', compacto);
  compacto();
  dock.subscribe(() => {
    const m = dock.maximized();
    if (m === 'editor' || m === 'bloques') ultimaVistaDeCodigo = m;
  });
  refresh();
}

/** En pantalla angosta, la última vista del código que se usó (texto o bloques), para volver a ella en una pausa. */
let ultimaVistaDeCodigo: 'editor' | 'bloques' = 'editor';

/** M111: en una pausa, en pantalla angosta, se muestra el código (donde está la línea detenida). */
export function mostrarCodigoEnPausa() {
  if (!dock.isCompact()) return;
  const m = dock.maximized();
  if (m !== 'editor' && m !== 'bloques') dock.show(ultimaVistaDeCodigo);
}
