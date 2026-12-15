/**
 * Las preferencias vigentes (M99). No importa nada de la interfaz, así que
 * cualquier módulo puede leerlas al cargar (el tema se decide antes de crear
 * el editor). La primera lectura migra las claves sueltas de antes.
 */
import { loadPrefs, savePrefs, type Prefs } from './prefs.js';

let current: Prefs | undefined;
const listeners = new Set<(p: Prefs, prev: Prefs) => void>();

export function prefs(): Readonly<Prefs> {
  current ??= loadPrefs(localStorage);
  return current;
}

/** Cambia y guarda; avisa a los que escuchan solo si algo cambió. */
export function setPrefs(change: Partial<Prefs>): void {
  const prev = prefs();
  const next: Prefs = { ...prev, ...change };
  if ((Object.keys(next) as (keyof Prefs)[]).every((k) => next[k] === prev[k])) return;
  current = next;
  try {
    savePrefs(localStorage, next);
  } catch {
    // Sin lugar o sin permiso: vale para esta sesión.
  }
  for (const f of listeners) f(next, prev);
}

export function onPrefsChange(f: (p: Prefs, prev: Prefs) => void): void {
  listeners.add(f);
}
