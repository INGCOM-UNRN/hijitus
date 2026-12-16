/**
 * Mapa de posiciones (SPEC §4.3): de una posición de CPython (línea 1-based,
 * columnas en bytes UTF-8) a un rango del texto en UTF-16 y a la sentencia
 * del modelo que la contiene. Se indexa por rango, no por número de línea,
 * así que resuelve varias sentencias en una misma línea y sentencias
 * multilínea.
 */
import type { Module, Range, Stmt } from '../sync/model.js';
import { walkStmts } from '../sync/model.js';
import { byteColToUtf16, type PyPos } from './protocol.js';

/** Índices de inicio de cada línea del texto. */
export function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}

/** Rango UTF-16 de una posición de CPython en `text`. */
export function pyPosToRange(text: string, starts: number[], p: PyPos): Range {
  const lineText = (n: number) => {
    const s = starts[n - 1] ?? text.length;
    const e = starts[n] !== undefined ? starts[n]! - 1 : text.length;
    return text.slice(s, e);
  };
  const base = (n: number) => starts[n - 1] ?? text.length;
  if (p.col === null) {
    const s = base(p.line);
    return { from: s + (/^[ \t]*/.exec(lineText(p.line))?.[0].length ?? 0), to: s + lineText(p.line).length };
  }
  const from = base(p.line) + byteColToUtf16(lineText(p.line), p.col);
  const to = base(p.endLine) + byteColToUtf16(lineText(p.endLine), p.endCol ?? p.col);
  return { from, to: Math.max(from, to) };
}

/** La sentencia más interna cuyo rango contiene `offset`. */
export function stmtAt(m: Module, offset: number): Stmt | null {
  let best: Stmt | null = null;
  for (const { stmt } of walkStmts(m.body)) {
    const r = stmt.range;
    if (!r || offset < r.from || offset > r.to) continue;
    if (!best || r.to - r.from <= best.range!.to - best.range!.from) best = stmt;
  }
  return best;
}

/** La línea de `text` que contiene `pos`, sin la sangría. */
function lineAround(text: string, pos: number): Range {
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  const nl = text.indexOf('\n', pos);
  const end = nl < 0 ? text.length : nl;
  const indent = /^[ \t]*/.exec(text.slice(start, end))![0].length;
  return { from: start + indent, to: end };
}

/**
 * Rango a resaltar para la sentencia `s` cuando la ejecución está en `at`:
 * - sentencia simple: la sentencia entera;
 * - compuesta: la línea que se ejecuta (la cabecera, o la de un `elif`/`else`
 *   al evaluar esa cláusula). En un bucle se resalta solo la cabecera (§4.2);
 * - opaca (p. ej. un `try`): la línea que se ejecuta, no el bloque entero.
 */
export function highlightRange(text: string, s: Stmt, at?: number): Range {
  const r = s.range!;
  if (s.kind === 'if' || s.kind === 'while' || s.kind === 'for' || s.kind === 'def' || s.kind === 'class' || s.kind === 'try' || s.kind === 'opaque') {
    return lineAround(text, at !== undefined && at >= r.from && at <= r.to ? at : r.from);
  }
  return r;
}
