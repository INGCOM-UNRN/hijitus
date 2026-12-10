/**
 * Protocolo entre la UI y el Worker de ejecución (SPEC §4.5).
 *
 * Los mensajes van por `postMessage`; los comandos de control (paso, seguir,
 * detener) y la respuesta a `input()` van por memoria compartida, porque el
 * Worker está bloqueado en `Atomics.wait` mientras espera (Modo A, §3.2).
 */

/** `repl`: una entrada de la terminal `>>>` (sin depuración, en el espacio de nombres de la última ejecución). */
/** `casos`: Probar casos (docs/banco-ejercicios.md §4.4), con la entrada precargada y sin pausas. */
export type RunMode = 'run' | 'debug' | 'repl' | 'casos';

/** Lo que devuelve una corrida en modo `casos` (la semántica de deckard-python §3.2). */
export interface CasoCorrida {
  /** `distinto` lo decide la UI al comparar; `tiempo`, el watchdog. */
  veredicto: 'ok' | 'error' | 'entrada';
  /** La salida, sin los mensajes de `input()`. */
  salida: string;
  mensajes: string[];
  /** La salida pasó el tope y se cortó. */
  cortada: boolean;
  /** Prueba de función: si el valor es el esperado, lo que devolvió e imprimió la llamada. */
  funcion?: { ok: boolean; obtenido: string; esperado?: string; impresa: string };
}

/**
 * Modo de ejecución según el entorno (SPEC §3.2):
 * A completo (memoria compartida), B sin memoria compartida (Service Worker),
 * C mínimo (entrada precargada, sin paso a paso). J es la variante con JS
 * Promise Integration (`run_sync` de Pyodide), candidata a sustituir a B:
 * la pausa suspende la pila de Python y la respuesta llega por postMessage.
 */
export type EnvMode = 'A' | 'B' | 'C' | 'J';

/** Prefijo del canal síncrono del Modo B (lo atiende `public/hijitus-sw.js`). */
/** Canal del Modo B: bajo la ruta de publicación, dentro del alcance del Service Worker. */
export const SYNC_PREFIX = `${import.meta.env.BASE_URL}__hijitus/sync/`;

/** Respuesta a una espera del Worker (Modo B), serializada como JSON. */
export interface SyncReply {
  cmd: number;
  text?: string;
  /**
   * Modos B y J, con un comando de paso o Continuar: las líneas con
   * breakpoint (1-based, del texto con que empezó la ejecución). En el Modo A
   * viajan por la memoria compartida (`BPS`).
   */
  breakpoints?: number[];
}

/** Marca de fin de la entrada precargada del Modo C. */
export const EOF_MARK = '\u0000EOF';

/** Comandos de control (UI → Worker por memoria compartida). */
export const Cmd = {
  NONE: 0,
  STEP_INTO: 1,
  STEP_OVER: 2,
  STEP_OUT: 3,
  CONTINUE: 4,
  STOP: 5,
  /** Respuesta a `input()`: el texto está en el buffer de entrada. */
  INPUT: 6,
} as const;
export type CmdCode = (typeof Cmd)[keyof typeof Cmd];

/**
 * Breakpoints en memoria compartida (Modo A): Int32Array con un seqlock.
 * Escribe solo la UI y lee solo el Worker, en cualquier momento: también
 * mientras el programa corre, después de la señal `BP_SIGNAL`.
 */
export const BPS = {
  /** Impar mientras la UI escribe. */
  VERSION: 0,
  COUNT: 1,
  LINES: 2,
} as const;
export const BP_MAX = 4096;
export const BPS_BYTES = (BPS.LINES + BP_MAX) * 4;

/**
 * Señal con la que la UI avisa por el interrupt buffer que cambiaron los
 * breakpoints mientras el programa corre (SIGUSR1; SIGINT es Stop).
 */
export const BP_SIGNAL = 10;

export function writeBreakpoints(b: Int32Array<ArrayBufferLike>, lines: readonly number[]) {
  const n = Math.min(lines.length, BP_MAX);
  Atomics.add(b, BPS.VERSION, 1);
  for (let i = 0; i < n; i++) Atomics.store(b, BPS.LINES + i, lines[i]!);
  Atomics.store(b, BPS.COUNT, n);
  Atomics.add(b, BPS.VERSION, 1);
}

/** Versión (par) y líneas, o null si la versión es `since`. */
export function readBreakpoints(b: Int32Array<ArrayBufferLike>, since: number): { version: number; lines: number[] } | null {
  for (;;) {
    const v = Atomics.load(b, BPS.VERSION);
    if (v === since) return null;
    if (v % 2) continue;
    const n = Math.min(Atomics.load(b, BPS.COUNT), BP_MAX);
    const lines: number[] = [];
    for (let i = 0; i < n; i++) lines.push(Atomics.load(b, BPS.LINES + i));
    if (Atomics.load(b, BPS.VERSION) === v) return { version: v, lines };
  }
}

/** Disposición de la memoria de control: Int32Array. */
export const CTRL = {
  /** 0 = el Worker espera; 1 = hay un comando listo. */
  FLAG: 0,
  CMD: 1,
  SEQ: 2,
  /** Largo en bytes del texto de entrada. */
  INPUT_LEN: 3,
  SIZE: 4,
} as const;

export const INPUT_BYTES = 64 * 1024;

/** Límites de serialización del inspector (SPEC §4.7). */
export interface Limits {
  depth: number;
  items: number;
  chars: number;
  totalBytes: number;
}
export const DEFAULT_LIMITS: Limits = { depth: 3, items: 100, chars: 200, totalBytes: 64 * 1024 };

/** Posición de CPython: líneas 1-based, columnas 0-based en bytes UTF-8 (PEP 657). */
export interface PyPos {
  line: number;
  endLine: number;
  col: number | null;
  endCol: number | null;
}

/** Valor serializado por el inspector (con `id()` para detectar aliasing). */
export type Value =
  | { t: 'none' | 'bool' | 'int' | 'float' | 'str'; v: string; cut?: boolean }
  | { t: 'list' | 'tuple' | 'dict' | 'set'; id: number; items: (Value | [Value, Value])[]; cut?: number }
  | { t: 'ref'; id: number; of: string }
  | { t: 'func' | 'module' | 'other'; v: string };

/**
 * Valor intermedio de una subexpresión, calculado al pausar y antes de
 * ejecutar la sentencia. `pending`: tiene una llamada (u otro efecto) y se
 * calcula recién al ejecutar; `error`: lo que va a fallar.
 */
export interface Subexpr {
  text: string;
  pos: PyPos;
  value?: Value;
  error?: string;
  pending?: boolean;
}

export interface Frame {
  name: string;
  line: number;
  vars: [string, Value][];
}

// ---------------------------------------------------------------- UI → Worker

export interface StartMsg {
  type: 'start';
  code: string;
  mode: RunMode;
  /** Líneas con breakpoint (1-based). */
  breakpoints: number[];
  limits: Limits;
  /** Modo C: líneas de entrada precargadas para `input()`. */
  inputs?: string[];
  /** Probar casos: una prueba de función (deckard-python §3.5), con la forma de `Llamada` de casos.ts. */
  llamada?: Record<string, unknown>;
}

export type InitMsg = {
  type: 'init';
  indexURL: string;
} & (
  | { env: 'A'; ctrl: SharedArrayBuffer; input: SharedArrayBuffer; interrupt: SharedArrayBuffer; bps: SharedArrayBuffer }
  | { env: 'B'; channel: string; segmentMs?: number }
  | { env: 'C' }
  | { env: 'J' }
);

/** Modo J: respuesta de la UI a una espera del Worker. */
export interface ReplyMsg {
  type: 'reply';
  seq: number;
  reply: SyncReply;
}

export type ToWorker = InitMsg | StartMsg | ReplyMsg;

// ---------------------------------------------------------------- Worker → UI

export type PauseReason = 'step' | 'breakpoint' | 'return' | 'exception';

/** Operación de dibujo del módulo `lienzo` (§3.3). */
export type DrawOp =
  | { op: 'linea'; x1: number; y1: number; x2: number; y2: number; color: string; grosor: number }
  | { op: 'rect'; x: number; y: number; ancho: number; alto: number; color: string; relleno: boolean }
  | { op: 'circulo'; x: number; y: number; radio: number; color: string; relleno: boolean }
  | { op: 'texto'; x: number; y: number; texto: string; color: string; tamaño: number; alinear?: 'left' | 'center' | 'right' }
  | { op: 'poligono'; puntos: [number, number][]; color: string; relleno: boolean; grosor: number }
  /** Fondo del lienzo (`turtle.bgcolor`): no borra el dibujo. */
  | { op: 'fondo'; color: string }
  /** Cursor de una tortuga: se dibuja en una capa aparte. */
  | { op: 'tortuga'; id: number; x: number; y: number; angulo: number; visible: boolean; color: string }
  | { op: 'limpiar' };

export const LIENZO_ANCHO = 400;
export const LIENZO_ALTO = 300;

export type FromWorker =
  | { type: 'ready'; python: string; ms: number; jspi: boolean }
  | { type: 'draw'; ops: DrawOp[] }
  | { type: 'note'; text: string }
  /** El programa va a dormir `ms` (esperar, time.sleep, animación de turtle). */
  | { type: 'sleep'; ms: number }
  | {
      type: 'paused';
      seq: number;
      reason: PauseReason;
      pos: PyPos;
      stack: Frame[];
      returnValue?: Value;
      /** Con reason 'exception': la excepción que nadie va a atrapar. */
      exception?: { type: string; message: string };
      /** Valores intermedios de la sentencia que está por ejecutarse (v2). */
      subexprs?: Subexpr[];
      truncated: boolean;
    }
  /** `traza`: la salida de snoop. */
  | { type: 'stdout' | 'stderr' | 'traza'; text: string }
  | { type: 'input_request'; seq: number; prompt: string }
  | {
      type: 'finished';
      /** `incomplete`: entrada de la terminal que sigue en la línea siguiente (`...`). */
      status: 'ok' | 'error' | 'stopped' | 'incomplete';
      error?: ErrorInfo;
      /** Solo en modo `casos`. */
      caso?: CasoCorrida;
    }
  | { type: 'fatal'; message: string };

/** La explicación de friendly-traceback (`amigable.py`): cada parte es opcional. */
export interface Amigable {
  sugerencia?: string;
  general?: string;
  causa?: string;
}

export interface ErrorInfo {
  type: string;
  message: string;
  pos: PyPos | null;
  traceback: string;
  amigable?: Amigable;
}

/** Solo textos, y no más largos que lo que corta `amigable.py`. */
function validAmigable(a: unknown): Amigable | undefined {
  if (!a || typeof a !== 'object') return undefined;
  const o = a as Record<string, unknown>;
  const out: Amigable = {};
  for (const k of ['sugerencia', 'general', 'causa'] as const) if (typeof o[k] === 'string') out[k] = (o[k] as string).slice(0, 2000);
  return Object.keys(out).length ? out : undefined;
}

/**
 * La UI valida cada mensaje del Worker y descarta lo que no encaje (SPEC §5):
 * el código del alumno no es confiable y podría intentar falsificar mensajes.
 */
function validCaso(c: unknown): boolean {
  if (!c || typeof c !== 'object') return false;
  const o = c as Record<string, unknown>;
  return (
    ['ok', 'error', 'entrada'].includes(o.veredicto as string) &&
    typeof o.salida === 'string' &&
    typeof o.cortada === 'boolean' &&
    Array.isArray(o.mensajes) &&
    o.mensajes.every((x) => typeof x === 'string') &&
    (o.funcion === undefined || validFuncion(o.funcion))
  );
}

function validFuncion(f: unknown): boolean {
  if (!f || typeof f !== 'object') return false;
  const o = f as Record<string, unknown>;
  return typeof o.ok === 'boolean' && typeof o.obtenido === 'string' && typeof o.impresa === 'string' && (o.esperado === undefined || typeof o.esperado === 'string');
}

export function validate(m: unknown): FromWorker | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  const str = (k: string) => typeof o[k] === 'string';
  const num = (k: string) => typeof o[k] === 'number' && Number.isFinite(o[k]);
  const pos = (p: unknown) =>
    !!p &&
    typeof p === 'object' &&
    typeof (p as PyPos).line === 'number' &&
    typeof (p as PyPos).endLine === 'number';
  switch (o.type) {
    case 'ready':
      return str('python') && num('ms') ? (o as FromWorker) : null;
    case 'stdout':
    case 'stderr':
    case 'traza':
    case 'note':
      return str('text') ? (o as FromWorker) : null;
    case 'sleep':
      return num('ms') ? { type: 'sleep', ms: Math.min(60_000, Math.max(0, o.ms as number)) } : null;
    case 'draw':
      return Array.isArray(o.ops) ? { type: 'draw', ops: (o.ops as unknown[]).map(validDrawOp).filter((x): x is DrawOp => x !== null) } : null;
    case 'input_request':
      return num('seq') && str('prompt') ? (o as FromWorker) : null;
    case 'paused':
      return num('seq') && ['step', 'breakpoint', 'return', 'exception'].includes(o.reason as string) && pos(o.pos) && Array.isArray(o.stack)
        ? (o as FromWorker)
        : null;
    case 'finished':
      if (!['ok', 'error', 'stopped', 'incomplete'].includes(o.status as string)) return null;
      if (o.caso !== undefined && !validCaso(o.caso)) return null;
      if (o.error && typeof o.error === 'object') {
        const e = o.error as Record<string, unknown>;
        const amigable = validAmigable(e.amigable);
        const { amigable: _a, ...resto } = e;
        void _a;
        return { ...(o as FromWorker), error: { ...(resto as unknown as ErrorInfo), ...(amigable ? { amigable } : {}) } } as FromWorker;
      }
      return o as FromWorker;
    case 'fatal':
      return str('message') ? (o as FromWorker) : null;
    default:
      return null;
  }
}

/**
 * Columna en bytes UTF-8 (CPython) → unidades UTF-16 (CodeMirror y
 * Tree-sitter), usando el texto de la línea (SPEC §4.3).
 */
export function byteColToUtf16(line: string, byteCol: number): number {
  let bytes = 0;
  let i = 0;
  while (i < line.length && bytes < byteCol) {
    const cp = line.codePointAt(i)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    i += cp > 0xffff ? 2 : 1;
  }
  return i;
}

const finite = (v: unknown, lo = -1e6, hi = 1e6): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
const color = (v: unknown) => (typeof v === 'string' && v.length <= 40 ? v : 'black');

/** Valida una operación de dibujo (viene del código del alumno, §5). */
export function validDrawOp(v: unknown): DrawOp | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const n = (k: string) => finite(o[k]);
  switch (o.op) {
    case 'limpiar':
      return { op: 'limpiar' };
    case 'linea': {
      const [x1, y1, x2, y2, g] = [n('x1'), n('y1'), n('x2'), n('y2'), finite(o.grosor, 0, 100)];
      return x1 === null || y1 === null || x2 === null || y2 === null ? null : { op: 'linea', x1, y1, x2, y2, color: color(o.color), grosor: g ?? 1 };
    }
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('ancho'), n('alto')];
      return x === null || y === null || w === null || h === null ? null : { op: 'rect', x, y, ancho: w, alto: h, color: color(o.color), relleno: o.relleno === true };
    }
    case 'circulo': {
      const [x, y, r] = [n('x'), n('y'), finite(o.radio, 0, 1e6)];
      return x === null || y === null || r === null ? null : { op: 'circulo', x, y, radio: r, color: color(o.color), relleno: o.relleno === true };
    }
    case 'texto': {
      const [x, y, t] = [n('x'), n('y'), finite(o['tamaño'], 4, 200)];
      if (x === null || y === null || typeof o.texto !== 'string') return null;
      const op: DrawOp = { op: 'texto', x, y, texto: o.texto.slice(0, 500), color: color(o.color), tamaño: t ?? 16 };
      if (o.alinear === 'left' || o.alinear === 'center' || o.alinear === 'right') op.alinear = o.alinear;
      return op;
    }
    case 'poligono': {
      if (!Array.isArray(o.puntos) || o.puntos.length < 2) return null;
      const puntos: [number, number][] = [];
      for (const p of o.puntos.slice(0, 2000)) {
        const [x, y] = Array.isArray(p) ? [finite(p[0]), finite(p[1])] : [null, null];
        if (x === null || y === null) return null;
        puntos.push([x, y]);
      }
      return { op: 'poligono', puntos, color: color(o.color), relleno: o.relleno === true, grosor: finite(o.grosor, 0, 100) ?? 1 };
    }
    case 'fondo':
      return { op: 'fondo', color: color(o.color) };
    case 'tortuga': {
      const [id, x, y, a] = [finite(o.id, 0, 1000), n('x'), n('y'), finite(o.angulo, -1e4, 1e4)];
      return id === null || x === null || y === null || a === null
        ? null
        : { op: 'tortuga', id: Math.floor(id), x, y, angulo: a, visible: o.visible === true, color: color(o.color) };
    }
    default:
      return null;
  }
}
