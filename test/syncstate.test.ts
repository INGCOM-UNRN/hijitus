/** Máquina de estados de la sincronización (M18): cada transición, válida e inválida. */
import { describe, expect, it } from 'vitest';
import { InvalidTransition, PilasSucias, SyncState, type BloquesFase, type TextoFase } from '../src/app/sync/state.js';

const TEXTO: TextoFase[] = ['al-dia', 'pendiente', 'sincronizando', 'error', 'grande'];
const BLOQUES: BloquesFase[] = ['al-dia', 'programada', 'arrastrando', 'imprimiendo'];

/** Un estado con `texto` en la fase pedida, por el camino válido. */
function enTexto(f: TextoFase): SyncState {
  const s = new SyncState();
  if (f === 'pendiente') s.textoEditado(false);
  if (f === 'grande') s.textoEditado(true);
  if (f === 'sincronizando' || f === 'error') s.textoEmpieza();
  if (f === 'error') s.textoTermina('error');
  expect(s.texto).toBe(f);
  return s;
}

function enBloques(f: BloquesFase): SyncState {
  const s = new SyncState();
  if (f !== 'al-dia') s.bloquesCambiaron();
  if (f === 'imprimiendo' || f === 'arrastrando') s.bloquesEmpieza();
  if (f === 'arrastrando') s.bloquesArrastrando();
  expect(s.bloques).toBe(f);
  return s;
}

/** [evento, desde, hacia o null si es inválida] */
const textoTabla: [string, (s: SyncState) => void, Record<TextoFase, TextoFase | null>][] = [
  ['editar', (s) => s.textoEditado(false), { 'al-dia': 'pendiente', pendiente: 'pendiente', sincronizando: null, error: 'pendiente', grande: 'pendiente' }],
  ['editar (grande)', (s) => s.textoEditado(true), { 'al-dia': 'grande', pendiente: 'grande', sincronizando: null, error: 'grande', grande: 'grande' }],
  ['empezar', (s) => s.textoEmpieza(), { 'al-dia': 'sincronizando', pendiente: 'sincronizando', sincronizando: null, error: 'sincronizando', grande: 'sincronizando' }],
  ['terminar al día', (s) => s.textoTermina('al-dia'), { 'al-dia': null, pendiente: null, sincronizando: 'al-dia', error: null, grande: null }],
  ['terminar a la espera', (s) => s.textoTermina('espera'), { 'al-dia': null, pendiente: null, sincronizando: 'pendiente', error: null, grande: null }],
  ['terminar con error', (s) => s.textoTermina('error'), { 'al-dia': null, pendiente: null, sincronizando: 'error', error: null, grande: null }],
];

const bloquesTabla: [string, (s: SyncState) => void, Record<BloquesFase, BloquesFase | null>][] = [
  ['cambiar', (s) => s.bloquesCambiaron(), { 'al-dia': 'programada', programada: 'programada', arrastrando: 'arrastrando', imprimiendo: null }],
  ['empezar', (s) => s.bloquesEmpieza(), { 'al-dia': 'imprimiendo', programada: 'imprimiendo', arrastrando: 'imprimiendo', imprimiendo: null }],
  ['arrastrar', (s) => s.bloquesArrastrando(), { 'al-dia': null, programada: null, arrastrando: null, imprimiendo: 'arrastrando' }],
  ['terminar', (s) => s.bloquesTermina(), { 'al-dia': null, programada: null, arrastrando: null, imprimiendo: 'al-dia' }],
];

describe('texto → bloques', () => {
  for (const [evento, f, hacia] of textoTabla) {
    for (const desde of TEXTO) {
      const to = hacia[desde];
      it(`${evento} desde ${desde}: ${to ?? 'inválida'}`, () => {
        const s = enTexto(desde);
        if (to === null) expect(() => f(s)).toThrow(InvalidTransition);
        else {
          f(s);
          expect(s.texto).toBe(to);
        }
      });
    }
  }

  it('textoAtrasado: pendiente o grande', () => {
    expect(TEXTO.filter((f) => enTexto(f).textoAtrasado)).toEqual(['pendiente', 'grande']);
  });
});

describe('bloques → texto', () => {
  for (const [evento, f, hacia] of bloquesTabla) {
    for (const desde of BLOQUES) {
      const to = hacia[desde];
      it(`${evento} desde ${desde}: ${to ?? 'inválida'}`, () => {
        const s = enBloques(desde);
        if (to === null) expect(() => f(s)).toThrow(InvalidTransition);
        else {
          f(s);
          expect(s.bloques).toBe(to);
        }
      });
    }
  }

  it('cambiar pide programar solo la primera vez', () => {
    const s = new SyncState();
    expect(s.bloquesCambiaron()).toBe(true);
    expect(s.bloquesCambiaron()).toBe(false);
    s.bloquesEmpieza();
    s.bloquesArrastrando();
    expect(s.bloquesCambiaron()).toBe(false);
  });
});

describe('re-parseo diferido', () => {
  it('se completa una vez y no se pisa', () => {
    const s = new SyncState();
    let n = 0;
    s.diferirReparseo(() => n++);
    expect(s.reparseoPendiente).toBe(true);
    expect(() => s.diferirReparseo(() => {})).toThrow(InvalidTransition);
    s.completarReparseo();
    s.completarReparseo();
    expect(n).toBe(1);
    expect(s.reparseoPendiente).toBe(false);
    s.diferirReparseo(() => {});
  });

  it('el re-parseo puede diferir otro (una edición que llega mientras se completa)', () => {
    const s = new SyncState();
    s.diferirReparseo(() => s.diferirReparseo(() => {}));
    s.completarReparseo();
    expect(s.reparseoPendiente).toBe(true);
  });
});

describe('aplicar y reiniciar', () => {
  it('aplicar anida y se recupera de una excepción', () => {
    const s = new SyncState();
    expect(s.aplicar(() => s.aplicar(() => s.aplicando))).toBe(true);
    expect(() => s.aplicar(() => { throw new Error('x'); })).toThrow('x');
    expect(s.aplicando).toBe(false);
  });

  it('reiniciar vuelve todo al principio, pero no en medio de un cambio al lienzo', () => {
    const s = enTexto('error');
    s.bloquesCambiaron();
    s.diferirReparseo(() => {});
    s.pilas.leidas();
    s.reiniciar();
    expect([s.texto, s.bloques, s.reparseoPendiente, s.pilas.todasSucias]).toEqual(['al-dia', 'al-dia', false, true]);
    expect(() => s.aplicar(() => s.reiniciar())).toThrow(InvalidTransition);
  });

  it('sin strict, una transición inválida avisa y se hace igual', () => {
    const avisos: string[] = [];
    const s = new SyncState(false, (m) => avisos.push(m));
    s.bloquesTermina();
    expect(s.bloques).toBe('al-dia');
    expect(avisos).toEqual(['Sincronización: «terminar» no es válida en bloques = al-dia']);
  });
});

describe('pilas sucias', () => {
  it('todas, marcar y leer', () => {
    const p = new PilasSucias();
    expect(p.todasSucias).toBe(true);
    expect(p.limpia('a')).toBe(false);
    p.marcar('a'); // con todas sucias, no cambia nada
    p.leidas();
    expect([p.todasSucias, p.limpia('a'), p.limpia('b')]).toEqual([false, true, true]);
    p.marcar('a');
    expect([p.limpia('a'), p.limpia('b')]).toEqual([false, true]);
    p.marcar(null);
    expect(p.todasSucias).toBe(true);
  });
});
