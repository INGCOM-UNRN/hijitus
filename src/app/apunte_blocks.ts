/**
 * Visor de bloques de solo lectura para ejemplos del Apunte.
 *
 * Reutiliza el mismo parser (`ctl.parser`), `toBlocks`, `analyzeScopes` e
 * `IncrementalRenderer` que el editor principal: los bloques del apunte no
 * pueden divergir de los de hijitus.
 */
import * as Blockly from 'blockly/core';
import { IncrementalRenderer } from '../blocks/render.js';
import { toBlocks } from '../sync/toBlocks.js';
import { ctl } from './ctx.js';
import { blocksTheme, theme } from './theme.js';

let activeWs: Blockly.WorkspaceSvg | null = null;

function disposeActive() {
  if (activeWs) {
    activeWs.dispose();
    activeWs = null;
  }
}

/** Muestra un código Python como bloques de solo lectura en un diálogo modal. */
export function showBlocksReadOnly(code: string) {
  const dlg = document.getElementById('apunte-blocks-dialog') as HTMLDialogElement | null;
  const host = document.getElementById('apunte-blocks-host');
  const msg = document.getElementById('apunte-blocks-msg');
  if (!dlg || !host || !msg) return;

  disposeActive();
  host.replaceChildren();
  msg.textContent = '';

  if (!ctl.parser) {
    msg.textContent = 'El analizador de bloques todavía está cargando…';
    if (!dlg.open) dlg.showModal();
    return;
  }

  const tree = ctl.parser.parse(code);
  const { module: mod } = toBlocks(tree, code);

  if (!dlg.open) dlg.showModal();

  const ws = Blockly.inject(host, {
    readOnly: true,
    theme: blocksTheme(theme),
    renderer: 'zelos',
    media: `${import.meta.env.BASE_URL}blockly-media/`,
    zoom: { controls: true, wheel: true, startScale: 0.85 },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  activeWs = ws;

  const renderer = new IncrementalRenderer(ws);
  renderer.render(mod, code);
  ws.scrollCenter();

  dlg.addEventListener('close', disposeActive, { once: true });
}
