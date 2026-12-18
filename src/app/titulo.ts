/**
 * Título e ícono de la pestaña del navegador (M108).
 * Muestra el archivo activo, el proyecto y el estado (ejecutando, en pausa,
 * esperando entrada o sin guardar). Con la pestaña en segundo plano, un
 * `input()` marca también el ícono con un punto.
 */
import type { RunState } from './run.js';
import { hasPendingSave, workspace } from './files.js';

const DEFAULT_TITLE = 'hijitus — Python ↔ bloques';

let runState: RunState = 'loading';
let iconLink: HTMLLinkElement | null = null;
let originalIcon = 'data:,';
let dotIcon: string | undefined;

function makeDotIcon(): string {
  if (dotIcon) return dotIcon;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.beginPath();
    ctx.arc(16, 16, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  dotIcon = c.toDataURL('image/png');
  return dotIcon;
}

function prefix(): string {
  if (runState === 'input') return '⌨ ';
  if (runState === 'paused') return '⏸ ';
  if (runState === 'running') return '▶ ';
  if (hasPendingSave()) return '● ';
  return '';
}

export function refreshTitle() {
  const file = workspace?.archivos.find((f) => f.clave === workspace.activo);
  if (!file) {
    document.title = DEFAULT_TITLE;
    return;
  }
  document.title = `${prefix()}${file.nombre} — ${workspace.nombre} · hijitus`;
}

function refreshIcon() {
  if (!iconLink) return;
  const next = runState === 'input' && document.hidden ? makeDotIcon() : originalIcon;
  if (iconLink.getAttribute('href') !== next) iconLink.setAttribute('href', next);
}

export function setTitleRunState(s: RunState) {
  runState = s;
  refreshTitle();
  refreshIcon();
}

export function initTitulo() {
  iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (iconLink) originalIcon = iconLink.getAttribute('href') ?? 'data:,';
  document.addEventListener('visibilitychange', refreshIcon);
  refreshTitle();
  refreshIcon();
}
