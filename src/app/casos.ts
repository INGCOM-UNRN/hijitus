/**
 * Probar casos (docs/banco-ejercicios.md §4.4): la comparación de salidas y los
 * veredictos, con la misma semántica que `deckard_python/comparar.py`
 * (especificación de deckard-python §3.2). Un cambio de un lado necesita el
 * mismo cambio del otro y un caso nuevo en la conformidad compartida
 * (`test/fixtures/conformidad-casos.json`, copia de la de deckard-python).
 *
 * Es puro (sin DOM): se prueba en Node.
 */
import type { CasoCorrida } from '../runtime/protocol.js';

export type Modo = 'exacto' | 'lineas' | 'numeros';
export const MODOS: readonly Modo[] = ['exacto', 'lineas', 'numeros'];

export type Veredicto = 'ok' | 'distinto' | 'error' | 'tiempo' | 'entrada';

export interface Caso {
  nombre: string;
  entrada: string;
  salida: string;
}

export interface ResultadoCaso {
  caso: Caso;
  veredicto: Veredicto;
  obtenida: string;
  mensajes: string[];
  /** El error, para `error` y `tiempo`. */
  error?: string;
  /** La salida pasó el tope y se cortó. */
  cortada?: boolean;
}

const TOLERANCIA = 1e-9;

/** Python `str.rstrip()` sin argumentos: espacios en blanco de Unicode y los de control de ASCII. */
const rstrip = (s: string) => s.replace(/[\s\x1c-\x1f\x85]+$/u, '');

/** Las líneas sin los espacios del final ni las líneas en blanco del final. */
export function lineas(texto: string): string[] {
  const ls = texto.replace(/\r\n/g, '\n').split('\n').map(rstrip);
  while (ls.length && !ls[ls.length - 1]) ls.pop();
  return ls;
}

// Un literal que acepta `float()` de Python, sin inf ni nan (no son finitos y no cuentan como número).
const DIGITOS = String.raw`\d(?:_?\d)*`;
const FLOAT = new RegExp(String.raw`^[+-]?(?:${DIGITOS}(?:\.(?:${DIGITOS})?)?|\.${DIGITOS})(?:[eE][+-]?${DIGITOS})?$`);

function numero(s: string): number | null {
  if (!FLOAT.test(s)) return null;
  const x = Number(s.replace(/_/g, ''));
  return Number.isFinite(x) ? x : null;
}

/** `math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)`. */
function cerca(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= Math.max(TOLERANCIA * Math.max(Math.abs(a), Math.abs(b)), 1e-12);
}

function tokensIguales(a: string, b: string): boolean {
  if (a === b) return true;
  const x = numero(a);
  const y = numero(b);
  return x !== null && y !== null && cerca(x, y);
}

/** Python `str.split()` sin argumentos. */
const partir = (s: string) => s.split(/[\s\x1c-\x1f\x85]+/u).filter(Boolean);

/** ¿La salida obtenida coincide con la esperada en ese modo? */
export function comparar(esperada: string, obtenida: string, modo: Modo = 'lineas'): boolean {
  if (modo === 'exacto') return esperada === obtenida;
  const a = lineas(esperada);
  const b = lineas(obtenida);
  if (a.length !== b.length) return false;
  if (modo === 'lineas') return a.every((l, i) => l === b[i]);
  return a.every((l, i) => {
    const ta = partir(l);
    const tb = partir(b[i]!);
    return ta.length === tb.length && ta.every((t, k) => tokensIguales(t, tb[k]!));
  });
}

/** Las líneas de la entrada de un caso, como las lee `input()`. */
export function lineasEntrada(entrada: string): string[] {
  const ls = entrada.replace(/\r\n/g, '\n').split('\n');
  if (ls[ls.length - 1] === '') ls.pop();
  return ls;
}

/** El veredicto de una corrida que terminó (`tiempo` lo decide quien la cortó). */
export function veredicto(caso: Caso, corrida: CasoCorrida, modo: Modo): Veredicto {
  if (corrida.veredicto !== 'ok') return corrida.veredicto;
  return comparar(caso.salida, corrida.salida, modo) ? 'ok' : 'distinto';
}

export const TEXTO_VEREDICTO: Record<Veredicto, string> = {
  ok: 'bien',
  distinto: 'salida distinta',
  error: 'error',
  tiempo: 'se pasó del tiempo',
  entrada: 'pidió más datos de los que hay',
};

/** Los casos de una ficha `<id>.json` (deckard: `comparar` y `casos`). Descarta lo que no encaja. */
export function casosDeFicha(json: unknown): { comparar: Modo; casos: Caso[] } | null {
  if (!json || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.casos)) return null;
  const casos: Caso[] = [];
  for (const c of o.casos.slice(0, 200)) {
    if (!c || typeof c !== 'object') continue;
    const x = c as Record<string, unknown>;
    if (typeof x.nombre === 'string' && typeof x.entrada === 'string' && typeof x.salida === 'string')
      casos.push({ nombre: x.nombre.slice(0, 200), entrada: x.entrada, salida: x.salida });
  }
  const modo = MODOS.includes(o.comparar as Modo) ? (o.comparar as Modo) : 'lineas';
  return { comparar: modo, casos };
}
