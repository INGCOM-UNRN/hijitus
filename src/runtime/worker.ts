/// <reference lib="webworker" />
/**
 * Worker de ejecución: Pyodide + arnés de `sys.monitoring` (SPEC §3, §4).
 * Modo A: pausa e `input()` síncronos con `Atomics.wait` sobre memoria
 * compartida; `Stop` corriendo, con el interrupt buffer de Pyodide.
 */
import harnessSource from './harness.py?raw';
import tortugaSource from './tortuga.py?raw';
import funcionesSource from './funciones.py?raw';
import amigableSource from './amigable.py?raw';
import { WHEELS } from './wheels.js';
import { BPS_BYTES, Cmd, CTRL, EOF_MARK, readBreakpoints, SYNC_PREFIX, type EnvMode, type FromWorker, type SyncReply, type ToWorker } from './protocol.js';

declare const self: DedicatedWorkerGlobalScope;

interface Pyodide {
  version: string;
  runPython(code: string, opts?: { globals?: unknown }): unknown;
  registerJsModule(name: string, module: object): void;
  setStdout(opts: { write: (buf: Uint8Array) => number }): void;
  setStderr(opts: { write: (buf: Uint8Array) => number }): void;
  setInterruptBuffer(buf: Uint8Array): void;
  unpackArchive(buf: ArrayBuffer, format: string): void;
  pyimport(name: string): {
    run: ((src: string, mode: string, bps: string, limits: string, llamada: string, files: string) => string) & {
      /** Llamada con stack switching (JSPI): permite `run_sync` adentro. */
      callPromising(src: string, mode: string, bps: string, limits: string, llamada: string, files: string): Promise<string>;
    };
  };
}

let py: Pyodide | null = null;
let env: EnvMode = 'A';
let ctrl: Int32Array;
let inputBuf: Uint8Array;
let interrupt: Uint8Array = new Uint8Array(1);
let bps: Int32Array = new Int32Array(BPS_BYTES / 4);
/** Modo B: canal propio en el Service Worker y número de espera. */
let channel = '';
let segmentMs: number | undefined;
let waitSeq = 0;
/** Modo C: entrada precargada. */
let preloaded: string[] = [];
/** La ejecución en curso es de Probar casos. */
let casos = false;
/** La ejecución trae entrada precargada (Modo C, Probar casos o pedida desde la terminal). */
let withPreloaded = false;

const post = (m: FromWorker) => self.postMessage(m);

// ------------------------------------------------------------------ salida en lotes (§4.9)

const FLUSH_MS = 16;
const FLUSH_BYTES = 4096;
const decoder = { out: new TextDecoder(), err: new TextDecoder() };
const pending = { out: '', err: '', traza: '' };
type Kind = keyof typeof pending;
/** El canal de lo último que se escribió: al cambiar se envía el lote, así se conserva el orden. */
let lastKind: Kind = 'out';
let lastFlush = 0;

function append(kind: Kind, text: string) {
  if (kind !== lastKind) {
    flush();
    lastKind = kind;
  }
  pending[kind] += text;
  // Python corre de forma síncrona: no hay timers, se decide en cada escritura.
  if (pending[kind].length >= FLUSH_BYTES || performance.now() - lastFlush >= FLUSH_MS) flush();
}

/** Operaciones de dibujo del `lienzo` pendientes (se envían en lotes, como stdout). */
let draws: unknown[] = [];

function flush() {
  if (pending.out) post({ type: 'stdout', text: pending.out });
  if (pending.err) post({ type: 'stderr', text: pending.err });
  if (pending.traza) post({ type: 'traza', text: pending.traza });
  if (draws.length) self.postMessage({ type: 'draw', ops: draws });
  pending.out = '';
  pending.err = '';
  pending.traza = '';
  draws = [];
  lastFlush = performance.now();
}

let warnedSleep = false;

function writer(kind: 'out' | 'err') {
  return {
    write(buf: Uint8Array) {
      append(kind, decoder[kind].decode(buf, { stream: true }));
      return buf.length;
    },
  };
}

// ------------------------------------------------------------------ espera de comandos

/** Modo A: bloquea en `Atomics.wait` hasta que la UI escriba un comando. */
function waitAtomics(): SyncReply {
  for (;;) {
    Atomics.wait(ctrl, CTRL.FLAG, 0);
    if (Atomics.load(ctrl, CTRL.FLAG) === 1) break;
  }
  const cmd = Atomics.load(ctrl, CTRL.CMD);
  Atomics.store(ctrl, CTRL.FLAG, 0);
  if (cmd !== Cmd.INPUT && cmd !== Cmd.WATCH && cmd !== Cmd.CONDITIONS) return { cmd };
  const len = Atomics.load(ctrl, CTRL.INPUT_LEN);
  return { cmd, text: new TextDecoder().decode(inputBuf.slice(0, len)) };
}

/**
 * Modo B: XHR síncrono que retiene el Service Worker hasta que la UI
 * responde. Si el tramo vence (204), se vuelve a preguntar (§3.2).
 */
function waitSync(seq: number): SyncReply {
  for (;;) {
    const xhr = new XMLHttpRequest();
    const t = segmentMs ? `&t=${segmentMs}` : '';
    xhr.open('GET', `${SYNC_PREFIX}wait?ch=${encodeURIComponent(channel)}&seq=${seq}${t}`, false);
    xhr.send();
    if (xhr.status === 200) return JSON.parse(xhr.responseText) as SyncReply;
    if (xhr.status !== 204) throw new Error(`Canal síncrono: estado ${xhr.status} (¿está activo el Service Worker?)`);
  }
}

/** Modo J: esperas pendientes, resueltas por los mensajes `reply` de la UI. */
const jspiWaits = new Map<number, (r: SyncReply) => void>();
function waitJspi(seq: number): Promise<SyncReply> {
  return new Promise((res) => jspiWaits.set(seq, res));
}

/** Espera la respuesta de la UI a la espera número `seq`. */
function waitReply(seq: number): SyncReply {
  if (env === 'A') {
    Atomics.store(ctrl, CTRL.SEQ, seq);
    return waitAtomics();
  }
  return waitSync(seq);
}

/** Modos B y J: breakpoints que trajo la respuesta a una pausa, hasta que el harness los tome. */
let newBreakpoints: string | undefined;
/** Modo A: versión de los breakpoints compartidos que el harness ya tomó. */
let bpsSeen = -1;

/** M25: la lista de expresiones vigiladas (JSON) que trajo `start` o un `WATCH`, hasta que el harness la tome. */
let newWatches: string | undefined;
/** M24: las condiciones de los breakpoints (JSON), igual que `newWatches`. */
let newConditions: string | undefined;
/** M24: la ejecución empieza con Continuar («hasta el cursor»). */
let continueFirst = false;

function resumed(r: SyncReply): number {
  if (r.cmd === Cmd.WATCH) newWatches = r.text ?? '[]';
  if (r.cmd === Cmd.CONDITIONS) newConditions = r.text ?? '{}';
  newBreakpoints = Array.isArray(r.breakpoints) ? JSON.stringify(r.breakpoints.filter((n) => Number.isInteger(n))) : undefined;
  return r.cmd;
}

function nextSeq(): number {
  return ++waitSeq;
}

const hostModule = {
  /** La traza de snoop: va aparte de stdout y stderr, para mostrarla distinta. */
  traza(text: string): void {
    append('traza', text);
  },
  /** `lienzo`: encola una operación de dibujo (§3.3). */
  draw(json: string): void {
    draws.push(JSON.parse(json));
    if (draws.length >= 500 || performance.now() - lastFlush >= FLUSH_MS) flush();
  },
  /**
   * `esperar(segundos)` y `time.sleep`: sin espera activa (§3.3). En Modo A,
   * Atomics.wait con timeout sobre la memoria de control (un Stop la corta);
   * en B, un XHR síncrono que el Service Worker libera al vencer el tramo; en
   * J, una promesa. En C no hay forma de bloquear: se avisa y no se espera.
   * Devuelve true si hay que detener el programa.
   */
  sleep(ms: number, quiet = false): boolean | Promise<boolean> {
    flush();
    const t = Math.max(0, Math.min(ms, 60_000));
    // El tiempo dormido no es CPU: el watchdog de RUN no lo cuenta (§5).
    if (env !== 'C' && t > 0) post({ type: 'sleep', ms: t });
    if (env === 'A') {
      if (interrupt[0] === 2) return true;
      Atomics.store(ctrl, CTRL.FLAG, 0);
      Atomics.wait(ctrl, CTRL.FLAG, 0, t);
      if (Atomics.load(ctrl, CTRL.FLAG) === 1 && Atomics.load(ctrl, CTRL.CMD) === Cmd.STOP) return true;
      return interrupt[0] === 2;
    }
    if (env === 'B') {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', `${SYNC_PREFIX}wait?ch=${encodeURIComponent(channel)}&seq=sleep${nextSeq()}&t=${Math.max(1, t)}`, false);
      xhr.send();
      return false;
    }
    if (env === 'J') return new Promise((res) => setTimeout(() => res(false), t));
    if (!warnedSleep && !quiet) {
      warnedSleep = true;
      post({ type: 'note', text: 'En el modo mínimo (C), esperar() y time.sleep() no pueden pausar el programa: se ignoran.' });
    }
    return false;
  },
  /** Pausa del depurador: publica el estado y espera el comando siguiente. */
  pause(json: string, _seq: number): number | Promise<number> {
    flush();
    // Un Stop pedido mientras corría (interrupt buffer) gana sobre la pausa.
    if (interrupt[0] === 2) return Cmd.STOP;
    if (env === 'C') return Cmd.CONTINUE; // sin paso a paso
    if (env === 'A') Atomics.store(ctrl, CTRL.FLAG, 0);
    const seq = nextSeq();
    const msg = JSON.parse(json) as Record<string, unknown>;
    msg.seq = seq;
    self.postMessage(msg);
    // Modo J: Python espera la promesa con run_sync (la pila queda suspendida).
    if (env === 'J') return waitJspi(seq).then(resumed);
    return resumed(waitReply(seq));
  },
  /**
   * Breakpoints nuevos, en JSON, o `undefined` (→ `None`) si no cambiaron.
   * El harness lo consulta al empezar, al salir de cada pausa y, en el Modo
   * A, cuando llega la señal `BP_SIGNAL`.
   */
  take_breakpoints(): string | undefined {
    if (env === 'A') {
      const r = readBreakpoints(bps, bpsSeen);
      if (!r) return undefined;
      bpsSeen = r.version;
      return JSON.stringify(r.lines);
    }
    const b = newBreakpoints;
    newBreakpoints = undefined;
    return b;
  },
  /** M24: las condiciones nuevas de los breakpoints, en JSON, o `undefined` (→ `None`) si no cambiaron. */
  take_conditions(): string | undefined {
    const c = newConditions;
    newConditions = undefined;
    return c;
  },
  /** M24: ¿la depuración empieza con Continuar? */
  continue_first(): boolean {
    return continueFirst;
  },
  /** M25: la lista nueva de expresiones vigiladas, en JSON, o `undefined` (→ `None`) si no cambió. */
  take_watches(): string | undefined {
    const w = newWatches;
    newWatches = undefined;
    return w;
  },
  /**
   * `input()` síncrono; `undefined` (→ `None` en Python) si la UI pidió
   * detener (§4.6). Ojo: `null` de JS llega a Python como `jsnull`, no `None`.
   */
  read_input(prompt: string): string | undefined | Promise<string | undefined> {
    flush();
    if (interrupt[0] === 2) return undefined;
    // Modo C, Probar casos o pedida desde la terminal: la entrada está precargada (§3.2, §4.4).
    if (env === 'C' || casos || withPreloaded) return preloaded.length ? preloaded.shift()! : EOF_MARK;
    if (env === 'A') Atomics.store(ctrl, CTRL.FLAG, 0);
    const seq = nextSeq();
    post({ type: 'input_request', seq, prompt });
    if (env === 'J') return waitJspi(seq).then((r) => (r.cmd === Cmd.INPUT ? (r.text ?? '') : undefined));
    const r = waitReply(seq);
    return r.cmd === Cmd.INPUT ? (r.text ?? '') : undefined;
  },
};

// ------------------------------------------------------------------ mensajes

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'reply') {
    const w = jspiWaits.get(m.seq);
    jspiWaits.delete(m.seq);
    w?.(m.reply);
    return;
  }
  try {
    if (m.type === 'init') {
      const t0 = performance.now();
      env = m.env;
      if (m.env === 'A') {
        ctrl = new Int32Array(m.ctrl);
        inputBuf = new Uint8Array(m.input);
        interrupt = new Uint8Array(m.interrupt);
        bps = new Int32Array(m.bps);
      } else if (m.env === 'B') {
        channel = m.channel;
        segmentMs = m.segmentMs;
      }
      const { loadPyodide } = (await import(/* @vite-ignore */ `${m.indexURL}pyodide.mjs`)) as {
        loadPyodide(o: { indexURL: string }): Promise<Pyodide>;
      };
      py = await loadPyodide({ indexURL: m.indexURL });
      py.setStdout(writer('out'));
      py.setStderr(writer('err'));
      // Sin memoria compartida (B, C) no hay interrupt buffer: Stop corriendo es terminate().
      if (env === 'A') py.setInterruptBuffer(interrupt);
      py.registerJsModule('_hijitus_js', hostModule);
      await installWheels(m.indexURL);
      py.runPython(
        `import sys, types\nsys.setrecursionlimit(${RECURSION_LIMIT})\n` +
          `_t = types.ModuleType('_hijitus_tortuga')\nexec(compile(${JSON.stringify(tortugaSource)}, '<hijitus-tortuga>', 'exec'), _t.__dict__)\nsys.modules['_hijitus_tortuga'] = _t\n` +
          `_f = types.ModuleType('_hijitus_funciones')\nexec(compile(${JSON.stringify(funcionesSource)}, '<hijitus-funciones>', 'exec'), _f.__dict__)\nsys.modules['_hijitus_funciones'] = _f\n` +
          `_a = types.ModuleType('_hijitus_amigable')\nexec(compile(${JSON.stringify(amigableSource)}, '<hijitus-amigable>', 'exec'), _a.__dict__)\nsys.modules['_hijitus_amigable'] = _a\n` +
          `_m = types.ModuleType('_hijitus')\nexec(compile(${JSON.stringify(harnessSource)}, '<hijitus>', 'exec'), _m.__dict__)\nsys.modules['_hijitus'] = _m`,
      );
      const jspi = hasJspi();
      if (env === 'J' && !jspi) throw new Error('Este navegador no soporta JS Promise Integration (modo J)');
      post({ type: 'ready', python: String(py.runPython('import sys; sys.version.split()[0]')), ms: performance.now() - t0, jspi });
      return;
    }
    if (m.type === 'start') {
      if (!py) throw new Error('Pyodide no está listo');
      // Un aviso de breakpoints que llegue antes de esto se pierde, pero no
      // hace falta: el harness los toma igual al arrancar.
      interrupt[0] = 0;
      bpsSeen = -1;
      newBreakpoints = undefined;
      newWatches = m.watches ? JSON.stringify(m.watches) : undefined;
      newConditions = m.conditions ? JSON.stringify(m.conditions) : undefined;
      continueFirst = m.continueFirst === true;
      preloaded = [...(m.inputs ?? [])];
      withPreloaded = m.inputs !== undefined;
      casos = m.mode === 'casos';
      const harness = py.pyimport('_hijitus');
      const args = [
        m.code,
        m.mode,
        JSON.stringify(m.breakpoints),
        JSON.stringify(m.limits),
        JSON.stringify(m.llamada ?? null),
        JSON.stringify(m.files ?? []),
      ] as const;
      const raw = env === 'J' ? await harness.run.callPromising(...args) : harness.run(...args);
      const result = JSON.parse(raw) as Omit<Extract<FromWorker, { type: 'finished' }>, 'type'>;
      interrupt[0] = 0; // un interrupt que no llegó a usarse no pasa a la próxima ejecución
      flush();
      post({ type: 'finished', ...result });
    }
  } catch (err) {
    flush();
    post({ type: 'fatal', message: String(err) });
  }
};

/**
 * friendly-traceback y snoop (`wheels.ts`). Si alguna no carga, se sigue sin
 * ellas: los errores usan el catálogo corto y `import snoop` falla.
 */
async function installWheels(indexURL: string) {
  const bufs = await Promise.all(
    WHEELS.map(async (w) => {
      try {
        const r = await fetch(`${indexURL}wheels/${w}`);
        return r.ok ? await r.arrayBuffer() : null;
      } catch {
        return null;
      }
    }),
  );
  bufs.forEach((b, i) => {
    if (!b) return console.warn(`hijitus: no se pudo bajar ${WHEELS[i]}`);
    try {
      py!.unpackArchive(b, 'wheel');
    } catch (err) {
      console.warn(`hijitus: no se pudo instalar ${WHEELS[i]}`, err);
    }
  });
}

/** ¿El motor soporta JS Promise Integration? */
function hasJspi(): boolean {
  return typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function';
}

/**
 * Límite de recursión: con el valor por defecto de Pyodide, una recursión
 * infinita da `RecursionError` sin romper el intérprete WASM (§4.9). Se
 * valida en la prueba de punta a punta.
 */
const RECURSION_LIMIT = 1000;
