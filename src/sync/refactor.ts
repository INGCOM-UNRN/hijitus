/**
 * Extraer una función (M67). Puro: trabaja sobre el modelo y su texto, y
 * devuelve los cambios para una sola transacción de CodeMirror.
 *
 * El tramo (una sentencia y las que le siguen en su cuerpo) pasa a ser el
 * cuerpo de un `def` nuevo, que va antes de la sentencia de arriba del todo
 * que lo contiene; en su lugar queda la llamada.
 * - Parámetros: los nombres que el tramo lee y que su ámbito ya ligó antes
 *   (en el texto, o en el bucle que contiene al tramo; en una función, también
 *   sus parámetros).
 * - `return`: los nombres que el tramo asigna y que se leen fuera de él (en
 *   el módulo, en cualquier lado: una función los lee como globales). Si el
 *   ámbito ya los tenía, también entran como parámetros, para que valgan
 *   aunque el tramo no los asigne.
 * Se rechaza un tramo con `return`, o con `break` o `continue` fuera de un
 * bucle del propio tramo, uno con código opaco (no se puede analizar) y uno
 * dentro de una función anidada (sus nombres libres serían de la externa).
 */
import { childBodies, type Expr, type Module, type Stmt, type Target } from './model.js';
import { analyzeScopes, MODULE_SCOPE, type OpaqueBindings } from './scope.js';
import { stringInteriorLines } from './print.js';

export interface Extraction {
  changes: { from: number; to: number; insert: string }[];
  /** Selección: el nombre de la función nueva, en su cabecera. */
  anchor: number;
  head: number;
  /** `[vieja, nueva]` de las líneas del tramo, que pasan al cuerpo del `def`. */
  lineMap: [number, number][];
  params: string[];
  returns: string[];
}

export type ExtractResult = { ok: true; edit: Extraction } | { ok: false; error: string };

// ------------------------------------------------------------------ lecturas y escrituras

/** Marca de «lee algo que no se puede saber» (código opaco). */
const OPAQUE = '\u0000opaco';

/** Agrega a `out` los nombres que lee `e` (en orden de aparición). */
function readsExpr(e: Expr | null | undefined, out: string[]): void {
  if (!e) return;
  switch (e.kind) {
    case 'name':
      if (e.name !== '___') out.push(e.name);
      return;
    case 'binop':
      readsExpr(e.left, out);
      readsExpr(e.right, out);
      return;
    case 'unary':
    case 'not':
      readsExpr(e.operand, out);
      return;
    case 'boolop':
      e.values.forEach((v) => readsExpr(v, out));
      return;
    case 'compare':
      readsExpr(e.left, out);
      e.rest.forEach((v) => readsExpr(v, out));
      return;
    case 'call':
      out.push(e.callee.split('.')[0]!);
      e.args.forEach((v) => readsExpr(v, out));
      e.kwargs.forEach((k) => readsExpr(k.value, out));
      return;
    case 'method':
      readsExpr(e.object, out);
      e.args.forEach((v) => readsExpr(v, out));
      return;
    case 'attribute':
      out.push(e.module);
      return;
    case 'getattr':
      readsExpr(e.object, out);
      return;
    case 'subscript':
      readsExpr(e.value, out);
      readsExpr(e.index, out);
      return;
    case 'slice':
      readsExpr(e.value, out);
      readsExpr(e.lower, out);
      readsExpr(e.upper, out);
      return;
    case 'list':
    case 'tuple':
      e.items.forEach((v) => readsExpr(v, out));
      return;
    case 'dict':
      e.entries.forEach((x) => {
        readsExpr(x.key, out);
        readsExpr(x.value, out);
      });
      return;
    case 'fstring':
      for (const p of e.parts) if ('field' in p) readsExpr(p.field, out);
      return;
    case 'ifexp':
      readsExpr(e.test, out);
      readsExpr(e.body, out);
      readsExpr(e.orelse, out);
      return;
    case 'opaque':
      out.push(OPAQUE);
      return;
    case 'listcomp': {
      readsExpr(e.iter, out);
      // Las variables del `for` de la comprensión son de su propio ámbito.
      const inner: string[] = [];
      readsExpr(e.elt, inner);
      readsExpr(e.cond, inner);
      out.push(...inner.filter((n) => !e.targets.includes(n)));
      return;
    }
    default:
      return;
  }
}

function readsTarget(t: Target, out: string[]) {
  if (t.kind === 'subscript') {
    readsExpr(t.value, out);
    readsExpr(t.index, out);
  } else if (t.kind === 'getattr') readsExpr(t.object, out);
}

/**
 * Lecturas de `s` y de lo que tiene adentro. Con `deep`, también las de los
 * `def` anidados (lo que leen por cierre).
 */
function readsStmt(s: Stmt, out: string[], deep: boolean): void {
  switch (s.kind) {
    case 'expr':
      readsExpr(s.value, out);
      break;
    case 'assign':
      readsExpr(s.value, out);
      s.targets.forEach((t) => readsTarget(t, out));
      break;
    case 'aug_assign':
      if (s.target.kind === 'name') out.push(s.target.name);
      readsTarget(s.target, out);
      readsExpr(s.value, out);
      break;
    case 'if':
      for (const c of s.clauses) {
        readsExpr(c.test, out);
        c.body.forEach((x) => readsStmt(x, out, deep));
      }
      s.orelse?.forEach((x) => readsStmt(x, out, deep));
      return;
    case 'while':
      readsExpr(s.test, out);
      break;
    case 'for':
      readsExpr(s.iter, out);
      break;
    case 'def':
      s.defaults.forEach((d) => readsExpr(d, out));
      if (deep) s.body.forEach((x) => readsStmt(x, out, deep));
      return;
    case 'class':
      if (s.base !== null) out.push(s.base);
      if (deep) s.body.forEach((x) => readsStmt(x, out, deep));
      return;
    case 'return':
      readsExpr(s.value, out);
      break;
    case 'try':
      for (const h of s.handlers) readsExpr(h.type, out);
      break;
    case 'opaque':
      out.push(OPAQUE);
      return;
    default:
      break;
  }
  for (const b of childBodies(s)) b.forEach((x) => readsStmt(x, out, deep));
}

/** Nombres que `s` liga en su ámbito (sin entrar en los `def`), en orden. */
function writesStmt(s: Stmt, out: string[]): void {
  const t = (x: Target) => x.kind === 'name' && x.name !== '___' && out.push(x.name);
  switch (s.kind) {
    case 'assign':
      s.targets.forEach(t);
      break;
    case 'aug_assign':
      t(s.target);
      break;
    case 'for':
      out.push(...s.targets.filter((x) => x !== '___'));
      break;
    case 'def':
    case 'class':
      out.push(s.name);
      return;
    case 'try':
      for (const h of s.handlers) if (h.name) out.push(h.name);
      break;
    case 'import':
      out.push(s.module);
      break;
    default:
      break;
  }
  for (const b of childBodies(s)) b.forEach((x) => writesStmt(x, out));
}

/** Por qué el tramo no se puede extraer, o null. */
function blocker(span: Stmt[]): string | null {
  const visit = (s: Stmt, inLoop: boolean): string | null => {
    switch (s.kind) {
      case 'return':
        return 'El tramo tiene un return: no se puede extraer (la función nueva devolvería en su lugar).';
      case 'break':
      case 'continue':
        if (!inLoop) return `El tramo tiene un ${s.kind} de un bucle de afuera: no se puede extraer.`;
        return null;
      case 'opaque':
        return 'El tramo tiene código fuera de los bloques (un bloque opaco): no se puede analizar.';
      case 'def':
        // Lo de adentro de un def anidado no escapa.
        return null;
      case 'class':
        return 'El tramo tiene una clase: no se puede extraer.';
      default: {
        const loop = inLoop || s.kind === 'for' || s.kind === 'while';
        for (const b of childBodies(s)) for (const x of b) {
          const r = visit(x, loop);
          if (r) return r;
        }
        return null;
      }
    }
  };
  for (const s of span) {
    const r = visit(s, false);
    if (r) return r;
  }
  if (!span.some((s) => s.kind !== 'comment' && s.kind !== 'draft')) return 'El tramo no tiene código para extraer.';
  return null;
}

// ------------------------------------------------------------------ texto

class Lines {
  private readonly starts: number[] = [0];
  constructor(readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') this.starts.push(i + 1);
  }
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
  to(n: number): number {
    return n < this.starts.length ? this.starts[n]! - 1 : this.text.length;
  }
  slice(a: number, b: number): string[] {
    const out: string[] = [];
    for (let n = a; n <= b; n++) out.push(this.text.slice(this.from(n), this.to(n)));
    return out;
  }
}

const lineSpan = (L: Lines, s: Stmt) => ({ first: L.lineAt(s.range!.from), last: L.lineAt(Math.max(s.range!.from, s.range!.to - 1)) });
const leading = (l: string) => /^[ \t]*/.exec(l)![0];

/** Dónde está `id`: su cuerpo, su índice, el `def` que lo contiene (o null) y la sentencia de arriba del todo. */
function locate(m: Module, id: string) {
  // `inClass`: el cuerpo es el de una clase (M23), no el de una función ni el del módulo.
  type Found = { body: Stmt[]; index: number; fn: Stmt | null; fnDepth: number; top: Stmt; inClass: boolean };
  const visit = (body: Stmt[], fn: Stmt | null, fnDepth: number, top: Stmt | null, inClass: boolean): Found | null => {
    for (let i = 0; i < body.length; i++) {
      const s = body[i]!;
      const t = top ?? s;
      if (s.id === id) return { body, index: i, fn, fnDepth, top: t, inClass };
      for (const b of childBodies(s)) {
        const r =
          s.kind === 'def'
            ? visit(b, s, fnDepth + 1, t, false)
            : s.kind === 'class'
              ? visit(b, fn, fnDepth, t, true)
              : visit(b, fn, fnDepth, t, inClass);
        if (r) return r;
      }
    }
    return null;
  };
  return visit(m.body, null, 0, null, false);
}

/**
 * Extrae a la función `name` la sentencia `id` y las `count - 1` que la
 * siguen en su cuerpo. `unit` es la sangría del archivo.
 */
export function extractFunction(
  text: string,
  m: Module,
  id: string,
  count: number,
  name: string,
  unit: string,
  opaque?: OpaqueBindings,
): ExtractResult {
  const f = locate(m, id);
  if (!f) return { ok: false, error: 'No se encontró la sentencia.' };
  if (f.fnDepth > 1) return { ok: false, error: 'El tramo está dentro de una función anidada: no se puede extraer.' };
  if (f.inClass) return { ok: false, error: 'El tramo está en el cuerpo de una clase: no se puede extraer.' };
  const span = f.body.slice(f.index, f.index + Math.max(1, count));
  if (span.some((s) => !s.range)) return { ok: false, error: 'No se encontró la sentencia.' };
  const why = blocker(span);
  if (why) return { ok: false, error: why };

  const info = analyzeScopes(m, opaque);
  if (info.names.get(MODULE_SCOPE)?.has(name) || (f.fn && info.names.get(f.fn.id)?.has(name)))
    return { ok: false, error: `Ya hay algo que se llama ${name}.` };

  const inSpan = new Set<Stmt>();
  const mark = (s: Stmt) => {
    inSpan.add(s);
    for (const b of childBodies(s)) b.forEach(mark);
  };
  span.forEach(mark);

  // Lo que el ámbito ya ligó cuando llega al tramo: lo de antes en el texto y, si el tramo está
  // en un bucle, todo lo de ese bucle (vuelve en la vuelta siguiente). En el módulo, sin las
  // funciones ni los módulos importados: la función nueva los ve igual, como globales.
  const scopeBody = f.fn && f.fn.kind === 'def' ? f.fn.body : m.body;
  const boundBefore = new Set<string>(f.fn && f.fn.kind === 'def' ? f.fn.params : []);
  const spanFrom = span[0]!.range!.from;
  const contains = (s: Stmt): boolean => childBodies(s).some((b) => b.some((x) => inSpan.has(x) || contains(x)));
  const outsideReads: string[] = [];
  let spanInLoop = false;
  const walkScope = (body: Stmt[], inLoop: boolean) => {
    if (inLoop && body.some((x) => inSpan.has(x))) spanInLoop = true;
    for (const s of body) {
      if (inSpan.has(s)) continue;
      if (!f.fn && (s.kind === 'def' || s.kind === 'class' || s.kind === 'import')) {
        // En el módulo: lo que leen las funciones cuenta (leen globales); su nombre no es una variable.
        readsStmt(s, outsideReads, true);
        continue;
      }
      // Solo lo de esta sentencia: sus cuerpos pueden tener sentencias del tramo.
      const own: string[] = [];
      if (s.kind === 'opaque') own.push(...(opaque ? opaque(s) : []));
      else writesOwn(s, own);
      if (inLoop || (s.range && s.range.from < spanFrom)) own.forEach((n) => boundBefore.add(n));
      readsOwn(s, outsideReads);
      if (s.kind === 'def' || s.kind === 'class') readsStmt(s, outsideReads, true);
      else {
        const loop = inLoop || ((s.kind === 'for' || s.kind === 'while') && contains(s));
        for (const b of childBodies(s)) walkScope(b, loop);
      }
    }
  };
  walkScope(scopeBody, false);

  // Lo que se lee antes de que el tramo lo asigne seguro (con una sentencia de su nivel de
  // arriba, no dentro de un if o un bucle) necesita el valor de afuera.
  const reads: string[] = [];
  const needsOutside: string[] = [];
  const sure = new Set<string>();
  for (const s of span) {
    const r: string[] = [];
    readsStmt(s, r, true);
    reads.push(...r);
    needsOutside.push(...r.filter((n) => !sure.has(n)));
    if (!childBodies(s).length) {
      const w: string[] = [];
      writesOwn(s, w);
      w.forEach((n) => sure.add(n));
    }
  }
  if (reads.includes(OPAQUE)) return { ok: false, error: 'El tramo tiene una expresión fuera de los bloques (opaca): no se puede analizar.' };
  // M23: `super()` sin argumentos necesita estar en el método de la clase.
  if (reads.includes('super')) return { ok: false, error: 'El tramo usa super(): fuera del método de la clase no funcionaría.' };
  const writes: string[] = [];
  span.forEach((s) => writesStmt(s, writes));
  const uniq = (xs: string[]) => [...new Set(xs)];
  const outsideRead = new Set(outsideReads);
  // Lo opaco de afuera puede leer cualquier cosa: se devuelve todo lo que el tramo asigna.
  // En un bucle, lo que el tramo lee vuelve a leerse en la vuelta siguiente.
  if (spanInLoop) reads.forEach((n) => outsideRead.add(n));
  const returns = uniq(writes).filter((n) => outsideRead.has(n) || outsideRead.has(OPAQUE));
  // Lo que se devuelve sin que el tramo lo asigne seguro también entra, para que tenga valor.
  const params = uniq([...needsOutside, ...returns.filter((n) => !sure.has(n))].filter((n) => boundBefore.has(n)));

  // Texto: el def nuevo antes de la sentencia de arriba del todo, y la llamada en el lugar del tramo.
  const L = new Lines(text);
  const first = lineSpan(L, span[0]!).first;
  const last = lineSpan(L, span[span.length - 1]!).last;
  const prev = f.body[f.index - 1];
  const next = f.body[f.index + span.length];
  if (
    (prev?.range && lineSpan(L, prev).last >= first) ||
    (next?.range && lineSpan(L, next).first <= last) ||
    !ownsWholeLines(text, L, span[0]!, span[span.length - 1]!, first, last)
  )
    return { ok: false, error: 'No se puede: la sentencia comparte la línea con otra (;).' };
  const lines = L.slice(first, last);
  const ind = leading(lines[0]!);
  const interior = stringInteriorLines(lines.join('\n'));
  const body = lines.map((l, k) => (interior[k] || !l.trim() ? (l.trim() ? l : '') : unit + (l.startsWith(ind) ? l.slice(ind.length) : l.trimStart())));
  if (returns.length) body.push(`${unit}return ${returns.join(', ')}`);
  const def = [`def ${name}(${params.join(', ')}):`, ...body];
  const call = `${ind}${returns.length ? `${returns.join(', ')} = ` : ''}${name}(${params.join(', ')})`;

  const topFirst = lineSpan(L, f.top).first;
  const changes: Extraction['changes'] = [];
  let defLine: number;
  if (f.top === span[0]) {
    // En el módulo: el def y, dos líneas en blanco después, la llamada.
    changes.push({ from: L.from(first), to: L.to(last), insert: [...def, '', '', call].join('\n') });
    defLine = first;
  } else {
    changes.push({ from: L.from(topFirst), to: L.from(topFirst), insert: [...def, '', '', ''].join('\n') });
    changes.push({ from: L.from(first), to: L.to(last), insert: call });
    defLine = topFirst;
  }
  const lineMap: [number, number][] = [];
  for (let n = first; n <= last; n++) lineMap.push([n, defLine + 1 + n - first]);
  // El nombre en la cabecera: la cabecera queda en `defLine`, que empieza donde empezaba esa línea.
  const at = L.from(defLine) + 'def '.length;
  return { ok: true, edit: { changes, anchor: at, head: at + name.length, lineMap, params, returns } };
}

/**
 * ¿El tramo ocupa sus líneas enteras? Antes de la primera sentencia, solo
 * sangría (no la cabecera de un `if a: b = 3`); después de la última, a lo
 * sumo un comentario.
 */
export function ownsWholeLines(text: string, L: { from(n: number): number; to(n: number): number }, a: Stmt, b: Stmt, first: number, last: number): boolean {
  if (text.slice(L.from(first), a.range!.from).trim()) return false;
  const rest = text.slice(b.range!.to, L.to(last)).trim();
  return !rest || rest.startsWith('#');
}

/** Lo que `s` liga por sí misma, sin mirar adentro de sus cuerpos. */
function writesOwn(s: Stmt, out: string[]) {
  switch (s.kind) {
    case 'if':
    case 'while':
      return;
    case 'for':
      out.push(...s.targets.filter((x) => x !== '___'));
      return;
    case 'try':
      for (const h of s.handlers) if (h.name) out.push(h.name);
      return;
    default:
      // Sentencias simples y def (que no entra en su cuerpo).
      writesStmt(s, out);
  }
}

/** Lo que `s` lee por sí misma (su cabecera, o toda si es simple), sin mirar adentro de sus cuerpos. */
function readsOwn(s: Stmt, out: string[]) {
  switch (s.kind) {
    case 'if':
      s.clauses.forEach((c) => readsExpr(c.test, out));
      return;
    case 'while':
      readsExpr(s.test, out);
      return;
    case 'for':
      readsExpr(s.iter, out);
      return;
    case 'try':
      s.handlers.forEach((h) => readsExpr(h.type, out));
      return;
    case 'def':
      return;
    case 'class':
      if (s.base !== null) out.push(s.base);
      return;
    default:
      readsStmt(s, out, false);
  }
}
