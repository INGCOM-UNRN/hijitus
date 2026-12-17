/**
 * La barra de estado con lugares fijos (M107).
 *
 * A la izquierda, el aviso (`#status`, el último de M100). A la derecha, cada
 * lugar es un botón con su acción:
 *
 * - la sincronización: ✓ al día, los borradores y opacos que hay (lleva al
 *   primero), ✖ un error de sintaxis (lleva a su línea) o ⏸ un programa
 *   grande que no se sincroniza solo (sincroniza);
 * - «Lín 12, Col 5»: Ir a la línea (Ctrl+G);
 * - la sangría del archivo: Configuración;
 * - el modo de ejecución (`#run-mode`, `ejecucion.ts`) y la versión (Acerca de).
 *
 * Nada de esto está dentro de `#status` (`role="status"`): mover el cursor no
 * se anuncia. Los lugares menos importantes se ocultan antes en pantallas
 * angostas (`@container pie`, `style.css`).
 */
import type { EditorView } from '@codemirror/view';
import { allStmts, type Stmt } from '../sync/model.js';
import { askText } from './dialogs.js';
import { fileIndentUnit } from './editor.js';

type Sync =
  | { kind: 'ok'; borradores: number; opacos: number; primero: number | null }
  | { kind: 'error'; line: number }
  | { kind: 'grande' };

const el = {
  sync: () => document.getElementById('sb-sync') as HTMLButtonElement,
  pos: () => document.getElementById('sb-pos') as HTMLButtonElement,
  indent: () => document.getElementById('sb-indent') as HTMLButtonElement,
};

let view: EditorView | null = null;
let actions: { syncNow(): void; prefs(): void; about(): void } | null = null;
let sync: Sync = { kind: 'ok', borradores: 0, opacos: 0, primero: null };

/** Lleva el cursor al principio de la línea `n` (1…) y la muestra. */
export function goToLine(v: EditorView, n: number) {
  const line = v.state.doc.line(Math.max(1, Math.min(v.state.doc.lines, n)));
  v.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
  v.focus();
}

/** Editar › Ir a la línea… (Ctrl+G). Acepta también «línea:columna». */
export async function askGoToLine(v: EditorView) {
  const total = v.state.doc.lines;
  const cur = v.state.doc.lineAt(v.state.selection.main.head).number;
  const text = await askText('Ir a la línea', `Línea (de 1 a ${total}), o línea:columna`, String(cur), (s) =>
    /^\s*\d+\s*(:\s*\d+\s*)?$/.test(s) ? null : 'Escribí un número de línea, por ejemplo 12, o 12:5.', true);
  if (text === null) return;
  const [l, c] = text.split(':').map((x) => Number(x.trim()));
  const line = v.state.doc.line(Math.max(1, Math.min(total, l!)));
  const col = c ? Math.min(line.length, c - 1) : 0;
  v.dispatch({ selection: { anchor: line.from + col }, scrollIntoView: true });
  v.focus();
}

/** El nombre de la sangría: «4 espacios», «2 espacios», «Tabulaciones». */
export function indentName(unit: string): string {
  if (unit.startsWith('\t')) return 'Tabulaciones';
  return unit.length === 1 ? '1 espacio' : `${unit.length} espacios`;
}

/** Línea y columna (1…) del cursor; la columna cuenta caracteres, no unidades UTF-16. */
export function cursorPos(v: EditorView): { line: number; col: number } {
  const head = v.state.selection.main.head;
  const line = v.state.doc.lineAt(head);
  return { line: line.number, col: [...line.text.slice(0, head - line.from)].length + 1 };
}

/** El cursor se movió o cambió el texto. */
export function refreshPos() {
  if (!view) return;
  const { line, col } = cursorPos(view);
  const b = el.pos();
  b.textContent = `Lín ${line}, Col ${col}`;
}

/** La sangría del archivo (al sincronizar y al cambiar de archivo). */
export function refreshIndent() {
  if (!view) return;
  const name = indentName(fileIndentUnit(view.state));
  const b = el.indent();
  b.textContent = name;
  b.setAttribute('aria-label', `Sangría: ${name}. Cambiar la de los archivos nuevos`);
}

/** Cuenta borradores y opacos del programa, y la línea del primero. */
export function contarApartes(body: Stmt[], lineOf: (pos: number) => number): Sync & { kind: 'ok' } {
  let borradores = 0;
  let opacos = 0;
  let primero: number | null = null;
  for (const s of allStmts(body)) {
    if (s.kind !== 'draft' && s.kind !== 'opaque') continue;
    if (s.kind === 'draft') borradores++;
    else opacos++;
    if (s.range && (primero === null || s.range.from < primero)) primero = s.range.from;
  }
  return { kind: 'ok', borradores, opacos, primero: primero === null ? null : lineOf(primero) };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function setSync(s: Sync) {
  sync = s;
  const b = el.sync();
  let text: string;
  let label: string;
  let cls: string;
  if (s.kind === 'error') {
    text = `✖ Error en la línea ${s.line}`;
    label = `Error de sintaxis en la línea ${s.line}: los bloques quedan en solo lectura. Ir a la línea`;
    cls = 'error';
  } else if (s.kind === 'grande') {
    text = '⏸ Bloques en pausa';
    label = 'El programa es grande: los bloques no siguen al texto mientras escribís. Sincronizar ahora';
    cls = 'warn';
  } else if (s.borradores || s.opacos) {
    const partes = [
      ...(s.borradores ? [plural(s.borradores, 'borrador', 'borradores')] : []),
      ...(s.opacos ? [plural(s.opacos, 'opaco', 'opacos')] : []),
    ];
    text = `◌ ${partes.join(' · ')}`;
    label = `Bloques al día, con ${partes.join(' y ')}. Ir al primero (línea ${s.primero})`;
    cls = 'info';
  } else {
    text = '✓ Bloques';
    label = 'Los bloques están al día con el texto';
    cls = 'ok';
  }
  // El texto visible se acorta en pantallas angostas: el ícono queda, el resto es solo para el lector.
  const [ico, ...rest] = text.split(' ');
  const sr = document.createElement('span');
  sr.className = 'sb-lbl';
  sr.textContent = ` ${rest.join(' ')}`;
  b.replaceChildren(ico!, sr);
  b.title = label;
  b.setAttribute('aria-label', label);
  b.className = `sb-item sb-sync ${cls}`;
  b.disabled = s.kind === 'ok' && !s.borradores && !s.opacos;
}

export function initStatusBar(v: EditorView, a: { syncNow(): void; prefs(): void; about(): void }) {
  view = v;
  actions = a;
  el.sync().addEventListener('click', () => {
    if (!view || !actions) return;
    if (sync.kind === 'error') goToLine(view, sync.line);
    else if (sync.kind === 'grande') actions.syncNow();
    else if (sync.primero !== null) goToLine(view, sync.primero);
  });
  el.pos().addEventListener('click', () => view && void askGoToLine(view));
  el.pos().title = 'Ir a la línea (Ctrl+G)';
  el.indent().addEventListener('click', () => actions?.prefs());
  el.indent().title = 'La sangría de este archivo. Clic: la de los archivos nuevos, en Configuración';
  document.getElementById('version')!.addEventListener('click', () => actions?.about());
  setSync(sync);
  refreshPos();
  refreshIndent();
}
