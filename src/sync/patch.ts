/**
 * Edición desde bloques: parches de texto acotados a una sentencia
 * (SPEC §2.2). El resto del archivo queda byte a byte igual (SPEC §1.2.4).
 */
import { genStmtLines, indentUnit } from './generate.js';
import type { Stmt } from './model.js';

/** Cambio de texto con la forma de una transacción de CodeMirror. */
export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** Sangría (espacios/tabs) de la línea donde empieza `pos`. */
export function indentAt(text: string, pos: number): string {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, pos))![0];
}

/**
 * Reemplaza el rango de `stmt` (el de su texto de origen, incluido su
 * comentario final) por su forma canónica con la sangría de su posición.
 */
export function stmtPatch(text: string, stmt: Stmt): TextChange {
  if (!stmt.range) throw new Error('La sentencia no tiene rango en el texto');
  const { from, to } = stmt.range;
  const indent = indentAt(text, from);
  const lines = genStmtLines(stmt, indent, { noLeadingBlank: true, unit: indentUnit(text) });
  // La primera línea ya está precedida por la sangría existente en el texto.
  const insert = [lines[0]!.slice(indent.length), ...lines.slice(1)].join('\n');
  return { from, to, insert };
}

export function applyChange(text: string, c: TextChange): string {
  return text.slice(0, c.from) + c.insert + text.slice(c.to);
}
