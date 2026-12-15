/**
 * El lienzo con el teclado (M17): los huecos (Tab, M54), escribir en un hueco
 * (doble clic o Enter, M64) y F12 sobre un nombre (M57).
 */
import * as Blockly from 'blockly/core';
import { HOLE } from './reserved';
import { syntaxTree } from '@codemirror/language';
import { stmtIdOf } from './sync/controller.js';
import { byId, ctl, view, ws } from './ctx.js';
import { parseHoleExpr } from './hueco.js';
import { goToDefinition, NAME_FIELD } from './editor.js';

/**
 * Huecos del lienzo (M54): entradas de valor vacías y nombres `___` de los
 * bloques habilitados, en orden de lectura. Son los que el texto emite como `___`.
 */
function canvasHoles(): { node: Blockly.IFocusableNode; block: number }[] {
  const out: { node: Blockly.IFocusableNode; block: number }[] = [];
  let k = 0;
  for (const top of ws.getTopBlocks(true)) {
    for (const b of top.getDescendants(true)) {
      k++;
      if (!b.isEnabled() || b.getInheritedDisabled() || b.isInsertionMarker()) continue;
      for (const input of b.inputList) {
        // Solo los campos de nombres (`NAME`, `T0`…): un string que dice "___" no es un hueco.
        for (const f of input.fieldRow) if (f.getValue() === HOLE && /^(NAME|T\d+)$/.test(f.name ?? '')) out.push({ node: f, block: k });
        if (input.type === Blockly.inputs.inputTypes.VALUE && input.connection && !input.connection.targetBlock())
          out.push({ node: input.connection as Blockly.RenderedConnection, block: k });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ escribir en un hueco (M64)

/** ¿`c` es un hueco de valor vacío de un bloque habilitado? */
function isEmptyHole(c: unknown): c is Blockly.RenderedConnection {
  if (!(c instanceof Blockly.RenderedConnection) || c.type !== Blockly.ConnectionType.INPUT_VALUE || c.targetBlock()) return false;
  const b = c.getSourceBlock();
  return !b.isInFlyout && b.isEnabled() && !b.getInheritedDisabled() && !b.isInsertionMarker();
}

/** El hueco vacío bajo el punto `p` del lienzo (en coordenadas del workspace), si hay. */
function holeAtPoint(p: Blockly.utils.Coordinate): Blockly.RenderedConnection | null {
  let best: Blockly.RenderedConnection | null = null;
  let bestD = Infinity;
  for (const b of ws.getAllBlocks(false)) {
    for (const input of b.inputList) {
      const c = input.connection;
      if (!isEmptyHole(c)) continue;
      // La conexión está en el borde izquierdo del hueco, a media altura (zelos).
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      if (dx < -6 || dx > 48 || Math.abs(dy) > 20) continue;
      const d = Math.abs(dx - 16) + Math.abs(dy);
      if (d < bestD) [best, bestD] = [c, d];
    }
  }
  return best;
}

const holeEditor = document.createElement('div');
holeEditor.id = 'hole-editor';
holeEditor.hidden = true;
const holeInput = document.createElement('input');
holeInput.id = 'hole-input';
holeInput.type = 'text';
holeInput.autocomplete = 'off';
holeInput.spellcheck = false;
holeInput.setAttribute('aria-label', 'Expresión para el hueco (Enter la pone, Esc cancela)');
const holeError = document.createElement('div');
holeError.id = 'hole-error';
holeError.setAttribute('role', 'alert');
holeEditor.append(holeInput, holeError);
let holeTarget: Blockly.RenderedConnection | null = null;

function closeHoleEditor(refocus: boolean) {
  if (holeEditor.hidden) return;
  holeEditor.hidden = true;
  const c = holeTarget;
  holeTarget = null;
  if (refocus && c && !c.getSourceBlock().isDisposed()) Blockly.getFocusManager().focusNode(c);
}

/** Abre el editor chico sobre el hueco `c` (doble clic o Enter). */
function openHoleEditor(c: Blockly.RenderedConnection) {
  if (ws.isReadOnly() || !ctl.parser) return;
  holeTarget = c;
  const at = Blockly.utils.svgMath.wsToScreenCoordinates(ws, new Blockly.utils.Coordinate(c.x, c.y));
  holeEditor.style.left = `${Math.max(0, at.x)}px`;
  holeEditor.style.top = `${Math.max(0, at.y - 14)}px`;
  holeInput.value = '';
  holeError.textContent = '';
  holeEditor.hidden = false;
  holeInput.focus();
}

/** Orden de lectura del bloque que tiene el foco (el dueño, si es un campo o una conexión). */
function focusedOrder(node: Blockly.IFocusableNode | null): number {
  const owner =
    node instanceof Blockly.BlockSvg
      ? node
      : node instanceof Blockly.Field || node instanceof Blockly.RenderedConnection
        ? (node.getSourceBlock() as Blockly.BlockSvg | null)
        : null;
  if (!owner) return 0;
  let k = 0;
  for (const top of ws.getTopBlocks(true))
    for (const b of top.getDescendants(true)) {
      k++;
      if (b === owner) return k;
    }
  return 0;
}

/** Registra los atajos y los eventos (después de crear el lienzo: lo registrado después va primero). */
export function initCanvasKeys() {
  document.body.append(holeEditor);
  holeInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeHoleEditor(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const c = holeTarget;
      if (!c || !isEmptyHole(c)) return closeHoleEditor(false);
      const r = parseHoleExpr(holeInput.value, ctl.parser!, ctl.newId);
      if (!r.ok) {
        holeError.textContent = r.error;
        return;
      }
      // Un solo grupo de eventos: la sincronización lo vuelve un solo cambio del texto (un paso de deshacer).
      Blockly.Events.setGroup(true);
      let nb: Blockly.BlockSvg;
      try {
        nb = Blockly.serialization.blocks.append(r.state as Blockly.serialization.blocks.State, ws) as Blockly.BlockSvg;
        c.connect(nb.outputConnection!);
      } finally {
        Blockly.Events.setGroup(false);
      }
      holeTarget = null;
      holeEditor.hidden = true;
      Blockly.getFocusManager().focusNode(nb);
    }
  });
  holeInput.addEventListener('input', () => (holeError.textContent = ''));
  // Al salir del campo se cierra; si para entonces se volvió a abrir (Esc y Enter seguidos), no.
  holeInput.addEventListener('blur', () => setTimeout(() => document.activeElement !== holeInput && closeHoleEditor(false)));
  ws.addChangeListener((e: Blockly.Events.Abstract) => {
    if (e.type === Blockly.Events.VIEWPORT_CHANGE) closeHoleEditor(false);
  });

  byId('blocks').addEventListener('dblclick', (e) => {
    const p = Blockly.utils.svgMath.screenToWsCoordinates(ws, new Blockly.utils.Coordinate(e.clientX, e.clientY));
    const c = holeAtPoint(p);
    if (!c) return;
    e.preventDefault();
    openHoleEditor(c);
  });

  Blockly.ShortcutRegistry.registry.register(
    {
      name: 'hijitus-escribir-hueco',
      preconditionFn: (w) => !w.isReadOnly() && !w.isFlyout && isEmptyHole(Blockly.getFocusManager().getFocusedNode()),
      callback: () => {
        const c = Blockly.getFocusManager().getFocusedNode();
        if (!isEmptyHole(c)) return false;
        openHoleEditor(c);
        return true;
      },
      keyCodes: [Blockly.utils.KeyCodes.ENTER],
      // Antes que perform_action: lo registrado después va primero.
      allowCollision: true,
    },
    true,
  );

  // Tab / Shift+Tab en el lienzo (M54): el hueco siguiente o anterior. Sin huecos, Tab sale del lienzo, como siempre.
  for (const back of [false, true]) {
    const { TAB, SHIFT } = Blockly.utils.KeyCodes;
    Blockly.ShortcutRegistry.registry.register({
      name: back ? 'hijitus-hueco-anterior' : 'hijitus-hueco-siguiente',
      preconditionFn: (w) => !w.isReadOnly() && !w.isFlyout,
      callback: (_w, e) => {
        const holes = canvasHoles();
        if (!holes.length) return false;
        const fm = Blockly.getFocusManager();
        const cur = fm.getFocusedNode();
        // Por el elemento: el nodo con el foco no siempre es el mismo objeto que `input.connection`.
        const curEl = cur?.getFocusableElement();
        const i = curEl ? holes.findIndex((h) => h.node.getFocusableElement() === curEl) : -1;
        let next: (typeof holes)[number];
        if (i >= 0) next = holes[(i + (back ? -1 : 1) + holes.length) % holes.length]!;
        else {
          const at = focusedOrder(cur);
          next = back ? ([...holes].reverse().find((h) => h.block <= at) ?? holes[holes.length - 1]!) : (holes.find((h) => h.block >= at) ?? holes[0]!);
        }
        e.preventDefault();
        fm.focusNode(next.node);
        // Blockly trae el bloque al frente en el cuadro siguiente moviendo su SVG, y el
        // elemento movido pierde el foco: con Tab apretado seguido, el foco se iba a <body>.
        const el = next.node.getFocusableElement();
        // Este cuadro se pide después que el de Blockly, así que corre después.
        requestAnimationFrame(() => {
          if (document.activeElement !== el && el.isConnected && fm.getFocusedNode() === next.node) el.focus();
        });
        return true;
      },
      keyCodes: [back ? Blockly.ShortcutRegistry.registry.createSerializedKey(TAB, [SHIFT]) : TAB],
    });
  }

  // F12 en el lienzo (M57): sobre un campo con un nombre (o un bloque de variable), a su definición.
  Blockly.ShortcutRegistry.registry.register({
    name: 'hijitus-definicion',
    preconditionFn: (w) => !w.isFlyout,
    callback: () => {
      const n = Blockly.getFocusManager().getFocusedNode();
      let field: Blockly.Field | null = n instanceof Blockly.Field ? n : null;
      if (n instanceof Blockly.BlockSvg && n.type === 'py_name') field = n.getField('NAME');
      if (!field?.name || !NAME_FIELD.test(field.name)) return false;
      const name = String(field.getValue());
      const s = ctl.parsed.get(stmtIdOf(field.getSourceBlock()!.id));
      if (!s?.range || ctl.sync.texto !== 'al-dia') return false;
      // La aparición de ese nombre en el texto de la sentencia.
      let pos = -1;
      syntaxTree(view.state).iterate({
        from: s.range.from,
        to: s.range.to,
        enter: (x) => {
          if (pos < 0 && x.name === 'VariableName' && view.state.sliceDoc(x.from, x.to) === name) pos = x.from;
          return pos < 0;
        },
      });
      return pos >= 0 && goToDefinition(pos, true);
    },
    keyCodes: [Blockly.utils.KeyCodes.F12],
  });
}
