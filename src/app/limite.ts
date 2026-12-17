/**
 * Límite del watchdog (§5): corta un programa que corre sin parar. Es por
 * sesión (SPEC §5): se recuerda en `sessionStorage`, no entre sesiones. Se
 * elige en Ver › Configuración, y `ejecucion.ts` lo aplica a los dos runtimes.
 */
export const LIMITE_KEY = 'hijitus-watchdog';

/** Las opciones, en segundos (0: sin límite). */
export const LIMITES: readonly [segundos: number, texto: string][] = [
  [10, '10 s'],
  [30, '30 s'],
  [60, '1 min'],
  [300, '5 min'],
  [0, 'sin límite'],
];

const listeners = new Set<(s: number) => void>();

export function limite(): number {
  const v = Number(sessionStorage.getItem(LIMITE_KEY));
  return LIMITES.some(([s]) => s === v) && sessionStorage.getItem(LIMITE_KEY) !== null ? v : 10;
}

export function setLimite(s: number) {
  if (!LIMITES.some(([x]) => x === s) || s === limite()) return;
  sessionStorage.setItem(LIMITE_KEY, String(s));
  for (const f of listeners) f(s);
}

export function onLimite(f: (s: number) => void) {
  listeners.add(f);
}
