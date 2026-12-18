/**
 * `pruebas.yaml` (especificación de deckard-python §3.5): pruebas de E/S y de
 * funciones, opacas u ocultas, con mensajes para cuando salen bien y mal.
 *
 * Replica `deckard_python/pruebas.py`:
 * - **La lectura del YAML.** Es YAML 1.1, como `yaml.safe_load` de PyYAML. La
 *   biblioteca `yaml` lee el árbol sin interpretar los escalares (`failsafe`),
 *   y acá se resuelven con las mismas reglas de PyYAML: `yes` es `true` y
 *   `1e3`, sin punto, es un texto.
 * - **La validación y la forma normalizada.**
 *
 * La conformidad es `test/fixtures/conformidad-pruebas.json`, copia de la de
 * deckard-python. Un cambio de un lado va con un caso nuevo en ella.
 *
 * Los valores conservan la diferencia de Python entre `2` y `2.0` (`PyFloat`) y
 * los enteros grandes (`PyInt`). A Pyodide viajan como el JSON etiquetado de
 * `funciones.py` (`aTagged`).
 *
 * Es puro (sin DOM): se prueba en Node.
 */
import { isAlias, isMap, isScalar, isSeq, parseDocument, type Document, type Node as YNode } from 'yaml';
import { MODOS, type Caso, type Modo } from './casos.js';

export const FORMATO = 1;

/** Un `float` de Python (en JSON, `2.0` sería `2`). */
export class PyFloat {
  constructor(readonly v: number) {}
  toJSON() {
    return this.v;
  }
}

/** Un `int` de Python que no entra en un número de JavaScript sin perder dígitos. */
export class PyInt {
  constructor(readonly s: string) {}
  toJSON() {
    return Number(this.s);
  }
}

/** Un mapa YAML, con las claves con su tipo (PyYAML no las convierte a texto). */
export class PyMap {
  constructor(readonly entries: [PyVal, PyVal][]) {}
  get(k: string): PyVal | undefined {
    for (let i = this.entries.length - 1; i >= 0; i--) if (this.entries[i]![0] === k) return this.entries[i]![1];
    return undefined;
  }
  has(k: string): boolean {
    return this.entries.some(([x]) => x === k);
  }
  keys(): PyVal[] {
    const out: PyVal[] = [];
    for (const [k] of this.entries) if (!out.some((x) => x === k)) out.push(k);
    return out;
  }
}

export type PyVal = null | boolean | number | string | PyInt | PyFloat | PyVal[] | PyMap;
/** Un valor ya convertido (`desde_yaml`): los mapas son objetos con claves de texto. */
export type Valor = null | boolean | number | string | PyInt | PyFloat | Valor[] | { [k: string]: Valor };

export class ErrorPruebas extends Error {}

// ------------------------------------------------------------------ YAML 1.1 como PyYAML

// Las expresiones de `yaml/resolver.py` (PyYAML), para los escalares sin comillas.
const BOOL = /^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;
const FLOAT =
  /^(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
const INT = /^(?:[-+]?0b[0-1_]+|[-+]?0[0-7_]+|[-+]?(?:0|[1-9][0-9_]*)|[-+]?0x[0-9a-fA-F_]+|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+)$/;
const NULL = /^(?:~|null|Null|NULL|)$/;
const TIMESTAMP =
  /^(?:[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]|[0-9][0-9][0-9][0-9]-[0-9][0-9]?-[0-9][0-9]?(?:[Tt]|[ \t]+)[0-9][0-9]?:[0-9][0-9]:[0-9][0-9](?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9][0-9]?(?::[0-9][0-9])?))?)$/;

const T = 'tag:yaml.org,2002:';

/** `construct_yaml_int` de PyYAML. */
function construirInt(texto: string): number | PyInt {
  let v = texto.replace(/_/g, '');
  let signo = 1n;
  if (v[0] === '-') signo = -1n;
  if (v[0] === '-' || v[0] === '+') v = v.slice(1);
  let n: bigint;
  if (v === '0') n = 0n;
  else if (v.startsWith('0b')) n = BigInt(v);
  else if (v.startsWith('0x')) n = BigInt(v);
  else if (v[0] === '0') n = BigInt(`0o${v.slice(1)}`);
  else if (v.includes(':')) n = v.split(':').reduce((acc, d) => acc * 60n + BigInt(d), 0n);
  else n = BigInt(v);
  n *= signo;
  return n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : new PyInt(n.toString());
}

/** `construct_yaml_float` de PyYAML. */
function construirFloat(texto: string): PyFloat {
  let v = texto.replace(/_/g, '').toLowerCase();
  let signo = 1;
  if (v[0] === '-') signo = -1;
  if (v[0] === '-' || v[0] === '+') v = v.slice(1);
  if (v === '.inf') return new PyFloat(signo * Infinity);
  if (v === '.nan') return new PyFloat(NaN);
  if (v.includes(':')) return new PyFloat(signo * v.split(':').reduce((acc, d) => acc * 60 + Number(d), 0));
  return new PyFloat(signo * Number(v));
}

function resolverPlano(texto: string): PyVal {
  if (BOOL.test(texto)) return ['yes', 'true', 'on'].includes(texto.toLowerCase());
  if (NULL.test(texto)) return null;
  if (INT.test(texto)) return construirInt(texto);
  if (FLOAT.test(texto)) return construirFloat(texto);
  if (TIMESTAMP.test(texto)) throw new ErrorPruebas('no es YAML válido: las fechas no se admiten');
  return texto;
}

function escalarEtiquetado(tag: string, texto: string): PyVal {
  switch (tag) {
    case `${T}str`:
      return texto;
    case `${T}int`:
      if (!/^[-+]?(?:0b[01_]+|0x[0-9a-fA-F_]+|[0-9][0-9_]*(?::[0-5]?[0-9])*)$/.test(texto)) break;
      return construirInt(texto);
    case `${T}float`: {
      const f = construirFloat(texto);
      if (Number.isNaN(f.v) && !/nan/i.test(texto)) break;
      return f;
    }
    case `${T}bool`:
      if (BOOL.test(texto)) return ['yes', 'true', 'on'].includes(texto.toLowerCase());
      break;
    case `${T}null`:
      return null;
  }
  throw new ErrorPruebas(`no es YAML válido: la etiqueta ${tag.replace(T, '!!')} no se admite con «${texto}»`);
}

function convertir(n: YNode | null | undefined, doc: Document, prof: number): PyVal {
  if (prof > 100) throw new ErrorPruebas('no es YAML válido: demasiado anidado');
  if (n == null) return null;
  if (isAlias(n)) return convertir(n.resolve(doc) as YNode | undefined, doc, prof + 1);
  const tag = n.tag;
  if (isScalar(n)) {
    const texto = String(n.value ?? '');
    if (tag) return escalarEtiquetado(tag, texto);
    return n.type === 'PLAIN' ? resolverPlano(texto) : texto;
  }
  if (isSeq(n)) {
    if (tag && tag !== `${T}seq`) throw new ErrorPruebas(`no es YAML válido: la etiqueta ${tag.replace(T, '!!')} no se admite`);
    return n.items.map((x) => convertir(x as YNode, doc, prof + 1));
  }
  if (isMap(n)) {
    if (tag && tag !== `${T}map`) throw new ErrorPruebas(`no es YAML válido: la etiqueta ${tag.replace(T, '!!')} no se admite`);
    return new PyMap(
      n.items.map((p) => {
        const k = convertir(p.key as YNode, doc, prof + 1);
        if (k instanceof PyMap || Array.isArray(k)) throw new ErrorPruebas('no es YAML válido: una clave no puede ser una lista ni un mapa');
        return [k, convertir(p.value as YNode, doc, prof + 1)];
      }),
    );
  }
  throw new ErrorPruebas('no es YAML válido');
}

/** `yaml.safe_load`, con los valores de Python. */
export function leerYaml(texto: string): PyVal {
  const doc = parseDocument(texto, { version: '1.1', schema: 'failsafe', uniqueKeys: false, prettyErrors: false });
  if (doc.errors.length) throw new ErrorPruebas(`no es YAML válido: ${doc.errors[0]!.message.split('\n')[0]}`);
  return convertir(doc.contents as YNode | null, doc, 0);
}

// ------------------------------------------------------------------ valores (funciones.py)

/** `str()` de Python de una clave (`desde_yaml` convierte las claves a texto). */
function pyStr(k: PyVal): string {
  if (typeof k === 'string') return k;
  if (k === null) return 'None';
  if (typeof k === 'boolean') return k ? 'True' : 'False';
  if (typeof k === 'number') return String(k);
  if (k instanceof PyInt) return k.s;
  if (k instanceof PyFloat) return pyFloatRepr(k.v);
  return '';
}

/** `desde_yaml`: null, bool, número, texto, lista o mapa con claves de texto. */
function desdeYaml(v: PyVal): Valor {
  if (Array.isArray(v)) return v.map(desdeYaml);
  if (v instanceof PyMap) {
    // Una clave repetida conserva su lugar y toma el último valor, como un dict de Python.
    const o: { [k: string]: Valor } = {};
    for (const [k, x] of v.entries) o[pyStr(k)] = desdeYaml(x);
    return o;
  }
  return v;
}

/** `repr()` de un `float` de Python, a partir de los dígitos más cortos de JavaScript. */
export function pyFloatRepr(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const [mant, e] = x.toExponential().split('e') as [string, string];
  const exp = Number(e);
  const neg = mant.startsWith('-');
  const digitos = mant.replace('-', '').replace('.', '');
  if (exp >= -4 && exp < 16) {
    let s: string;
    if (exp >= 0) {
      const ent = digitos.slice(0, exp + 1).padEnd(exp + 1, '0');
      const frac = digitos.slice(exp + 1);
      s = `${ent}.${frac || '0'}`;
    } else s = `0.${'0'.repeat(-exp - 1)}${digitos}`;
    return (neg ? '-' : '') + s;
  }
  const m = digitos.length > 1 ? `${digitos[0]}.${digitos.slice(1)}` : digitos;
  return `${neg ? '-' : ''}${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
}

/** `repr()` de Python de un texto (para mostrar la llamada). */
export function pyStrRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === q) out += `\\${q}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20 || c === 0x7f) out += `\\x${c.toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out + q;
}

/** `repr()` de Python de un valor. */
export function pyRepr(v: Valor): string {
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return pyStrRepr(v);
  if (v instanceof PyInt) return v.s;
  if (v instanceof PyFloat) return pyFloatRepr(v.v);
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  return `{${Object.entries(v)
    .map(([k, x]) => `${pyStrRepr(k)}: ${pyRepr(x)}`)
    .join(', ')}}`;
}

/** El valor como JSON etiquetado de `funciones.a_json`, que `de_json` convierte en Pyodide. */
export function aTagged(v: Valor): unknown {
  if (v === null) return { t: 'none' };
  if (typeof v === 'boolean') return { t: 'bool', v };
  if (typeof v === 'number') return { t: 'int', v: String(v) };
  if (typeof v === 'string') return { t: 'str', v };
  if (v instanceof PyInt) return { t: 'int', v: v.s };
  if (v instanceof PyFloat) return { t: 'float', v: Number.isNaN(v.v) ? 'nan' : !Number.isFinite(v.v) ? (v.v > 0 ? 'inf' : '-inf') : String(v.v) };
  if (Array.isArray(v)) return { t: 'list', v: v.map(aTagged) };
  return { t: 'dict', v: Object.entries(v).map(([k, x]) => [{ t: 'str', v: k }, aTagged(x)]) };
}

// ------------------------------------------------------------------ validación

/** Una prueba en su forma normalizada (la de la ficha y la conformidad). */
export interface PruebaN {
  nombre: string;
  tipo: 'es' | 'funcion';
  entrada: string;
  comparar: Modo;
  salida?: string;
  huella?: string;
  huella_salida?: string;
  funcion?: string;
  argumentos?: Valor[];
  argumentos_py?: string;
  nombrados?: { [k: string]: Valor };
  nombrados_py?: string;
  resultado?: Valor;
  resultado_py?: string;
  opaca: boolean;
  oculta: boolean;
  mensajes: { bien?: string; mal?: string };
}

const CAMPOS_ARCHIVO = new Set(['formato', 'comparar', 'mensajes', 'pruebas']);
const CAMPOS_PRUEBA = new Set([
  'nombre', 'entrada', 'entrada_b64', 'salida', 'huella', 'huella_salida', 'funcion', 'argumentos',
  'argumentos_py', 'nombrados', 'nombrados_py', 'resultado', 'resultado_py', 'comparar', 'opaca', 'oculta', 'mensajes',
]);
const HUELLA = /^[0-9a-f]{64}$/;
/** `str.isidentifier()` de Python. */
const IDENTIFICADOR = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;

const sobrantes = (m: PyMap, campos: Set<string>) =>
  m.keys().filter((k) => typeof k !== 'string' || !campos.has(k)).map(pyStr).sort();

function texto(v: PyVal | undefined, donde: string): string {
  if (typeof v !== 'string') throw new ErrorPruebas(`${donde} tiene que ser un texto (entre comillas si es un número)`);
  return v;
}

function mensajes(v: PyVal | undefined, donde: string): { bien?: string; mal?: string } {
  if (!(v instanceof PyMap)) throw new ErrorPruebas(`${donde}: «mensajes» tiene que tener «bien» y/o «mal»`);
  const sobra = sobrantes(v, new Set(['bien', 'mal']));
  if (sobra.length) throw new ErrorPruebas(`${donde}: «mensajes» solo admite «bien» y «mal» (sobra ${sobra.join(', ')})`);
  const out: { bien?: string; mal?: string } = {};
  if (v.has('bien')) out.bien = texto(v.get('bien'), `${donde}: mensajes.bien`);
  if (v.has('mal')) out.mal = texto(v.get('mal'), `${donde}: mensajes.mal`);
  return out;
}

function bool(v: PyVal | undefined, donde: string): boolean {
  if (typeof v !== 'boolean') throw new ErrorPruebas(`${donde} tiene que ser true o false`);
  return v;
}

function modo(v: PyVal | undefined, donde: string): Modo {
  if (!MODOS.includes(v as Modo)) throw new ErrorPruebas(`${donde}: «comparar» tiene que ser exacto, lineas o numeros`);
  return v as Modo;
}

function deBase64(b64: string): string | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Valida un `pruebas.yaml` ya leído (`leerYaml`) y devuelve sus pruebas normalizadas. */
export function normalizar(datos: PyVal, compararDefecto: Modo = 'lineas'): PruebaN[] {
  if (!(datos instanceof PyMap)) throw new ErrorPruebas('el archivo tiene que ser un mapa con «formato» y «pruebas»');
  const sobra = sobrantes(datos, CAMPOS_ARCHIVO);
  if (sobra.length) throw new ErrorPruebas(`campo desconocido: ${sobra.join(', ')}`);
  if (datos.get('formato') !== FORMATO) throw new ErrorPruebas(`«formato» tiene que ser ${FORMATO}`);
  const m = datos.has('comparar') ? modo(datos.get('comparar'), 'el archivo') : modo(compararDefecto, 'el ejercicio');
  const generales = datos.has('mensajes') ? mensajes(datos.get('mensajes'), 'el archivo') : {};
  const lista = datos.get('pruebas');
  if (!Array.isArray(lista)) throw new ErrorPruebas('«pruebas» tiene que ser una lista');
  return lista.map((p, i) => prueba(p, i + 1, m, generales));
}

function prueba(p: PyVal, i: number, m: Modo, generales: { bien?: string; mal?: string }): PruebaN {
  const donde = `prueba ${i}`;
  if (!(p instanceof PyMap)) throw new ErrorPruebas(`${donde}: tiene que ser un mapa`);
  const sobra = sobrantes(p, CAMPOS_PRUEBA);
  if (sobra.length) throw new ErrorPruebas(`${donde}: campo desconocido: ${sobra.join(', ')}`);
  const has = (k: string) => p.has(k);
  const get = (k: string) => p.get(k);
  const nombre = has('nombre') ? texto(get('nombre'), `${donde}: «nombre»`) : `prueba ${i}`;
  if (!nombre.trim()) throw new ErrorPruebas(`${donde}: «nombre» está vacío`);
  if (has('entrada') && has('entrada_b64')) throw new ErrorPruebas(`${donde}: «entrada» o «entrada_b64», no las dos`);
  let entrada = texto(has('entrada') ? get('entrada') : '', `${donde}: «entrada»`);
  if (has('entrada_b64')) {
    const e = deBase64(texto(get('entrada_b64'), `${donde}: «entrada_b64»`));
    if (e === null) throw new ErrorPruebas(`${donde}: «entrada_b64» no es base64 de un texto UTF-8`);
    entrada = e;
  }
  for (const h of ['huella', 'huella_salida']) {
    if (has(h)) {
      const v = get(h);
      if (!(typeof v === 'string' && HUELLA.test(v))) throw new ErrorPruebas(`${donde}: «${h}» tiene que ser un sha256 en hexadecimal (64 caracteres)`);
    }
  }
  const d: PruebaN = {
    nombre,
    tipo: has('funcion') ? 'funcion' : 'es',
    entrada,
    comparar: has('comparar') ? modo(get('comparar'), donde) : m,
    opaca: false,
    oculta: false,
    mensajes: {},
  };
  if (has('salida') && has('huella_salida')) throw new ErrorPruebas(`${donde}: «salida» o «huella_salida», no las dos`);
  if (d.tipo === 'es') {
    for (const c of ['argumentos', 'argumentos_py', 'nombrados', 'nombrados_py', 'resultado', 'resultado_py', 'huella_salida'])
      if (has(c)) throw new ErrorPruebas(`${donde}: «${c}» es de las pruebas de función (falta «funcion»)`);
    if (has('salida') === has('huella')) throw new ErrorPruebas(`${donde}: una prueba de E/S lleva «salida» o «huella» (una de las dos)`);
    if (has('salida')) d.salida = texto(get('salida'), `${donde}: «salida»`);
    else d.huella = get('huella') as string;
  } else {
    const f = get('funcion');
    if (!(typeof f === 'string' && IDENTIFICADOR.test(f))) throw new ErrorPruebas(`${donde}: «funcion» tiene que ser el nombre de una función`);
    d.funcion = f;
    if (has('argumentos') && has('argumentos_py')) throw new ErrorPruebas(`${donde}: «argumentos» o «argumentos_py», no los dos`);
    if (has('argumentos')) {
      const a = get('argumentos');
      if (!Array.isArray(a)) throw new ErrorPruebas(`${donde}: «argumentos» tiene que ser una lista`);
      d.argumentos = desdeYaml(a) as Valor[];
    } else if (has('argumentos_py')) d.argumentos_py = texto(get('argumentos_py'), `${donde}: «argumentos_py»`);
    else d.argumentos = [];
    if (has('nombrados') && has('nombrados_py')) throw new ErrorPruebas(`${donde}: «nombrados» o «nombrados_py», no los dos`);
    if (has('nombrados_py')) d.nombrados_py = texto(get('nombrados_py'), `${donde}: «nombrados_py»`);
    if (has('nombrados')) {
      const n = get('nombrados');
      if (!(n instanceof PyMap) || !n.keys().every((k) => typeof k === 'string' && IDENTIFICADOR.test(k)))
        throw new ErrorPruebas(`${donde}: «nombrados» tiene que ser un mapa de nombre a valor`);
      d.nombrados = desdeYaml(n) as { [k: string]: Valor };
    }
    const esperados = ['resultado', 'resultado_py', 'huella'].filter(has);
    if (esperados.length > 1) throw new ErrorPruebas(`${donde}: «resultado», «resultado_py» o «huella», uno solo`);
    if (!esperados.length && !has('salida') && !has('huella_salida'))
      throw new ErrorPruebas(`${donde}: falta lo esperado («resultado», «resultado_py», «huella» o «salida»)`);
    if (has('resultado')) d.resultado = desdeYaml(get('resultado') ?? null);
    else if (has('resultado_py')) d.resultado_py = texto(get('resultado_py'), `${donde}: «resultado_py»`);
    else if (has('huella')) d.huella = get('huella') as string;
    if (has('salida')) d.salida = texto(get('salida'), `${donde}: «salida»`);
    else if (has('huella_salida')) d.huella_salida = get('huella_salida') as string;
  }
  d.opaca = has('opaca') ? bool(get('opaca'), `${donde}: «opaca»`) : false;
  // Una prueba con huella es opaca: no hay valores que mostrar.
  if (d.huella !== undefined || d.huella_salida !== undefined) d.opaca = true;
  d.oculta = has('oculta') ? bool(get('oculta'), `${donde}: «oculta»`) : false;
  d.mensajes = { ...generales, ...(has('mensajes') ? mensajes(get('mensajes'), donde) : {}) };
  return d;
}

/** Lee y valida el texto de un `pruebas.yaml`. */
export function cargar(texto: string, compararDefecto: Modo = 'lineas'): PruebaN[] {
  return normalizar(leerYaml(texto), compararDefecto);
}

/** De un objeto JSON (la ficha) a los valores de `leerYaml`. */
export function desdeJson(v: unknown): PyVal {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isInteger(v) ? v : new PyFloat(v);
  if (Array.isArray(v)) return v.map(desdeJson);
  if (typeof v === 'object') return new PyMap(Object.entries(v as object).map(([k, x]) => [k, desdeJson(x)]));
  return null;
}

// ------------------------------------------------------------------ a casos

/** La llamada como se escribiría en Python: `dividir(7, 2)`. */
export function llamadaTexto(p: PruebaN): string {
  let args: string;
  if (p.argumentos_py !== undefined) {
    const a = p.argumentos_py.trim();
    args = a.startsWith('(') && a.endsWith(')') ? a.slice(1, -1).trim().replace(/,$/, '') : a;
  } else args = (p.argumentos ?? []).map(pyRepr).join(', ');
  let kw = '';
  if (p.nombrados_py !== undefined) {
    const n = p.nombrados_py.trim();
    kw = n.startsWith('{') && n.endsWith('}') ? n.slice(1, -1).trim().replace(/['"]([\p{XID_Start}_][\p{XID_Continue}]*)['"]\s*:\s*/gu, '$1=') : '';
  } else kw = Object.entries(p.nombrados ?? {}).map(([k, v]) => `${k}=${pyRepr(v)}`).join(', ');
  return `${p.funcion}(${[args, kw].filter(Boolean).join(', ')})`;
}

/** Las pruebas como casos de «Probar casos» (sin las ocultas: son de la corrección). */
export function aCasos(pruebas: PruebaN[]): Caso[] {
  return pruebas
    .filter((p) => !p.oculta)
    .map((p) => {
      const c: Caso = { nombre: p.nombre, entrada: p.entrada, salida: p.salida ?? '', comparar: p.comparar, opaca: p.opaca, mensajes: p.mensajes };
      if (p.tipo === 'es') {
        if (p.huella !== undefined) c.huella = p.huella;
        return c;
      }
      const ll: NonNullable<Caso['funcion']> = { funcion: p.funcion!, texto: llamadaTexto(p) };
      if (p.argumentos_py !== undefined) ll.argumentos_py = p.argumentos_py;
      else ll.argumentos = aTagged(p.argumentos ?? []);
      if (p.nombrados_py !== undefined) ll.nombrados_py = p.nombrados_py;
      else if (p.nombrados) ll.nombrados = aTagged(p.nombrados);
      if (p.resultado_py !== undefined) ll.resultado_py = p.resultado_py;
      else if ('resultado' in p) ll.resultado = aTagged(p.resultado ?? null);
      if (p.huella !== undefined) ll.huella = p.huella;
      c.funcion = ll;
      // `salida` es lo que imprime la llamada; si la prueba no lo dice, no se compara.
      c.imprime = p.salida !== undefined || p.huella_salida !== undefined;
      if (p.huella_salida !== undefined) c.huellaSalida = p.huella_salida;
      return c;
    });
}

/**
 * Las `pruebas` de una ficha `<id>.json` (deckard: ya normalizadas, sin las
 * ocultas). Vuelven a pasar por la validación, sin el `tipo`, que se deduce.
 * Lanza `ErrorPruebas` si alguna no es válida.
 */
export function pruebasDeFicha(json: unknown, comparar: Modo): PruebaN[] {
  if (!json || typeof json !== 'object') return [];
  const lista = (json as { pruebas?: unknown }).pruebas;
  if (!Array.isArray(lista)) return [];
  const items = lista.slice(0, 200).map((p) => {
    if (!p || typeof p !== 'object') return p;
    const { tipo: _tipo, ...resto } = p as Record<string, unknown>;
    void _tipo;
    return resto;
  });
  return normalizar(desdeJson({ formato: FORMATO, pruebas: items }), comparar);
}

/** Lo que dice el panel de un YAML de pruebas: cuántas hay, o el error. */
export function resumenPruebas(texto: string): { ok: true; pruebas: PruebaN[]; texto: string } | { ok: false; texto: string } {
  if (!texto.trim()) return { ok: true, pruebas: [], texto: '' };
  try {
    const ps = cargar(texto);
    const visibles = ps.filter((p) => !p.oculta);
    const fun = visibles.filter((p) => p.tipo === 'funcion').length;
    const opacas = visibles.filter((p) => p.opaca).length;
    const ocultas = ps.length - visibles.length;
    const partes = [`${visibles.length} ${visibles.length === 1 ? 'prueba' : 'pruebas'}`];
    if (fun) partes.push(`${fun} de ${fun === 1 ? 'función' : 'funciones'}`);
    if (opacas) partes.push(`${opacas} ${opacas === 1 ? 'opaca' : 'opacas'}`);
    if (ocultas) partes.push(`${ocultas} ${ocultas === 1 ? 'oculta' : 'ocultas'}, que solo usa la corrección`);
    return { ok: true, pruebas: ps, texto: partes.join(' · ') };
  } catch (e) {
    return { ok: false, texto: e instanceof ErrorPruebas ? e.message : String(e) };
  }
}

/** El ejemplo que ofrece el editor de un archivo sin pruebas. */
export const EJEMPLO_PRUEBAS = `# Pruebas de este programa: «Probar casos» las corre todas.
formato: 1
mensajes:
  bien: ¡Bien!
  mal: Revisá el programa y volvé a probar.
pruebas:
  # Entrada y salida: una línea de entrada por cada input().
  - nombre: suma de dos números
    entrada: "2\\n3\\n"
    salida: "5\\n"
  # Una función: el programa se carga sin correr lo que está bajo
  # if __name__ == "__main__": y se llama la función.
  # - nombre: sumar dos enteros
  #   funcion: sumar
  #   argumentos: [2, 3]
  #   resultado: 5
  # Opaca: dice si pasa, sin mostrar los datos.
  # - funcion: sumar
  #   argumentos: [-1, 1]
  #   resultado: 0
  #   opaca: true
  #   mensajes:
  #     mal: ¿Probaste con números negativos?
`;

// ------------------------------------------------------------------ editor visual tabular (M185)

export interface FilaPrueba {
  nombre: string;
  tipo: 'es' | 'funcion';
  entrada: string;
  salida: string;
  funcion: string;
  argumentos: string;
  resultado: string;
}

function valorAYaml(v: Valor): string {
  if (v instanceof PyFloat) {
    const s = String(v.v);
    return s.includes('.') || s.includes('e') ? s : `${s}.0`;
  }
  if (v instanceof PyInt) return v.s;
  return JSON.stringify(v);
}

/** Convierte un `pruebas.yaml` a filas editables; devuelve `null` si tiene opciones avanzadas (opaca/oculta/kwargs) o error. */
export function filasDesdeYaml(texto: string): FilaPrueba[] | null {
  if (!texto.trim()) return [];
  let ps: PruebaN[];
  try {
    ps = cargar(texto);
  } catch {
    return null;
  }
  const out: FilaPrueba[] = [];
  for (const p of ps) {
    if (
      p.opaca ||
      p.oculta ||
      p.huella !== undefined ||
      p.huella_salida !== undefined ||
      p.argumentos_py !== undefined ||
      p.nombrados_py !== undefined ||
      p.resultado_py !== undefined
    ) {
      return null;
    }
    if (p.tipo === 'funcion') {
      if (p.nombrados && Object.keys(p.nombrados).length > 0) return null;
      out.push({
        nombre: p.nombre,
        tipo: 'funcion',
        entrada: p.entrada ?? '',
        salida: p.salida ?? '',
        funcion: p.funcion ?? '',
        argumentos: `[${(p.argumentos ?? []).map(valorAYaml).join(', ')}]`,
        resultado: p.resultado !== undefined ? valorAYaml(p.resultado) : '',
      });
    } else {
      out.push({
        nombre: p.nombre,
        tipo: 'es',
        entrada: p.entrada ?? '',
        salida: p.salida ?? '',
        funcion: '',
        argumentos: '[]',
        resultado: '',
      });
    }
  }
  return out;
}

/** Genera un `pruebas.yaml` válido a partir de filas del editor visual (M185). */
export function yamlDesdeFilas(filas: readonly FilaPrueba[]): string {
  if (!filas.length) return '';
  const lines: string[] = ['formato: 1', 'pruebas:'];
  for (const f of filas) {
    const nombre = f.nombre.trim() || (f.tipo === 'funcion' ? f.funcion.trim() || 'caso' : 'caso');
    lines.push(`  - nombre: ${JSON.stringify(nombre)}`);
    if (f.tipo === 'funcion') {
      lines.push(`    funcion: ${JSON.stringify(f.funcion.trim() || 'f')}`);
      const rawArgs = f.argumentos.trim();
      const args = rawArgs === '' ? '[]' : rawArgs.startsWith('[') ? rawArgs : `[${rawArgs}]`;
      lines.push(`    argumentos: ${args}`);
      if (f.resultado.trim() !== '') lines.push(`    resultado: ${f.resultado.trim()}`);
      if (f.entrada !== '') lines.push(`    entrada: ${JSON.stringify(f.entrada)}`);
      if (f.salida !== '') lines.push(`    salida: ${JSON.stringify(f.salida)}`);
    } else {
      if (f.entrada !== '') lines.push(`    entrada: ${JSON.stringify(f.entrada)}`);
      lines.push(`    salida: ${JSON.stringify(f.salida)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
