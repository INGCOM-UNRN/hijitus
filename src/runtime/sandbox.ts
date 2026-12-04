/**
 * Ejecución aislada para entregas de terceros (SPEC §5, §3.2).
 *
 * El Worker corre dentro de un iframe con `sandbox="allow-scripts"` (sin
 * `allow-same-origin`): su origen es opaco (`null`), así que no tiene acceso a
 * IndexedDB ni al almacenamiento del IDE, y su CSP limita la red al origen
 * estático del IDE. Desde el código del alumno, `import js` (o una ruta
 * indirecta como `sys.modules`) solo alcanza ese entorno vacío.
 *
 * - Con `crossOriginIsolated` heredado del padre, el iframe opera en Modo A
 *   aislado: crea su propia memoria compartida y un script puente traduce los
 *   `postMessage` del padre a `Atomics.notify`.
 * - Sin aislamiento, el Modo B no está disponible (el Service Worker no
 *   controla orígenes opacos) y se degrada a Modo C.
 */
import workerUrl from './worker.ts?worker&url';
import { BP_MAX, BP_SIGNAL, BPS, BPS_BYTES, validate, type EnvMode, type FromWorker, type StartMsg, type SyncReply } from './protocol.js';
import type { ExecSlot } from './host.js';

/**
 * Script puente que corre dentro del iframe (como texto: va en el srcdoc).
 * Ojo: es una template literal, así que una secuencia como barra-n escrita
 * acá se convierte en un salto de línea real en el script generado (incluso
 * dentro de un comentario); para obtenerla en el script hay que duplicar la barra.
 */
function bridgeScript(origin: string, workerHref: string, indexURL: string): string {
  return `
"use strict";
const ORIGIN = ${JSON.stringify(origin)};
const P = window.parent;
const env = self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' ? 'A' : 'C';
const toParent = (m) => P.postMessage({ src: 'hijitus-sandbox', ...m }, ORIGIN);
// El Worker se crea desde una URL blob: (un origen opaco no puede cargar un
// script de otro origen como Worker). Tiene que ser clásico: en Chrome, un
// Worker de módulo desde blob: falla en un iframe con origen opaco. El módulo
// real se carga con import() dinámico (CORS); los mensajes que llegan antes
// se guardan y se reenvían cuando el módulo ya instaló su onmessage.
const wrapper = [
  'const q = []; self.onmessage = (e) => q.push(e);',
  'import(' + JSON.stringify(${JSON.stringify(workerHref)}) + ').then(',
  '  () => { for (const e of q) self.onmessage(e); },',
  '  (err) => postMessage({ type: "fatal", message: "Worker aislado: " + err }),',
  ');',
].join('\\n');
const worker = new Worker(URL.createObjectURL(new Blob([wrapper], { type: 'text/javascript' })));
worker.onmessage = (e) => toParent({ msg: e.data });
worker.onerror = (e) => toParent({ msg: { type: 'fatal', message: 'Worker aislado: ' + (e.message || 'error al cargar') } });
let ctrl = null, inputBuf = null, interrupt = null, bps = null;
const init = { type: 'init', indexURL: ${JSON.stringify(indexURL)}, env };
if (env === 'A') {
  const c = new SharedArrayBuffer(16), i = new SharedArrayBuffer(65536), k = new SharedArrayBuffer(1);
  const b = new SharedArrayBuffer(${BPS_BYTES});
  ctrl = new Int32Array(c); inputBuf = new Uint8Array(i); interrupt = new Uint8Array(k); bps = new Int32Array(b);
  Object.assign(init, { ctrl: c, input: i, interrupt: k, bps: b });
}
// Igual que writeBreakpoints de protocol.ts (seqlock).
const writeBps = (lines) => {
  if (!Array.isArray(lines)) return;
  const n = Math.min(lines.length, ${BP_MAX});
  Atomics.add(bps, ${BPS.VERSION}, 1);
  for (let j = 0; j < n; j++) Atomics.store(bps, ${BPS.LINES} + j, lines[j] | 0);
  Atomics.store(bps, ${BPS.COUNT}, n);
  Atomics.add(bps, ${BPS.VERSION}, 1);
};
worker.postMessage(init);
toParent({ hello: env });
window.addEventListener('message', (e) => {
  if (e.source !== P || e.origin !== ORIGIN) return;
  const m = e.data;
  if (!m || typeof m !== 'object') return;
  if (m.kind === 'start') {
    if (ctrl) { Atomics.store(ctrl, 0, 0); interrupt[0] = 0; writeBps(m.msg.breakpoints); }
    worker.postMessage(m.msg);
  } else if (m.kind === 'reply' && ctrl) {
    if (typeof m.reply.text === 'string') {
      const b = new TextEncoder().encode(m.reply.text).slice(0, 65536);
      inputBuf.set(b);
      Atomics.store(ctrl, 3, b.length);
    }
    Atomics.store(ctrl, 1, m.reply.cmd);
    Atomics.store(ctrl, 0, 1);
    Atomics.notify(ctrl, 0);
  } else if (m.kind === 'interrupt' && interrupt) {
    interrupt[0] = 2;
  } else if (m.kind === 'breakpoints' && bps) {
    writeBps(m.lines);
    if (m.signal) Atomics.compareExchange(interrupt, 0, 0, ${BP_SIGNAL});
  }
});
`;
}

export class SandboxSlot implements ExecSlot {
  env: EnvMode = 'C';
  readonly ready: Promise<{ python: string; ms: number }>;
  state: 'loading' | 'ready' | 'failed' = 'loading';
  error: string | null = null;
  onEvent: (e: FromWorker) => void = () => {};
  waiting: number | null = null;
  private readonly iframe: HTMLIFrameElement;
  private readonly onMessage: (e: MessageEvent) => void;

  constructor(indexURL: string) {
    const origin = location.origin;
    const absIndex = new URL(indexURL, location.href).href;
    const workerHref = new URL(workerUrl, location.href).href;
    // CSP del iframe (§5): red solo hacia el origen estático del IDE; scripts
    // del origen, blob: (el Worker) y 'wasm-unsafe-eval' (Pyodide).
    const csp = [
      "default-src 'none'",
      `script-src 'unsafe-inline' ${origin} blob: 'wasm-unsafe-eval'`,
      // Firefox aplica worker-src (no script-src) a los import() dentro del
      // Worker; el origen del IDE hace falta para cargar el módulo real.
      `worker-src blob: ${origin}`,
      `connect-src ${origin}`,
    ].join('; ');
    this.iframe = document.createElement('iframe');
    this.iframe.setAttribute('sandbox', 'allow-scripts');
    // Necesario para que un iframe de otro origen (opaco) sea crossOriginIsolated.
    this.iframe.setAttribute('allow', 'cross-origin-isolated');
    this.iframe.hidden = true;
    this.iframe.title = 'Ejecución aislada';
    this.iframe.srcdoc =
      `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
      `<script>${bridgeScript(origin, workerHref, absIndex)}</` + `script>`;

    let resolve!: (v: { python: string; ms: number }) => void;
    let reject!: (e: Error) => void;
    this.ready = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.onMessage = (e: MessageEvent) => {
      // Solo mensajes de este iframe (origen opaco: 'null') y con el esquema esperado (§5).
      if (e.source !== this.iframe.contentWindow || e.origin !== 'null') return;
      const d = e.data as { src?: string; hello?: EnvMode; msg?: unknown } | null;
      if (!d || d.src !== 'hijitus-sandbox') return;
      if (d.hello === 'A' || d.hello === 'C') {
        this.env = d.hello;
        return;
      }
      const m = validate(d.msg);
      if (!m) return;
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
    window.addEventListener('message', this.onMessage);
    document.body.appendChild(this.iframe);
  }

  private post(m: object) {
    // El origen del iframe es opaco: '*' es la única forma de dirigirle mensajes.
    this.iframe.contentWindow?.postMessage(m, '*');
  }

  start(msg: StartMsg) {
    this.post({ kind: 'start', msg });
  }

  reply(r: SyncReply) {
    if (this.env !== 'A') return; // Modo C: no hay esperas
    this.post({ kind: 'reply', reply: r });
    this.waiting = null;
  }

  interruptNow() {
    this.post({ kind: 'interrupt' });
  }

  setBreakpoints(lines: readonly number[], signal: boolean) {
    if (this.env === 'A') this.post({ kind: 'breakpoints', lines: [...lines], signal });
  }

  terminate() {
    window.removeEventListener('message', this.onMessage);
    this.iframe.remove();
  }
}
