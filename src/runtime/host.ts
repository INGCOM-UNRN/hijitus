/**
 * Lado UI del runtime (SPEC §3.2 Modo A, §4.5, §4.6).
 *
 * El Worker activo corre el código; un Worker de reserva opcional se precarga
 * para reemplazarlo sin esperar la carga de Pyodide cuando hay que hacer
 * `terminate()`.
 */
import {
  Cmd,
  CTRL,
  DEFAULT_LIMITS,
  INPUT_BYTES,
  validate,
  type CmdCode,
  type FromWorker,
  type Limits,
  type RunMode,
} from './protocol.js';

export type RuntimeEvent = FromWorker | { type: 'loading' } | { type: 'restarted'; reason: string };

/** ¿Están disponibles las primitivas del Modo A? (§3.2) */
export function modeAAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
}

const STOP_GRACE_MS = 1000;

class Slot {
  readonly worker: Worker;
  readonly ctrlBuf = new SharedArrayBuffer(CTRL.SIZE * 4);
  readonly ctrl = new Int32Array(this.ctrlBuf);
  readonly inputBuf = new SharedArrayBuffer(INPUT_BYTES);
  readonly interruptBuf = new SharedArrayBuffer(1);
  readonly interrupt = new Uint8Array(this.interruptBuf);
  readonly ready: Promise<{ python: string; ms: number }>;
  state: 'loading' | 'ready' | 'failed' = 'loading';
  error: string | null = null;
  onEvent: (e: FromWorker) => void = () => {};

  constructor(indexURL: string) {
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
      this.onEvent(m);
    };
    this.worker.onerror = (e) => {
      this.state = 'failed';
      this.error = e.message;
      reject(new Error(e.message));
    };
    this.worker.postMessage({
      type: 'init',
      indexURL,
      ctrl: this.ctrlBuf,
      input: this.inputBuf,
      interrupt: this.interruptBuf,
    });
  }
}

export class Runtime {
  private active: Slot;
  private reserve: Slot | null = null;
  private running = false;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<(e: RuntimeEvent) => void>();

  constructor(
    private readonly indexURL: string,
    private readonly opts: { reserve: boolean } = { reserve: true },
  ) {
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

  get reserveError(): string | null {
    return this.reserve?.error ?? null;
  }

  private emit(e: RuntimeEvent) {
    for (const f of this.listeners) f(e);
  }

  private spawn(): Slot {
    const s = new Slot(this.indexURL);
    s.onEvent = (e) => {
      if (s !== this.active) return;
      if (e.type === 'finished' || e.type === 'fatal') {
        this.running = false;
        clearTimeout(this.stopTimer);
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
    r.ready.catch(() => {
      if (this.reserve === r) this.reserve = null;
    });
    this.reserve = r;
  }

  start(code: string, mode: RunMode, breakpoints: number[] = [], limits: Limits = DEFAULT_LIMITS) {
    if (this.running) throw new Error('Ya hay una ejecución en curso');
    this.running = true;
    Atomics.store(this.active.ctrl, CTRL.FLAG, 0);
    this.active.interrupt[0] = 0;
    this.active.worker.postMessage({ type: 'start', code, mode, breakpoints, limits });
  }

  /** Comando de control por memoria compartida (§4.5). */
  command(cmd: CmdCode) {
    const c = this.active.ctrl;
    Atomics.store(c, CTRL.CMD, cmd);
    Atomics.store(c, CTRL.FLAG, 1);
    Atomics.notify(c, CTRL.FLAG);
  }

  /** Respuesta a un `input_request`. */
  provideInput(text: string) {
    const bytes = new TextEncoder().encode(text).slice(0, INPUT_BYTES);
    new Uint8Array(this.active.inputBuf).set(bytes);
    Atomics.store(this.active.ctrl, CTRL.INPUT_LEN, bytes.length);
    this.command(Cmd.INPUT);
  }

  /**
   * Detener (§4.6): en pausa o esperando `input()`, por el canal de control;
   * corriendo, con el interrupt buffer (`KeyboardInterrupt`). Si en 1 s no
   * terminó, `terminate()` y se promueve el Worker de reserva.
   */
  stop() {
    if (!this.running) return;
    this.active.interrupt[0] = 2; // SIGINT
    this.command(Cmd.STOP);
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => this.hardRestart('no terminó en 1 s'), STOP_GRACE_MS);
  }

  private hardRestart(reason: string) {
    this.active.worker.terminate();
    this.active = this.reserve ?? this.spawn();
    this.reserve = null;
    this.running = false;
    this.emit({ type: 'restarted', reason });
    this.emit({ type: 'finished', status: 'stopped' });
    if (this.opts.reserve) void this.active.ready.then(() => this.preloadReserve()).catch(() => {});
  }
}
