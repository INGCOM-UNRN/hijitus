/**
 * Lado UI del runtime (SPEC §3.2 Modo A, §4.5, §4.6).
 *
 * El Worker activo corre el código; un Worker de reserva opcional se precarga
 * para reemplazarlo sin esperar la carga de Pyodide cuando hay que hacer
 * `terminate()`.
 */
import { defaultMemoryMeter, MEMORY_GROWTH_LIMIT } from './memguard.js';
import {
  BP_SIGNAL,
  BPS_BYTES,
  Cmd,
  CTRL,
  DEFAULT_LIMITS,
  INPUT_BYTES,
  validate,
  writeBreakpoints,
  type CmdCode,
  type EnvMode,
  type FromWorker,
  type InitMsg,
  type Limits,
  type RunMode,
  type StartExtras,
  type StartMsg,
  type SyncReply,
} from './protocol.js';
import { SandboxSlot } from './sandbox.js';

/** Tope de tiempo de un caso, igual al de deckard-python (especificación §5). */
export const CASO_SECONDS = 5;

export type RuntimeEvent =
  | FromWorker
  | { type: 'loading' }
  | { type: 'restarted'; reason: string }
  | { type: 'watchdog'; seconds: number }
  /** M78: se cumplió el límite; si nadie llama a `keepWaiting` en `graceMs`, se corta. */
  | { type: 'watchdog_ask'; seconds: number; graceMs: number }
  /** M152: cambió el estado del Worker principal o del de reserva. */
  | { type: 'worker_state' };

/** ¿Están disponibles las primitivas del Modo A? (§3.2) */
export function modeAAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
}

/** ¿El motor soporta JS Promise Integration? (necesario para el modo J) */
export function jspiAvailable(): boolean {
  return typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function';
}

/**
 * El mejor modo disponible (§3.2): A con aislamiento, B con Service Worker
 * activo, si no C. El modo J (JSPI) está en evaluación: solo se usa si se
 * pide (`preferJspi`) y el motor lo soporta.
 */
export function detectEnv(preferJspi = false): EnvMode {
  if (modeAAvailable()) return 'A';
  if (preferJspi && jspiAvailable()) return 'J';
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) return 'B';
  return 'C';
}

export interface RuntimeOptions {
  reserve: boolean;
  /**
   * Heurística de memoria (§5): mide la memoria de los Workers mientras el
   * programa corre y, si crece más de `memoryLimitBytes` desde el inicio de
   * la ejecución, reinicia el intérprete. Por defecto, `defaultMemoryMeter()`
   * (sin medición disponible, no hace nada); `null` la desactiva.
   */
  measureMemory?: (() => Promise<number>) | null;
  memoryLimitBytes?: number;
  /** Cada cuánto se mide (ms). Por defecto, 5 s. */
  memoryPollMs?: number;
  /**
   * Watchdog de RUN (§5): segundos de CPU continua antes de cortar. Se
   * suspende mientras el programa espera `input()` o está en pausa.
   * 0 lo desactiva. Por defecto, 10 s.
   */
  watchdogSeconds?: number;
  /**
   * M78: al cumplirse el límite en RUN, cuánto se espera (ms) a que el alumno
   * pida seguir antes de cortar. 0 corta sin preguntar. Por defecto, 8 s.
   * En Probar casos nunca se pregunta.
   */
  watchdogGraceMs?: number;
  env?: EnvMode;
  /** Modo B: duración de cada tramo de espera (solo para pruebas). */
  segmentMs?: number;
  /**
   * Ejecutar en un iframe con `sandbox` y origen opaco (entregas de
   * terceros, §5): sin acceso a IndexedDB ni al almacenamiento del IDE.
   */
  sandbox?: boolean;
}

const STOP_GRACE_MS = 1000;

/**
 * Un lugar de ejecución: un Worker propio (`Slot`) o un Worker dentro de un
 * iframe aislado con origen opaco (`SandboxSlot`, para entregas de terceros).
 */
export interface ExecSlot {
  readonly env: EnvMode;
  readonly ready: Promise<{ python: string; ms: number }>;
  state: 'loading' | 'ready' | 'failed';
  error: string | null;
  onEvent: (e: FromWorker) => void;
  /** Número de la espera en curso del Worker (pausa o `input()`), o null si corre. */
  waiting: number | null;
  start(msg: StartMsg): void;
  reply(r: SyncReply): void;
  /** Modo A: interrupción por el interrupt buffer (`KeyboardInterrupt`). */
  interruptNow(): void;
  /**
   * Modo A: escribe los breakpoints en la memoria compartida. Con `signal`,
   * además avisa por el interrupt buffer (`BP_SIGNAL`), para que el programa
   * los tome aunque esté corriendo sin pausar.
   */
  setBreakpoints(lines: readonly number[], signal: boolean): void;
  terminate(): void;
}

class Slot implements ExecSlot {
  readonly worker: Worker;
  readonly ready: Promise<{ python: string; ms: number }>;
  state: 'loading' | 'ready' | 'failed' = 'loading';
  error: string | null = null;
  onEvent: (e: FromWorker) => void = () => {};
  /** Número de la espera en curso del Worker (pausa o `input()`), o null si corre. */
  waiting: number | null = null;
  // Modo A
  readonly ctrl: Int32Array<ArrayBufferLike> = new Int32Array(0);
  readonly inputBuf: SharedArrayBuffer | null = null;
  readonly interrupt: Uint8Array<ArrayBufferLike> = new Uint8Array(1);
  readonly bps: Int32Array<ArrayBufferLike> = new Int32Array(0);
  // Modo B
  readonly channel: string = '';

  constructor(
    indexURL: string,
    readonly env: EnvMode,
    segmentMs?: number,
  ) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    let resolve!: (v: { python: string; ms: number }) => void;
    let reject!: (e: Error) => void;
    this.ready = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.worker.onmessage = (e: MessageEvent) => {
      const m = validate(e.data);
      if (!m) return; // Mensaje mal formado: se descarta (§5).
      if (m.type === 'ready') {
        this.state = 'ready';
        resolve({ python: m.python, ms: m.ms });
      } else if (m.type === 'fatal' && this.state === 'loading') {
        this.state = 'failed';
        this.error = m.message;
        reject(new Error(m.message));
      }
      if (m.type === 'paused' || m.type === 'input_request') this.waiting = m.seq;
      if (m.type === 'finished' || m.type === 'fatal') this.waiting = null;
      this.onEvent(m);
    };
    this.worker.onerror = (e) => {
      this.state = 'failed';
      this.error = e.message;
      reject(new Error(e.message));
    };
    let init: InitMsg;
    if (env === 'A') {
      const ctrlBuf = new SharedArrayBuffer(CTRL.SIZE * 4);
      const inputBuf = new SharedArrayBuffer(INPUT_BYTES);
      const interruptBuf = new SharedArrayBuffer(1);
      const bpsBuf = new SharedArrayBuffer(BPS_BYTES);
      this.ctrl = new Int32Array(ctrlBuf);
      this.inputBuf = inputBuf;
      this.interrupt = new Uint8Array(interruptBuf);
      this.bps = new Int32Array(bpsBuf);
      init = { type: 'init', indexURL, env, ctrl: ctrlBuf, input: inputBuf, interrupt: interruptBuf, bps: bpsBuf };
    } else if (env === 'B') {
      this.channel = crypto.randomUUID();
      init = { type: 'init', indexURL, env, channel: this.channel, ...(segmentMs ? { segmentMs } : {}) };
    } else {
      init = { type: 'init', indexURL, env };
    }
    this.worker.postMessage(init);
  }

  start(msg: StartMsg) {
    if (this.env === 'A') {
      Atomics.store(this.ctrl, CTRL.FLAG, 0);
      this.interrupt[0] = 0;
      writeBreakpoints(this.bps, msg.breakpoints);
    }
    this.worker.postMessage(msg);
  }

  interruptNow() {
    if (this.env === 'A') this.interrupt[0] = 2; // SIGINT
  }

  setBreakpoints(lines: readonly number[], signal: boolean) {
    if (this.env !== 'A') return;
    writeBreakpoints(this.bps, lines);
    // Un Stop pendiente (SIGINT) gana: no se pisa.
    if (signal) Atomics.compareExchange(this.interrupt, 0, 0, BP_SIGNAL);
  }

  terminate() {
    this.worker.terminate();
  }

  /** Respuesta a la espera en curso, por el canal del modo. */
  reply(r: SyncReply) {
    if (this.env === 'A') {
      if (r.text !== undefined) {
        const bytes = new TextEncoder().encode(r.text).slice(0, INPUT_BYTES);
        new Uint8Array(this.inputBuf!).set(bytes);
        Atomics.store(this.ctrl, CTRL.INPUT_LEN, bytes.length);
      }
      Atomics.store(this.ctrl, CTRL.CMD, r.cmd);
      Atomics.store(this.ctrl, CTRL.FLAG, 1);
      Atomics.notify(this.ctrl, CTRL.FLAG);
    } else if (this.env === 'J') {
      if (this.waiting === null) return;
      this.worker.postMessage({ type: 'reply', seq: this.waiting, reply: r });
    } else if (this.env === 'B') {
      if (this.waiting === null) return;
      navigator.serviceWorker.controller?.postMessage({
        type: 'hijitus-reply',
        ch: this.channel,
        seq: this.waiting,
        body: JSON.stringify(r),
      });
    }
    this.waiting = null;
  }
}

export class Runtime {
  private active: ExecSlot;
  private reserve: ExecSlot | null = null;
  private running = false;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  /** Watchdog: CPU acumulada en el tramo actual y temporizador. */
  private dogTimer: ReturnType<typeof setTimeout> | undefined;
  private dogUsed = 0;
  private dogSince = 0;
  private runMode: RunMode = 'run';
  private listeners = new Set<(e: RuntimeEvent) => void>();

  private readonly wantedEnv: EnvMode;

  /**
   * Límite del watchdog de la sesión (§5: configurable por sesión). Rige
   * desde la próxima ejecución; 0 lo desactiva. Sin valor, el de las opciones.
   */
  watchdogSeconds: number | undefined;

  /** M78: la espera de la pregunta (ms); se puede cambiar entre ejecuciones. */
  watchdogGraceMs: number;

  constructor(
    private readonly indexURL: string,
    private readonly opts: RuntimeOptions = { reserve: true },
  ) {
    this.wantedEnv = opts.env ?? detectEnv();
    this.watchdogGraceMs = opts.watchdogGraceMs ?? 8000;
    this.active = this.spawn();
    if (opts.reserve) void this.active.ready.then(() => this.preloadReserve()).catch(() => {});
  }

  on(f: (e: RuntimeEvent) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  get ready() {
    return this.active.ready;
  }

  get isRunning() {
    return this.running;
  }

  /** Estado del Worker de reserva (para la barra de estado y las pruebas). */
  get reserveState(): 'none' | 'loading' | 'ready' | 'failed' {
    return this.reserve?.state ?? 'none';
  }

  /** Diagnóstico del Worker principal y el de reserva (M152). */
  workerStatus(): {
    active: 'loading' | 'ready' | 'failed';
    reserve: 'none' | 'loading' | 'ready' | 'failed';
    env: EnvMode;
    running: boolean;
  } {
    return {
      active: this.active.state,
      reserve: this.reserveState,
      env: this.active.env,
      running: this.running,
    };
  }

  get reserveError(): string | null {
    return this.reserve?.error ?? null;
  }

  private emit(e: RuntimeEvent) {
    for (const f of this.listeners) f(e);
  }

  /**
   * Modo del entorno. En un iframe aislado lo decide el iframe (A o C), así
   * que se conoce recién cuando el Worker está listo.
   */
  get env(): EnvMode {
    return this.active.env;
  }

  private spawn(): ExecSlot {
    const s: ExecSlot = this.opts.sandbox
      ? new SandboxSlot(this.indexURL)
      : new Slot(this.indexURL, this.wantedEnv, this.opts.segmentMs);
    s.onEvent = (e) => {
      if (s !== this.active) return;
      // Cualquier otro evento del Worker dice que el sueño ya terminó: el temporizador
      // de abajo, que empezó al recibir `sleep` y no al empezar a dormir, ya no hace falta.
      // Si siguiera, podría reanudar el tiempo durante un input() que vino después (M80).
      if (e.type !== 'sleep' && this.sleepTimer !== undefined) {
        clearTimeout(this.sleepTimer);
        this.sleepTimer = undefined;
        if (e.type !== 'finished' && e.type !== 'fatal' && e.type !== 'paused' && e.type !== 'input_request') {
          this.dogResume();
          this.activeResume();
        }
      }
      if (e.type === 'finished' || e.type === 'fatal') {
        this.running = false;
        clearTimeout(this.stopTimer);
        clearTimeout(this.askTimer);
        this.askTimer = undefined;
        this.dogPause();
        this.activePause();
      } else if (e.type === 'paused' || e.type === 'input_request') {
        this.dogPause();
        this.activePause();
      } else if (e.type === 'sleep') {
        // Dormir no es CPU continua: el watchdog se suspende durante la espera.
        this.dogPause();
        this.activePause();
        clearTimeout(this.sleepTimer);
        this.sleepTimer = setTimeout(() => {
          this.sleepTimer = undefined;
          this.dogResume();
          this.activeResume();
        }, e.ms);
        return;
      }
      this.emit(e);
    };
    return s;
  }

  /**
   * Precarga del Worker de reserva. Se omite bajo presión de memoria,
   * detectada de forma best-effort (§3.1): `deviceMemory` solo existe en
   * Chromium.
   */
  private preloadReserve() {
    const mem = (navigator as { deviceMemory?: number }).deviceMemory;
    if (this.reserve || (mem !== undefined && mem < 4)) return;
    const r = this.spawn();
    this.reserve = r;
    this.emit({ type: 'worker_state' });
    void r.ready
      .then(() => {
        if (this.reserve === r) this.emit({ type: 'worker_state' });
      })
      .catch(() => {
        if (this.reserve === r) {
          this.reserve = null;
          this.emit({ type: 'worker_state' });
        }
      });
  }

  start(code: string, mode: RunMode, breakpoints: number[] = [], limits: Limits = DEFAULT_LIMITS, extras: StartExtras = {}) {
    if (this.running) throw new Error('Ya hay una ejecución en curso');
    this.running = true;
    const a = this.active;
    // Modo C: sin paso a paso (§3.2).
    const m = a.env === 'C' && mode === 'debug' ? 'run' : mode;
    const { inputs, llamada, watches, conditions, continueFirst, files } = extras;
    a.start({
      type: 'start',
      code,
      mode: m,
      breakpoints: a.env === 'C' ? [] : breakpoints,
      limits,
      ...(inputs ? { inputs } : {}),
      ...(llamada ? { llamada } : {}),
      ...(watches?.length ? { watches } : {}),
      ...(conditions && Object.keys(conditions).length ? { conditions } : {}),
      ...(continueFirst && m === 'debug' ? { continueFirst } : {}),
      ...(files?.length ? { files } : {}),
    });
    this.runMode = m;
    this.dogUsed = 0;
    this.dogExtended = 1;
    clearTimeout(this.askTimer);
    this.askTimer = undefined;
    this.activeUsed = 0;
    this.activeSince = 0;
    this.dogResume();
    this.activeResume();
    this.memWatch();
  }

  // ------------------------------------------------------------------ watchdog (§5)

  private get dogLimitMs(): number {
    // Cada caso tiene el tope de deckard-python (5 s), así el veredicto `tiempo` es el mismo.
    if (this.runMode === 'casos') return CASO_SECONDS * 1000;
    return (this.watchdogSeconds ?? this.opts.watchdogSeconds ?? 10) * 1000 * this.dogExtended;
  }

  /** M78: cuántas veces se duplicó el límite en esta ejecución (1, 2, 4…). */
  private dogExtended = 1;
  /** M78: la pregunta abierta; al vencer, se corta. */
  private askTimer: ReturnType<typeof setTimeout> | undefined;

  /** M78: el límite se cumplió y se espera la respuesta del alumno. */
  get asking(): boolean {
    return this.askTimer !== undefined;
  }

  /**
   * M78: el alumno pidió seguir esperando: el límite de esta ejecución se
   * duplica y se sigue contando desde donde estaba. Sin pregunta abierta, nada.
   */
  keepWaiting() {
    if (this.askTimer === undefined || !this.running) return;
    clearTimeout(this.askTimer);
    this.askTimer = undefined;
    this.dogUsed = this.dogLimitMs;
    this.dogExtended *= 2;
    this.dogResume();
  }

  private dogFire() {
    const seconds = this.dogLimitMs / 1000;
    const grace = this.runMode === 'casos' ? 0 : this.watchdogGraceMs;
    if (grace <= 0) {
      this.emit({ type: 'watchdog', seconds });
      this.stop();
      return;
    }
    // El programa sigue corriendo mientras se pregunta.
    this.dogUsed = this.dogLimitMs;
    this.dogTimer = undefined;
    this.askTimer = setTimeout(() => {
      this.askTimer = undefined;
      if (!this.running) return;
      this.emit({ type: 'watchdog', seconds });
      this.stop();
    }, grace);
    this.emit({ type: 'watchdog_ask', seconds, graceMs: grace });
  }

  /** El programa vuelve a correr: se cuenta el tiempo hasta el límite. Solo en RUN. */
  private sleepTimer: ReturnType<typeof setTimeout> | undefined;

  // ------------------------------------------------------------------ memoria (§5)

  private memRun = 0;

  /** Mide la memoria periódicamente durante la ejecución `run` (una medición a la vez). */
  private memWatch() {
    const meter = this.opts.measureMemory === undefined ? defaultMemoryMeter() : this.opts.measureMemory;
    if (!meter || this.opts.sandbox) return;
    const run = ++this.memRun;
    const limit = this.opts.memoryLimitBytes ?? MEMORY_GROWTH_LIMIT;
    const every = this.opts.memoryPollMs ?? 5000;
    let baseline: number | null = null;
    const tick = async () => {
      if (run !== this.memRun || !this.running) return;
      let bytes: number;
      try {
        bytes = await meter();
      } catch {
        return; // sin medición: la heurística no hace nada
      }
      if (run !== this.memRun || !this.running) return;
      if (baseline === null) baseline = bytes;
      else if (bytes - baseline > limit) {
        this.hardRestart(`el programa ocupó demasiada memoria (más de ${Math.round(limit / 2 ** 20)} MB nuevos)`);
        return;
      }
      setTimeout(() => void tick(), every);
    };
    void tick();
  }

  private activeUsed = 0;
  private activeSince = 0;

  /** Tiempo activo (ms) de la última ejecución, sin esperas de input(), sleep ni pausas (M80). */
  get elapsedMs(): number {
    return this.activeUsed + (this.activeSince ? performance.now() - this.activeSince : 0);
  }

  private activeResume() {
    if (!this.running || this.activeSince !== 0) return;
    this.activeSince = performance.now();
  }

  private activePause() {
    if (this.activeSince === 0) return;
    this.activeUsed += performance.now() - this.activeSince;
    this.activeSince = 0;
  }

  private dogResume() {
    clearTimeout(this.dogTimer);
    // Con la pregunta abierta (M78), el tiempo ya se cumplió: no se vuelve a contar.
    if (this.runMode === 'debug' || this.dogLimitMs <= 0 || !this.running || this.askTimer !== undefined) return;
    this.dogSince = performance.now();
    this.dogTimer = setTimeout(() => this.dogFire(), this.dogLimitMs - this.dogUsed);
  }

  /** Espera de input() o pausa: el tiempo no cuenta. */
  private dogPause() {
    if (this.dogTimer === undefined) return;
    clearTimeout(this.dogTimer);
    this.dogTimer = undefined;
    this.dogUsed += performance.now() - this.dogSince;
  }

  /** Comando de control (§4.5): memoria compartida (A) o Service Worker (B). */
  command(cmd: CmdCode, breakpoints?: number[]) {
    const a = this.active;
    if (breakpoints && cmd !== Cmd.STOP) {
      // A: por memoria compartida, antes de soltar la pausa. B y J: con la respuesta.
      if (a.env === 'A') a.setBreakpoints(breakpoints, false);
      else {
        a.reply({ cmd, breakpoints });
        this.dogResume();
        this.activeResume();
        return;
      }
    }
    a.reply({ cmd });
    if (cmd !== Cmd.STOP) {
      this.dogResume();
      this.activeResume();
    }
  }

  /**
   * M25: en una pausa, la lista nueva de expresiones vigiladas. El Worker las
   * evalúa sin salir de la pausa y responde con otra pausa igual, con sus valores.
   */
  rewatch(watches: string[]) {
    if (!this.running) return;
    this.active.reply({ cmd: Cmd.WATCH, text: JSON.stringify(watches) });
  }

  /** M24: en una pausa, las condiciones nuevas de los breakpoints; responde otra pausa, como `rewatch`. */
  reconditions(conditions: Record<string, string>) {
    if (!this.running) return;
    this.active.reply({ cmd: Cmd.CONDITIONS, text: JSON.stringify(conditions) });
  }

  /**
   * Breakpoints cambiados con el programa en marcha (sin pausa). Solo el
   * Modo A puede avisarle a un programa que corre; en B y J rigen desde la
   * próxima pausa, porque viajan con el comando siguiente.
   */
  updateBreakpoints(lines: number[]) {
    if (this.running) this.active.setBreakpoints(lines, true);
  }

  /** Respuesta a un `input_request`. */
  provideInput(text: string) {
    this.active.reply({ cmd: Cmd.INPUT, text });
    this.dogResume();
    this.activeResume();
  }

  /**
   * Detener (§4.6, tabla de §3.2):
   * - Modo A: en pausa o en `input()`, por el canal de control; corriendo,
   *   con el interrupt buffer (`KeyboardInterrupt`).
   * - Modos B y C: en pausa o en `input()`, por el canal de control;
   *   corriendo, `terminate()` directo (no hay interrupt buffer).
   * Si en 1 s no terminó, `terminate()` y se promueve el Worker de reserva.
   */
  stop() {
    if (!this.running) return;
    const a = this.active;
    if (a.env !== 'A' && a.waiting === null) {
      this.hardRestart('detenido mientras corría');
      return;
    }
    // Corriendo: interrupt buffer (KeyboardInterrupt). En pausa o input(), solo el
    // canal de control: un interrupt pendiente saltaría después, en la limpieza.
    if (a.env === 'A' && a.waiting === null) a.interruptNow();
    a.reply({ cmd: Cmd.STOP });
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => this.hardRestart('no terminó en 1 s'), STOP_GRACE_MS);
  }

  /** Reinicio limpio del intérprete a pedido (M152), promoviendo la reserva si está lista. */
  async restart(reason = 'reiniciado por el usuario'): Promise<{ python: string; ms: number; promotedReserve: boolean }> {
    const t0 = performance.now();
    const wasRunning = this.running;
    const promotedReserve = this.reserve !== null && this.reserve.state === 'ready';
    this.dogPause();
    this.activePause();
    clearTimeout(this.stopTimer);
    clearTimeout(this.askTimer);
    this.askTimer = undefined;
    clearTimeout(this.sleepTimer);
    this.sleepTimer = undefined;
    this.active.terminate();
    this.active = this.reserve ?? this.spawn();
    this.reserve = null;
    this.running = false;
    this.emit({ type: 'restarted', reason });
    if (wasRunning) this.emit({ type: 'finished', status: 'stopped' });
    this.emit({ type: 'worker_state' });
    const info = await this.active.ready;
    this.emit({ type: 'worker_state' });
    if (this.opts.reserve) this.preloadReserve();
    return { python: info.python, ms: Math.round(performance.now() - t0), promotedReserve };
  }

  private hardRestart(reason: string) {
    this.dogPause();
    clearTimeout(this.askTimer);
    this.askTimer = undefined;
    this.active.terminate();
    this.active = this.reserve ?? this.spawn();
    this.reserve = null;
    this.running = false;
    this.emit({ type: 'restarted', reason });
    this.emit({ type: 'finished', status: 'stopped' });
    this.emit({ type: 'worker_state' });
    if (this.opts.reserve) void this.active.ready.then(() => this.preloadReserve()).catch(() => {});
  }
}
