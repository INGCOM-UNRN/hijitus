/**
 * Service Worker de hijitus (SPEC §3.1, §3.2). Tiene tres funciones:
 *
 * 1. Aislamiento entre orígenes en hostings estáticos que no envían
 *    COOP/COEP: agrega esos headers a las respuestas del mismo origen, así la
 *    página puede quedar `crossOriginIsolated` (Modo A) tras una recarga.
 *    Con `?coi=0` en la URL de la página no lo hace (para probar el Modo B).
 * 2. Caché PWA de los recursos pesados e inmutables: Pyodide, las gramáticas
 *    WASM, los medios de Blockly y los assets con hash del build.
 * 3. El canal síncrono del Modo B, descrito a continuación.
 *
 * Sin SharedArrayBuffer, el Worker de ejecución no puede usar Atomics.wait.
 * En su lugar hace un XHR síncrono a /__hijitus/sync/wait, que este Service
 * Worker retiene hasta que la UI le manda la respuesta por postMessage
 * (comando del depurador o texto de input()). Para no chocar con el timeout
 * de la petición, cada espera dura a lo sumo un tramo (14 s por defecto): si
 * vence, responde 204 y el Worker vuelve a preguntar.
 */

// Todo es relativo al alcance del Service Worker: `/` en desarrollo, `/hijitus/` en GitHub Pages.
const SCOPE = new URL(self.registration.scope).pathname;
const PREFIX = `${SCOPE}__hijitus/sync/`;
const SEGMENT_MS = 14_000;

/** Esperas pendientes y respuestas que llegaron antes que la petición, por canal+seq. */
const pending = new Map();
const early = new Map();
const key = (ch, seq) => `${ch}#${seq}`;

const CACHE = 'hijitus-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('hijitus-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);

/** Recursos pesados e inmutables que vale la pena cachear. */
function cacheable(url) {
  return (
    url.pathname.startsWith(`${SCOPE}pyodide/`) ||
    url.pathname.startsWith(`${SCOPE}blockly-media/`) ||
    url.pathname.startsWith(`${SCOPE}assets/`) ||
    url.pathname.endsWith('.wasm')
  );
}

/** Rutas del apunte (mismo origen): red primero, con respaldo en caché para estudiar sin conexión. */
function isApunteAsset(url) {
  return url.pathname.includes('/hijitus-apunte/') || url.pathname.startsWith(`${SCOPE}apunte-local/`);
}

/** CSP estricta para la página principal (M48): bloquea scripts inline inyectados. */
const PAGE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; media-src 'self' data:; worker-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:* http://localhost:* data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'";

/** Copia de la respuesta con COOP/COEP (y CORP, para que se pueda embeber) y CSP en navegaciones. */
function isolate(res, isNav = false, isSandbox = false) {
  if (res.status === 0 || res.type === 'opaque') return res;
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', isSandbox ? 'cross-origin' : 'same-origin');
  if (isNav) headers.set('Content-Security-Policy', PAGE_CSP);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Navegaciones con `?coi=0` (y lo que carguen) quedan sin aislamiento. */
const noIsolation = new Set();

async function handle(e, url) {
  const req = e.request;
  let inject = true;
  if (req.mode === 'navigate') {
    inject = url.searchParams.get('coi') !== '0';
    if (!inject && e.resultingClientId) noIsolation.add(e.resultingClientId);
  } else if (e.clientId && noIsolation.has(e.clientId)) {
    inject = false;
  }
  let res;
  if (req.method === 'GET' && cacheable(url)) {
    const cache = await caches.open(CACHE);
    res = await cache.match(req, { ignoreSearch: url.pathname.startsWith(`${SCOPE}pyodide/`) });
    if (!res) {
      res = await fetch(req);
      if (res.ok) await cache.put(req, res.clone());
    }
  } else if (req.method === 'GET' && isApunteAsset(url)) {
    const cache = await caches.open(CACHE);
    try {
      res = await fetch(req);
      if (res.ok) await cache.put(req, res.clone());
    } catch {
      res = (await cache.match(req)) ?? new Response('Sin conexión y sin copia en caché del apunte.', { status: 503 });
    }
  } else {
    res = await fetch(req);
  }
  const isNav = req.mode === 'navigate';
  const isSandbox = url.pathname.endsWith('/hijitus-sandbox.js');
  if (inject) return isolate(res, isNav, isSandbox);
  if (isNav && res.status !== 0 && res.type !== 'opaque') {
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', PAGE_CSP);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
  return res;
}

self.addEventListener('message', (e) => {
  const m = e.data;
  if (m?.type !== 'hijitus-reply' || typeof m.ch !== 'string' || typeof m.seq !== 'number' || typeof m.body !== 'string') return;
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
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(PREFIX)) {
    // Rutas internas del servidor de desarrollo de Vite: pasan sin tocar.
    if (url.pathname.startsWith('/@') || url.pathname.startsWith('/node_modules/.vite/')) return;
    e.respondWith(handle(e, url));
    return;
  }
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
