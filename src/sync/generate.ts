/**
 * `G`: modelo de bloques → texto Python en forma canónica (SPEC §1.4, §2.2).
 *
 * No emite funciones auxiliares, inicializaciones `x = None` ni imports
 * implícitos. Los paréntesis se reconstruyen a partir de la precedencia,
 * de modo que `P(G(w))` tenga exactamente el árbol de `w`.
 */
import type { Expr, Handler, Module, Stmt, Target } from './model.js';
import { draftSeparator, isCode } from './model.js';
import { HOLE } from './toBlocks.js';

export const INDENT = '    ';

// Precedencias (mayor = liga más fuerte), según la gramática de Python.
const P_NAMED = -1; // walrus: siempre entre paréntesis
const P_TUPLE = 0;
/** Ternario; también lambda y los opacos de precedencia desconocida. */
const P_COND = 0.5;
const P_LOW = P_COND;
const P_OR = 1;
const P_AND = 2;
const P_NOT = 3;
const P_CMP = 4;
const P_ADD = 9;
const P_MUL = 10;
const P_UNARY = 11;
const P_POW = 12;
const P_PRIMARY = 14;
const P_ATOM = 15;

/**
 * Contexto de posición: en la raíz de una sentencia vs. dentro de listas o
 * argumentos. En un argumento, una tupla necesita paréntesis pero un ternario
 * o un lambda no: `f(a if b else c)`.
 */
const CTX_TOP = 0;
const CTX_ITEM = 0.25;

const BIN_PREC: Record<string, number> = {
  '+': P_ADD,
  '-': P_ADD,
  '*': P_MUL,
  '/': P_MUL,
  '//': P_MUL,
  '%': P_MUL,
  '**': P_POW,
};

/** Precedencia de una expresión opaca, inferida de su texto. */
function opaquePrec(text: string): number {
  const t = text.trim();
  if (/^\.\.\.$/.test(t)) return P_ATOM;
  if (/^(lambda\b)/.test(t)) return P_LOW;
  if (isBracketed(t)) return P_ATOM;
  if (/^[A-Za-z_][\w]*$/.test(t) || /^[fFrRbBuU]*['"]/.test(t) && isSingleString(t)) return P_ATOM;
  if (/:=/.test(t) && !isBracketed(t)) return P_NAMED;
  return P_LOW;
}

/** ¿El texto es un único grupo `(...)`, `[...]` o `{...}`? (ignora strings) */
function isBracketed(t: string): boolean {
  const open = t[0];
  const close = open === '(' ? ')' : open === '[' ? ']' : open === '{' ? '}' : null;
  if (!close || t[t.length - 1] !== close) return false;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (t.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = t.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      if (quote.length === 3) i += 2;
      continue;
    }
    if (ch === '#') {
      const nl = t.indexOf('\n', i);
      if (nl < 0) return false;
      i = nl;
      continue;
    }
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) {
      depth--;
      if (depth === 0 && i !== t.length - 1) return false;
    }
  }
  return depth === 0;
}

function isSingleString(t: string): boolean {
  const m = /^[fFrRbBuU]*('''|"""|'|")/.exec(t);
  if (!m) return false;
  const q = m[1]!;
  return t.endsWith(q) && t.indexOf(q, m[0].length) === t.length - q.length;
}

function prec(e: Expr): number {
  switch (e.kind) {
    case 'number':
    case 'string':
    case 'const':
    case 'name':
    case 'hole':
    case 'list':
    case 'dict':
    case 'fstring':
    case 'listcomp':
      return P_ATOM;
    case 'call':
    case 'method':
    case 'attribute':
    case 'getattr':
    case 'subscript':
    case 'slice':
      return P_PRIMARY;
    case 'binop':
      return BIN_PREC[e.op]!;
    case 'unary':
      return P_UNARY;
    case 'not':
      return P_NOT;
    case 'boolop':
      return e.op === 'or' ? P_OR : P_AND;
    case 'compare':
      return P_CMP;
    case 'tuple':
      return e.items.length === 0 ? P_ATOM : P_TUPLE;
    case 'ifexp':
      return P_COND;
    case 'opaque':
      return opaquePrec(e.text);
  }
}

/** Emite `e` agregando paréntesis si su precedencia es menor que `min`. */
export function genExpr(e: Expr, min = CTX_TOP): string {
  const s = genBare(e);
  return prec(e) < min ? `(${s})` : s;
}

function items(es: Expr[]): string {
  return es.map((x) => genExpr(x, CTX_ITEM)).join(', ');
}

function genBare(e: Expr): string {
  switch (e.kind) {
    case 'number':
    case 'string':
      return e.raw;
    case 'const':
      return e.value;
    case 'name':
      return e.name;
    case 'hole':
      return HOLE;
    case 'binop': {
      const p = BIN_PREC[e.op]!;
      const rightAssoc = e.op === '**';
      const l = genExpr(e.left, rightAssoc ? p + 1 : p);
      const r = genExpr(e.right, rightAssoc ? p : p + 1);
      return `${l} ${e.op} ${r}`;
    }
    case 'unary':
      return `${e.op}${genExpr(e.operand, P_UNARY)}`;
    case 'not':
      return `not ${genExpr(e.operand, P_NOT)}`;
    case 'boolop': {
      const p = prec(e);
      return e.values.map((v) => genExpr(v, p + 1)).join(` ${e.op} `);
    }
    case 'compare': {
      let s = genExpr(e.left, P_CMP + 1);
      e.ops.forEach((op, i) => {
        s += ` ${op} ${genExpr(e.rest[i]!, P_CMP + 1)}`;
      });
      return s;
    }
    case 'call': {
      const parts = [items(e.args), ...e.kwargs.map((k) => `${k.name}=${genExpr(k.value, CTX_ITEM)}`)];
      return `${e.callee}(${parts.filter((x) => x !== '').join(', ')})`;
    }
    case 'method':
      return `${primary(e.object)}.${e.method}(${items(e.args)})`;
    case 'attribute':
      return `${e.module}.${e.attr}`;
    case 'getattr':
      return `${primary(e.object)}.${e.attr}`;
    case 'subscript':
      return `${primary(e.value)}[${genExpr(e.index, CTX_ITEM)}]`;
    case 'slice': {
      const lo = e.lower ? genExpr(e.lower, CTX_ITEM) : '';
      const hi = e.upper ? genExpr(e.upper, CTX_ITEM) : '';
      return `${primary(e.value)}[${lo}:${hi}]`;
    }
    case 'list':
      return `[${items(e.items)}]`;
    case 'dict':
      return `{${e.entries.map((x) => `${genExpr(x.key, CTX_ITEM)}: ${genExpr(x.value, CTX_ITEM)}`).join(', ')}}`;
    case 'tuple':
      if (e.items.length === 0) return '()';
      if (e.items.length === 1) return `${genExpr(e.items[0]!, CTX_ITEM)},`;
      return items(e.items);
    case 'ifexp':
      // Cuerpo y condición son de nivel `or`; la rama else puede ser otro ternario.
      return `${genExpr(e.body, P_OR)} if ${genExpr(e.test, P_OR)} else ${genExpr(e.orelse, P_COND)}`;
    case 'fstring':
      return (
        e.prefix +
        e.quote +
        e.parts.map((p) => ('text' in p ? p.text : `{${fieldText(p.field)}}`)).join('') +
        e.quote
      );
    case 'listcomp': {
      // `for … in` y el `if` llevan una disyunción: un ternario o un lambda van entre paréntesis.
      const cond = e.cond ? ` if ${genExpr(e.cond, P_OR)}` : '';
      return `[${genExpr(e.elt, CTX_ITEM)} for ${e.targets.join(', ')} in ${genExpr(e.iter, P_OR)}${cond}]`;
    }
    case 'opaque':
      return e.text;
  }
}

/**
 * Campo de un f-string. Va entre paréntesis si empieza con `{` (se leería
 * `{{`) o si tiene, fuera de corchetes y strings, un `:` o un `!` que no es
 * `!=` (se leerían como formato o conversión): un `lambda` o un `:=` opacos.
 */
function fieldText(e: Expr): string {
  const s = genExpr(e, CTX_ITEM);
  return s.startsWith('{') || hasTopLevelSpec(s) ? `(${s})` : s;
}

function hasTopLevelSpec(t: string): boolean {
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (ch === '"' || ch === "'") {
      const q = t.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      i += q.length;
      while (i < t.length && !t.startsWith(q, i)) i += t[i] === '\\' ? 2 : 1;
      i += q.length - 1;
    } else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && (ch === ':' || (ch === '!' && t[i + 1] !== '='))) return true;
  }
  return false;
}

/** Objeto de un acceso `x.m()` / `x[i]`: un literal numérico necesita paréntesis. */
function primary(e: Expr): string {
  if (e.kind === 'number') return `(${e.raw})`;
  return genExpr(e, P_PRIMARY);
}

function genTarget(t: Target): string {
  if (t.kind === 'name') return t.name;
  if (t.kind === 'getattr') return `${primary(t.object)}.${t.attr}`;
  return `${primary(t.value)}[${genExpr(t.index, CTX_ITEM)}]`;
}

/** Valor de `return` / asignación: la tupla va sin paréntesis (salvo `paren`). */
function topValue(e: Expr, paren = false): string {
  if (e.kind === 'tuple' && e.items.length > 0) return paren ? `(${genBare(e)})` : genBare(e);
  return genExpr(e, CTX_TOP);
}

/**
 * Riesgo de la divergencia de tree-sitter-python (ver `hasBareNewline` y
 * bugs/tree_sitter.md): una asignación con tupla sin paréntesis seguida, en
 * el mismo cuerpo (aunque haya comentarios en medio), de una línea que empieza
 * con `(` o `[` se lee como una sola sentencia. En ese caso la tupla se emite
 * entre paréntesis.
 */
export function tupleAssign(s: Stmt): boolean {
  return (s.kind === 'assign' || s.kind === 'aug_assign') && s.value.kind === 'tuple' && s.value.items.length > 0;
}

export function needsTupleParens(body: Stmt[], i: number, firstLine: (s: Stmt) => string): boolean {
  if (!tupleAssign(body[i]!)) return false;
  for (let j = i + 1; j < body.length; j++) {
    const n = body[j]!;
    if (!isCode(n)) continue;
    const t = firstLine(n).trimStart();
    return t.startsWith('(') || t.startsWith('[');
  }
  return false;
}

/** Primera línea de código (no comentario) que `G` emitiría para `s`. */
export function firstCodeLine(s: Stmt): string {
  return genStmtLines(s, '', { noLeadingBlank: true }).find((l) => !l.trimStart().startsWith('#')) ?? '';
}

function withComment(line: string, c: string | undefined): string {
  return c === undefined ? line : `${line}  ${c}`;
}

/** Cabecera de un manejador: `except:`, `except T:` o `except T as e:`. */
export function handlerHeader(h: Handler): string {
  if (!h.type) return 'except:';
  return `except ${genExpr(h.type, CTX_TOP)}${h.name ? ` as ${h.name}` : ''}:`;
}

/** Cabecera de una sentencia compuesta o línea de una simple, sin sangría ni comentario. */
export function genHeader(s: Stmt, opts: GenOptions = {}): string {
  switch (s.kind) {
    case 'expr': {
      // Una sentencia que empieza con `[` va entre paréntesis: tree-sitter-python
      // la pega a una asignación de tupla previa (ver `hasBareNewline`).
      const e = genExpr(s.value, CTX_TOP);
      return e.startsWith('[') ? `(${e})` : e;
    }
    case 'assign':
      return `${s.targets.map(genTarget).join(', ')} = ${topValue(s.value, opts.parenTuple)}`;
    case 'aug_assign':
      return `${genTarget(s.target)} ${s.op} ${topValue(s.value, opts.parenTuple)}`;
    case 'if':
      return `if ${genExpr(s.clauses[0]!.test)}:`;
    case 'while':
      return `while ${genExpr(s.test)}:`;
    case 'try':
      return 'try:';
    case 'for':
      return `for ${s.targets.join(', ')} in ${genExpr(s.iter)}:`;
    case 'def':
      return `def ${s.name}(${s.params.map((p, i) => (s.defaults[i] ? `${p}=${genExpr(s.defaults[i]!, CTX_ITEM)}` : p)).join(', ')}):`;
    case 'class':
      return s.base === null ? `class ${s.name}:` : `class ${s.name}(${s.base}):`;
    case 'return':
      return s.value ? `return ${topValue(s.value)}` : 'return';
    case 'break':
    case 'continue':
    case 'pass':
      return s.kind;
    case 'import':
      return `import ${s.module}`;
    case 'comment':
      return s.text;
    case 'opaque':
      return s.lines[0]!;
    case 'draft':
      return s.lines.map(draftLine).join('\n');
  }
}

/** Prefijo de las líneas de borrador (SPEC §2.5). */
export const DRAFT_PREFIX = '# [borrador]';

export function draftLine(code: string): string {
  return code === '' ? DRAFT_PREFIX : `${DRAFT_PREFIX} ${code}`;
}

export interface GenOptions {
  /** Omitir las líneas en blanco previas (para parches de una sentencia). */
  noLeadingBlank?: boolean;
  /** Tupla del lado derecho entre paréntesis (ver `needsTupleParens`). */
  parenTuple?: boolean;
  /** Unidad de sangría de cada nivel (por defecto `INDENT`; ver `indentUnit`). */
  unit?: string;
}

/**
 * Unidad de sangría que usa `src`: la diferencia entre la primera línea que
 * abre un bloque (termina en `:`) y la línea de código siguiente. Así lo que
 * se regenera en un archivo con sangría de 2 espacios o tabs no queda con 4
 * (y el parche sigue acotado a la sentencia, §2.2). Sin bloques, la de
 * `setDefaultIndent` (`INDENT` si no se cambió).
 */
export function indentUnit(src: string): string {
  let prev: string | null = null;
  for (const line of src.split('\n')) {
    const code = line.trimEnd();
    if (!code.trim() || code.trimStart().startsWith('#')) continue;
    const ind = /^[ \t]*/.exec(code)![0];
    if (prev !== null) {
      const p = /^[ \t]*/.exec(prev)![0];
      if (/:\s*(#.*)?$/.test(prev) && ind.length > p.length && ind.startsWith(p)) return ind.slice(p.length);
    }
    prev = code;
  }
  return defaultIndent;
}

let defaultIndent = INDENT;

/**
 * Sangría de un archivo que todavía no tiene bloques sangrados: la preferida
 * del alumno (M99). Las pruebas no la cambian.
 */
export function setDefaultIndent(unit: string): void {
  defaultIndent = unit;
}

/** Opciones de cada sentencia de un cuerpo, según su vecina siguiente. */
export function bodyOpts(body: Stmt[], i: number, base: GenOptions = {}): GenOptions {
  return needsTupleParens(body, i, firstCodeLine) ? { ...base, parenTuple: true } : base;
}

/** Líneas de una sentencia con la sangría `indent`. */
export function genStmtLines(s: Stmt, indent: string, opts: GenOptions = {}): string[] {
  const out: string[] = [];
  if (!opts.noLeadingBlank) for (let i = 0; i < (s.blankBefore ?? 0); i++) out.push('');
  // Comentarios internos de expresiones multilínea: en líneas propias antes
  // de la sentencia, para conservar el orden de la lista de comentarios.
  for (const c of s.inner ?? []) out.push(indent + c);
  const inner = indent + (opts.unit ?? INDENT);
  const sub: GenOptions = opts.unit ? { unit: opts.unit } : {};
  const body = (b: Stmt[], needsStmt = true) => {
    if (needsStmt && !b.some(isCode)) out.push(inner + '...');
    b.forEach((x, i) => {
      if (draftSeparator(b[i - 1], x)) out.push('');
      out.push(...genStmtLines(x, inner, bodyOpts(b, i, sub)));
    });
  };
  switch (s.kind) {
    case 'if':
      s.clauses.forEach((c, i) => {
        const head = i === 0 ? genHeader(s) : `elif ${genExpr(c.test)}:`;
        out.push(withComment(indent + head, i === 0 ? s.trailing : c.headerComment));
        body(c.body);
      });
      if (s.orelse) {
        out.push(withComment(indent + 'else:', s.elseComment));
        body(s.orelse);
      }
      break;
    case 'while':
    case 'for':
      out.push(withComment(indent + genHeader(s), s.trailing));
      body(s.body);
      break;
    case 'try':
      out.push(withComment(indent + 'try:', s.trailing));
      body(s.body);
      for (const h of s.handlers) {
        out.push(withComment(indent + handlerHeader(h), h.headerComment));
        body(h.body);
      }
      if (s.orelse) {
        out.push(withComment(indent + 'else:', s.elseComment));
        body(s.orelse);
      }
      if (s.finalbody) {
        out.push(withComment(indent + 'finally:', s.finallyComment));
        body(s.finalbody);
      }
      break;
    case 'def':
    case 'class':
      out.push(withComment(indent + genHeader(s), s.trailing));
      if (s.doc !== null) out.push(inner + s.doc);
      body(s.body, s.doc === null);
      break;
    case 'draft':
      for (const l of s.lines) out.push(indent + draftLine(l));
      break;
    case 'opaque':
      s.lines.forEach((l, i) => {
        if (i === 0) out.push(indent + l);
        else if (s.verbatim[i] || l === '') out.push(l);
        else out.push(indent + l);
      });
      if (s.trailing !== undefined) out[out.length - 1] += `  ${s.trailing}`;
      break;
    default:
      out.push(withComment(indent + genHeader(s, opts), s.trailing));
  }
  return out;
}

export function generate(mod: Module): string {
  const lines = mod.body.flatMap((s, i) => [
    ...(draftSeparator(mod.body[i - 1], s) ? [''] : []),
    ...genStmtLines(s, '', bodyOpts(mod.body, i, i === 0 ? { noLeadingBlank: true } : {})),
  ]);
  return lines.length ? lines.join('\n') + '\n' : '';
}
