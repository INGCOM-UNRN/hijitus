/**
 * Validación de los mensajes del Worker (SPEC §5): el código del alumno no es
 * confiable, así que todo lo que llega del Worker se valida antes de usarse.
 */
import { describe, expect, it } from 'vitest';
import { BP_MAX, BPS, BPS_BYTES, readBreakpoints, validate, validDrawOp, writeBreakpoints } from '../src/runtime/protocol.js';

const POS = { line: 1, endLine: 1, col: 0, endCol: 3 };

describe('validate: mensajes del Worker', () => {
  it('acepta los mensajes bien formados', () => {
    const buenos: unknown[] = [
      { type: 'ready', python: '3.14.0', ms: 1200, jspi: false },
      { type: 'stdout', text: 'hola' },
      { type: 'stderr', text: '' },
      { type: 'traza', text: '12:00 línea 3' },
      { type: 'note', text: 'aviso' },
      { type: 'input_request', seq: 3, prompt: '¿Nombre? ' },
      { type: 'paused', seq: 1, reason: 'step', pos: POS, stack: [], truncated: false },
      { type: 'paused', seq: 2, reason: 'exception', pos: POS, stack: [], exception: { type: 'ValueError', message: 'x' }, truncated: false },
      { type: 'finished', status: 'ok' },
      { type: 'finished', status: 'incomplete' },
      { type: 'fatal', message: 'se cayó' },
    ];
    for (const m of buenos) expect(validate(m), JSON.stringify(m)).toEqual(m);
  });

  it('descarta lo que no encaja', () => {
    const malos: unknown[] = [
      null,
      undefined,
      'stdout',
      42,
      [],
      {},
      { type: 'otro', text: 'x' },
      { type: 'ready', python: 3, ms: 1 },
      { type: 'ready', python: '3', ms: Number.NaN },
      { type: 'ready', python: '3', ms: Number.POSITIVE_INFINITY },
      { type: 'stdout', text: 1 },
      { type: 'stdout' },
      { type: 'sleep', ms: '100' },
      { type: 'draw', ops: 'linea' },
      { type: 'input_request', seq: 1 },
      { type: 'input_request', seq: '1', prompt: '' },
      { type: 'paused', seq: 1, reason: 'otra', pos: POS, stack: [] },
      { type: 'paused', seq: 1, reason: 'step', pos: { line: 1 }, stack: [] },
      { type: 'paused', seq: 1, reason: 'step', pos: null, stack: [] },
      { type: 'paused', seq: 1, reason: 'step', pos: POS, stack: {} },
      { type: 'finished', status: 'quizás' },
      { type: 'finished', status: 'ok', caso: { veredicto: 'ok', salida: 1, cortada: false, mensajes: [] } },
      { type: 'finished', status: 'ok', caso: { veredicto: 'tal vez', salida: '', cortada: false, mensajes: [] } },
      { type: 'finished', status: 'ok', caso: { veredicto: 'ok', salida: '', cortada: false, mensajes: [1] } },
      { type: 'finished', status: 'ok', caso: { veredicto: 'ok', salida: '', cortada: false, mensajes: [], funcion: { ok: 'sí' } } },
      { type: 'fatal' },
    ];
    for (const m of malos) expect(validate(m), JSON.stringify(m)).toBeNull();
  });

  it('acota las esperas a [0, 60 s]', () => {
    expect(validate({ type: 'sleep', ms: -5 })).toEqual({ type: 'sleep', ms: 0 });
    expect(validate({ type: 'sleep', ms: 250 })).toEqual({ type: 'sleep', ms: 250 });
    expect(validate({ type: 'sleep', ms: 1e9 })).toEqual({ type: 'sleep', ms: 60_000 });
  });

  it('un lote de dibujo descarta solo las operaciones inválidas', () => {
    const m = validate({ type: 'draw', ops: [{ op: 'limpiar' }, { op: 'linea', x1: 'a' }, null, { op: 'fondo', color: 'red' }, { op: 'eval' }] });
    expect(m).toEqual({ type: 'draw', ops: [{ op: 'limpiar' }, { op: 'fondo', color: 'red' }] });
  });

  it('acepta un resultado de caso, con y sin prueba de función', () => {
    const caso = { veredicto: 'error', salida: 'x', cortada: true, mensajes: ['m'] };
    expect(validate({ type: 'finished', status: 'ok', caso })).toEqual({ type: 'finished', status: 'ok', caso });
    const funcion = { ok: false, obtenido: '3', impresa: '', esperado: '4' };
    expect(validate({ type: 'finished', status: 'ok', caso: { ...caso, funcion } })).not.toBeNull();
  });

  it('la explicación amigable conserva solo textos, recortados', () => {
    const largo = 'á'.repeat(5000);
    const m = validate({
      type: 'finished',
      status: 'error',
      error: { type: 'NameError', message: 'x', pos: null, traceback: 'tb', amigable: { sugerencia: largo, general: 7, causa: '¿?', otra: 'no' } },
    }) as unknown as { error: { amigable: Record<string, string> } };
    expect(Object.keys(m.error.amigable).sort()).toEqual(['causa', 'sugerencia']);
    expect(m.error.amigable.sugerencia).toHaveLength(2000);
    // Sin ningún texto, no hay explicación.
    const sin = validate({ type: 'finished', status: 'error', error: { type: 'E', message: '', pos: null, traceback: '', amigable: { causa: 1 } } }) as unknown as {
      error: Record<string, unknown>;
    };
    expect('amigable' in sin.error).toBe(false);
  });
});

describe('validDrawOp: operaciones del lienzo', () => {
  it('rechaza coordenadas que no son números finitos', () => {
    for (const x of [Number.NaN, Number.POSITIVE_INFINITY, '10', null, undefined]) {
      expect(validDrawOp({ op: 'rect', x, y: 0, ancho: 1, alto: 1 })).toBeNull();
      expect(validDrawOp({ op: 'circulo', x: 0, y: x, radio: 1 })).toBeNull();
    }
  });

  it('acota los valores y pone colores por defecto', () => {
    expect(validDrawOp({ op: 'linea', x1: -1e9, y1: 0, x2: 1e9, y2: 0, grosor: 500, color: 'x'.repeat(41) })).toEqual({
      op: 'linea',
      x1: -1e6,
      y1: 0,
      x2: 1e6,
      y2: 0,
      color: 'black',
      grosor: 100,
    });
    expect(validDrawOp({ op: 'circulo', x: 0, y: 0, radio: -3, relleno: 'sí' })).toEqual({ op: 'circulo', x: 0, y: 0, radio: 0, color: 'black', relleno: false });
    expect(validDrawOp({ op: 'linea', x1: 0, y1: 0, x2: 1, y2: 1 })).toMatchObject({ grosor: 1 });
  });

  it('texto: recorta a 500 caracteres, acota el tamaño y solo acepta tres alineaciones', () => {
    const op = validDrawOp({ op: 'texto', x: 1, y: 2, texto: 'a'.repeat(600), tamaño: 1000, alinear: 'justify' }) as Record<string, unknown>;
    expect(op.texto).toHaveLength(500);
    expect(op['tamaño']).toBe(200);
    expect('alinear' in op).toBe(false);
    expect(validDrawOp({ op: 'texto', x: 1, y: 2, texto: 'a', alinear: 'center' })).toMatchObject({ alinear: 'center', tamaño: 16 });
    expect(validDrawOp({ op: 'texto', x: 1, y: 2, texto: 5 })).toBeNull();
  });

  it('polígono: al menos dos puntos válidos, como mucho 2000', () => {
    expect(validDrawOp({ op: 'poligono', puntos: [[0, 0]] })).toBeNull();
    expect(validDrawOp({ op: 'poligono', puntos: 'abc' })).toBeNull();
    expect(validDrawOp({ op: 'poligono', puntos: [[0, 0], [1, 'x']] })).toBeNull();
    expect(validDrawOp({ op: 'poligono', puntos: [[0, 0], 7] })).toBeNull();
    const muchos = Array.from({ length: 3000 }, (_, i) => [i, i]);
    const op = validDrawOp({ op: 'poligono', puntos: muchos, relleno: true }) as { puntos: unknown[]; relleno: boolean; grosor: number };
    expect(op.puntos).toHaveLength(2000);
    expect(op.relleno).toBe(true);
    expect(op.grosor).toBe(1);
  });

  it('tortuga: id entero acotado y ángulo finito', () => {
    expect(validDrawOp({ op: 'tortuga', id: 2.7, x: 0, y: 0, angulo: 90, visible: true, color: 'green' })).toEqual({
      op: 'tortuga',
      id: 2,
      x: 0,
      y: 0,
      angulo: 90,
      visible: true,
      color: 'green',
    });
    expect(validDrawOp({ op: 'tortuga', id: 1, x: 0, y: 0, angulo: Number.NaN })).toBeNull();
    expect(validDrawOp({ op: 'tortuga', id: 1e9, x: 0, y: 0, angulo: 0 })).toMatchObject({ id: 1000, visible: false });
  });

  it('rechaza operaciones desconocidas y valores que no son objetos', () => {
    for (const v of [null, 1, 'linea', { op: 'script' }, {}]) expect(validDrawOp(v)).toBeNull();
  });
});

describe('breakpoints en memoria compartida (Modo A)', () => {
  it('escribir y leer con el seqlock', () => {
    const b = new Int32Array(new SharedArrayBuffer(BPS_BYTES));
    expect(readBreakpoints(b, 0)).toBeNull();
    writeBreakpoints(b, [3, 7, 12]);
    const r = readBreakpoints(b, 0)!;
    expect(r).toEqual({ version: 2, lines: [3, 7, 12] });
    // Sin cambios desde esa versión: nada nuevo.
    expect(readBreakpoints(b, r.version)).toBeNull();
    writeBreakpoints(b, []);
    expect(readBreakpoints(b, r.version)).toEqual({ version: 4, lines: [] });
  });

  it('como mucho BP_MAX líneas', () => {
    const b = new Int32Array(new SharedArrayBuffer(BPS_BYTES));
    writeBreakpoints(b, Array.from({ length: BP_MAX + 10 }, (_, i) => i + 1));
    expect(readBreakpoints(b, 0)!.lines).toHaveLength(BP_MAX);
  });
});
