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

function escAttr(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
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
    const sandboxHref = new URL(`${import.meta.env.BASE_URL}hijitus-sandbox.js`, location.href).href;
    // CSP del iframe (§5): red solo hacia el origen estático del IDE; scripts
    // del origen, blob: (el Worker) y 'wasm-unsafe-eval' (Pyodide), sin unsafe-inline.
    const csp = [
      "default-src 'none'",
      `script-src ${origin} blob: 'wasm-unsafe-eval'`,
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
      `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escAttr(csp)}">` +
      `<script crossorigin="anonymous" src="${escAttr(sandboxHref)}"` +
      ` data-origin="${escAttr(origin)}" data-worker="${escAttr(workerHref)}" data-index="${escAttr(absIndex)}"` +
      ` data-bp-max="${BP_MAX}" data-bp-signal="${BP_SIGNAL}" data-bps-bytes="${BPS_BYTES}"` +
      ` data-bps-version="${BPS.VERSION}" data-bps-count="${BPS.COUNT}" data-bps-lines="${BPS.LINES}"></` +
      `script>`;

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
      if (d?.src !== 'hijitus-sandbox') return;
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
