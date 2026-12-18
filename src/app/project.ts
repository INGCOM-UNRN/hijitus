/**
 * Proyectos con varios archivos `.py` independientes (docs/banco-ejercicios.md §4.2).
 *
 * Un proyecto es una lista de archivos con nombre; cada archivo tiene una
 * clave estable (`clave`) con la que se guardan su texto, su historial de
 * versiones y su layout en IndexedDB. Renombrar no cambia la clave, así que
 * el historial sobrevive. Es puro (sin DOM): se prueba en Node.
 */
import type { Caso, Modo, Veredicto } from './casos.js';

export interface FileEntry {
  nombre: string;
  /** Clave de almacenamiento (estable al renombrar). */
  clave: string;
  /** El ejercicio del banco que se resuelve en este archivo (docs/banco-ejercicios.md §4.3). */
  ejercicio?: Ejercicio;
  /** Las pruebas propias del programa, en el YAML de deckard-python §3.5 (opcional). */
  pruebas?: string;
  /** M76: entradas con nombre para la entrada precargada (opcional). */
  entradas?: EntradaGuardada[];
}

/** M76: una entrada guardada: las líneas que va a leer `input()`, con un nombre. */
export interface EntradaGuardada {
  nombre: string;
  texto: string;
}

export const MAX_ENTRADAS = 20;
export const MAX_ENTRADA_CHARS = 64 * 1024;
export const MAX_ENTRADA_NOMBRE = 40;

/** M76: el archivo de las entradas guardadas en el zip del proyecto, al lado del programa. */
export const entradasFileName = (nombre: string) => `${nombre.replace(/\.py$/, '')}.entradas.json`;

/** M76: guarda (o reemplaza, si ya hay una con ese nombre) una entrada del archivo. */
export function saveEntrada(f: FileEntry, nombre: string, texto: string): FileEntry {
  const e = { nombre: nombre.trim().slice(0, MAX_ENTRADA_NOMBRE), texto: texto.slice(0, MAX_ENTRADA_CHARS) };
  const rest = (f.entradas ?? []).filter((x) => x.nombre !== e.nombre);
  return { ...f, entradas: [...rest, e].slice(-MAX_ENTRADAS) };
}

/** M76: quita la entrada `nombre` del archivo (sin entradas, el campo desaparece). */
export function removeEntrada(f: FileEntry, nombre: string): FileEntry {
  const entradas = (f.entradas ?? []).filter((x) => x.nombre !== nombre);
  const { entradas: _, ...rest } = f;
  return entradas.length ? { ...rest, entradas } : rest;
}

function validEntradas(e: unknown): boolean {
  return (
    e === undefined ||
    (Array.isArray(e) &&
      e.length <= MAX_ENTRADAS &&
      e.every((x) => x && typeof (x as EntradaGuardada).nombre === 'string' && typeof (x as EntradaGuardada).texto === 'string'))
  );
}

/** Tope del YAML de pruebas de un archivo. */
export const MAX_PRUEBAS = 64 * 1024;

/** El nombre del YAML de pruebas de un programa en el zip: `suma.py` → `suma.pruebas.yaml`. */
export const pruebasFileName = (nombre: string) => `${nombre.replace(/\.py$/, '')}.pruebas.yaml`;

/** Un ejercicio de un banco de deckard, tal como lo nombra el front matter de su `.hijitus.md`. */
export interface Ejercicio {
  banco: string;
  id: string;
  /** El código inicial con el que se abrió (para «Volver al código inicial»). */
  inicial: string;
  /** Cuántas pistas se abrieron (viaja con la entrega, §6). */
  pistas: number;
  /** Los casos públicos de la ficha (§4.4), guardados para probar sin conexión. */
  casos?: { comparar: Modo; lista: Caso[] };
  /** El último «Probar casos» (§4.4): viaja con la entrega y da la marca ✔ si el código no cambió. */
  probado?: Probado;
}

export interface Probado {
  /** sha256 del código que se probó. */
  sha256: string;
  bien: number;
  total: number;
  /** Fecha (ms desde 1970). */
  fecha: number;
  veredictos: { nombre: string; veredicto: Veredicto; verificacion?: boolean }[];
}

export interface Workspace {
  id: string;
  nombre: string;
  archivos: FileEntry[];
  /** Clave del archivo activo. */
  activo: string;
  /** Última vez que se abrió (para ordenar y elegir al arrancar). */
  abierto: number;
  /** El banco de deckard del proyecto (práctica o guía): su nombre y la raíz de su sitio (§4.1). */
  banco?: { id: string; raiz: string };
  /** La guía que el proyecto sigue (§4.1). */
  guia?: { id: string; nombre: string };
  /** Archivos con la pestaña cerrada: siguen en el proyecto y se reabren desde el panel de archivos. */
  cerrados?: string[];
  /** La última entrega de la guía (§6): cuándo, y el sha256 del código de cada ejercicio. */
  entrega?: { fecha: number; sha256: Record<string, string> };
}

/** Tope de archivos por proyecto. */
export const MAX_FILES = 100;

/**
 * Clave del texto que se guardaba antes de los proyectos con varios archivos:
 * el primer proyecto la reutiliza como clave de `programa.py`, así el texto,
 * el historial y el layout guardados siguen valiendo sin copiar nada.
 */
export const LEGACY_KEY = 'proyecto';
export const DEFAULT_FILE = 'programa.py';
export const DEFAULT_PROJECT = 'Mi proyecto';
export const APUNTE_PROJECT_ID = 'apunte';
export const APUNTE_PROJECT_NAME = 'Apunte';

/** Crea el proyecto «Apunte» donde se guardan ejemplos y ejercicios abiertos desde el panel Apunte. */
export function apunteWorkspace(first: FileEntry): Workspace {
  return {
    id: APUNTE_PROJECT_ID,
    nombre: APUNTE_PROJECT_NAME,
    archivos: [first],
    activo: first.clave,
    abierto: Date.now(),
  };
}

const NAME_RE = /^[A-Za-z_À-￿][\wÀ-￿-]*\.py$/;

/** Mensaje de error si `nombre` no sirve como nombre de archivo del proyecto; null si sirve. */
export function fileNameError(nombre: string, ws: Workspace, except?: string): string | null {
  if (!nombre) return 'Escribí un nombre.';
  if (nombre.length > 60) return 'El nombre es demasiado largo (60 caracteres como máximo).';
  if (!nombre.endsWith('.py')) return 'El nombre tiene que terminar en .py.';
  if (!NAME_RE.test(nombre))
    return 'Usá letras, números, _ o -, sin espacios ni carpetas, y que no empiece con un número (por ejemplo, ejercicio_1.py).';
  const lower = nombre.toLowerCase();
  if (ws.archivos.some((f) => f.clave !== except && f.nombre.toLowerCase() === lower)) return `Ya hay un archivo «${nombre}» en el proyecto.`;
  return null;
}

/** Lleva un nombre cualquiera (p. ej. de un archivo subido) a uno válido. */
export function sanitizeFileName(raw: string): string {
  let base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  base = base.replace(/\.py$/i, '').normalize('NFC');
  base = base.replace(/\s+/g, '_').replace(/[^\wÀ-￿-]/g, '');
  if (!base) base = 'programa';
  if (/^[\d-]/.test(base)) base = `_${base}`;
  return `${base.slice(0, 57)}.py`;
}

/** `nombre` si está libre; si no, `nombre-2.py`, `nombre-3.py`… */
export function uniqueFileName(nombre: string, ws: Workspace): string {
  if (!fileNameError(nombre, ws)) return nombre;
  const base = nombre.replace(/\.py$/, '');
  for (let i = 2; ; i++) {
    const cand = `${base.slice(0, 52)}-${i}.py`;
    if (!fileNameError(cand, ws)) return cand;
  }
}

/** Clave nueva al azar. */
export function newKey(prefix = 'archivo'): string {
  const rnd = crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}:${rnd[0]!.toString(36)}${rnd[1]!.toString(36)}`;
}

/** El primer proyecto: un `programa.py` que reutiliza la clave anterior. */
export function legacyWorkspace(now = Date.now()): Workspace {
  return { id: 'mi-proyecto', nombre: DEFAULT_PROJECT, archivos: [{ nombre: DEFAULT_FILE, clave: LEGACY_KEY }], activo: LEGACY_KEY, abierto: now };
}

/** Id y nombre del proyecto de práctica de un banco: ahí van los ejercicios abiertos desde su sitio. */
export function practiceId(banco: string): string {
  return `practica:${banco}`;
}
export function practiceName(banco: string): string {
  return `Práctica — ${banco}`;
}

/** Nombre de archivo para el ejercicio `id` (los ids de deckard usan letras, números y guiones). */
export function exerciseFileName(id: string): string {
  return sanitizeFileName(`${id}.py`);
}

/** El archivo del proyecto que resuelve el ejercicio, si ya existe. */
export function findExercise(ws: Workspace, banco: string, id: string): FileEntry | undefined {
  return ws.archivos.find((f) => f.ejercicio?.banco === banco && f.ejercicio.id === id);
}

/** Proyecto de práctica nuevo, con el archivo del ejercicio como único archivo. */
export function practiceWorkspace(banco: string, file: FileEntry, raiz?: string, now = Date.now()): Workspace {
  return {
    id: practiceId(banco),
    nombre: practiceName(banco),
    archivos: [file],
    activo: file.clave,
    abierto: now,
    ...(raiz ? { banco: { id: banco, raiz } } : {}),
  };
}

/** Proyecto de una guía (§4.1), con el archivo de su primer ejercicio. */
export function guideWorkspace(banco: { id: string; raiz: string }, guia: { id: string; nombre: string }, file: FileEntry, now = Date.now()): Workspace {
  return { id: `guia:${banco.id}:${guia.id}`, nombre: guia.nombre, archivos: [file], activo: file.clave, abierto: now, banco, guia };
}

/** Cambia los datos de un archivo (p. ej. las pistas vistas de su ejercicio). */
export function updateFile(ws: Workspace, clave: string, f: (e: FileEntry) => FileEntry): Workspace {
  return { ...ws, archivos: ws.archivos.map((e) => (e.clave === clave ? f(e) : e)) };
}

/** Proyecto nuevo con un archivo vacío. */
export function newWorkspace(nombre: string, now = Date.now()): Workspace {
  const clave = newKey();
  return { id: newKey('proyecto'), nombre, archivos: [{ nombre: DEFAULT_FILE, clave }], activo: clave, abierto: now };
}

export function activeFile(ws: Workspace): FileEntry {
  return ws.archivos.find((f) => f.clave === ws.activo) ?? ws.archivos[0]!;
}

/** Agrega un archivo (con nombre libre) y lo deja activo. Lanza un error si no entra. */
export function addFile(ws: Workspace, nombre: string, clave = newKey(), ejercicio?: Ejercicio): { ws: Workspace; file: FileEntry } {
  if (ws.archivos.length >= MAX_FILES) throw new Error(`Un proyecto puede tener hasta ${MAX_FILES} archivos.`);
  const file: FileEntry = { nombre: uniqueFileName(nombre, ws), clave, ...(ejercicio ? { ejercicio } : {}) };
  return { ws: { ...ws, archivos: [...ws.archivos, file], activo: clave }, file };
}

export function renameFile(ws: Workspace, clave: string, nombre: string): Workspace {
  const err = fileNameError(nombre, ws, clave);
  if (err) throw new Error(err);
  return { ...ws, archivos: ws.archivos.map((f) => (f.clave === clave ? { ...f, nombre } : f)) };
}

/**
 * Saca un archivo. El activo pasa al vecino (el de la derecha, o el de la
 * izquierda si era el último). No se puede sacar el único archivo.
 */
export function removeFile(ws: Workspace, clave: string): Workspace {
  if (ws.archivos.length <= 1) throw new Error('El proyecto tiene que tener al menos un archivo.');
  const i = ws.archivos.findIndex((f) => f.clave === clave);
  if (i < 0) return ws;
  const archivos = ws.archivos.filter((f) => f.clave !== clave);
  const rest = withClosed(ws, (ws.cerrados ?? []).filter((c) => c !== clave));
  // El activo pasa al de al lado entre los abiertos (si no queda ninguno abierto, al de al lado y se reabre).
  const j = Math.max(0, openFiles(ws).findIndex((f) => f.clave === clave));
  const open = openFiles({ ...rest, archivos });
  const activo = ws.activo === clave ? (open[Math.min(j, open.length - 1)] ?? archivos[Math.min(i, archivos.length - 1)]!).clave : ws.activo;
  return reopenTab({ ...rest, archivos, activo }, activo);
}

function withClosed(ws: Workspace, cerrados: string[]): Workspace {
  const { cerrados: _omit, ...rest } = ws;
  return cerrados.length ? { ...rest, cerrados } : rest;
}

/** Los archivos con pestaña, en orden (los cerrados siguen en el proyecto). */
export function openFiles(ws: Workspace): FileEntry[] {
  const c = new Set(ws.cerrados ?? []);
  return ws.archivos.filter((f) => !c.has(f.clave));
}

/**
 * Cierra la pestaña de un archivo (no lo borra). Si era el activo, pasa al de
 * al lado. null si no se puede: es la última pestaña abierta o ya está cerrada.
 */
export function closeTab(ws: Workspace, clave: string): Workspace | null {
  const open = openFiles(ws);
  const i = open.findIndex((f) => f.clave === clave);
  if (i < 0 || open.length <= 1) return null;
  const activo = ws.activo === clave ? (open[i + 1] ?? open[i - 1]!).clave : ws.activo;
  return { ...withClosed(ws, [...(ws.cerrados ?? []), clave]), activo };
}

/** Vuelve a abrir la pestaña de un archivo cerrado. */
export function reopenTab(ws: Workspace, clave: string): Workspace {
  if (!ws.cerrados?.includes(clave)) return ws;
  return withClosed(ws, ws.cerrados.filter((c) => c !== clave));
}

/** Nombre para la copia de `nombre`: `x-copia.py`, `x-copia-2.py`… */
export function copyName(nombre: string, ws: Workspace): string {
  return uniqueFileName(`${nombre.replace(/\.py$/, '').slice(0, 50)}-copia.py`, ws);
}

/** Vecino de `clave` hacia `dir` (+1 / -1), circular. */
export function neighbor(ws: Workspace, clave: string, dir: 1 | -1): FileEntry {
  const open = openFiles(ws);
  const i = open.findIndex((f) => f.clave === clave);
  const n = open.length;
  return open[((Math.max(i, 0) + dir) % n + n) % n]!;
}

/** Valida lo que viene de IndexedDB: un registro dañado no debe romper el arranque. */
export function isWorkspace(v: unknown): v is Workspace {
  if (!v || typeof v !== 'object') return false;
  const w = v as Record<string, unknown>;
  return (
    typeof w.id === 'string' &&
    typeof w.nombre === 'string' &&
    typeof w.activo === 'string' &&
    typeof w.abierto === 'number' &&
    Array.isArray(w.archivos) &&
    w.archivos.length > 0 &&
    (w.banco === undefined || (typeof (w.banco as { id?: unknown }).id === 'string' && typeof (w.banco as { raiz?: unknown }).raiz === 'string')) &&
    (w.guia === undefined || (typeof (w.guia as { id?: unknown }).id === 'string' && typeof (w.guia as { nombre?: unknown }).nombre === 'string')) &&
    (w.cerrados === undefined || (Array.isArray(w.cerrados) && w.cerrados.every((c) => typeof c === 'string'))) &&
    (w.entrega === undefined ||
      (!!w.entrega &&
        typeof (w.entrega as { fecha?: unknown }).fecha === 'number' &&
        !!(w.entrega as { sha256?: unknown }).sha256 &&
        typeof (w.entrega as { sha256?: unknown }).sha256 === 'object')) &&
    w.archivos.every((f) => f && typeof (f as FileEntry).nombre === 'string' && typeof (f as FileEntry).clave === 'string' && validEjercicio((f as FileEntry).ejercicio) && ((f as FileEntry).pruebas === undefined || typeof (f as FileEntry).pruebas === 'string') && validEntradas((f as FileEntry).entradas))
  );
}

function validEjercicio(e: unknown): boolean {
  if (e === undefined) return true;
  if (!e || typeof e !== 'object') return false;
  const x = e as Record<string, unknown>;
  if (!(typeof x.banco === 'string' && typeof x.id === 'string' && typeof x.inicial === 'string' && typeof x.pistas === 'number')) return false;
  if (x.casos !== undefined) {
    const c = x.casos as Record<string, unknown> | null;
    if (!c || typeof c.comparar !== 'string' || !Array.isArray(c.lista)) return false;
  }
  if (x.probado !== undefined) {
    const p = x.probado as Record<string, unknown> | null;
    if (!p || typeof p.sha256 !== 'string' || typeof p.bien !== 'number' || typeof p.total !== 'number' || !Array.isArray(p.veredictos)) return false;
  }
  return true;
}

/** Nombre de archivo para descargar el proyecto entero. */
export function zipName(ws: Workspace): string {
  const base = ws.nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${base || 'proyecto'}.zip`;
}

/**
 * M86: duplica un proyecto con id y claves nuevas para cada archivo (no comparte
 * nada con el original). Si era un proyecto de guía o banco, la copia queda como
 * un proyecto común (sin `guia`, `banco`, `entrega` ni `ejercicio`).
 */
export function duplicateWorkspace(
  src: Workspace,
  nombre: string,
  now = Date.now(),
  genKey: () => string = newKey,
): { workspace: Workspace; keyMap: Map<string, string> } {
  const keyMap = new Map<string, string>();
  const archivos: FileEntry[] = src.archivos.map((f) => {
    const clave = genKey();
    keyMap.set(f.clave, clave);
    const copy: FileEntry = { nombre: f.nombre, clave };
    if (f.pruebas !== undefined) copy.pruebas = f.pruebas;
    if (f.entradas !== undefined) copy.entradas = f.entradas.map((e) => ({ ...e }));
    return copy;
  });
  const activo = keyMap.get(src.activo) ?? archivos[0]!.clave;
  const cerrados = src.cerrados?.map((c) => keyMap.get(c)).filter((c): c is string => c !== undefined);
  const ws: Workspace = {
    id: genKey(),
    nombre: nombre.trim() || `${src.nombre} (copia)`,
    archivos,
    activo,
    abierto: now,
    ...(cerrados?.length ? { cerrados } : {}),
  };
  return { workspace: ws, keyMap };
}
