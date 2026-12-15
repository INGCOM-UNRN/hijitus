/**
 * Comandos del editor de texto que trabajan por sentencia (M51–M53, M55, M60).
 *
 * Son puros: reciben el texto y el modelo con sus rangos (el del último
 * parseo) y devuelven cambios con la forma de una transacción de CodeMirror,
 * que `editor.ts` aplica (`applyTextEdit`) en un solo paso de deshacer. La
 * sincronización hacia los bloques es la de siempre; la reconciliación conserva los IDs de lo que
 * se movió o pasó a borrador (`reconcile.ts`).
 */
import { DRAFT_PREFIX, draftLine } from '../sync/generate.js';
import { col, logicalLines } from '../sync/lint.js';
import { childBodies, isCode, type Module, type Stmt } from '../sync/model.js';
import { stringInteriorLines } from '../sync/print.js';
import { ownsWholeLines } from '../sync/refactor.js';

export interface Change {
  from: number;
  to: number;
  insert: string;
}

/** Un comando: los cambios, dónde queda la selección y a qué línea pasa cada línea que se movió. */
export interface Edit {
  changes: Change[];
  anchor: number;
  head: number;
  /**
   * Para cada línea (desde 1) de adentro de un tramo reemplazado, `[vieja, nueva]`:
   * así los breakpoints acompañan a su línea. Las de afuera se trasladan solas.
   */
  lineMap: [number, number][];
}

/** Líneas del texto, numeradas desde 1 como en CodeMirror. */
export class Lines {
  private readonly starts: number[] = [0];

  constructor(readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') this.starts.push(i + 1);
  }

  get count(): number {
    return this.starts.length;
  }

  /** Número de la línea que contiene `pos`. */
  lineAt(pos: number): number {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  from(n: number): number {
    return this.starts[n - 1]!;
  }

  /** Fin de la línea `n`, sin el salto. */
  to(n: number): number {
    return n < this.starts.length ? this.starts[n]! - 1 : this.text.length;
  }

  line(n: number): string {
    return this.text.slice(this.from(n), this.to(n));
  }

  slice(first: number, last: number): string[] {
    const out: string[] = [];
    for (let n = first; n <= last; n++) out.push(this.line(n));
    return out;
  }
}

interface Span {
  first: number;
  last: number;
}

function spanOf(L: Lines, s: Stmt): Span | null {
  if (!s.range) return null;
  return { first: L.lineAt(s.range.from), last: L.lineAt(Math.max(s.range.from, s.range.to - 1)) };
}

const leading = (l: string) => /^[ \t]*/.exec(l)![0];

/** Sentencias hermanas que toca un rango de líneas, con el cuerpo que las contiene. */
export interface Located {
  stmts: Stmt[];
  body: Stmt[];
  /** La sentencia compuesta dueña de `body` (null en el módulo). */
  parent: Stmt | null;
  /** Índice de `body` entre los cuerpos de `parent` (if / elif / else…). */
  bodyIndex: number;
}

/**
 * Las sentencias del cuerpo más profundo que cubren las líneas `a`–`b`. Si
 * todas caen dentro del cuerpo de una sola sentencia (y no tocan su
 * cabecera), se baja a ese cuerpo.
 */
export function stmtsAt(m: Module, L: Lines, a: number, b: number): Located | null {
  const visit = (body: Stmt[], parent: Stmt | null, bodyIndex: number): Located | null => {
    const hits = body.filter((s) => {
      const sp = spanOf(L, s);
      return sp !== null && sp.first <= b && sp.last >= a;
    });
    if (!hits.length) return null;
    if (hits.length === 1) {
      const s = hits[0]!;
      const bodies = childBodies(s);
      for (let k = 0; k < bodies.length; k++) {
        const spans = bodies[k]!.map((x) => spanOf(L, x)).filter((x): x is Span => x !== null);
        if (!spans.length) continue;
        if (a >= spans[0]!.first && b <= spans[spans.length - 1]!.last) {
          const inner = visit(bodies[k]!, s, k);
          if (inner) return inner;
        }
      }
    }
    return { stmts: hits, body, parent, bodyIndex };
  };
  return visit(m.body, null, 0);
}

/** Líneas `a`–`b` de una selección (un final al principio de una línea no la incluye). */
function selectedLines(L: Lines, from: number, to: number): [number, number] {
  const a = L.lineAt(from);
  let b = L.lineAt(to);
  if (to > from && b > a && to === L.from(b)) b--;
  return [a, b];
}

// ------------------------------------------------------------------ M51: borrador

/** Las líneas de una sentencia como borrador, con el prefijo en su columna (§2.5). */
function toDraft(lines: string[]): string[] {
  const ind = leading(lines[0]!);
  const interior = stringInteriorLines(lines.join('\n'));
  return lines.map((l, k) => {
    // El contenido de un string multilínea va tal cual detrás del prefijo.
    if (interior[k]) return ind + draftLine(l);
    if (!l.trim()) return ind + DRAFT_PREFIX;
    return ind + draftLine(l.startsWith(ind) ? l.slice(ind.length) : l.trimStart());
  });
}

/** Las líneas de un borrador como código, en la columna del prefijo. */
function fromDraft(lines: string[]): string[] {
  const ind = leading(lines[0]!);
  const codes = lines.map((l) => l.slice(leading(l).length).replace(/^# \[borrador\](?: |$)/, ''));
  const interior = stringInteriorLines(codes.join('\n'));
  return codes.map((c, k) => (interior[k] || c === '' ? c : ind + c));
}

/**
 * Ctrl+Shift+/ (M51): las sentencias seleccionadas pasan a borrador; si ya lo
 * son todas, vuelven a ser código. Si un cuerpo queda sin código, lleva `...`,
 * como cuando se deshabilita su último bloque en el lienzo.
 */
export function toggleDraft(text: string, m: Module, from: number, to: number): Edit | null {
  const L = new Lines(text);
  const [a, b] = selectedLines(L, from, to);
  const loc = stmtsAt(m, L, a, b);
  if (!loc) return null;
  const undo = loc.stmts.every((s) => s.kind === 'draft');
  // Dos sentencias en una misma línea (`a = 1; b = 2`) se convierten juntas: un solo cambio por línea.
  let lastLine = 0;
  const targets = (undo ? loc.stmts : loc.stmts.filter((s) => s.kind !== 'draft')).filter((s) => {
    const sp = spanOf(L, s)!;
    if (sp.first <= lastLine) return false;
    lastLine = sp.last;
    return true;
  });
  if (!targets.length) return null;
  const needsEllipsis = !undo && loc.parent !== null && !loc.body.some((s) => isCode(s) && !targets.includes(s));
  const changes: Change[] = [];
  const lineMap: [number, number][] = [];
  let shift = 0;
  targets.forEach((s, i) => {
    const sp = spanOf(L, s)!;
    const lines = L.slice(sp.first, sp.last);
    let out = undo ? fromDraft(lines) : toDraft(lines);
    if (needsEllipsis && i === 0) {
      out = [leading(lines[0]!) + '...', ...out];
      shift = 1;
    }
    for (let n = sp.first; n <= sp.last; n++) lineMap.push([n, n + shift]);
    changes.push({ from: L.from(sp.first), to: L.to(sp.last), insert: out.join('\n') });
  });
  const first = spanOf(L, targets[0]!)!;
  const last = spanOf(L, targets[targets.length - 1]!)!;
  // La selección abarca las líneas convertidas (en el texto nuevo).
  const next = applyChanges(text, changes);
  const N = new Lines(next);
  return { changes, anchor: N.from(first.first + shift), head: N.to(last.last + shift), lineMap };
}

/**
 * Borrador por líneas, sin el modelo (cuando el texto tiene un error de
 * sintaxis y los rangos del último parseo no valen): las líneas
 * seleccionadas pasan a borrador en la columna de la menos sangrada, o
 * vuelven si ya lo son todas.
 */
export function toggleDraftLines(text: string, from: number, to: number): Edit {
  const L = new Lines(text);
  const [a, b] = selectedLines(L, from, to);
  const lines = L.slice(a, b);
  const isDraft = (l: string) => /^[ \t]*# \[borrador\](?: |$)/.test(l);
  const filled = lines.filter((l) => l.trim());
  let out: string[];
  if (filled.length && filled.every(isDraft)) out = lines.map((l) => (l.trim() ? leading(l) + l.slice(leading(l).length).replace(/^# \[borrador\](?: |$)/, '') : l));
  else {
    const ind = filled.map(leading).reduce((x, y) => (y.length < x.length ? y : x), filled[0] ? leading(filled[0]) : '');
    out = lines.map((l) => (!l.trim() ? ind + DRAFT_PREFIX : l.startsWith(ind) ? ind + draftLine(l.slice(ind.length)) : ind + draftLine(l.trimStart())));
  }
  const changes = [{ from: L.from(a), to: L.to(b), insert: out.join('\n') }];
  const N = new Lines(applyChanges(text, changes));
  return { changes, anchor: N.from(a), head: N.to(b), lineMap: range(a, b).map((n): [number, number] => [n, n]) };
}

export function applyChanges(text: string, changes: readonly Change[]): string {
  let out = text;
  for (const c of [...changes].sort((x, y) => y.from - x.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

// ------------------------------------------------------------------ M52, M53: mover y duplicar

/** La sentencia compuesta cuya primera línea es `line`, si la hay. */
function compoundAt(m: Module, L: Lines, line: number): (Located & { stmt: Stmt; span: Span }) | null {
  const loc = stmtsAt(m, L, line, line);
  if (!loc || loc.stmts.length !== 1) return null;
  const s = loc.stmts[0]!;
  const sp = spanOf(L, s);
  if (!sp || sp.first !== line || childBodies(s).length === 0) return null;
  return { ...loc, stmt: s, span: sp };
}

/** Re-sangra las líneas de una sentencia de `from` a `to` (sin tocar el interior de los strings). */
function reindent(lines: string[], from: string, to: string): string[] {
  const interior = stringInteriorLines(lines.join('\n'));
  return lines.map((l, k) => (interior[k] ? l : !l.trim() ? '' : l.startsWith(from) ? to + l.slice(from.length) : l));
}

function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let n = a; n <= b; n++) out.push(n);
  return out;
}

/**
 * Alt+↑/↓ sobre la cabecera de una sentencia compuesta (M52): la mueve con su
 * cuerpo, intercambiándola con la hermana vecina. En el borde de un cuerpo
 * sale de la sentencia que la contiene y se re-sangra a su nivel. Devuelve
 * null si `pos` no está en una cabecera (ahí rige el movimiento por línea) y
 * un `Edit` sin cambios si no hay adónde moverla.
 */
export function moveStmt(text: string, m: Module, pos: number, dir: 1 | -1): Edit | null {
  const L = new Lines(text);
  const line = L.lineAt(pos);
  const c = compoundAt(m, L, line);
  if (!c) return null;
  const column = pos - L.from(line);
  const stay: Edit = { changes: [], anchor: pos, head: pos, lineMap: [] };
  const i = c.body.indexOf(c.stmt);
  const sibling = c.body[i + dir];
  const sp = c.span;
  if (sibling?.range) {
    const [x, y] = dir === 1 ? [sp, spanOf(L, sibling)!] : [spanOf(L, sibling)!, sp];
    // y sube por encima de x; las líneas entre las dos quedan en el medio.
    const out = [...L.slice(y.first, y.last), ...L.slice(x.last + 1, y.first - 1), ...L.slice(x.first, x.last)];
    const ylen = y.last - y.first + 1;
    const gap = y.first - x.last - 1;
    const lineMap: [number, number][] = [
      ...range(y.first, y.last).map((n): [number, number] => [n, x.first + n - y.first]),
      ...range(x.last + 1, y.first - 1).map((n): [number, number] => [n, x.first + ylen + n - x.last - 1]),
      ...range(x.first, x.last).map((n): [number, number] => [n, x.first + ylen + gap + n - x.first]),
    ];
    const newFirst = lineMap.find(([o]) => o === sp.first)![1];
    return finish(text, [{ from: L.from(x.first), to: L.to(y.last), insert: out.join('\n') }], newFirst, column, lineMap);
  }
  const p = c.parent;
  if (!p) return stay;
  const P = spanOf(L, p);
  if (!P) return stay;
  const nBodies = childBodies(p).length;
  const own = L.slice(sp.first, sp.last);
  const sInd = leading(own[0]!);
  const pInd = leading(L.line(P.first));
  const moved = reindent(own, sInd, pInd);
  const emptied = !c.body.some((s) => s !== c.stmt && isCode(s));
  const filler = emptied ? [sInd + '...'] : [];
  if (dir === 1) {
    // Última de su cuerpo: sale después de la sentencia que la contiene.
    if (c.bodyIndex !== nBodies - 1 || P.last !== sp.last) return stay;
    const before = L.slice(P.first, sp.first - 1);
    const out = [...before, ...filler, ...moved];
    const newFirst = P.first + before.length + filler.length;
    const lineMap: [number, number][] = [
      ...range(P.first, sp.first - 1).map((n): [number, number] => [n, n]),
      ...range(sp.first, sp.last).map((n): [number, number] => [n, newFirst + n - sp.first]),
    ];
    return finish(text, [{ from: L.from(P.first), to: L.to(sp.last), insert: out.join('\n') }], newFirst, column - sInd.length + pInd.length, lineMap);
  }
  // Primera de su cuerpo: sale antes de la cabecera de la sentencia que la contiene.
  if (c.bodyIndex !== 0) return stay;
  const header = L.slice(P.first, sp.first - 1);
  const out = [...moved, ...header, ...filler];
  const len = sp.last - sp.first + 1;
  const lineMap: [number, number][] = [
    ...range(sp.first, sp.last).map((n): [number, number] => [n, P.first + n - sp.first]),
    ...range(P.first, sp.first - 1).map((n): [number, number] => [n, n + len]),
  ];
  return finish(text, [{ from: L.from(P.first), to: L.to(sp.last), insert: out.join('\n') }], P.first, column - sInd.length + pInd.length, lineMap);
}

function finish(text: string, changes: Change[], line: number, column: number, lineMap: [number, number][]): Edit {
  const N = new Lines(applyChanges(text, changes));
  const pos = Math.min(N.from(line) + Math.max(0, column), N.to(line));
  return { changes, anchor: pos, head: pos, lineMap };
}

/** Alt+Shift+↓ sobre la cabecera de una sentencia compuesta (M53): la duplica con su cuerpo, debajo. */
export function duplicateStmt(text: string, m: Module, pos: number): Edit | null {
  const L = new Lines(text);
  const line = L.lineAt(pos);
  const c = compoundAt(m, L, line);
  if (!c) return null;
  const lines = L.slice(c.span.first, c.span.last);
  const at = L.to(c.span.last);
  return finish(text, [{ from: at, to: at, insert: '\n' + lines.join('\n') }], c.span.last + 1, pos - L.from(line), []);
}

// ------------------------------------------------------------------ M55: sangría mezclada

/** ¿Las sangrías del programa mezclan tabulaciones y espacios? (comentarios y continuaciones no cuentan). */
export function mixedIndent(text: string): boolean {
  let tabs = false;
  let spaces = false;
  for (const l of logicalLines(text)) {
    if (l.indent.includes('\t')) tabs = true;
    if (l.indent.includes(' ')) spaces = true;
  }
  return tabs && spaces;
}

/**
 * La sangría de cada línea lógica, como nivel × `unit` (M55). Los niveles
 * salen de la pila del tokenizador de CPython (tabs a múltiplos de 8). Las
 * continuaciones y el interior de los strings no se tocan; un comentario en
 * línea propia toma el nivel de la línea de código vecina con su misma columna.
 */
export function normalizeIndent(text: string, unit: string): string {
  const logical = logicalLines(text);
  const stack = [0];
  const levels: { start: number; indent: string; c8: number; level: number }[] = [];
  for (const l of logical) {
    const c = col(l.indent, 8);
    if (c > stack[stack.length - 1]!) stack.push(c);
    else while (stack.length > 1 && stack[stack.length - 1]! > c) stack.pop();
    levels.push({ start: l.start, indent: l.indent, c8: c, level: stack.length - 1 });
  }
  const edits: Change[] = levels.map((l) => ({ from: l.start, to: l.start + l.indent.length, insert: unit.repeat(l.level) }));
  // Comentarios en línea propia, entre líneas lógicas.
  const L = new Lines(text);
  const inside = (pos: number) => logical.some((l) => pos >= l.start && pos <= l.end);
  for (let n = 1; n <= L.count; n++) {
    const s = L.line(n);
    if (!s.trimStart().startsWith('#') || inside(L.from(n))) continue;
    const ind = leading(s);
    const c = col(ind, 8);
    const at = L.from(n);
    const next = levels.find((l) => l.start > at);
    const prev = [...levels].reverse().find((l) => l.start < at);
    const level = next?.c8 === c ? next.level : prev?.c8 === c ? prev.level : null;
    if (level !== null) edits.push({ from: at, to: at + ind.length, insert: unit.repeat(level) });
  }
  return applyChanges(text, edits);
}

// ------------------------------------------------------------------ M60: pegar re-sangrando

/** Lo que el texto pegado deja en su primera línea: el comentario de un `:` final no cuenta. */
const opensBlock = (l: string) => /:\s*(#.*)?$/.test(l);

/**
 * Re-sangra el código pegado (M60): su primera línea queda en `target` y las
 * demás conservan su nivel relativo, en la unidad del archivo (`unit`). Las
 * líneas de adentro de un string multilínea no se tocan. Si el texto se
 * copió desde la mitad de una línea (la primera no tiene sangría y las demás
 * sí), el nivel base sale de la línea siguiente.
 */
export function reindentPaste(pasted: string, target: string, unit: string): string {
  const text = pasted.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const interior = stringInteriorLines(text);
  const code = lines.map((l, k) => !interior[k] && l.trim() !== '');
  const width = (l: string) => col(leading(l), 8);
  const others = lines.filter((l, k) => k > 0 && code[k]).map(width);
  const firstBare = code[0] && leading(lines[0]!) === '' && others.length > 0;
  // La unidad de lo pegado: la menor diferencia entre sus niveles (con uno solo, 4).
  const levelsIn = [...new Set(firstBare ? others : lines.filter((_, k) => code[k]).map(width))].sort((x, y) => x - y);
  const diffs = levelsIn.slice(1).map((w, k) => w - levelsIn[k]!);
  const u = diffs.length ? Math.min(...diffs) : Math.max(1, Math.min(4, levelsIn[0] || 4));
  let base: number;
  if (firstBare) {
    // La línea siguiente es el cuerpo de la primera (si abre un bloque) o su hermana.
    base = opensBlock(lines[0]!) ? Math.max(0, others[0]! - u) : others[0]!;
  } else {
    const all = lines.filter((_, k) => code[k]).map(width);
    base = all.length ? Math.min(...all) : 0;
  }
  return lines
    .map((l, k) => {
      if (interior[k]) return l;
      if (!code[k]) return k === 0 ? target : '';
      const w = k === 0 && firstBare ? base : width(l);
      const rel = Math.max(0, w - base);
      return target + unit.repeat(Math.floor(rel / u)) + ' '.repeat(rel % u) + l.slice(leading(l).length);
    })
    .join('\n');
}

/**
 * Sangría para pegar en una línea en blanco: la de la línea de código
 * anterior, más un nivel si esa línea abre un bloque.
 */
export function indentForBlankLine(text: string, line: number, unit: string): string {
  const L = new Lines(text);
  for (let n = line - 1; n >= 1; n--) {
    const s = L.line(n);
    if (!s.trim() || s.trimStart().startsWith('#')) continue;
    return leading(s) + (opensBlock(s) ? unit : '');
  }
  return '';
}


// ------------------------------------------------------------------ M65, M66: envolver y desenvolver

/** Las sentencias compuestas en las que se puede envolver (M65). */
export const WRAPPERS = ['if', 'for', 'while', 'def', 'try'] as const;
export type Wrapper = (typeof WRAPPERS)[number];

/** Una sentencia del modelo por su ID, con el cuerpo que la contiene. */
export function findStmt(m: Module, id: string): { stmt: Stmt; body: Stmt[]; index: number } | null {
  const visit = (body: Stmt[]): { stmt: Stmt; body: Stmt[]; index: number } | null => {
    for (let i = 0; i < body.length; i++) {
      const s = body[i]!;
      if (s.id === id) return { stmt: s, body, index: i };
      for (const c of childBodies(s)) {
        const r = visit(c);
        if (r) return r;
      }
    }
    return null;
  };
  return visit(m.body);
}

/** ¿El tramo de líneas `sp` es solo de estas sentencias? (con `;` puede compartir línea con otra). */
function ownsLines(L: Lines, body: Stmt[], i: number, j: number, sp: Span): boolean {
  const prev = body[i - 1] && spanOf(L, body[i - 1]!);
  const next = body[j + 1] && spanOf(L, body[j + 1]!);
  return (!prev || prev.last < sp.first) && (!next || next.first > sp.last) && ownsWholeLines(L.text, L, body[i]!, body[j]!, sp.first, sp.last);
}

/** Agrega `unit` al principio de cada línea con algo (no al interior de los strings). */
function indentBy(lines: string[], unit: string): string[] {
  const interior = stringInteriorLines(lines.join('\n'));
  return lines.map((l, k) => (interior[k] || !l.trim() ? l : unit + l));
}

/**
 * Envolver en… (M65): la sentencia `id` y las `count - 1` que la siguen en su
 * cuerpo pasan a ser el cuerpo de un if, for, while, def o try nuevo. La
 * condición o el iterable quedan como hueco `___`, seleccionado. Devuelve null
 * si la sentencia no se puede envolver (no está, o comparte la línea con otra).
 */
export function wrapStmts(text: string, m: Module, id: string, count: number, kind: Wrapper, unit: string): Edit | null {
  const L = new Lines(text);
  const f = findStmt(m, id);
  if (!f) return null;
  const last = Math.min(f.body.length, f.index + Math.max(1, count)) - 1;
  const a = spanOf(L, f.stmt);
  const b = spanOf(L, f.body[last]!);
  if (!a || !b) return null;
  const sp = { first: a.first, last: b.last };
  if (!ownsLines(L, f.body, f.index, last, sp)) return null;
  const lines = L.slice(sp.first, sp.last);
  const ind = leading(lines[0]!);
  const header = { if: 'if ___:', for: 'for x in ___:', while: 'while ___:', def: 'def funcion():', try: 'try:' }[kind];
  const out = [ind + header, ...indentBy(lines, unit)];
  // Solo comentarios o borradores: el cuerpo nuevo necesita una sentencia.
  if (!f.body.slice(f.index, last + 1).some(isCode)) out.push(ind + unit + '...');
  if (kind === 'try') out.push(`${ind}except ___:`, `${ind}${unit}...`);
  const changes = [{ from: L.from(sp.first), to: L.to(sp.last), insert: out.join('\n') }];
  const lineMap = range(sp.first, sp.last).map((n): [number, number] => [n, n + 1]);
  // Selecciona el hueco (o el nombre de la función) para escribir encima.
  const N = new Lines(applyChanges(text, changes));
  const holeLine = kind === 'try' ? out.length - 2 + sp.first : sp.first;
  const hl = N.line(holeLine);
  const word = kind === 'def' ? 'funcion' : '___';
  const at = N.from(holeLine) + hl.indexOf(word);
  return { changes, anchor: at, head: at + word.length, lineMap };
}

/** La palabra de la sentencia que se puede desenvolver, o null (M66). */
export function unwrappable(s: Stmt): 'if' | 'for' | 'while' | 'try' | null {
  switch (s.kind) {
    case 'if':
      return s.clauses.length === 1 && s.orelse === null ? 'if' : null;
    case 'for':
    case 'while':
      return s.kind;
    case 'try':
      return s.handlers.length === 0 && s.orelse === null ? 'try' : null;
    default:
      return null;
  }
}

/**
 * Desenvolver (M66): quita la cabecera de un if sin elif ni else, un for, un
 * while o un try sin except, y deja su cuerpo (y el del finally) un nivel más
 * afuera. El comentario de la cabecera queda como línea propia.
 */
export function unwrapStmt(text: string, m: Module, id: string): Edit | null {
  const L = new Lines(text);
  const f = findStmt(m, id);
  if (!f || !unwrappable(f.stmt)) return null;
  const s = f.stmt;
  const sp = spanOf(L, s);
  if (!sp || !ownsLines(L, f.body, f.index, f.index, sp)) return null;
  const ind = leading(L.line(sp.first));
  const out: string[] = [];
  const lineMap: [number, number][] = [];
  if (s.trailing) out.push(ind + s.trailing);
  for (const body of childBodies(s)) {
    const spans = body.map((x) => spanOf(L, x)).filter((x): x is Span => x !== null);
    if (!spans.length) continue;
    const first = spans[0]!.first;
    const last = spans[spans.length - 1]!.last;
    // Un cuerpo en la línea de la cabecera (`if a: b = 3`) no se separa de ella.
    if (first <= sp.first) return null;
    const lines = L.slice(first, last);
    for (let n = first; n <= last; n++) lineMap.push([n, sp.first + out.length + n - first]);
    out.push(...reindent(lines, leading(lines[0]!), ind));
  }
  if (!out.length) out.push(ind + '...');
  const changes = [{ from: L.from(sp.first), to: L.to(sp.last), insert: out.join('\n') }];
  return finish(text, changes, sp.first, ind.length, lineMap);
}
