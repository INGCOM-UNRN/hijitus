/// <reference lib="webworker" />
/**
 * Worker de ejecución: Pyodide + arnés de `sys.monitoring` (SPEC §3, §4).
 * Modo A: pausa e `input()` síncronos con `Atomics.wait` sobre memoria
 * compartida; `Stop` corriendo, con el interrupt buffer de Pyodide.
 */
import harnessSource from './harness.py?raw';
import { Cmd, CTRL, type FromWorker, type ToWorker } from './protocol.js';

declare const self: DedicatedWorkerGlobalScope;

interface Pyodide {
  version: string;
  runPython(code: string, opts?: { globals?: unknown }): unknown;
  registerJsModule(name: string, module: object): void;
  setStdout(opts: { write: (buf: Uint8Array) => number }): void;
  setStderr(opts: { write: (buf: Uint8Array) => number }): void;
  setInterruptBuffer(buf: Uint8Array): void;
  pyimport(name: string): { run(src: string, mode: string, bps: string, limits: string): string };
}

let py: Pyodide | null = null;
let ctrl: Int32Array;
let inputBuf: Uint8Array;
let interrupt: Uint8Array;

const post = (m: FromWorker) => self.postMessage(m);

// ------------------------------------------------------------------ salida en lotes (§4.9)

const FLUSH_MS = 16;
const FLUSH_BYTES = 4096;
const decoder = { out: new TextDecoder(), err: new TextDecoder() };
const pending = { out: '', err: '' };
let lastFlush = 0;

function flush() {
  if (pending.out) post({ type: 'stdout', text: pending.out });
  if (pending.err) post({ type: 'stderr', text: pending.err });
  pending.out = '';
  pending.err = '';
  lastFlush = performance.now();
}

function writer(kind: 'out' | 'err') {
  return {
    write(buf: Uint8Array) {
      pending[kind] += decoder[kind].decode(buf, { stream: true });
      // Python corre de forma síncrona: no hay timers, se decide en cada escritura.
      if (pending[kind].length >= FLUSH_BYTES || performance.now() - lastFlush >= FLUSH_MS) flush();
      return buf.length;
    },
  };
}

// ------------------------------------------------------------------ espera de comandos

/** Bloquea hasta que la UI escriba un comando; devuelve su código. */
function waitCommand(): number {
  for (;;) {
    Atomics.wait(ctrl, CTRL.FLAG, 0);
    if (Atomics.load(ctrl, CTRL.FLAG) === 1) break;
  }
  const cmd = Atomics.load(ctrl, CTRL.CMD);
  Atomics.store(ctrl, CTRL.FLAG, 0);
  return cmd;
}

const hostModule = {
  /** Pausa del depurador: publica el estado y espera el comando siguiente. */
  pause(json: string, seq: number): number {
    flush();
    // Un Stop pedido mientras corría (interrupt buffer) gana sobre la pausa.
    if (interrupt[0] === 2) return Cmd.STOP;
    Atomics.store(ctrl, CTRL.FLAG, 0);
    Atomics.store(ctrl, CTRL.SEQ, seq);
    self.postMessage(JSON.parse(json));
    return waitCommand();
  },
  /**
   * `input()` síncrono; `undefined` (→ `None` en Python) si la UI pidió
   * detener (§4.6). Ojo: `null` de JS llega a Python como `jsnull`, no `None`.
   */
  read_input(prompt: string): string | undefined {
    flush();
    if (interrupt[0] === 2) return undefined;
    Atomics.store(ctrl, CTRL.FLAG, 0);
    const seq = Atomics.add(ctrl, CTRL.SEQ, 1) + 1;
    post({ type: 'input_request', seq, prompt });
    const cmd = waitCommand();
    if (cmd !== Cmd.INPUT) return undefined;
    const len = Atomics.load(ctrl, CTRL.INPUT_LEN);
    return new TextDecoder().decode(inputBuf.slice(0, len));
  },
};

// ------------------------------------------------------------------ mensajes

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t0 = performance.now();
      ctrl = new Int32Array(m.ctrl);
      inputBuf = new Uint8Array(m.input);
      interrupt = new Uint8Array(m.interrupt);
      const { loadPyodide } = (await import(/* @vite-ignore */ `${m.indexURL}pyodide.mjs`)) as {
        loadPyodide(o: { indexURL: string }): Promise<Pyodide>;
      };
      py = await loadPyodide({ indexURL: m.indexURL });
      py.setStdout(writer('out'));
      py.setStderr(writer('err'));
      py.setInterruptBuffer(interrupt);
      py.registerJsModule('_hijitus_js', hostModule);
      py.runPython(
        `import sys, types\nsys.setrecursionlimit(${RECURSION_LIMIT})\n` +
          `_m = types.ModuleType('_hijitus')\nexec(compile(${JSON.stringify(harnessSource)}, '<hijitus>', 'exec'), _m.__dict__)\nsys.modules['_hijitus'] = _m`,
      );
      post({ type: 'ready', python: String(py.runPython('import sys; sys.version.split()[0]')), ms: performance.now() - t0 });
      return;
    }
    if (m.type === 'start') {
      if (!py) throw new Error('Pyodide no está listo');
      interrupt[0] = 0;
      const harness = py.pyimport('_hijitus');
      const result = JSON.parse(
        harness.run(m.code, m.mode, JSON.stringify(m.breakpoints), JSON.stringify(m.limits)),
      ) as Omit<Extract<FromWorker, { type: 'finished' }>, 'type'>;
      flush();
      post({ type: 'finished', ...result });
    }
  } catch (err) {
    flush();
    post({ type: 'fatal', message: String(err) });
  }
};

/**
 * Límite de recursión: con el valor por defecto de Pyodide, una recursión
 * infinita da `RecursionError` sin romper el intérprete WASM (§4.9). Se
 * valida en la prueba de punta a punta.
 */
const RECURSION_LIMIT = 1000;
