/**
 * Service Worker de hijitus: canal síncrono del Modo B (SPEC §3.2).
 *
 * Sin SharedArrayBuffer, el Worker de ejecución no puede usar Atomics.wait.
 * En su lugar hace un XHR síncrono a /__hijitus/sync/wait, que este Service
 * Worker retiene hasta que la UI le manda la respuesta por postMessage
 * (comando del depurador o texto de input()). Para no chocar con el timeout
 * de la petición, cada espera dura a lo sumo un tramo (14 s por defecto): si
 * vence, responde 204 y el Worker vuelve a preguntar.
 */

const PREFIX = '/__hijitus/sync/';
const SEGMENT_MS = 14_000;

/** Esperas pendientes y respuestas que llegaron antes que la petición, por canal+seq. */
const pending = new Map();
const early = new Map();
const key = (ch, seq) => `${ch}#${seq}`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.type !== 'hijitus-reply' || typeof m.ch !== 'string' || typeof m.seq !== 'number' || typeof m.body !== 'string') return;
  const k = key(m.ch, m.seq);
  const p = pending.get(k);
  if (p) {
    pending.delete(k);
    p(m.body);
  } else {
    early.set(k, m.body);
  }
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return;
  const ch = url.searchParams.get('ch') ?? '';
  const seq = Number(url.searchParams.get('seq'));
  const segment = Math.min(Number(url.searchParams.get('t') ?? SEGMENT_MS) || SEGMENT_MS, SEGMENT_MS);
  const k = key(ch, seq);
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (early.has(k)) {
    const body = early.get(k);
    early.delete(k);
    e.respondWith(new Response(body, { status: 200, headers }));
    return;
  }
  e.respondWith(
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pending.get(k) === done) pending.delete(k);
        resolve(new Response(null, { status: 204, headers }));
      }, segment);
      function done(body) {
        clearTimeout(timer);
        resolve(new Response(body, { status: 200, headers }));
      }
      pending.set(k, done);
    }),
  );
});
