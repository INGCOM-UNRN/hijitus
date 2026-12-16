/**
 * Impresión de un workspace reutilizando el texto fuente (SPEC §2.2).
 *
 * Toda sentencia que no cambió respecto del último parseo se reemite con su
 * texto original (re-sangrado si cambió de nivel); solo lo modificado pasa
 * por `G`. Con el modelo recién parseado, `printModule` devuelve exactamente
 * el texto fuente, así que el diff contra el texto actual (`minimalChange`)
 * queda acotado a las sentencias afectadas: edición, corte y pegado
 * (mover una pila), alta o baja de bloques.
 */
import { genHeader, genExpr, genStmtLines, handlerHeader, indentUnit, needsTupleParens, firstCodeLine } from './generate.js';
import type { Module, Stmt } from './model.js';
import { childBodies, draftSeparator, isCode } from './model.js';
import type { TextChange } from './patch.js';
import { indentAt } from './patch.js';

/** Sentencias del último parseo, por ID. */
export type Parsed = Map<string, Stmt>;

/**
 * Índice por ID del modelo parseado. Invariante: el modelo parseado no se
 * modifica después de indexarse (toda edición trabaja sobre el modelo leído
 * del lienzo, o sobre uno nuevo antes de indexarlo); por eso no se copia.
 */
export function indexParsed(m: Module): Parsed {
  const out: Parsed = new Map();
  const visit = (b: Stmt[]) =>
    b.forEach((s) => {
      out.set(s.id, s);
      childBodies(s).forEach(visit);
    });
  visit(m.body);
  return out;
}

/**
 * Igualdad estructural profunda, ignorando IDs y el orden de las claves
 * (el modelo que sale de Blockly arma los objetos en otro orden que `B`).
 */
function sameTree(a: Stmt, b: Stmt): boolean {
  return canon(a) === canon(b);
}
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => k !== 'id' && o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Copia en cada sentencia de `m` el rango que tenía en el último parseo. */
export function attachRanges(m: Module, parsed: Parsed): Module {
  const visit = (b: Stmt[]) =>
    b.forEach((s) => {
      const p = parsed.get(s.id);
      if (p?.range) s.range = p.range;
      else delete s.range;
      childBodies(s).forEach(visit);
    });
  visit(m.body);
  return m;
}

/** Para cada línea de `text`: ¿empieza dentro de un string (multilínea)? */
export function stringInteriorLines(text: string): boolean[] {
  const out = [false];
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\n') {
      out.push(quote !== null);
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        if (text[i + 1] === '\n') out.push(true);
        i++;
      } else if (text.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = null;
      }
      continue;
    }
    if (ch === '#') {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (ch === '"' || ch === "'") {
      quote = text.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      i += quote.length - 1;
    }
  }
  return out;
}

const SAME_LINE_GAP = /^[ \t]*;[ \t]*$/;
const LINE_GAP = /^[ \t]*(\r?\n[ \t]*)+$/;

class Printer {
  private out = '';
  /** Unidad de sangría del texto fuente: lo regenerado la respeta. */
  private readonly unit: string;
  constructor(
    private readonly src: string,
    private readonly parsed: Parsed,
    private readonly trusted?: Set<string>,
  ) {
    this.unit = indentUnit(src);
  }

  private clean(s: Stmt): boolean {
    const p = this.parsed.get(s.id);
    if (!p || !s.range || !p.range || p.range.from !== s.range.from) return false;
    return this.trusted?.has(s.id) || sameTree(s, p);
  }

  /** Separador entre `prev` y `s`: el original si eran vecinos en el texto. */
  private gap(prev: Stmt | null, s: Stmt, indent: string, first: boolean): { text: string; indented: boolean } {
    // Un comentario puede quedar con su sangría original: no afecta la sintaxis.
    const sameIndent = s.kind === 'comment' || indentAt(this.src, s.range?.from ?? 0) === indent;
    if (prev?.range && s.range && prev.range.to < s.range.from && sameIndent) {
      const g = this.src.slice(prev.range.to, s.range.from);
      const separated = !draftSeparator(prev, s) || /\n[ \t]*\r?\n/.test(g);
      if (separated && (SAME_LINE_GAP.test(g) || LINE_GAP.test(g))) return { text: g, indented: true };
    }
    if (first && !prev) return { text: '', indented: false };
    const blanks = first ? 0 : Math.max(s.blankBefore ?? 0, draftSeparator(prev, s) ? 1 : 0);
    return { text: '\n' + '\n'.repeat(blanks), indented: false };
  }

  body(stmts: Stmt[], indent: string, atModule: boolean) {
    let prev: Stmt | null = null;
    if (!stmts.some(isCode)) {
      // Cuerpo sin sentencias: `...` (SPEC §2.5).
      if (!atModule) this.out += '\n' + indent + '...';
    }
    stmts.forEach((s, i) => {
      const g = this.gap(prev, s, indent, i === 0);
      const paren = this.parenTuple(stmts, i);
      if (i === 0 && atModule) {
        // Prefijo del módulo (líneas en blanco iniciales) si s era la primera.
        if (s.range && /^\s*$/.test(this.src.slice(0, s.range.from)) && indentAt(this.src, s.range.from) === '') {
          this.out += this.src.slice(0, s.range.from);
        }
        this.stmt(s, indent, true, paren);
      } else {
        this.out += g.text;
        this.stmt(s, indent, g.indented, paren);
      }
      prev = s;
    });
  }

  /** ¿La tupla de `stmts[i]` necesita paréntesis por su vecina siguiente? */
  private parenTuple(stmts: Stmt[], i: number): boolean {
    const s = stmts[i]!;
    if (!needsTupleParens(stmts, i, (n) => (this.clean(n) ? this.src.slice(n.range!.from, n.range!.to) : firstCodeLine(n)))) {
      return false;
    }
    // Si ambas siguen siendo vecinas como en el texto original, Tree-sitter ya
    // las leyó por separado: no hay riesgo nuevo.
    const next = stmts.slice(i + 1).find(isCode)!;
    if (this.clean(s) && this.clean(next) && s.range!.to < next.range!.from) {
      const between = this.src.slice(s.range!.to, next.range!.from);
      if (/^(\s|#[^\n]*)*$/.test(between)) return false;
    }
    return true;
  }

  /** Emite `s`; `indented` indica si la sangría ya está escrita. */
  private stmt(s: Stmt, indent: string, indented: boolean, parenTuple = false) {
    let lead = indented ? '' : indent;
    // Con paréntesis forzados, el texto original no sirve si no los tenía.
    if (this.clean(s) && !(parenTuple && !/=\s*\(/.test(this.src.slice(s.range!.from, s.range!.to)))) {
      this.out += lead + this.reindent(s, indent);
      return;
    }
    const bodies = childBodies(s);
    if (bodies.length === 0 && s.kind !== 'def' && s.kind !== 'class' && s.kind !== 'if' && s.kind !== 'while' && s.kind !== 'for' && s.kind !== 'try') {
      const lines = genStmtLines(s, indent, { noLeadingBlank: true, parenTuple, unit: this.unit });
      this.out += lead + lines[0]!.slice(indent.length) + lines.slice(1).map((l) => '\n' + l).join('');
      return;
    }
    // Compuesta modificada: cabecera canónica y cuerpos recursivos.
    for (const c of s.inner ?? []) {
      this.out += lead + c + '\n';
      lead = indent;
    }
    const inner = indent + this.unit;
    const header = (text: string, comment: string | undefined) => text + (comment === undefined ? '' : `  ${comment}`);
    switch (s.kind) {
      case 'if':
        s.clauses.forEach((c, i) => {
          if (i === 0) this.out += lead + header(genHeader(s), s.trailing);
          else this.out += '\n' + indent + header(`elif ${genExpr(c.test)}:`, c.headerComment);
          this.out += '\n';
          this.bodyAfterHeader(c.body, inner);
        });
        if (s.orelse) {
          this.out += '\n' + indent + header('else:', s.elseComment) + '\n';
          this.bodyAfterHeader(s.orelse, inner);
        }
        break;
      case 'def':
      case 'class':
        this.out += lead + header(genHeader(s), s.trailing) + '\n';
        if (s.doc !== null) {
          this.out += inner + s.doc;
          if (s.body.length) this.out += '\n';
        }
        if (s.doc === null || s.body.length) this.bodyAfterHeader(s.body, inner, s.doc !== null);
        break;
      case 'while':
      case 'for':
        this.out += lead + header(genHeader(s), s.trailing) + '\n';
        this.bodyAfterHeader(s.body, inner);
        break;
      case 'try':
        this.out += lead + header('try:', s.trailing) + '\n';
        this.bodyAfterHeader(s.body, inner);
        for (const h of s.handlers) {
          this.out += '\n' + indent + header(handlerHeader(h), h.headerComment) + '\n';
          this.bodyAfterHeader(h.body, inner);
        }
        if (s.orelse) {
          this.out += '\n' + indent + header('else:', s.elseComment) + '\n';
          this.bodyAfterHeader(s.orelse, inner);
        }
        if (s.finalbody) {
          this.out += '\n' + indent + header('finally:', s.finallyComment) + '\n';
          this.bodyAfterHeader(s.finalbody, inner);
        }
        break;
    }
  }

  /** Cuerpo que empieza en una línea nueva ya abierta (después de `\n`). */
  private bodyAfterHeader(b: Stmt[], indent: string, hasDoc = false) {
    if (!b.some(isCode) && !hasDoc) {
      this.out += indent + '...';
      if (b.length) this.out += '\n';
      b.forEach((s, i) => {
        this.stmt(s, indent, false);
        if (i < b.length - 1) this.out += '\n';
      });
      return;
    }
    let prev: Stmt | null = null;
    b.forEach((s, i) => {
      const paren = this.parenTuple(b, i);
      if (i === 0) {
        // Después del docstring, las líneas en blanco que lo separan del resto (como en `G`).
        if (hasDoc) this.out += '\n'.repeat(s.blankBefore ?? 0);
        this.stmt(s, indent, false, paren);
      } else {
        const g = this.gap(prev, s, indent, false);
        this.out += g.text;
        this.stmt(s, indent, g.indented, paren);
      }
      prev = s;
    });
  }

  /** Texto original de `s`, re-sangrado de su nivel de origen a `indent`. */
  private reindent(s: Stmt, indent: string): string {
    const text = this.src.slice(s.range!.from, s.range!.to);
    const from = indentAt(this.src, s.range!.from);
    if (from === indent) return text;
    const interior = stringInteriorLines(text);
    return text
      .split('\n')
      .map((line, i) => {
        if (i === 0 || interior[i]) return line;
        if (line.trim() === '') return line.trimEnd();
        return line.startsWith(from) ? indent + line.slice(from.length) : line;
      })
      .join('\n');
  }

  finish(mod: Module): string {
    const last = mod.body[mod.body.length - 1];
    // Sin sentencias, un texto de solo espacios y líneas en blanco queda igual.
    if (!last) return /^\s*$/.test(this.src) ? this.src : '';
    if (last.range && this.clean(last) && /^\s*$/.test(this.src.slice(last.range.to))) {
      return this.out + this.src.slice(last.range.to);
    }
    return this.out + '\n';
  }
}

/** Texto del workspace `mod`, reutilizando `src` para lo que no cambió. */
/**
 * `trusted`: IDs de sentencias que se sabe que no cambiaron desde el último
 * parseo (sus bloques no se tocaron); se dan por limpias sin compararlas.
 */
export function printModule(mod: Module, src: string, parsed: Parsed, trusted?: Set<string>): string {
  const p = new Printer(src, parsed, trusted);
  p.body(mod.body, '', true);
  return p.finish(mod);
}

/** Cambio mínimo (prefijo y sufijo comunes) que lleva de `a` a `b`. */
export function minimalChange(a: string, b: string): TextChange | null {
  if (a === b) return null;
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, insert: b.slice(start, endB) };
}
