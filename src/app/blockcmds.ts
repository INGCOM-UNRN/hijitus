/**
 * Los menús de los bloques (M17): renombrar una variable en su ámbito (§1.5),
 * envolver y desenvolver (M65, M66) y extraer a una función (M67).
 */
import type * as Blockly from 'blockly/core';
import { setNameServices, setStmtServices, type MenuItem } from '../blocks/defs.js';
import { stmtIdOf } from './sync/controller.js';
import { ctl, view, ws } from './ctx.js';
import { ask, askText } from './dialogs.js';
import { findStmt, unwrappable, unwrapStmt, WRAPPERS, wrapStmts, type Edit, type Wrapper } from './textcmds.js';
import { badIdentifier } from './names.js';
import { MODULE_SCOPE, visibleNames } from '../sync/scope.js';
import { extractFunction } from '../sync/refactor.js';
import { applyTextEdit, fileIndentUnit } from './editor.js';

/** La sentencia conocida (del último parseo) más cercana que contiene a `b`. */
function knownStmt(b: Blockly.Block | null): string | null {
  for (let x = b; x; x = x.getParent()) {
    const id = stmtIdOf(x.id);
    if (ctl.scopes.scopeOf.has(id)) return id;
  }
  return null;
}

/**
 * Renombrar `from` en su ámbito visto desde la sentencia `at` (§1.5), desde el
 * menú de un bloque o con F2 en el texto (M59). Pide el nombre nuevo y, si
 * choca con otro nombre visible, confirmación. Un solo paso de deshacer.
 */
export async function renameVariable(at: string | null, from: string): Promise<boolean> {
  const to = await askText(`Renombrar «${from}»`, 'Nombre nuevo (solo en su ámbito):', from, (v) => badIdentifier(v));
  if (!to || to === from) return false;
  const visible = at ? visibleNames(ctl.scopes, at) : [...(ctl.scopes.names.get(MODULE_SCOPE) ?? [])];
  if (visible.includes(to)) {
    const p = document.createElement('p');
    p.textContent = `Ya hay un «${to}» visible desde acá. Si seguís, las dos variables pasan a ser la misma y el programa puede cambiar lo que hace.`;
    if (!(await ask(`«${to}» ya existe`, [p], 'Renombrar igual'))) return false;
  }
  ctl.rename(at, from, to);
  return true;
}

// ------------------------------------------------------------------ envolver y desenvolver (M65, M66)

const WRAP_LABELS: Record<Wrapper, string> = {
  if: 'if ___:',
  for: 'for x in ___:',
  while: 'while ___:',
  def: 'def funcion():',
  try: 'try: … except ___:',
};

/** Envolver en… (M65): elige la construcción y cuántas sentencias, y las envuelve en un paso de deshacer. */
async function wrapBlock(id: string) {
  const m0 = ctl.modelForText();
  const f0 = m0 && findStmt(m0, id);
  if (!f0) return;
  const kind = document.createElement('select');
  kind.id = 'wrap-kind';
  for (const k of WRAPPERS) kind.add(new Option(WRAP_LABELS[k], k));
  const count = document.createElement('input');
  count.id = 'wrap-count';
  count.type = 'number';
  count.min = '1';
  count.max = String(f0.body.length - f0.index);
  count.value = '1';
  const label = (text: string, field: HTMLElement) => {
    const l = document.createElement('label');
    l.append(text, field);
    return l;
  };
  queueMicrotask(() => kind.focus());
  let edit: Edit | null = null;
  const ok = await ask('Envolver en…', [label('Construcción', kind), label('Cuántas sentencias (esta y las que siguen)', count)], 'Envolver', () => {
    const m = ctl.modelForText();
    if (!m) return 'El texto tiene errores o se está sincronizando: probá de nuevo en un momento.';
    edit = wrapStmts(view.state.doc.toString(), m, id, Number(count.value) || 1, kind.value as Wrapper, fileIndentUnit(view.state));
    return edit ? null : 'No se puede: la sentencia comparte la línea con otra (;).';
  });
  if (ok && edit) applyTextEdit(edit, 'input.envolver');
}

/** Extraer a una función (M67): el nombre y cuántas sentencias; un paso de deshacer. */
async function extractBlock(id: string) {
  const m0 = ctl.modelForText();
  const f0 = m0 && findStmt(m0, id);
  if (!f0) return;
  const field = (id: string, type: string, value: string) => {
    const i = document.createElement('input');
    i.id = id;
    i.type = type;
    i.value = value;
    i.autocomplete = 'off';
    i.spellcheck = false;
    return i;
  };
  const name = field('extract-name', 'text', 'nueva_funcion');
  const count = field('extract-count', 'number', '1');
  count.min = '1';
  count.max = String(f0.body.length - f0.index);
  const label = (text: string, f: HTMLElement) => {
    const l = document.createElement('label');
    l.append(text, f);
    return l;
  };
  queueMicrotask(() => {
    name.focus();
    name.select();
  });
  let edit: Edit | null = null;
  const ok = await ask('Extraer a una función', [label('Nombre', name), label('Cuántas sentencias (esta y las que siguen)', count)], 'Extraer', () => {
    const n = name.value.trim();
    const bad = badIdentifier(n);
    if (bad) return bad;
    const m = ctl.modelForText();
    if (!m) return 'El texto tiene errores o se está sincronizando: probá de nuevo en un momento.';
    const r = extractFunction(view.state.doc.toString(), m, id, Number(count.value) || 1, n, fileIndentUnit(view.state), ctl.opaqueBindings);
    if (!r.ok) return r.error;
    edit = r.edit;
    return null;
  });
  if (ok && edit) applyTextEdit(edit, 'input.extraer');
}

/** Quitar el if, for, while o try conservando el cuerpo (M66). */
function unwrapBlock(id: string) {
  const m = ctl.modelForText();
  const e = m && unwrapStmt(view.state.doc.toString(), m, id);
  if (e) applyTextEdit(e, 'input.desenvolver');
}

/** Conecta los menús de los bloques. */
export function initBlockCmds() {
  setNameServices({
    visible(b) {
      const id = knownStmt(b);
      return id ? visibleNames(ctl.scopes, id) : [...(ctl.scopes.names.get(MODULE_SCOPE) ?? [])].sort();
    },
    rename(b, from) {
      void renameVariable(knownStmt(b), from);
    },
  });

  setStmtServices((b): MenuItem[] => {
    if (!b.isEnabled() || ws.isReadOnly()) return [];
    const m = ctl.modelForText();
    const f = m && findStmt(m, b.id);
    if (!f) return [];
    const items: MenuItem[] = [
      { text: 'Envolver en…', enabled: true, callback: () => void wrapBlock(b.id) },
      { text: 'Extraer a una función…', enabled: true, callback: () => void extractBlock(b.id) },
    ];
    const w = unwrappable(f.stmt);
    if (w) items.push({ text: `Quitar el ${w} (conservar el cuerpo)`, enabled: true, callback: () => unwrapBlock(b.id) });
    return items;
  });
}
