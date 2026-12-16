/**
 * Probar casos (docs/banco-ejercicios.md §4.4): la comparación de salidas y los
 * veredictos, con la misma semántica que `deckard_python/comparar.py`
 * (especificación de deckard-python §3.2). Un cambio de un lado necesita el
 * mismo cambio del otro y un caso nuevo en la conformidad compartida
 * (`test/fixtures/conformidad-casos.json`, copia de la de deckard-python).
 *
 * Es puro (sin DOM): se prueba en Node.
 */
import type { CasoCorrida } from "../runtime/protocol.js";
import { sha256 } from "./sha.js";

export type Modo = "exacto" | "lineas" | "numeros";
export const MODOS: readonly Modo[] = ["exacto", "lineas", "numeros"];

export type Veredicto = "ok" | "distinto" | "error" | "tiempo" | "entrada";

export interface Caso {
  nombre: string;
  entrada: string;
  /** La salida esperada; vacía en un caso de verificación. En una prueba de función, lo que imprime la llamada. */
  salida: string;
  /** Caso de verificación (deckard-python §3.4): solo la huella de la salida esperada. */
  huella?: string;
  // De `pruebas.yaml` (deckard-python §3.5):
  /** El modo de esta prueba, si no es el del ejercicio. */
  comparar?: Modo;
  /** No se muestran la entrada, los argumentos ni los valores. */
  opaca?: boolean;
  /** Lo que se le dice al alumno cuando sale bien y cuando sale mal. */
  mensajes?: { bien?: string; mal?: string };
  /** Prueba de función: la llamada y lo esperado, en el JSON etiquetado de `funciones.py`. */
  funcion?: Llamada;
  /** De las pruebas propias del archivo (`FileEntry.pruebas`), no del ejercicio. */
  propia?: boolean;
  /** Prueba de función: se compara lo que imprime la llamada (`salida` o `huellaSalida`). */
  imprime?: boolean;
  huellaSalida?: string;
}

/** Una llamada de una prueba de función, como la recibe el harness (`_run_funcion`). */
export interface Llamada {
  funcion: string;
  /** Para mostrar: `dividir(7, 2)`. */
  texto: string;
  argumentos?: unknown;
  argumentos_py?: string;
  nombrados?: unknown;
  nombrados_py?: string;
  resultado?: unknown;
  resultado_py?: string;
  huella?: string;
}

/** La llamada como la recibe el harness (sin el texto para mostrar). */
export function llamadaDe(l: Llamada): Record<string, unknown> {
  const { texto: _texto, ...resto } = l;
  void _texto;
  return resto;
}

/** ¿Se esconden los datos de la prueba? (verificación, huella u `opaca`) */
export const esOpaca = (c: Caso) => c.huella !== undefined || c.opaca === true || c.funcion?.huella !== undefined;

export interface ResultadoCaso {
  caso: Caso;
  veredicto: Veredicto;
  obtenida: string;
  mensajes: string[];
  /** El error, para `error` y `tiempo`. */
  error?: string;
  /** La salida pasó el tope y se cortó. */
  cortada?: boolean;
  /** Prueba de función: el valor devuelto y el esperado (`repr`), y lo que imprimió la llamada. */
  obtenido?: string;
  esperado?: string;
  impresa?: string;
}

const TOLERANCIA = 1e-9;

/** Python `str.rstrip()` sin argumentos: espacios en blanco de Unicode y los de control de ASCII. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: los separadores \x1c-\x1f y \x85 son espacio para `str.split()` de Python.
const rstrip = (s: string) => s.replace(/[\s\x1c-\x1f\x85]+$/u, "");

/** Las líneas sin los espacios del final ni las líneas en blanco del final. */
export function lineas(texto: string): string[] {
  const ls = texto.replace(/\r\n/g, "\n").split("\n").map(rstrip);
  while (ls.length && !ls[ls.length - 1]) ls.pop();
  return ls;
}

// Un literal que acepta `float()` de Python, sin inf ni nan (no son finitos y no cuentan como número).
const DIGITOS = String.raw`\d(?:_?\d)*`;
const FLOAT = new RegExp(
  String.raw`^[+-]?(?:${DIGITOS}(?:\.(?:${DIGITOS})?)?|\.${DIGITOS})(?:[eE][+-]?${DIGITOS})?$`,
);

function numero(s: string): number | null {
  if (!FLOAT.test(s)) return null;
  const x = Number(s.replace(/_/g, ""));
  return Number.isFinite(x) ? x : null;
}

/** `math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)`. */
function cerca(a: number, b: number): boolean {
  return (
    a === b ||
    Math.abs(a - b) <=
      Math.max(TOLERANCIA * Math.max(Math.abs(a), Math.abs(b)), 1e-12)
  );
}

function tokensIguales(a: string, b: string): boolean {
  if (a === b) return true;
  const x = numero(a);
  const y = numero(b);
  return x !== null && y !== null && cerca(x, y);
}

/** Python `str.split()` sin argumentos. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: lo mismo que `rstrip`, para `str.split()`.
const partir = (s: string) => s.split(/[\s\x1c-\x1f\x85]+/u).filter(Boolean);

/** ¿La salida obtenida coincide con la esperada en ese modo? */
export function comparar(
  esperada: string,
  obtenida: string,
  modo: Modo = "lineas",
): boolean {
  if (modo === "exacto") return esperada === obtenida;
  const a = lineas(esperada);
  const b = lineas(obtenida);
  if (a.length !== b.length) return false;
  if (modo === "lineas") return a.every((l, i) => l === b[i]);
  return a.every((l, i) => {
    const ta = partir(l);
    const tb = partir(b[i]!);
    return (
      ta.length === tb.length && ta.every((t, k) => tokensIguales(t, tb[k]!))
    );
  });
}

/** Las líneas de la entrada de un caso, como las lee `input()`. */
export function lineasEntrada(entrada: string): string[] {
  const ls = entrada.replace(/\r\n/g, "\n").split("\n");
  if (ls[ls.length - 1] === "") ls.pop();
  return ls;
}

/** El veredicto de una corrida que terminó (`tiempo` lo decide quien la cortó). */
export function veredicto(
  caso: Caso,
  corrida: CasoCorrida,
  modo: Modo,
): Veredicto {
  if (corrida.veredicto !== "ok") return corrida.veredicto;
  return comparar(caso.salida, corrida.salida, caso.comparar ?? modo)
    ? "ok"
    : "distinto";
}

/**
 * El veredicto de una corrida: por la salida, por su huella (verificación) o,
 * en una prueba de función, por el valor (lo decide `funciones.py` en el
 * harness) y lo que imprimió la llamada.
 */
export async function veredictoDe(
  caso: Caso,
  corrida: CasoCorrida,
  modo: Modo,
): Promise<Veredicto> {
  if (corrida.veredicto !== "ok") return corrida.veredicto;
  const m = caso.comparar ?? modo;
  if (caso.funcion) {
    const f = corrida.funcion;
    if (!f?.ok) return "distinto";
    if (caso.huellaSalida !== undefined)
      return (await huella(f.impresa, m)) === caso.huellaSalida ? "ok" : "distinto";
    if (caso.imprime) return comparar(caso.salida, f.impresa, m) ? "ok" : "distinto";
    return "ok";
  }
  if (caso.huella === undefined) return veredicto(caso, corrida, modo);
  return (await huella(corrida.salida, m)) === caso.huella ? "ok" : "distinto";
}

// ------------------------------------------------------------------ huellas (deckard-python §3.4)

const CIFRAS = 9;
const REPR = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/** El número con 9 cifras significativas, mitad al par sobre los dígitos de `String()` (los de `repr()` de Python). */
export function redondeado(x: number): string {
  if (Math.abs(x) < 1e-12) return "0";
  const m = REPR.exec(String(x));
  if (!m) throw new Error(`número inesperado: ${x}`);
  const signo = m[1]!;
  const entero = m[2]!;
  let digitos = entero + (m[3] ?? "");
  let exp = Number(m[4] ?? 0) + entero.length; // valor = 0.digitos × 10^exp
  const sinCeros = digitos.replace(/^0+/, "");
  exp -= digitos.length - sinCeros.length;
  digitos = sinCeros.replace(/0+$/, "") || "0";
  if (digitos.length > CIFRAS) {
    const resto = digitos.slice(CIFRAS);
    digitos = digitos.slice(0, CIFRAS);
    const mitad = "5" + "0".repeat(resto.length - 1);
    if (
      resto > mitad ||
      (resto === mitad && Number(digitos[CIFRAS - 1]) % 2 === 1)
    ) {
      const n = String(BigInt(digitos) + 1n);
      if (n.length > CIFRAS) exp += 1;
      digitos = n.slice(0, CIFRAS);
    }
    digitos = digitos.replace(/0+$/, "") || "0";
  }
  const mantisa =
    digitos[0]! + (digitos.length > 1 ? "." + digitos.slice(1) : "");
  return `${signo}${mantisa}e${exp - 1}`;
}

/** La salida como la compara el modo, en una sola cadena (para la huella). */
export function normalizar(salida: string, modo: Modo): string {
  if (modo === "exacto") return salida;
  const ls = lineas(salida);
  if (modo === "lineas") return ls.join("\n");
  return ls
    .map((l) =>
      partir(l)
        .map((t) => {
          const x = numero(t);
          return x === null ? t : redondeado(x);
        })
        .join(" "),
    )
    .join("\n");
}

/** sha256 de la salida normalizada: `huella()` de `deckard_python/comparar.py`. */
export function huella(salida: string, modo: Modo): Promise<string> {
  return sha256(`hijitus-verificacion\0${modo}\0${normalizar(salida, modo)}`);
}

export const TEXTO_VEREDICTO: Record<Veredicto, string> = {
  ok: "bien",
  distinto: "salida distinta",
  error: "error",
  tiempo: "se pasó del tiempo",
  entrada: "pidió más datos de los que hay",
};

/** base64 → texto UTF-8; null si no es base64 válido. */
function deBase64(b64: string): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
    );
  } catch {
    return null;
  }
}

/**
 * Los casos de una ficha `<id>.json` (deckard: `comparar`, `casos` y `verificacion`).
 * Descarta lo que no encaja. Los de verificación van después de los públicos.
 */
export function casosDeFicha(
  json: unknown,
): { comparar: Modo; casos: Caso[] } | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.casos) && !Array.isArray(o.verificacion)) return null;
  const casos: Caso[] = [];
  for (const c of (Array.isArray(o.casos) ? o.casos : []).slice(0, 200)) {
    if (!c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    if (
      typeof x.nombre === "string" &&
      typeof x.entrada === "string" &&
      typeof x.salida === "string"
    )
      casos.push({
        nombre: x.nombre.slice(0, 200),
        entrada: x.entrada,
        salida: x.salida,
      });
  }
  if (Array.isArray(o.verificacion)) {
    for (const c of o.verificacion.slice(0, 200)) {
      if (!c || typeof c !== "object") continue;
      const x = c as Record<string, unknown>;
      const entrada =
        typeof x.entrada_b64 === "string" ? deBase64(x.entrada_b64) : null;
      if (
        typeof x.nombre === "string" &&
        entrada !== null &&
        typeof x.huella === "string" &&
        /^[0-9a-f]{64}$/.test(x.huella)
      )
        casos.push({
          nombre: x.nombre.slice(0, 200),
          entrada,
          salida: "",
          huella: x.huella,
        });
    }
  }
  const modo = MODOS.includes(o.comparar as Modo)
    ? (o.comparar as Modo)
    : "lineas";
  return { comparar: modo, casos };
}

export interface DiffSalida {
  /** Índice del primer carácter distinto, o `-1` si son idénticos. */
  desde: number;
  esperadoComun: string;
  esperadoResto: string;
  obtenidoComun: string;
  obtenidoResto: string;
}

/** Parte dos salidas desde el primer carácter distinto (M37). */
export function diffSalida(esperado: string, obtenido: string): DiffSalida {
  const n = Math.min(esperado.length, obtenido.length);
  let i = 0;
  while (i < n && esperado[i] === obtenido[i]) i++;
  if (i === esperado.length && i === obtenido.length) {
    return {
      desde: -1,
      esperadoComun: esperado,
      esperadoResto: "",
      obtenidoComun: obtenido,
      obtenidoResto: "",
    };
  }
  return {
    desde: i,
    esperadoComun: esperado.slice(0, i),
    esperadoResto: esperado.slice(i),
    obtenidoComun: obtenido.slice(0, i),
    obtenidoResto: obtenido.slice(i),
  };
}
