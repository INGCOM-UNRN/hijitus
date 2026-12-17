/**
 * Dónde quedó el cursor de cada archivo (M95), para encontrarlo igual
 * después de recargar. Puro (se prueba en Node): recibe el almacén.
 *
 * Se guarda en `localStorage` (`hijitus-cursores`) por clave de archivo: la
 * selección (`anchor`, `head`, en unidades de CodeMirror) y la primera línea
 * que se veía (`top`, desde 1). Como mucho `MAX_CURSORES` archivos: el que
 * se tocó hace más tiempo se va primero.
 */

export const CURSORES_KEY = 'hijitus-cursores';
export const MAX_CURSORES = 100;

export interface Cursor {
  anchor: number;
  head: number;
  /** Primera línea visible del texto, desde 1. */
  top: number;
}

type Store = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const entero = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

function esCursor(x: unknown): x is Cursor {
  if (!x || typeof x !== 'object') return false;
  const c = x as Record<string, unknown>;
  return entero(c.anchor) && entero(c.head) && entero(c.top) && c.top >= 1;
}

/** Los cursores guardados, en orden del más viejo al más nuevo. Lo que no vale se descarta. */
export function loadCursores(store: Store): Map<string, Cursor> {
  const out = new Map<string, Cursor>();
  let raw: unknown;
  try {
    raw = JSON.parse(store.getItem(CURSORES_KEY) ?? '[]');
  } catch {
    return out;
  }
  if (!Array.isArray(raw)) return out;
  for (const e of raw) {
    if (Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && esCursor(e[1])) {
      const { anchor, head, top } = e[1];
      out.set(e[0], { anchor, head, top });
    }
  }
  return out;
}

/** Guarda el cursor de `clave` como el más reciente, y poda los más viejos. Nunca falla. */
export function saveCursor(store: Store, clave: string, c: Cursor): void {
  const all = loadCursores(store);
  all.delete(clave);
  all.set(clave, c);
  while (all.size > MAX_CURSORES) all.delete(all.keys().next().value!);
  try {
    store.setItem(CURSORES_KEY, JSON.stringify([...all]));
  } catch {
    // Sin espacio o sin localStorage: el cursor no es imprescindible.
  }
}

/** El cursor guardado, ajustado a un texto de `length` caracteres y `lines` líneas (pudo cambiar). */
export function clampCursor(c: Cursor, length: number, lines: number): Cursor {
  return {
    anchor: Math.min(c.anchor, length),
    head: Math.min(c.head, length),
    top: Math.max(1, Math.min(c.top, lines)),
  };
}
