/**
 * Catálogo de un banco de deckard (`paquetes/catalogo.json`) y sus guías,
 * que hacen de «cursos» mientras no haya servidor (docs/banco-ejercicios.md
 * §4.1). Es puro (sin DOM): se prueba en Node con el catálogo real.
 *
 * El catálogo viene de otro sitio: se valida campo por campo y lo que no
 * encaja se descarta, sin romper la pestaña.
 */

export interface CatEjercicio {
  id: string;
  titulo: string;
  tema: string;
  unidad: string | null;
  familia: string | null;
  minutos: number;
  /** ¿Se trabaja en hijitus? (los de pseudocódigo o de papel, no). */
  hijitus: boolean;
  /** Rutas relativas a la raíz del sitio. */
  hijitusMd: string | null;
  ficha: string | null;
  pagina: string | null;
}

export interface CatGuia {
  id: string;
  nombre: string;
  minutos: number;
  pagina: string | null;
  ejercicios: string[];
}

export interface Catalogo {
  /** Nombre del banco (el `banco` del front matter de sus consignas). */
  banco: string;
  titulo: string;
  /** Raíz del sitio, con `/` al final. */
  raiz: string;
  ejercicios: CatEjercicio[];
  temas: { id: string; titulo: string; unidad: string | null }[];
  unidades: { id: string; titulo: string }[];
  guias: CatGuia[];
}

/** Tope de tamaño del catálogo (deckard apunta a menos de 1,5 MB con más de mil ejercicios). */
export const MAX_CATALOG = 4 << 20;

const str = (v: unknown): string | null => (typeof v === 'string' && v.length <= 2000 ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** Ruta relativa sin salir del sitio (nada de `..`, esquemas ni rutas absolutas). */
const rel = (v: unknown): string | null => {
  const s = str(v);
  return s && /^[\w./-]+$/.test(s) && !s.startsWith('/') && !s.split('/').includes('..') ? s : null;
};

/** Raíz del sitio del banco con `/` al final. */
export function normalizeRoot(url: string): string {
  const u = new URL(url);
  u.hash = '';
  u.search = '';
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.href;
}

export function catalogUrl(raiz: string): string {
  return new URL('paquetes/catalogo.json', raiz).href;
}

/** Dirección de una ruta del catálogo (relativa a la raíz). */
export function siteUrl(raiz: string, ruta: string): string {
  return new URL(ruta, raiz).href;
}

/** Valida el JSON del catálogo. Lanza un error (para el alumno) si no es un catálogo. */
export function parseCatalog(json: unknown, raiz: string): Catalogo {
  const c = obj(json);
  if (!c || !Array.isArray(c.ejercicios)) throw new Error('no es un catálogo de deckard');
  const ejercicios: CatEjercicio[] = [];
  for (const x of arr(c.ejercicios)) {
    const e = obj(x);
    const id = str(e?.id);
    if (!e || !id) continue;
    ejercicios.push({
      id,
      titulo: str(e.titulo) ?? id,
      tema: str(e.tema) ?? '',
      unidad: str(e.unidad),
      familia: str(e.familia),
      minutos: num(e.minutos_estimados),
      hijitus: e.hijitus === true && rel(e.hijitus_md) !== null,
      hijitusMd: rel(e.hijitus_md),
      ficha: rel(e.json),
      pagina: rel(e.pagina),
    });
  }
  const guias: CatGuia[] = [];
  for (const x of arr(c.guias)) {
    const g = obj(x);
    const id = str(g?.id);
    if (!g || !id) continue;
    guias.push({
      id,
      nombre: str(g.nombre) ?? id,
      minutos: num(g.minutos_totales),
      pagina: rel(g.pagina),
      ejercicios: arr(g.ejercicios).filter((s): s is string => typeof s === 'string'),
    });
  }
  const temas = arr(c.temas).flatMap((x) => {
    const t = obj(x);
    const id = str(t?.id);
    return t && id ? [{ id, titulo: str(t.titulo) ?? id, unidad: str(t.unidad) }] : [];
  });
  const unidades = arr(c.unidades).flatMap((x) => {
    const u = obj(x);
    const id = str(u?.id);
    return u && id ? [{ id, titulo: str(u.titulo) ?? id }] : [];
  });
  const root = normalizeRoot(raiz);
  // Sin `banco` (catálogos viejos), el último tramo de la raíz.
  const banco = str(c.banco) || decodeURIComponent(new URL(root).pathname.split('/').filter(Boolean).pop() ?? new URL(root).hostname);
  return { banco, titulo: str(c.titulo) ?? banco, raiz: root, ejercicios, temas, unidades, guias };
}

export function findGuide(cat: Catalogo, id: string): CatGuia | undefined {
  return cat.guias.find((g) => g.id === id);
}

/** Los ejercicios de una guía, en su orden (los que no están en el catálogo se saltean). */
export function guideExercises(cat: Catalogo, g: CatGuia): CatEjercicio[] {
  const byId = new Map(cat.ejercicios.map((e) => [e.id, e]));
  return g.ejercicios.flatMap((id) => byId.get(id) ?? []);
}

export interface Filters {
  unidad?: string;
  tema?: string;
  familia?: string;
}

/** «Todos los ejercicios»: los que se trabajan en hijitus, con los filtros. */
export function filterExercises(cat: Catalogo, f: Filters): CatEjercicio[] {
  return cat.ejercicios.filter(
    (e) =>
      e.hijitus &&
      (!f.unidad || e.unidad === f.unidad || cat.temas.find((t) => t.id === e.tema)?.unidad === f.unidad) &&
      (!f.tema || e.tema === f.tema) &&
      (!f.familia || e.familia === f.familia),
  );
}

/** Valores de una faceta, en orden de aparición. */
export function familias(cat: Catalogo): string[] {
  return [...new Set(cat.ejercicios.filter((e) => e.hijitus && e.familia).map((e) => e.familia!))];
}

/** El ejercicio que sigue a `id` en `lista` que se trabaja en hijitus. */
export function nextExercise(lista: CatEjercicio[], id: string): CatEjercicio | undefined {
  const i = lista.findIndex((e) => e.id === id);
  return i < 0 ? undefined : lista.slice(i + 1).find((e) => e.hijitus);
}

/** Id del proyecto de una guía. */
export function guideWorkspaceId(banco: string, guia: string): string {
  return `guia:${banco}:${guia}`;
}

/** Estado de un ejercicio en la lista (§4.1). */
export type Estado = 'nuevo' | 'empezado' | 'bien' | 'entregado';
export const MARCAS: Record<Estado, { marca: string; texto: string }> = {
  nuevo: { marca: '○', texto: 'sin empezar' },
  empezado: { marca: '◐', texto: 'con código guardado' },
  bien: { marca: '✔', texto: 'pasa todos los casos' },
  entregado: { marca: '✉', texto: 'entregado, sin cambios desde la entrega' },
};

/**
 * Sin archivo, o con el código inicial intacto: sin empezar. `probadoBien`: el
 * código de ahora es el que pasó todos los casos en el último «Probar casos».
 * `entregado`: el código de ahora es el de la última entrega (§6).
 */
export function estado(texto: string | null, inicial: string, probadoBien = false, entregado = false): Estado {
  if (texto === null || texto === inicial) return 'nuevo';
  if (entregado) return 'entregado';
  return probadoBien ? 'bien' : 'empezado';
}

/** Código inicial de la ficha `<id>.json` (`archivos_starter["starter.py"]`). */
export function starterFromFicha(json: unknown): string {
  const s = obj(obj(json)?.archivos_starter)?.['starter.py'];
  return typeof s === 'string' ? s : '';
}
