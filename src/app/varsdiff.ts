/**
 * Variables que cambiaron entre dos pausas (M81). Es puro y se prueba en Node
 * (`test/varsdiff.test.ts`).
 *
 * Los valores se comparan con las referencias resueltas: el inspector manda
 * la segunda aparición de una lista como `ref` (el mismo objeto), así que
 * `b.append(2)` con `b = a` cambia también `a`, aunque `a` llegue como `ref`
 * en una pausa y completo en la otra.
 */
import type { Frame, Value } from '../runtime/protocol.js';

export type Change = { kind: 'nueva' } | { kind: 'cambió'; antes: string };

/**
 * Clave de un frame: su altura contada desde el módulo y su función. La pila
 * llega del más interno al módulo, así que la altura no cambia al llamar a
 * otra función más adentro.
 */
export function frameKey(stack: readonly Frame[], i: number): string {
  return `${stack.length - 1 - i}:${stack[i]!.name}`;
}

/** Texto de un valor con las referencias resueltas (sin las etiquetas `#n`, que cambian de una pausa a otra). */
export function resolver(stack: readonly Frame[], ret?: Value): (v: Value) => string {
  const full = new Map<number, Value>();
  const collect = (v: Value) => {
    if (v.t === 'list' || v.t === 'tuple' || v.t === 'dict' || v.t === 'set') {
      if (!full.has(v.id)) full.set(v.id, v);
      for (const x of v.items) for (const y of Array.isArray(x) ? x : [x]) collect(y);
    }
  };
  for (const f of stack) for (const [, v] of f.vars) collect(v);
  if (ret) collect(ret);
  const show = (v: Value, open: Set<number>): string => {
    if (v.t === 'ref') {
      const target = full.get(v.id);
      if (!target || open.has(v.id)) return `${v.of}…`;
      return show(target, open);
    }
    if (v.t === 'list' || v.t === 'tuple' || v.t === 'dict' || v.t === 'set') {
      const inner = new Set(open).add(v.id);
      const items = v.items.map((x) => (Array.isArray(x) ? `${show(x[0], inner)}: ${show(x[1], inner)}` : show(x, inner)));
      if (v.cut) items.push(`… +${v.cut}`);
      const [o, c] = v.t === 'list' ? ['[', ']'] : v.t === 'tuple' ? ['(', ')'] : ['{', '}'];
      return `${o}${items.join(', ')}${c}`;
    }
    if (v.t === 'str') return JSON.stringify(v.v) + (v.cut ? '…' : '');
    return 'v' in v ? v.v : '';
  };
  return (v) => show(v, new Set());
}

/**
 * Lo que cambió de `prev` a `cur`, por frame (`frameKey`) y nombre. Un frame
 * que no estaba en la pausa anterior no marca nada: es la llamada entera la
 * que es nueva, no cada variable. La primera pausa tampoco marca nada.
 */
export function diffPause(prev: readonly Frame[] | null, cur: readonly Frame[]): Map<string, Map<string, Change>> {
  const out = new Map<string, Map<string, Change>>();
  if (!prev) return out;
  const before = resolver(prev);
  const now = resolver(cur);
  const old = new Map<string, Map<string, Value>>();
  prev.forEach((f, i) => {
    old.set(frameKey(prev, i), new Map(f.vars));
  });
  cur.forEach((f, i) => {
    const key = frameKey(cur, i);
    const was = old.get(key);
    if (!was) return;
    const changes = new Map<string, Change>();
    for (const [name, v] of f.vars) {
      const w = was.get(name);
      if (w === undefined) changes.set(name, { kind: 'nueva' });
      else {
        const a = before(w);
        if (a !== now(v)) changes.set(name, { kind: 'cambió', antes: a });
      }
    }
    if (changes.size) out.set(key, changes);
  });
  return out;
}
