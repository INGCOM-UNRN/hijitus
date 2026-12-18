/**
 * Preferencias del alumno (M99): leerlas con sus valores por defecto, migrar
 * las claves sueltas de antes y validar un archivo exportado. Es puro: recibe
 * el almacenamiento y se prueba en Node (`test/prefs.test.ts`). El estado vivo
 * está en `prefstore.ts` y el diálogo en `prefsui.ts`.
 *
 * El límite de tiempo no está acá: SPEC §5 lo hace configurable por sesión, y
 * se guarda en `sessionStorage` (`ejecucion.ts`). El tamaño de letra (M98) es
 * un porcentaje: el del editor, la terminal, el inspector y el zoom de los bloques.
 */

export type Tema = 'sistema' | 'claro' | 'oscuro';
/** Sangría de un archivo que todavía no tiene bloques sangrados. */
export type Sangria = '4' | '2' | 'tab';

export interface Prefs {
  tema: Tema;
  entradaPrecargada: boolean;
  vistaMemoria: boolean;
  sangria: Sangria;
  limpiarConsola: boolean;
  /** Tamaño de letra, en porcentaje (M98). */
  tamanoLetra: number;
  /** Avisos estáticos suaves en editor y bloques (M139). */
  avisosEstaticos: boolean;
}

/** Los tamaños de letra que recorren Ctrl+= y Ctrl+- (M98). */
export const TAMANOS = [70, 80, 90, 100, 110, 125, 150, 175, 200, 250] as const;

/** El tamaño que sigue a `actual` hacia arriba (`+1`) o hacia abajo (`-1`); en la punta, el mismo. */
export function siguienteTamano(actual: number, dir: 1 | -1): number {
  if (dir > 0) return TAMANOS.find((t) => t > actual) ?? actual;
  return [...TAMANOS].reverse().find((t) => t < actual) ?? actual;
}

export const PREFS_KEY = 'hijitus-preferencias';

export const DEFAULT_PREFS: Readonly<Prefs> = {
  tema: 'sistema',
  entradaPrecargada: false,
  vistaMemoria: false,
  sangria: '4',
  limpiarConsola: true,
  tamanoLetra: 100,
  avisosEstaticos: true,
};

/** Las claves sueltas de antes de M99, que `loadPrefs` migra y borra. */
export const LEGACY_KEYS = ['hijitus-theme', 'hijitus-precargada', 'hijitus-memory-view'] as const;

const oneOf =
  <T extends string>(...xs: T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (xs as string[]).includes(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isTamano = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= TAMANOS[0] && v <= TAMANOS[TAMANOS.length - 1]!;

const VALID: { [K in keyof Prefs]: (v: unknown) => v is Prefs[K] } = {
  tema: oneOf<Tema>('sistema', 'claro', 'oscuro'),
  entradaPrecargada: isBool,
  vistaMemoria: isBool,
  sangria: oneOf<Sangria>('4', '2', 'tab'),
  limpiarConsola: isBool,
  tamanoLetra: isTamano,
  avisosEstaticos: isBool,
};

const KEYS = Object.keys(VALID) as (keyof Prefs)[];

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lo guardado, campo por campo: lo que falta o no vale toma el valor por defecto. */
function lenient(v: unknown): Prefs {
  const p: Prefs = { ...DEFAULT_PREFS };
  if (!isObject(v)) return p;
  for (const k of KEYS) if (VALID[k](v[k])) (p as unknown as Record<string, unknown>)[k] = v[k];
  return p;
}

/**
 * Las preferencias guardadas. La primera vez (sin `PREFS_KEY`) las arma con
 * las claves sueltas de antes y las guarda juntas; las sueltas se borran solo
 * si se pudo guardar, así no se pierde ningún valor.
 */
export function loadPrefs(store: Store): Prefs {
  const raw = store.getItem(PREFS_KEY);
  if (raw !== null) return lenient(parseJson(raw));
  const p: Prefs = { ...DEFAULT_PREFS };
  const [theme, preload, memory] = LEGACY_KEYS.map((k) => store.getItem(k));
  if (theme === 'light') p.tema = 'claro';
  else if (theme === 'dark') p.tema = 'oscuro';
  if (preload === '1') p.entradaPrecargada = true;
  if (memory === '1') p.vistaMemoria = true;
  if (theme === null && preload === null && memory === null) return p;
  try {
    savePrefs(store, p);
  } catch {
    return p;
  }
  for (const k of LEGACY_KEYS) store.removeItem(k);
  return p;
}

export function savePrefs(store: Pick<Storage, 'setItem'>, p: Prefs): void {
  store.setItem(PREFS_KEY, JSON.stringify(p));
}

/** El archivo que se descarga con «Exportar…». */
export function exportPrefs(p: Prefs): string {
  return `${JSON.stringify({ hijitus: 'preferencias', formato: 1, ...p }, null, 2)}\n`;
}

export type ImportResult = { ok: true; prefs: Prefs } | { ok: false; error: string };

/**
 * Lee un archivo exportado. Es estricto: ante cualquier problema lo rechaza
 * entero, con el motivo, y no cambia nada. Lo que el archivo no trae conserva
 * el valor de `current`.
 */
export function importPrefs(text: string, current: Prefs): ImportResult {
  const v = parseJson(text);
  if (v === undefined) return { ok: false, error: 'El archivo no es JSON.' };
  if (!isObject(v) || v.hijitus !== 'preferencias') return { ok: false, error: 'No es un archivo de preferencias de hijitus.' };
  if (v.formato !== 1) return { ok: false, error: `El archivo es del formato ${JSON.stringify(v.formato)}, y este hijitus lee el formato 1.` };
  const p: Prefs = { ...current };
  for (const [k, x] of Object.entries(v)) {
    if (k === 'hijitus' || k === 'formato') continue;
    if (!(k in VALID)) return { ok: false, error: `«${k}» no es una preferencia.` };
    const key = k as keyof Prefs;
    if (!VALID[key](x)) return { ok: false, error: `«${k}» no puede valer ${JSON.stringify(x)}.` };
    (p as unknown as Record<string, unknown>)[key] = x;
  }
  return { ok: true, prefs: p };
}

/** La unidad de sangría de cada opción. */
export function unitOf(s: Sangria): string {
  return s === 'tab' ? '\t' : ' '.repeat(Number(s));
}

/** El tema que se ve: `sistema` sigue a `prefers-color-scheme`. */
export function resolveTheme(t: Tema, systemDark: boolean): 'light' | 'dark' {
  return t === 'oscuro' || (t === 'sistema' && systemDark) ? 'dark' : 'light';
}
