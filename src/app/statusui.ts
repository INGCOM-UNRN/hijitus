/**
 * Los últimos avisos de la barra de estado (M100). Un clic en la barra (o en
 * «Avisos») abre la lista, con la hora de cada uno; Escape o un clic afuera
 * la cierran. La lista es una región `log`: se le agregan los avisos nuevos
 * sin rehacer los anteriores, así el lector de pantalla lee solo lo nuevo.
 */
import { byId, onStatusLog, statusLog } from './ctx.js';
import type { Aviso } from './statuslog.js';

const NIVEL: Record<Aviso['nivel'], string> = { info: '', warn: 'Advertencia: ', error: 'Error: ' };

const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const liOf = new WeakMap<Aviso, HTMLLIElement>();
const avisoOf = new WeakMap<Element, Aviso>();

function fill(li: HTMLLIElement, a: Aviso) {
  const t = document.createElement('time');
  t.dateTime = new Date(a.hora).toISOString();
  t.textContent = hora(a.hora);
  const nivel = document.createElement('span');
  nivel.className = 'sr-only';
  nivel.textContent = NIVEL[a.nivel];
  const texto = document.createElement('span');
  texto.className = 'status-log-texto';
  texto.textContent = a.texto;
  li.replaceChildren(t, ' ', nivel, texto);
  if (a.veces > 1) {
    const n = document.createElement('span');
    n.className = 'status-log-veces';
    n.textContent = ` (${a.veces} veces)`;
    li.append(n);
  }
  if (a.detalles) {
    const det = a.detalles;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'status-copy-btn';
    b.textContent = 'Copiar detalles';
    b.addEventListener('click', () => {
      void navigator.clipboard?.writeText(det).then(() => {
        b.textContent = 'Copiado';
      });
    });
    li.append(' ', b);
  }
  li.className = `status-log-${a.nivel}`;
  li.dataset.veces = String(a.veces);
}

/** Lleva la lista al historial: saca lo que se fue, actualiza lo repetido y agrega lo nuevo al final. */
function render() {
  const list = byId('status-log-list');
  const present = new Set(statusLog.avisos);
  for (const li of [...list.children]) {
    const a = avisoOf.get(li);
    if (!a || !present.has(a)) li.remove();
  }
  for (const a of statusLog.avisos) {
    let li = liOf.get(a);
    if (!li) {
      li = document.createElement('li');
      liOf.set(a, li);
      avisoOf.set(li, a);
      fill(li, a);
      list.append(li);
    } else if (li.dataset.veces !== String(a.veces)) fill(li, a);
  }
  byId('status-log').classList.toggle('vacio', statusLog.avisos.length === 0);
  if (!byId('status-log').hidden) list.lastElementChild?.scrollIntoView({ block: 'nearest' });
}

function setOpen(open: boolean, focusBack = false) {
  const panel = byId('status-log');
  const toggle = byId('status-log-toggle');
  if (panel.hidden === !open) return;
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) {
    render();
    panel.focus();
  } else if (focusBack) toggle.focus();
}

export function initStatusLog() {
  onStatusLog(render);
  render();
  const panel = byId('status-log');
  byId('status-log-toggle').addEventListener('click', () => setOpen(panel.hidden === true));
  byId('status').addEventListener('click', () => setOpen(panel.hidden === true));
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false, true);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (!panel.hidden && !panel.contains(t) && !byId('status-log-toggle').contains(t) && !byId('status').contains(t)) setOpen(false);
  });
}
