/**
 * Escribir una expresión en un hueco (M64): el texto que escribe el alumno se
 * convierte en bloques con el mismo parser de la sincronización. Puro (se
 * prueba en Node): la parte del lienzo está en `canvaskeys.ts`.
 */
import { stmtState, type BState } from '../blocks/convert.js';
import type { PyParser } from '../sync/parser.js';
import { toBlocks, type IdGen } from '../sync/toBlocks.js';

export type HoleResult = { ok: true; state: BState } | { ok: false; error: string };

/** Los bloques de la expresión `code`, o por qué no se puede poner en un hueco. */
export function parseHoleExpr(code: string, parser: PyParser, newId: IdGen): HoleResult {
  const src = code.trim();
  if (!src) return { ok: false, error: 'Escribí una expresión, como 1 + 2 o len(lista).' };
  const text = src + '\n';
  const r = toBlocks(parser.parse(text), text, newId, (c) => parser.parse(c));
  if (r.errors.length || r.issues.length || r.divergences.length)
    return { ok: false, error: 'No es una expresión de Python válida: no cambió nada.' };
  const body = r.module.body.filter((s) => s.kind !== 'comment');
  if (body.length !== 1) return { ok: false, error: 'Escribí una sola expresión.' };
  const s = body[0]!;
  if (s.kind !== 'expr')
    return { ok: false, error: 'Eso es una sentencia, no una expresión: en un hueco va un valor, como 1 + 2, nombre o f(x).' };
  const state = stmtState(s).inputs?.VALUE?.block;
  if (!state) return { ok: false, error: 'No es una expresión de Python válida: no cambió nada.' };
  return { ok: true, state };
}
