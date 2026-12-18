/**
 * Script puente dentro del iframe aislado de entregas de terceros (SPEC §5, M48).
 * Se carga como archivo estático externo para que la página principal y el iframe
 * mantengan una CSP estricta sin `'unsafe-inline'`.
 */
'use strict';

(() => {
  const ds = document.currentScript && document.currentScript.dataset;
  if (!ds) return;
  const ORIGIN = ds.origin;
  const WORKER_HREF = ds.worker;
  const INDEX_URL = ds.index;
  const BP_MAX = Number(ds.bpMax);
  const BP_SIGNAL = Number(ds.bpSignal);
  const BPS_BYTES = Number(ds.bpsBytes);
  const BPS_VERSION = Number(ds.bpsVersion);
  const BPS_COUNT = Number(ds.bpsCount);
  const BPS_LINES = Number(ds.bpsLines);

  const P = window.parent;
  const env = self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' ? 'A' : 'C';
  const toParent = (m) => P.postMessage({ src: 'hijitus-sandbox', ...m }, ORIGIN);

  // El Worker se crea desde una URL blob: (un origen opaco no puede cargar un
  // script de otro origen como Worker). Tiene que ser clásico: en Chrome, un
  // Worker de módulo desde blob: falla en un iframe con origen opaco.
  const wrapper = [
    'const q = []; self.onmessage = (e) => q.push(e);',
    'import(' + JSON.stringify(WORKER_HREF) + ').then(',
    '  () => { for (const e of q) self.onmessage(e); },',
    '  (err) => postMessage({ type: "fatal", message: "Worker aislado: " + err }),',
    ');',
  ].join('\n');

  const worker = new Worker(URL.createObjectURL(new Blob([wrapper], { type: 'text/javascript' })));
  worker.onmessage = (e) => toParent({ msg: e.data });
  worker.onerror = (e) => toParent({ msg: { type: 'fatal', message: 'Worker aislado: ' + (e.message || 'error al cargar') } });

  let ctrl = null;
  let inputBuf = null;
  let interrupt = null;
  let bps = null;
  const init = { type: 'init', indexURL: INDEX_URL, env };
  if (env === 'A') {
    const c = new SharedArrayBuffer(16);
    const i = new SharedArrayBuffer(65536);
    const k = new SharedArrayBuffer(1);
    const b = new SharedArrayBuffer(BPS_BYTES);
    ctrl = new Int32Array(c);
    inputBuf = new Uint8Array(i);
    interrupt = new Uint8Array(k);
    bps = new Int32Array(b);
    Object.assign(init, { ctrl: c, input: i, interrupt: k, bps: b });
  }

  const writeBps = (lines) => {
    if (!Array.isArray(lines)) return;
    const n = Math.min(lines.length, BP_MAX);
    Atomics.add(bps, BPS_VERSION, 1);
    for (let j = 0; j < n; j++) Atomics.store(bps, BPS_LINES + j, lines[j] | 0);
    Atomics.store(bps, BPS_COUNT, n);
    Atomics.add(bps, BPS_VERSION, 1);
  };

  worker.postMessage(init);
  toParent({ hello: env });

  window.addEventListener('message', (e) => {
    if (e.source !== P || e.origin !== ORIGIN) return;
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.kind === 'start') {
      if (ctrl) {
        Atomics.store(ctrl, 0, 0);
        interrupt[0] = 0;
        writeBps(m.msg.breakpoints);
      }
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
      if (m.signal) Atomics.compareExchange(interrupt, 0, 0, BP_SIGNAL);
    }
  });
})();
