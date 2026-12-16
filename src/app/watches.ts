/**
 * Expresiones vigiladas (M25): qué se acepta y dónde se guardan. Puro: la
 * evaluación la hace el harness en cada pausa, con la misma regla.
 *
 * Una expresión se rechaza si puede tener efectos (una llamada, `:=`, una
 * lambda, una comprensión, `await` o `yield`), porque evaluarla en cada pausa
 * cambiaría el programa que se depura. Es la regla de `_subexprs`.
 */
import { parser } from '@lezer/python';
import { MAX_WATCH_CHARS, MAX_WATCHES } from '../runtime/protocol.js';

const EFFECTS: Record<string, string> = {
  CallExpression: 'una llamada a una función',
  NamedExpression: 'una asignación con :=',
  LambdaExpression: 'una lambda',
  ArrayComprehensionExpression: 'una comprensión',
  DictionaryComprehensionExpression: 'una comprensión',
  SetComprehensionExpression: 'una comprensión',
  ComprehensionExpression: 'una comprensión',
  AwaitExpression: 'await',
  YieldExpression: 'yield',
};

/** Por qué no se puede vigilar `text`, o null si se puede. */
export function watchProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return 'Escribí una expresión.';
  if (t.length > MAX_WATCH_CHARS) return `La expresión es demasiado larga (más de ${MAX_WATCH_CHARS} caracteres).`;
  const tree = parser.parse(t);
  const top = tree.topNode.firstChild;
  let error = !top || top.nextSibling !== null || top.name !== 'ExpressionStatement';
  let effect: string | null = null;
  tree.iterate({
    enter: (n) => {
      if (n.type.isError) error = true;
      effect ??= EFFECTS[n.name] ?? null;
    },
  });
  if (error) return 'No es una expresión de Python (por ejemplo: total / n, lista[0], x > 3).';
  if (effect)
    return `Tiene ${effect}: una expresión vigilada se evalúa en cada pausa, y no puede tener nada que cambie el programa. Vigilá las variables que usa.`;
  return null;
}

const PREFIX = 'hijitus-vigiladas:';

type KV = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Las expresiones guardadas del archivo de clave `clave` (estable al renombrar). */
export function loadWatches(clave: string, store: KV = localStorage): string[] {
  try {
    const v = JSON.parse(store.getItem(PREFIX + clave) ?? '[]') as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === 'string' && watchProblem(x) === null).slice(0, MAX_WATCHES);
  } catch {
    return [];
  }
}

export function saveWatches(clave: string, list: readonly string[], store: KV = localStorage): void {
  try {
    if (list.length) store.setItem(PREFIX + clave, JSON.stringify(list.slice(0, MAX_WATCHES)));
    else store.removeItem(PREFIX + clave);
  } catch {
    // Sin espacio en localStorage: la lista vale para esta sesión.
  }
}
