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
 * 4. Lo que quedó sin par se empareja fuera de su hueco (`pairOutsideGaps`):
 *    misma clave exacta en otro lugar (una sentencia movida, M52) y un
 *    borrador con la sentencia que contiene (convertir en borrador y volver, M51).
 */
import { genHeader } from './generate.js';
import type { Module, Stmt } from './model.js';
import { allStmts, childBodies, deriveDraftIds } from './model.js';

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
  return allStmts(m.body);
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
  pairOutsideGaps(prev, next, a, b, ka, kb, assigned, dirty);
  const changed = new Set<string>();
  b.forEach((s, j) => {
    const i = assigned.get(j);
    if (i !== undefined) s.id = a[i]!.id;
    if (dirty.has(j)) changed.add(s.id);
  });
  for (const s of b) if (s.kind === 'draft') deriveDraftIds(s);
  return changed;
}

/** Clave de la primera sentencia de un borrador (lo que era antes de ser borrador). */
function draftHead(s: Stmt): string | null {
  return s.kind === 'draft' && s.value === null && s.body[0] ? stmtKey(s.body[0]) : null;
}

/**
 * Empareja lo que quedó libre después de los huecos:
 * - la misma clave en otro lugar: una sentencia movida conserva su ID (y con
 *   él sus breakpoints y su lugar en el lienzo), aunque la LCS haya elegido
 *   la otra mitad del intercambio;
 * - un borrador con la sentencia que tenía adentro, en los dos sentidos: el
 *   bloque deshabilitado es el mismo que estaba habilitado.
 */
function pairOutsideGaps(
  prev: Module,
  next: Module,
  a: Stmt[],
  b: Stmt[],
  ka: string[],
  kb: string[],
  assigned: Map<number, number>,
  dirty: Set<number>,
) {
  const used = new Set(assigned.values());
  const pa = parents(prev);
  const pb = parents(next);
  const isAncestor = (par: number[], anc: number, x: number) => {
    for (let p = par[x]!; p >= 0; p = par[p]!) if (p === anc) return true;
    return false;
  };
  // Fuera de orden, un par puede invertir el anidamiento (el `if` de adentro
  // con el ID del de afuera) y el lienzo colgaría un bloque de su propio
  // descendiente: esos pares no se hacen.
  const keepsNesting = (j: number, i: number) => {
    for (let p = pb[j]!; p >= 0; p = pb[p]!) {
      const q = assigned.get(p);
      if (q !== undefined && (q === i || isAncestor(pa, i, q))) return false;
    }
    for (const [jj, ii] of assigned) if (isAncestor(pb, j, jj) && (ii === i || isAncestor(pa, ii, i))) return false;
    return true;
  };
  const free = new Map<string, number[]>();
  a.forEach((_, i) => {
    if (used.has(i)) return;
    const k = ka[i]!;
    (free.get(k) ?? free.set(k, []).get(k)!).push(i);
  });
  const take = (j: number, i: number) => {
    assigned.set(j, i);
    used.add(i);
    dirty.add(j);
  };
  b.forEach((_, j) => {
    if (assigned.has(j)) return;
    const i = free.get(kb[j]!)?.find((x) => !used.has(x) && keepsNesting(j, x));
    if (i !== undefined) take(j, i);
  });
  b.forEach((s, j) => {
    if (assigned.has(j)) return;
    const head = draftHead(s);
    const i = a.findIndex(
      (x, k) => !used.has(k) && (head !== null ? x.kind !== 'draft' && ka[k] === head : draftHead(x) === kb[j]) && keepsNesting(j, k),
    );
    if (i >= 0) take(j, i);
  });
}

/** Índice del padre de cada sentencia de `flatten(m)` (-1 en el nivel de arriba), en el mismo orden. */
function parents(m: Module): number[] {
  const out: number[] = [];
  const visit = (body: Stmt[], parent: number) => {
    for (const s of body) {
      const k = out.length;
      out.push(parent);
      if (s.kind === 'if' || s.kind === 'try' || s.kind === 'while' || s.kind === 'for' || s.kind === 'def' || s.kind === 'class')
        for (const c of childBodies(s)) visit(c, k);
    }
  };
  visit(m.body, -1);
  return out;
}
