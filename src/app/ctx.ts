/**
 * Lo que comparten los módulos de la interfaz (M17): la vista del texto, el
 * lienzo, la sincronización y los paneles. `main.ts` los crea y los pone acá
 * con `provide`; los módulos los importan como enlaces vivos (`import { view }`)
 * y los usan recién cuando corre su código, nunca al cargarse.
 */
import type * as Blockly from 'blockly/core';
import type { EditorView } from '@codemirror/view';
import type { StatusPart, SyncController } from './sync/controller.js';
import type { Dock } from './dock.js';
import { StatusLog } from './statuslog.js';

export let view: EditorView;
export let ws: Blockly.WorkspaceSvg;
export let ctl: SyncController;
export let dock: Dock;

/** Registra las piezas compartidas a medida que `main.ts` las crea. */
export function provide(c: { view?: EditorView; ws?: Blockly.WorkspaceSvg; ctl?: SyncController; dock?: Dock }) {
  if (c.view) view = c.view;
  if (c.ws) ws = c.ws;
  if (c.ctl) ctl = c.ctl;
  if (c.dock) dock = c.dock;
}

export const byId = (id: string) => document.getElementById(id)!;

export type { StatusPart };

/** Los últimos avisos de la barra (M100); `statusui.ts` los muestra. */
export const statusLog = new StatusLog();
let logChanged: (() => void) | null = null;

/** Quién se entera cuando el historial de avisos cambia (uno solo: la lista de `statusui.ts`). */
export function onStatusLog(f: () => void) {
  logChanged = f;
}

/**
 * La barra de estado: cada parte en su `<span>` (nunca HTML). Queda en el
 * historial (M100); `rutina` es lo que la sincronización informa a cada tecla.
 */
export function status(parts: StatusPart[], opts: { rutina?: boolean; detalles?: string } = {}) {
  if (statusLog.push(parts, Date.now(), opts.rutina, opts.detalles)) logChanged?.();
  const nodes: Node[] = parts.map((p) => {
    const s = document.createElement('span');
    s.textContent = p.text;
    if (p.cls) s.className = p.cls;
    return s;
  });
  if (opts.detalles) {
    const det = opts.detalles;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'status-copy-btn';
    b.textContent = 'Copiar detalles';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      void navigator.clipboard?.writeText(det).then(() => {
        b.textContent = 'Copiado';
      });
    });
    nodes.push(document.createTextNode(' '), b);
  }
  byId('status').replaceChildren(...nodes);
}
