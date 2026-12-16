/**
 * Enlaces con el programa y la consigna codificados en la URL.
 *
 * Van en el fragmento (`#…`), que el navegador no manda al servidor:
 *
 * - `codigo=` y `consigna=`: texto UTF-8 comprimido con deflate y en
 *   base64url. Es lo que genera "Copiar enlace".
 * - `codigo-texto=` y `consigna-texto=`: texto plano con codificación de URL
 *   (`encodeURIComponent`), para escribir un enlace a mano.
 * - `consigna-url=` (codificada como las anteriores) o `consigna-url-texto=`:
 *   la dirección de un `.md` con la consigna, que se descarga al abrir el
 *   enlace. Si el enlace trae también la consigna como texto, gana el texto.
 *
 * Es puro (sin DOM): se prueba en Node.
 */

import { sanitizeApunteParam } from './apunte_types.js';

/** Tope del texto descomprimido: un enlace no puede inflarse sin límite. */
export const MAX_DECODED = 1 << 20;

export interface Shared {
  codigo?: string;
  consigna?: string;
  /** Dirección de la consigna (tal como vino: puede ser relativa). */
  consignaUrl?: string;
  /** Raíz del sitio de un banco y una de sus guías (`#banco=…&guia=…`, texto plano, §4.1). */
  banco?: string;
  guia?: string;
  /** Capítulo/apéndice y sección del Apunte (`#apunte=lazos&seccion=while-lazos`, SPEC §5.1). */
  apunte?: string;
  seccion?: string;
}

function toBase64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('caracteres inválidos');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('el texto es demasiado grande');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Texto → deflate → base64url. */
export async function encodeText(text: string): Promise<string> {
  return toBase64url(await pipe(new TextEncoder().encode(text), new CompressionStream('deflate-raw')));
}

/** Inverso de `encodeText`. Falla si el dato está dañado o se infla más de `MAX_DECODED`. */
export async function decodeText(data: string): Promise<string> {
  const bytes = await pipe(fromBase64url(data), new DecompressionStream('deflate-raw'), MAX_DECODED);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Campo de `Shared` → nombre en el fragmento. */
const KEYS = [
  ['codigo', 'codigo', 'el programa'],
  ['consigna', 'consigna', 'la consigna'],
  ['consignaUrl', 'consigna-url', 'la dirección de la consigna'],
] as const;

/**
 * Lee el fragmento de la URL (con o sin `#`). Devuelve null si no trae nada
 * de hijitus, y lanza un error con un mensaje para el alumno si el enlace
 * está dañado.
 */
export async function readShareHash(hash: string): Promise<Shared | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Shared = {};
  for (const [k, name, what] of KEYS) {
    const packed = params.get(name);
    const plain = params.get(`${name}-texto`);
    if (packed !== null) {
      try {
        out[k] = await decodeText(packed);
      } catch (e) {
        throw new Error(`no se pudo leer ${what} del enlace (${(e as Error).message})`);
      }
    } else if (plain !== null) {
      // URLSearchParams ya decodificó: un `+` es un espacio, como en un formulario.
      if (plain.length > MAX_DECODED) throw new Error(`${what} del enlace es demasiado grande`);
      out[k] = plain;
    }
  }
  // Guías (§4.1): solo en texto plano.
  for (const k of ['banco', 'guia'] as const) {
    const v = params.get(k);
    if (v?.trim()) {
      if (v.length > 2000) throw new Error(`el enlace trae un ${k} demasiado largo`);
      out[k] = v.trim();
    }
  }
  // Apunte (§5.1): solo slug y ancla, nunca una dirección.
  const apunte = sanitizeApunteParam(params.get('apunte') ?? undefined);
  if (apunte) {
    out.apunte = apunte;
    const seccion = sanitizeApunteParam(params.get('seccion') ?? undefined);
    if (seccion) out.seccion = seccion;
  }
  if (out.codigo !== undefined) out.codigo = out.codigo.replace(/\r\n?/g, '\n');
  if (out.consignaUrl !== undefined) out.consignaUrl = out.consignaUrl.trim();
  // La consigna como texto gana sobre su dirección.
  if (out.consigna !== undefined) delete out.consignaUrl;
  return Object.keys(out).length ? out : null;
}

/** Fragmento (sin `#`) que lleva el programa y, si hay, la consigna. */
export async function shareHash(s: Shared): Promise<string> {
  const parts: string[] = [];
  for (const [k, name] of KEYS) {
    const v = s[k];
    if (v !== undefined && v !== '') parts.push(`${name}=${await encodeText(v)}`);
  }
  return parts.join('&');
}

/**
 * Dirección de una consigna, resuelta contra la página. Solo `https`, el
 * mismo origen del IDE (para servir las consignas junto a él) o `localhost`. Lanza un error
 * con un mensaje para el alumno si no se permite.
 */
export function consignaAddress(url: string, base: string): URL {
  let u: URL;
  try {
    u = new URL(url, base);
  } catch {
    throw new Error(`«${url}» no es una dirección válida`);
  }
  const same = u.origin === new URL(base).origin;
  // localhost cuenta como seguro en los navegadores: sirve para probar consignas locales.
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (!same && !local && u.protocol !== 'https:') throw new Error(`la consigna tiene que estar en una dirección https (no ${u.protocol.replace(':', '')})`);
  if (u.username || u.password) throw new Error('la dirección de la consigna no puede llevar usuario ni contraseña');
  return u;
}

/** Tiempo máximo para descargar una consigna. */
export const FETCH_TIMEOUT_MS = 10_000;

/**
 * Descarga la consigna (sin cookies, con tope de tamaño y de tiempo). Con la
 * página aislada (COEP), un servidor de otro origen tiene que mandar CORS.
 */
export async function fetchConsigna(url: string, base: string, fetchFn: typeof fetch = fetch): Promise<string> {
  return fetchText(url, base, { accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1', max: MAX_DECODED, what: 'la consigna' }, fetchFn);
}

/**
 * Descarga un texto con las reglas de una consigna (dirección permitida, sin
 * cookies, con tope de tamaño y de tiempo): consignas, el catálogo de un
 * banco y las fichas de sus ejercicios.
 */
export async function fetchText(
  url: string,
  base: string,
  opts: { accept: string; max: number; what: string },
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const u = consignaAddress(url, base);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchFn(u.href, { credentials: 'omit', mode: 'cors', signal: ctl.signal, headers: { Accept: opts.accept } });
  } catch (e) {
    clearTimeout(timer);
    if ((e as Error).name === 'AbortError') throw new Error(`la descarga tardó más de ${FETCH_TIMEOUT_MS / 1000} s`);
    throw new Error(`no se pudo descargar (sin conexión, o el servidor no permite leerla desde otra página: le falta CORS)`);
  }
  try {
    if (!res.ok) throw new Error(`el servidor respondió ${res.status}`);
    if (!res.body) return '';
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > opts.max) {
        await reader.cancel();
        throw new Error(`${opts.what} es demasiado grande`);
      }
      chunks.push(value);
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    return new TextDecoder('utf-8').decode(all);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error(`la descarga tardó más de ${FETCH_TIMEOUT_MS / 1000} s`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
