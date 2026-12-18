/** Preferencias (M99): valores por defecto, migración de las claves viejas y archivos importados. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFS,
  exportPrefs,
  importPrefs,
  LEGACY_KEYS,
  loadPrefs,
  PREFS_KEY,
  resolveTheme,
  siguienteTamano,
  TAMANOS,
  unitOf,
  type Prefs,
} from '../src/app/prefs.js';
import { indentUnit, INDENT, setDefaultIndent } from '../src/sync/generate.js';

/** Un `localStorage` en memoria; `failWrites` simula un almacenamiento lleno. */
function memoryStore(init: Record<string, string> = {}, failWrites = false) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failWrites) throw new DOMException('lleno', 'QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('loadPrefs', () => {
  it('sin nada guardado da los valores por defecto y no escribe', () => {
    const s = memoryStore();
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
    expect(s.m.size).toBe(0);
  });

  it('migra las claves viejas sin perder valores y las borra', () => {
    const s = memoryStore({ 'hijitus-theme': 'dark', 'hijitus-precargada': '1', 'hijitus-memory-view': '1', otra: 'x' });
    const p = loadPrefs(s);
    expect(p).toEqual({ ...DEFAULT_PREFS, tema: 'oscuro', entradaPrecargada: true, vistaMemoria: true });
    expect(JSON.parse(s.m.get(PREFS_KEY)!)).toEqual(p);
    for (const k of LEGACY_KEYS) expect(s.m.has(k)).toBe(false);
    expect(s.m.get('otra')).toBe('x');
    // La segunda vez lee la clave nueva.
    expect(loadPrefs(s)).toEqual(p);
  });

  it('el tema claro elegido a mano se conserva (no vuelve a seguir al sistema)', () => {
    expect(loadPrefs(memoryStore({ 'hijitus-theme': 'light' })).tema).toBe('claro');
    expect(loadPrefs(memoryStore({ 'hijitus-precargada': '0' })).tema).toBe('sistema');
  });

  it('si no se puede guardar, las claves viejas quedan para la próxima vez', () => {
    const s = memoryStore({ 'hijitus-theme': 'dark' }, true);
    expect(loadPrefs(s).tema).toBe('oscuro');
    expect(s.m.get('hijitus-theme')).toBe('dark');
  });

  it('lo guardado que no vale toma el valor por defecto, campo por campo', () => {
    expect(loadPrefs(memoryStore({ [PREFS_KEY]: '{roto' }))).toEqual(DEFAULT_PREFS);
    expect(loadPrefs(memoryStore({ [PREFS_KEY]: '[1]' }))).toEqual(DEFAULT_PREFS);
    const s = memoryStore({ [PREFS_KEY]: JSON.stringify({ tema: 'azul', sangria: '2', limpiarConsola: 'no', vistaMemoria: true }) });
    expect(loadPrefs(s)).toEqual({ ...DEFAULT_PREFS, sangria: '2', vistaMemoria: true });
  });
});

describe('exportar e importar', () => {
  const mine: Prefs = {
    tema: 'oscuro',
    entradaPrecargada: true,
    vistaMemoria: false,
    sangria: 'tab',
    limpiarConsola: false,
    tamanoLetra: 150,
    avisosEstaticos: false,
  };

  it('lo exportado se importa igual', () => {
    const text = exportPrefs(mine);
    expect(JSON.parse(text)).toMatchObject({ hijitus: 'preferencias', formato: 1 });
    expect(importPrefs(text, DEFAULT_PREFS)).toEqual({ ok: true, prefs: mine });
  });

  it('lo que el archivo no trae conserva el valor actual', () => {
    const r = importPrefs(JSON.stringify({ hijitus: 'preferencias', formato: 1, sangria: '2' }), mine);
    expect(r).toEqual({ ok: true, prefs: { ...mine, sangria: '2' } });
  });

  it.each([
    ['no es JSON', '{roto', /no es JSON/],
    ['es otro archivo', JSON.stringify({ tema: 'oscuro' }), /No es un archivo de preferencias/],
    ['es un arreglo', '[]', /No es un archivo de preferencias/],
    ['formato desconocido', JSON.stringify({ hijitus: 'preferencias', formato: 2 }), /formato 2/],
    ['clave desconocida', JSON.stringify({ hijitus: 'preferencias', formato: 1, tamaño: 14 }), /«tamaño» no es una preferencia/],
    ['valor inválido', JSON.stringify({ hijitus: 'preferencias', formato: 1, tema: 'oscuro', sangria: '8' }), /«sangria» no puede valer "8"/],
    ['tipo inválido', JSON.stringify({ hijitus: 'preferencias', formato: 1, limpiarConsola: 'sí' }), /«limpiarConsola»/],
    ['tamaño fuera de rango', JSON.stringify({ hijitus: 'preferencias', formato: 1, tamanoLetra: 900 }), /«tamanoLetra» no puede valer 900/],
  ])('rechaza un archivo inválido sin tocar nada: %s', (_, text, error) => {
    const current = structuredClone(mine);
    const r = importPrefs(text, current);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(error);
    expect(current).toEqual(mine);
  });
});

describe('ayudas', () => {
  afterEach(() => setDefaultIndent(INDENT));

  it('el tamaño de letra sube y baja por los escalones, y en la punta se queda (M98)', () => {
    expect(siguienteTamano(100, 1)).toBe(110);
    expect(siguienteTamano(100, -1)).toBe(90);
    expect(siguienteTamano(105, 1)).toBe(110);
    expect(siguienteTamano(105, -1)).toBe(100);
    expect(siguienteTamano(TAMANOS[0], -1)).toBe(TAMANOS[0]);
    expect(siguienteTamano(250, 1)).toBe(250);
    expect(loadPrefs(memoryStore({ [PREFS_KEY]: JSON.stringify({ tamanoLetra: 12.5 }) })).tamanoLetra).toBe(100);
  });

  it('unitOf y resolveTheme', () => {
    expect([unitOf('4'), unitOf('2'), unitOf('tab')]).toEqual(['    ', '  ', '\t']);
    expect(resolveTheme('sistema', true)).toBe('dark');
    expect(resolveTheme('sistema', false)).toBe('light');
    expect(resolveTheme('claro', true)).toBe('light');
    expect(resolveTheme('oscuro', false)).toBe('dark');
  });

  it('la sangría preferida rige solo donde no hay bloques sangrados', () => {
    setDefaultIndent('\t');
    expect(indentUnit('x = 1\n')).toBe('\t');
    expect(indentUnit('if x:\n    y = 1\n')).toBe('    ');
  });
});
