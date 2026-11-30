/**
 * Reconciliación con IDs estables (SPEC §2.4).
 *
 * Tras cada parseo, las sentencias nuevas heredan el ID de su par en el
 * modelo anterior. Así se conservan breakpoints, selección, estado colapsado
 * y layout aunque el texto cambie alrededor.
 *
 * 1. Se aplanan ambos modelos en preorden.
 * 2. LCS sobre la clave `tipo + hash(cabecera canónica)`. Las sentencias
 *    idénticas se desambiguan por orden relativo (la LCS lo hace sola).
 * 3. En cada hueco entre pares emparejados, las sentencias restantes del mismo
 *    tipo se emparejan en orden: es el caso "edité esta sentencia".
 */
import { genHeader } from './generate.js';
import type { Module, Stmt } from './model.js';
import { deriveDraftIds, walkStmts } from './model.js';

/** FNV-1a de 32 bits; suficiente para claves de comparación. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function stmtKey(s: Stmt): string {
  return `${s.kind}:${hash(genHeader(s))}`;
}

function flatten(m: Module): Stmt[] {
  return [...walkStmts(m.body)].map((x) => x.stmt);
}

/** Índices emparejados `[i, j]` de una LCS entre `a` y `b`. */
export function lcsPairs(a: string[], b: string[]): [number, number][] {
  // Prefijo y sufijo comunes primero: la edición típica toca poco.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] =
        a[start + i] === b[start + j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      pairs.push([start + i, start + j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  for (let k = 0; k < a.length - endA; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

/**
 * Copia en `next` los IDs de las sentencias emparejadas de `prev`.
 * Devuelve el conjunto de IDs de `next` que cambiaron de contenido o son
 * nuevos (los subárboles a redibujar).
 */
export function reconcile(prev: Module, next: Module): Set<string> {
  const a = flatten(prev);
  const b = flatten(next);
  const ka = a.map(stmtKey);
  const kb = b.map(stmtKey);
  const pairs = lcsPairs(ka, kb);
  const assigned = new Map<number, number>();
  const dirty = new Set<number>();
  // Recorre los huecos entre pares exactos y empareja por tipo.
  let pi = 0;
  let pj = 0;
  const fillGap = (ei: number, ej: number) => {
    const byKind = new Map<string, number[]>();
    for (let i = pi; i < ei; i++) {
      const k = a[i]!.kind;
      (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(i);
    }
    for (let j = pj; j < ej; j++) {
      const q = byKind.get(b[j]!.kind);
      const i = q?.shift();
      if (i !== undefined) assigned.set(j, i);
      dirty.add(j);
    }
  };
  for (const [i, j] of pairs) {
    fillGap(i, j);
    assigned.set(j, i);
    pi = i + 1;
    pj = j + 1;
  }
  fillGap(a.length, b.length);
  const changed = new Set<string>();
  b.forEach((s, j) => {
    const i = assigned.get(j);
    if (i !== undefined) s.id = a[i]!.id;
    if (dirty.has(j)) changed.add(s.id);
  });
  for (const s of b) if (s.kind === 'draft') deriveDraftIds(s);
  return changed;
}
