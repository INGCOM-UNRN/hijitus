/**
 * Validación de los mensajes del Worker (SPEC §5): el código del alumno no es
 * confiable, así que todo lo que llega del Worker se valida antes de usarse.
 */
import { describe, expect, it } from 'vitest';
import { BP_MAX, BPS_BYTES, readBreakpoints, VALIDATE_CAPS, validate, validDrawOp, writeBreakpoints, type FromWorker } from '../src/runtime/protocol.js';
import { rng } from './gen.js';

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

describe('M22: el archivo de una posición o un frame', () => {
  it('se conserva si es texto, recortado; si no, se descarta', () => {
    const paused = (file: unknown) =>
      validate({
        type: 'paused',
        seq: 1,
        reason: 'step',
        pos: { line: 2, endLine: 2, col: 0, endCol: 3, file },
        stack: [{ name: 'f', line: 2, vars: [], file }],
        truncated: false,
      }) as Extract<FromWorker, { type: 'paused' }>;
    const p = paused('util.py');
    expect(p.pos.file).toBe('util.py');
    expect(p.stack[0]!.file).toBe('util.py');
    const sin = paused(7);
    expect('file' in sin.pos).toBe(false);
    expect('file' in sin.stack[0]!).toBe(false);
    expect(paused('x'.repeat(1000)).pos.file).toHaveLength(200);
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
    expect(op.tamaño).toBe(200);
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

// ------------------------------------------------------------ validación profunda (M10)

const isStr = (v: unknown) => typeof v === 'string';
const isInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v);
const isPos = (p: any) => !!p && isInt(p.line) && p.line >= 1 && isInt(p.endLine) && p.endLine >= p.line && (p.col === null || isInt(p.col)) && (p.endCol === null || isInt(p.endCol));

/** ¿`v` cumple el tipo `Value`, a cualquier profundidad? */
function isValue(v: any): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  switch (v.t) {
    case 'none':
    case 'bool':
    case 'int':
    case 'float':
    case 'str':
      return isStr(v.v) && (v.cut === undefined || typeof v.cut === 'boolean');
    case 'func':
    case 'module':
    case 'other':
      return isStr(v.v);
    case 'ref':
      return isInt(v.id) && isStr(v.of);
    case 'list':
    case 'tuple':
    case 'dict':
    case 'set':
      return (
        isInt(v.id) &&
        Array.isArray(v.items) &&
        v.items.every((x: any) => (Array.isArray(x) ? x.length === 2 && isValue(x[0]) && isValue(x[1]) : isValue(x))) &&
        (v.cut === undefined || (isInt(v.cut) && v.cut >= 0))
      );
    default:
      return false;
  }
}

/** ¿El mensaje validado cumple su tipo? Profundo en `paused` y `finished`. */
function conforms(m: FromWorker): boolean {
  switch (m.type) {
    case 'paused':
      return (
        isInt(m.seq) &&
        ['step', 'breakpoint', 'return', 'exception'].includes(m.reason) &&
        isPos(m.pos) &&
        typeof m.truncated === 'boolean' &&
        m.stack.every((f) => isStr(f.name) && isInt(f.line) && f.vars.every(([k, v]) => isStr(k) && isValue(v))) &&
        (m.returnValue === undefined || isValue(m.returnValue)) &&
        (m.exception === undefined || (isStr(m.exception.type) && isStr(m.exception.message))) &&
        (m.subexprs === undefined ||
          m.subexprs.every((x) => isStr(x.text) && isPos(x.pos) && (x.value === undefined || isValue(x.value)) && (x.error === undefined || isStr(x.error))))
      );
    case 'finished':
      return (
        ['ok', 'error', 'stopped', 'incomplete'].includes(m.status) &&
        (m.error === undefined ||
          (isStr(m.error.type) && isStr(m.error.message) && isStr(m.error.traceback) && (m.error.pos === null || isPos(m.error.pos))))
      );
    case 'stdout':
    case 'stderr':
    case 'traza':
    case 'note':
      return isStr(m.text);
    case 'sleep':
      return m.ms >= 0 && m.ms <= 60_000;
    case 'draw':
      return Array.isArray(m.ops);
    case 'input_request':
      return isStr(m.prompt);
    case 'ready':
      return isStr(m.python);
    case 'fatal':
      return isStr(m.message);
  }
}

const VAL = { t: 'list', id: 7, items: [{ t: 'int', v: '1' }, { t: 'ref', id: 7, of: 'list' }], cut: 3 };
const DICT = { t: 'dict', id: 8, items: [[{ t: 'str', v: "'a'" }, VAL]] };
const GOOD_PAUSE = {
  type: 'paused',
  seq: 4,
  reason: 'return',
  pos: { line: 3, endLine: 3, col: 4, endCol: 9 },
  stack: [
    { name: 'f', line: 3, vars: [['xs', VAL], ['d', DICT]] },
    { name: '<módulo>', line: 7, vars: [['f', { t: 'func', v: '<function f>' }]] },
  ],
  returnValue: { t: 'float', v: '0.5' },
  subexprs: [{ text: 'len(xs)', pos: { line: 3, endLine: 3, col: 11, endCol: 18 }, pending: true }, { text: 'xs', pos: POS, value: VAL }],
  truncated: true,
};
const GOOD_ERROR = { type: 'ZeroDivisionError', message: 'division by zero', pos: { line: 2, endLine: 2, col: 4, endCol: 9 }, traceback: 'Traceback…' };

describe('validate: contenido de la pausa y del error (M10)', () => {
  it('una pausa y un error bien formados pasan iguales', () => {
    expect(validate(GOOD_PAUSE)).toEqual(GOOD_PAUSE);
    expect(validate({ type: 'finished', status: 'error', error: GOOD_ERROR })).toEqual({ type: 'finished', status: 'error', error: GOOD_ERROR });
  });

  it('lo mal formado de adentro se descarta sin perder la pausa', () => {
    const m = validate({
      ...GOOD_PAUSE,
      stack: [
        { name: 'f', line: 3, vars: [['ok', { t: 'int', v: '1' }], ['malo', { t: 'int', v: 1 }], ['raro', { t: 'eval', v: 'x' }], 'nada', [3, { t: 'none', v: 'None' }]] },
        { name: 5, line: 1, vars: [] },
        { name: 'g', line: 'x', vars: [] },
        null,
        { name: '<módulo>', line: 9, vars: [['xs', { t: 'list', id: 1, items: [{ t: 'int', v: '1' }, { t: 'x' }, 42, [{ t: 'str', v: 'k' }]] }]] },
      ],
      returnValue: { t: 'list' },
      exception: { message: 'sin tipo' },
      subexprs: [{ text: 'a', pos: null }, { text: 'b', pos: POS, value: 'x', error: 3, pending: 'sí' }],
      extra: '<script>',
    });
    expect(m).toEqual({
      type: 'paused',
      seq: 4,
      reason: 'return',
      pos: GOOD_PAUSE.pos,
      stack: [
        { name: 'f', line: 3, vars: [['ok', { t: 'int', v: '1' }]] },
        { name: '<módulo>', line: 9, vars: [['xs', { t: 'list', id: 1, items: [{ t: 'int', v: '1' }] }]] },
      ],
      subexprs: [{ text: 'b', pos: POS }],
      truncated: true,
    });
  });

  it('las posiciones se vuelven enteras y ordenadas, y las columnas que faltan son null', () => {
    const m = validate({ type: 'paused', seq: 1.7, reason: 'step', pos: { line: 2.9, endLine: 1, col: -3 }, stack: [], truncated: 'sí' }) as any;
    expect(m.seq).toBe(1);
    expect(m.pos).toEqual({ line: 2, endLine: 2, col: 0, endCol: null });
    expect(m.truncated).toBe(false);
  });

  it('un error sin type se descarta; lo demás se sanea', () => {
    expect(validate({ type: 'finished', status: 'error', error: { message: 'x', traceback: 't' } })).toEqual({ type: 'finished', status: 'error' });
    expect(validate({ type: 'finished', status: 'error', error: 'boom' })).toEqual({ type: 'finished', status: 'error' });
    expect(validate({ type: 'finished', status: 'error', error: { type: 'E', pos: { line: 'x' }, traceback: 5, extra: 1 } })).toEqual({
      type: 'finished',
      status: 'error',
      error: { type: 'E', message: '', pos: null, traceback: '' },
    });
  });

  it('topes de profundidad, de nodos y de largo', () => {
    // Una lista anidada 1000 veces (y una cíclica, que structuredClone permite).
    let deep: any = { t: 'int', v: '0' };
    for (let i = 0; i < 1000; i++) deep = { t: 'list', id: i, items: [deep] };
    const cyc: any = { t: 'list', id: 1, items: [] };
    cyc.items.push(cyc);
    const wide = { t: 'list', id: 2, items: Array.from({ length: 200_000 }, () => ({ t: 'str', v: 'x'.repeat(10) })) };
    const long = { t: 'str', v: 'á'.repeat(1_000_000) };
    const m = validate({ type: 'paused', seq: 1, reason: 'step', pos: POS, stack: [{ name: '<módulo>', line: 1, vars: [['d', deep], ['c', cyc], ['w', wide], ['l', long]] }], truncated: false }) as any;
    const depth = (v: any): number => (v.items ? 1 + Math.max(0, ...v.items.map(depth)) : 0);
    const [[, d], [, c], [, w], [, l]] = m.stack[0].vars;
    expect(depth(d)).toBeLessThanOrEqual(VALIDATE_CAPS.depth + 1);
    expect(depth(c)).toBeLessThanOrEqual(VALIDATE_CAPS.depth + 1);
    expect(w.items.length).toBeLessThanOrEqual(VALIDATE_CAPS.entries);
    expect(l.v.length).toBe(VALIDATE_CAPS.chars);
    expect(() => JSON.stringify(m)).not.toThrow();
  });

  it('1.000 o más mensajes hostiles: validate nunca tira y lo que devuelve cumple el tipo', () => {
    const r = rng(Number(process.env.PBT_SEED ?? 20261216));
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const junk = (d = 0): unknown => {
      const k = Math.floor(r() * (d > 4 ? 8 : 11));
      switch (k) {
        case 0: return null;
        case 1: return undefined;
        case 2: return pick([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e308, -0]);
        case 3: return pick(['', 'x', '<b>', 'á'.repeat(50), 'step', 'list', 'ok']);
        case 4: return r() < 0.5;
        case 5: return pick([{ t: 'int', v: '1' }, { t: 'ref', id: 1, of: 'list' }, { t: 'list', id: 1, items: [] }]);
        case 6: return { line: junk(d + 1), endLine: junk(d + 1), col: junk(d + 1) };
        case 7: return pick(['none', 'bool', 'str', 'list', 'dict', 'ref', 'func', 'zzz']);
        case 8: return Array.from({ length: Math.floor(r() * 4) }, () => junk(d + 1));
        case 9: return { t: junk(d + 1), v: junk(d + 1), id: junk(d + 1), items: junk(d + 1), of: junk(d + 1), cut: junk(d + 1) };
        default: return { name: junk(d + 1), line: junk(d + 1), vars: junk(d + 1) };
      }
    };
    /** Una copia de `v` con un campo cualquiera, a cualquier profundidad, cambiado por basura o borrado. */
    const mutate = (v: any, d = 0): any => {
      if (Array.isArray(v)) {
        const c = [...v];
        if (c.length && r() < 0.8) {
          const i = Math.floor(r() * c.length);
          c[i] = r() < 0.6 ? mutate(c[i], d + 1) : junk();
        } else c.push(junk());
        return c;
      }
      if (v && typeof v === 'object') {
        const c: any = { ...v };
        const keys = Object.keys(c);
        const k = pick(keys);
        const op = r();
        if (op < 0.5 && d < 8) c[k] = mutate(c[k], d + 1);
        else if (op < 0.75) c[k] = junk();
        else if (op < 0.9) delete c[k];
        else c[pick(['extra', '__proto__', 'constructor'])] = junk();
        return c;
      }
      return junk();
    };
    const seeds: unknown[] = [
      GOOD_PAUSE,
      { type: 'finished', status: 'error', error: { ...GOOD_ERROR, amigable: { causa: 'c' } } },
      { type: 'finished', status: 'ok', caso: { veredicto: 'ok', salida: '', cortada: false, mensajes: [] } },
      { type: 'stdout', text: 'x' },
      { type: 'input_request', seq: 1, prompt: '?' },
      { type: 'sleep', ms: 10 },
      { type: 'ready', python: '3.14', ms: 1, jspi: false },
      { type: 'draw', ops: [{ op: 'linea', x1: 0, y1: 0, x2: 1, y2: 1, color: 'red', grosor: 1 }] },
    ];
    const n = Number(process.env.PBT_CASES ?? 1000) * 2;
    let accepted = 0;
    for (let i = 0; i < n; i++) {
      let m: unknown = r() < 0.1 ? junk() : pick(seeds);
      for (let j = Math.floor(r() * 4); j >= 0; j--) m = mutate(m);
      let out: FromWorker | null = null;
      expect(() => (out = validate(m)), JSON.stringify(m)).not.toThrow();
      if (out) {
        accepted++;
        expect(conforms(out), JSON.stringify(m)).toBe(true);
      }
    }
    // La prueba ejercita las dos ramas: algo se acepta (saneado) y algo se descarta.
    expect(accepted).toBeGreaterThan(n / 10);
    expect(accepted).toBeLessThan(n);
  });
});

