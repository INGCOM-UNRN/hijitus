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
  /**
   * M25: en una pausa, volver a evaluar las expresiones vigiladas sin seguir.
   * El texto es la lista nueva, en JSON; el Worker responde con otra pausa.
   */
  WATCH: 7,
  /**
   * M24: en una pausa, las condiciones nuevas de los breakpoints (JSON
   * `{línea: condición}`); como `WATCH`, el Worker responde con otra pausa.
   */
  CONDITIONS: 8,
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
  /** M22: el archivo del proyecto, si no es el que se ejecuta (`util.py`). */
  file?: string;
}

/**
 * M22: los breakpoints y las condiciones de otros archivos del proyecto viajan
 * como `índice × BP_FILE_STRIDE + línea`: el archivo que se ejecuta es el 0 y
 * los de `StartMsg.files` siguen en orden. Así el canal del Modo A no cambia.
 */
export const BP_FILE_STRIDE = 1_000_000;

/** M22: largo máximo del nombre de un archivo en una posición o un frame. */
const MAX_FILE_NAME = 200;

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

/** M25: una expresión vigilada evaluada en la pausa: su valor o por qué no lo tiene. */
export interface Watch {
  text: string;
  value?: Value;
  error?: string;
}

/** M25: topes de la lista de expresiones vigiladas (los mismos en el harness). */
export const MAX_WATCHES = 20;
export const MAX_WATCH_CHARS = 200;

export interface Frame {
  name: string;
  line: number;
  vars: [string, Value][];
  /** M22: el archivo del proyecto, si no es el que se ejecuta. */
  file?: string;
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
  /** M25: las expresiones vigiladas, que se evalúan en cada pausa. */
  watches?: string[];
  /** M24: condición de cada breakpoint que la tiene (línea → expresión). */
  conditions?: Record<string, string>;
  /** M24: en `debug`, empezar con Continuar en vez de pausar en la primera línea («hasta el cursor»). */
  continueFirst?: boolean;
  /** M22: los otros archivos `.py` del proyecto, que el programa puede importar. */
  files?: { name: string; code: string }[];
}

/** Lo que `Runtime.start` agrega al mensaje, además del código, el modo, los breakpoints y los topes. */
export type StartExtras = Pick<StartMsg, 'inputs' | 'llamada' | 'watches' | 'conditions' | 'continueFirst' | 'files'>;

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
      /** M25: las expresiones vigiladas, evaluadas en el frame de la pausa. */
      watches?: Watch[];
      /** M24: la condición del breakpoint dio un error: se pausa para mostrarlo. */
      conditionError?: string;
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

// ---------------------------------------------------------------- validación profunda (M10)

/** Topes de lo que se acepta del Worker, holgados respecto de `DEFAULT_LIMITS` y del límite de recursión. */
export const VALIDATE_CAPS = {
  /** Profundidad de un `Value` anidado. */
  depth: 32,
  /** Nodos `Value` en todo un mensaje. */
  nodes: 50_000,
  /** Largo de un texto dentro de un valor, un nombre o un mensaje de error. */
  chars: 20_000,
  /** Frames de la pila (el límite de recursión de CPython es 1000). */
  frames: 2_000,
  /** Variables de un frame y subexpresiones de una pausa. */
  entries: 5_000,
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number = VALIDATE_CAPS.chars): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.trunc(v))) : null;

/** Una posición de CPython: líneas enteras ≥ 1; columnas enteras ≥ 0 o null. */
export function validPos(p: unknown): PyPos | null {
  if (!isObj(p)) return null;
  const line = int(p.line, 1, 1e7);
  const endLine = int(p.endLine, 1, 1e7);
  if (line === null || endLine === null) return null;
  const out: PyPos = { line, endLine: Math.max(line, endLine), col: int(p.col, 0, 1e7), endCol: int(p.endCol, 0, 1e7) };
  const file = text(p.file, MAX_FILE_NAME);
  if (file) out.file = file;
  return out;
}

const SCALAR = new Set(['none', 'bool', 'int', 'float', 'str']);
const CONTAINER = new Set(['list', 'tuple', 'dict', 'set']);
const OPAQUE = new Set(['func', 'module', 'other']);

/** Lo que reemplaza a un valor que pasó los topes. */
const TOO_DEEP: Value = { t: 'other', v: '…' };

/**
 * Un `Value` del inspector, reconstruido con solo sus campos. Lo mal formado
 * da null; lo que pasa la profundidad o los nodos del mensaje, `…`.
 */
function validValue(v: unknown, depth: number, budget: { nodes: number }): Value | null {
  if (!isObj(v) || typeof v.t !== 'string') return null;
  if (depth > VALIDATE_CAPS.depth || --budget.nodes < 0) return TOO_DEEP;
  const t = v.t;
  if (SCALAR.has(t)) {
    const s = text(v.v);
    if (s === null) return null;
    const out: Value = { t: t as 'none', v: s };
    if (typeof v.cut === 'boolean') out.cut = v.cut;
    return out;
  }
  if (OPAQUE.has(t)) {
    const s = text(v.v);
    return s === null ? null : { t: t as 'other', v: s };
  }
  if (t === 'ref') {
    const id = int(v.id, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    const of = text(v.of, 100);
    return id === null || of === null ? null : { t: 'ref', id, of };
  }
  if (CONTAINER.has(t)) {
    const id = int(v.id, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    if (id === null || !Array.isArray(v.items)) return null;
    const items: (Value | [Value, Value])[] = [];
    for (const it of v.items.slice(0, VALIDATE_CAPS.entries)) {
      if (Array.isArray(it)) {
        const k = validValue(it[0], depth + 1, budget);
        const x = validValue(it[1], depth + 1, budget);
        if (k && x) items.push([k, x]);
      } else {
        const x = validValue(it, depth + 1, budget);
        if (x) items.push(x);
      }
    }
    const out: Value = { t: t as 'list', id, items };
    const cut = int(v.cut, 0, Number.MAX_SAFE_INTEGER);
    if (cut !== null) out.cut = cut;
    return out;
  }
  return null;
}

/** Un frame de la pila; las variables mal formadas se descartan una por una. */
function validFrame(f: unknown, budget: { nodes: number }): Frame | null {
  if (!isObj(f) || !Array.isArray(f.vars)) return null;
  const name = text(f.name, 200);
  const line = int(f.line, 0, 1e7);
  if (name === null || line === null) return null;
  const vars: [string, Value][] = [];
  for (const kv of f.vars.slice(0, VALIDATE_CAPS.entries)) {
    if (!Array.isArray(kv)) continue;
    const k = text(kv[0], 200);
    const x = validValue(kv[1], 0, budget);
    if (k !== null && x) vars.push([k, x]);
  }
  const out: Frame = { name, line, vars };
  const file = text(f.file, MAX_FILE_NAME);
  if (file) out.file = file;
  return out;
}

function validSubexpr(s: unknown, budget: { nodes: number }): Subexpr | null {
  if (!isObj(s)) return null;
  const t = text(s.text, 2000);
  const pos = validPos(s.pos);
  if (t === null || !pos) return null;
  const out: Subexpr = { text: t, pos };
  if (s.value !== undefined) {
    const v = validValue(s.value, 0, budget);
    if (v) out.value = v;
  }
  const err = text(s.error, 2000);
  if (err !== null) out.error = err;
  if (s.pending === true) out.pending = true;
  return out;
}

/**
 * La pausa, reconstruida. Lo inválido de adentro (un frame, una variable, una
 * subexpresión) se descarta sin perder la pausa: descartarla entera dejaría al
 * Worker esperando un comando que no llega.
 */
function validPaused(o: Record<string, unknown>): FromWorker | null {
  const seq = int(o.seq, 0, Number.MAX_SAFE_INTEGER);
  const reason = o.reason as PauseReason;
  const pos = validPos(o.pos);
  if (seq === null || !['step', 'breakpoint', 'return', 'exception'].includes(reason) || !pos || !Array.isArray(o.stack)) return null;
  const budget = { nodes: VALIDATE_CAPS.nodes };
  const stack = o.stack
    .slice(0, VALIDATE_CAPS.frames)
    .map((f) => validFrame(f, budget))
    .filter((f): f is Frame => f !== null);
  const out: Extract<FromWorker, { type: 'paused' }> = { type: 'paused', seq, reason, pos, stack, truncated: o.truncated === true };
  if (o.returnValue !== undefined) {
    const v = validValue(o.returnValue, 0, budget);
    if (v) out.returnValue = v;
  }
  if (isObj(o.exception)) {
    const type = text(o.exception.type, 200);
    const message = text(o.exception.message);
    if (type !== null) out.exception = { type, message: message ?? '' };
  }
  const condErr = text(o.conditionError, 2000);
  if (condErr !== null) out.conditionError = condErr;
  if (Array.isArray(o.watches)) {
    out.watches = [];
    for (const w of o.watches.slice(0, MAX_WATCHES)) {
      if (!isObj(w)) continue;
      const t = text(w.text, MAX_WATCH_CHARS);
      if (t === null) continue;
      const x: Watch = { text: t };
      if (w.value !== undefined) {
        const v = validValue(w.value, 0, budget);
        if (v) x.value = v;
      }
      const err = text(w.error, 2000);
      if (err !== null) x.error = err;
      out.watches.push(x);
    }
  }
  if (Array.isArray(o.subexprs)) {
    out.subexprs = o.subexprs
      .slice(0, VALIDATE_CAPS.entries)
      .map((s) => validSubexpr(s, budget))
      .filter((s): s is Subexpr => s !== null);
  }
  return out;
}

/** El error de un `finished`: sin `type`, se descarta; lo demás se sanea. */
function validError(e: unknown): ErrorInfo | null {
  if (!isObj(e)) return null;
  const type = text(e.type, 200);
  if (type === null) return null;
  const out: ErrorInfo = {
    type,
    message: text(e.message) ?? '',
    pos: e.pos === null || e.pos === undefined ? null : validPos(e.pos),
    traceback: text(e.traceback, 200_000) ?? '',
  };
  const amigable = validAmigable(e.amigable);
  if (amigable) out.amigable = amigable;
  return out;
}

export function validate(m: unknown): FromWorker | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  const str = (k: string) => typeof o[k] === 'string';
  const num = (k: string) => typeof o[k] === 'number' && Number.isFinite(o[k]);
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
      return validPaused(o);
    case 'finished': {
      const status = o.status as Extract<FromWorker, { type: 'finished' }>['status'];
      if (!['ok', 'error', 'stopped', 'incomplete'].includes(status)) return null;
      if (o.caso !== undefined && !validCaso(o.caso)) return null;
      const out: Extract<FromWorker, { type: 'finished' }> = { type: 'finished', status };
      if (o.caso !== undefined) out.caso = o.caso as CasoCorrida;
      const error = o.error === undefined ? null : validError(o.error);
      if (error) out.error = error;
      return out;
    }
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
      const [x, y, t] = [n('x'), n('y'), finite(o.tamaño, 4, 200)];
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
