/**
 * Enlaces con el programa y la consigna codificados en la URL.
 *
 * Van en el fragmento (`#…`), que el navegador no manda al servidor:
 *
 * - `codigo=` y `consigna=`: texto UTF-8 comprimido con deflate y en
 *   base64url. Es lo que genera "Copiar enlace".
 * - `codigo-texto=` y `consigna-texto=`: texto plano con codificación de URL
 *   (`encodeURIComponent`), para escribir un enlace a mano.
 *
 * Es puro (sin DOM): se prueba en Node.
 */

/** Tope del texto descomprimido: un enlace no puede inflarse sin límite. */
export const MAX_DECODED = 1 << 20;

export interface Shared {
  codigo?: string;
  consigna?: string;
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

const KEYS = ['codigo', 'consigna'] as const;

/**
 * Lee el fragmento de la URL (con o sin `#`). Devuelve null si no trae nada
 * de hijitus, y lanza un error con un mensaje para el alumno si el enlace
 * está dañado.
 */
export async function readShareHash(hash: string): Promise<Shared | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Shared = {};
  for (const k of KEYS) {
    const packed = params.get(k);
    const plain = params.get(`${k}-texto`);
    if (packed !== null) {
      try {
        out[k] = await decodeText(packed);
      } catch (e) {
        throw new Error(`no se pudo leer ${k === 'codigo' ? 'el programa' : 'la consigna'} del enlace (${(e as Error).message})`);
      }
    } else if (plain !== null) {
      // URLSearchParams ya decodificó: un `+` es un espacio, como en un formulario.
      if (plain.length > MAX_DECODED) throw new Error(`${k === 'codigo' ? 'el programa' : 'la consigna'} del enlace es demasiado grande`);
      out[k] = plain;
    }
  }
  if (out.codigo !== undefined) out.codigo = out.codigo.replace(/\r\n?/g, '\n');
  return out.codigo === undefined && out.consigna === undefined ? null : out;
}

/** Fragmento (sin `#`) que lleva el programa y, si hay, la consigna. */
export async function shareHash(s: Shared): Promise<string> {
  const parts: string[] = [];
  for (const k of KEYS) {
    const v = s[k];
    if (v !== undefined && v !== '') parts.push(`${k}=${await encodeText(v)}`);
  }
  return parts.join('&');
}
