/**
 * Nombres en el texto por ámbito (M57 ir a la definición, M58 apariciones,
 * M59 renombrar con F2). Puro: el árbol de Lezer del editor dice dónde hay un
 * nombre de variable (no en strings ni comentarios), el modelo dice en qué
 * sentencia está y `scope.ts` en qué ámbito está ligado (§1.5).
 *
 * Las comprensiones y las lambdas tienen su propio ámbito, que el modelo no
 * ve: se resuelven acá con el árbol.
 */
import type { SyntaxNode, Tree } from '@lezer/common';
import type { Stmt } from '../sync/model.js';
import { bindingScope, definitionSite, MODULE_SCOPE, type ScopeInfo } from '../sync/scope.js';

export interface NameRef {
  from: number;
  to: number;
  name: string;
}

/** Lo que hace falta para ubicar un nombre: el texto, su árbol, las sentencias (en preorden) y los ámbitos. */
export interface NameContext {
  text: string;
  tree: Tree;
  stmts: readonly Stmt[];
  info: ScopeInfo;
}

/** Ámbito de los nombres que no están ligados en el programa (`print`, un nombre mal escrito). */
export const FREE = '<libre>';

const ref = (text: string, n: { from: number; to: number }): NameRef => ({ from: n.from, to: n.to, name: text.slice(n.from, n.to) });

/** El nombre de variable en `pos` o justo antes. */
export function nameAt(c: NameContext, pos: number): NameRef | null {
  for (const side of [1, -1] as const) {
    const n = c.tree.resolveInner(pos, side);
    if (n.name === 'VariableName') return ref(c.text, n);
  }
  return null;
}

const COMPREHENSION = /ComprehensionExpression$/;

/** ¿`n` es un parámetro (y no su valor por defecto) de la lista `n.parent`? */
function isParamName(n: SyntaxNode): boolean {
  return n.parent?.name === 'ParamList' && n.prevSibling?.name !== 'AssignOp';
}

/**
 * La comprensión o lambda que contiene a `n` y liga su nombre, si hay una,
 * con el nodo que lo liga. El primer iterable de una comprensión se evalúa
 * afuera: un nombre ahí no es de la comprensión.
 */
function localBinder(c: NameContext, n: SyntaxNode, name: string): { scope: SyntaxNode; site: SyntaxNode } | null {
  for (let p = n.parent; p; p = p.parent) {
    if (COMPREHENSION.test(p.name)) {
      let site: SyntaxNode | null = null;
      let firstIter: SyntaxNode | null = null;
      let state: 'antes' | 'destinos' | 'iterable' | 'resto' = 'antes';
      for (let k = p.firstChild; k; k = k.nextSibling) {
        if (k.name === 'for') state = 'destinos';
        else if (k.name === 'in') state = firstIter ? 'resto' : 'iterable';
        else if (state === 'destinos' && k.name === 'VariableName' && c.text.slice(k.from, k.to) === name) site ??= k;
        else if (state === 'iterable' && !firstIter) firstIter = k;
      }
      const outside = firstIter && n.from >= firstIter.from && n.to <= firstIter.to;
      if (site && !outside) return { scope: p, site };
    } else if (p.name === 'LambdaExpression') {
      const params = p.getChild('ParamList');
      if (params && n.from >= params.from && n.to <= params.to && isParamName(n)) return { scope: p, site: n };
      for (let k = params?.firstChild; k; k = k.nextSibling)
        if (k.name === 'VariableName' && isParamName(k) && c.text.slice(k.from, k.to) === name) return { scope: p, site: k };
    }
  }
  return null;
}

/** La sentencia más interna que contiene `pos`. */
export function stmtAt(stmts: readonly Stmt[], pos: number): Stmt | null {
  let best: Stmt | null = null;
  for (const s of stmts) if (s.range && s.range.from <= pos && pos <= s.range.to) best = s;
  return best;
}

/**
 * Ámbito del nombre `r`: el ID de su función o `<módulo>` (como `bindingScope`),
 * `FREE` si no está ligado, o una clave propia para una comprensión o lambda.
 * null si no está en ninguna sentencia conocida (un borrador, por ejemplo).
 */
export function scopeKey(c: NameContext, r: NameRef): string | null {
  const n = c.tree.resolveInner(r.from, 1);
  const local = localBinder(c, n, r.name);
  if (local) return `${local.scope.name}@${local.scope.from}`;
  const s = stmtAt(c.stmts, r.from);
  if (!s) return null;
  // Un parámetro es del ámbito de su función (su valor por defecto, del de afuera).
  if (s.kind === 'def' && isParamName(n) && n.parent?.parent?.name === 'FunctionDefinition') return s.id;
  return bindingScope(c.info, s.id, r.name) ?? FREE;
}

/**
 * M83: el frame donde vive el nombre, según el ámbito que lo liga: `<módulo>`
 * (como lo llama el inspector) o el nombre de la función. Nada para los
 * nombres libres (`print`) ni los de una comprensión o una lambda.
 */
export function frameOf(c: NameContext, r: NameRef): string | null {
  const key = scopeKey(c, r);
  if (key === null || key === FREE) return null;
  if (key === MODULE_SCOPE) return MODULE_SCOPE;
  const s = c.stmts.find((x) => x.id === key);
  return s?.kind === 'def' || s?.kind === 'class' ? s.name : null;
}

/** Todos los nombres de variable `name` del texto, en orden. */
function allNamed(c: NameContext, name: string): NameRef[] {
  const out: NameRef[] = [];
  c.tree.iterate({
    enter: (n) => {
      if (n.name === 'VariableName' && n.to - n.from === name.length && c.text.slice(n.from, n.to) === name) out.push(ref(c.text, n));
    },
  });
  return out;
}

/** Las apariciones del nombre `r` en su mismo ámbito, `r` incluida (M58, M59). */
export function occurrences(c: NameContext, r: NameRef): NameRef[] {
  const key = scopeKey(c, r);
  if (key === null) return [r];
  return allNamed(c, r.name).filter((o) => scopeKey(c, o) === key);
}

/**
 * Dónde se define el nombre `r` (M57): la primera aparición en la sentencia
 * que lo liga primero en su ámbito; un parámetro, en su `def`; la variable
 * de una comprensión o una lambda, donde esta la liga. null si no está
 * definido en el programa. `stmt` es la sentencia de la definición.
 */
export function definitionOf(c: NameContext, r: NameRef): { at: NameRef; stmt: string } | null {
  const n = c.tree.resolveInner(r.from, 1);
  const s = stmtAt(c.stmts, r.from);
  const local = localBinder(c, n, r.name);
  if (local) return s ? { at: ref(c.text, local.site), stmt: s.id } : null;
  if (!s) return null;
  const key = scopeKey(c, r);
  const site = key === s.id && s.kind === 'def' ? s.id : definitionSite(c.info, s.id, r.name);
  const target = site ? c.stmts.find((x) => x.id === site) : undefined;
  if (!target?.range) return null;
  const { from, to } = target.range;
  const at = allNamed(c, r.name).find((o) => o.from >= from && o.to <= to && scopeKey(c, o) === key);
  return { at: at ?? { from, to: from, name: r.name }, stmt: target.id };
}

/** Palabras clave de Python: no sirven como nombre de variable. */
export const PY_KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
    ' ',
  ),
);

/** ¿`s` sirve como nombre de variable nuevo? Devuelve el motivo si no. */
export function badIdentifier(s: string): string | null {
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(s)) return 'Un nombre empieza con una letra o «_» y sigue con letras, dígitos o «_».';
  if (PY_KEYWORDS.has(s)) return `«${s}» es una palabra clave de Python.`;
  if (s === '___') return '«___» está reservado para los huecos de los bloques.';
  return null;
}
