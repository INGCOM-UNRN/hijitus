/**
 * Contrato versionado del Apunte en Hijitus (SPEC §5.1).
 *
 * Módulo puro (sin DOM): se prueba directamente en Node.
 */

export const APUNTE_CONTRATO_MAYOR = 1;

export interface ApunteSeccion {
  id: string;
  titulo: string;
  profundidad: number;
}

export interface ApuntePaginaMeta {
  slug: string;
  titulo: string;
  grupo: string;
  archivo: string;
  secciones: ApunteSeccion[];
}

export interface ApunteGlosarioEntrada {
  termino: string;
  definicion: string;
  pagina: string;
  ancla: string;
}

export interface ApunteBusquedaEntrada {
  pagina: string;
  ancla: string;
  titulo: string;
  texto: string;
}

export interface ApunteIndice {
  version: string;
  generado?: string;
  paginas: ApuntePaginaMeta[];
  glosario: Record<string, ApunteGlosarioEntrada>;
  busqueda: ApunteBusquedaEntrada[];
}

export interface ApunteBancoRef {
  clase: 'ejercicio' | 'guia';
  raiz: string;
  id: string;
  ruta?: string;
}

export type ApunteInline =
  | { tipo: 'texto'; valor: string }
  | { tipo: 'negrita'; hijos: ApunteInline[] }
  | { tipo: 'cursiva'; hijos: ApunteInline[] }
  | { tipo: 'codigoInline'; valor: string }
  | { tipo: 'mateInline'; valor: string }
  | { tipo: 'salto' }
  | { tipo: 'notaRef'; id: string }
  | { tipo: 'enlace'; href: string; hijos: ApunteInline[]; banco?: ApunteBancoRef }
  | { tipo: 'referencia'; pagina: string; ancla: string; termino?: string; hijos: ApunteInline[] };

export interface ApunteCelda {
  cabecera?: boolean;
  alineacion?: 'left' | 'center' | 'right';
  hijos: ApunteInline[];
}

export type ApunteBloque =
  | { tipo: 'encabezado'; profundidad: number; id?: string; hijos: ApunteInline[] }
  | { tipo: 'parrafo'; hijos: ApunteInline[] }
  | { tipo: 'codigo'; lang: string; valor: string; modo: 'ejecutable' | 'fragmento'; id?: string; entrada?: string[] }
  | { tipo: 'imagen'; src: string; alt: string; id?: string; pie?: ApunteBloque[] }
  | { tipo: 'lista'; ordenada: boolean; inicio?: number; id?: string; items: ApunteBloque[][] }
  | { tipo: 'cita'; hijos: ApunteBloque[] }
  | { tipo: 'separador'; id?: string }
  | { tipo: 'tabla'; id?: string; filas: ApunteCelda[][] }
  | { tipo: 'aviso'; clase: string; titulo?: ApunteInline[]; desplegable?: boolean; hijos: ApunteBloque[] }
  | { tipo: 'desplegable'; resumen: ApunteInline[]; hijos: ApunteBloque[] }
  | { tipo: 'ejercicio'; id: string; numero?: string; titulo?: ApunteInline[]; enunciadoTexto?: string; hijos: ApunteBloque[] }
  | { tipo: 'solucion'; ejercicioId: string; titulo?: ApunteInline[]; codigoPrincipal?: string; hijos: ApunteBloque[] }
  | { tipo: 'pestanas'; pestanas: { titulo: string; hijos: ApunteBloque[] }[] }
  | { tipo: 'grilla'; tarjetas: { titulo?: ApunteInline[]; hijos: ApunteBloque[] }[] }
  | { tipo: 'definiciones'; entradas: { id?: string; termino: ApunteInline[]; descripcion: ApunteBloque[] }[] }
  | { tipo: 'notaDef'; id: string; hijos: ApunteBloque[] };

export interface ApuntePagina {
  version: string;
  slug: string;
  titulo: string;
  grupo: string;
  secciones: ApunteSeccion[];
  cuerpo: ApunteBloque[];
}

/** Verifica compatibilidad por versión mayor. Devuelve null si es compatible o el mensaje de error. */
export function checkApunteVersion(version: unknown): string | null {
  if (typeof version !== 'string') return 'Esta versión del apunte necesita actualizar hijitus.';
  const m = /^(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) return 'Esta versión del apunte necesita actualizar hijitus.';
  const major = Number(m[1]);
  if (major !== APUNTE_CONTRATO_MAYOR) return 'Esta versión del apunte necesita actualizar hijitus.';
  return null;
}

/** Normaliza la dirección fija del apunte para que siempre termine en `/`. */
export function apunteBaseUrl(raw: string): string {
  const s = raw.trim();
  return s.endsWith('/') ? s : `${s}/`;
}

/** Normaliza texto para búsqueda insensible a mayúsculas y tildes. */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Filtra y ordena entradas del índice de búsqueda (título primero, luego cuerpo). */
export function searchApunte(entradas: ApunteBusquedaEntrada[], query: string, limit = 25): ApunteBusquedaEntrada[] {
  const q = normalizeSearch(query);
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);
  const scored: { score: number; item: ApunteBusquedaEntrada }[] = [];
  for (const item of entradas) {
    const tit = normalizeSearch(item.titulo);
    const txt = normalizeSearch(item.texto);
    let score = 0;
    let ok = true;
    for (const t of terms) {
      const inTit = tit.includes(t);
      const inTxt = txt.includes(t);
      if (!inTit && !inTxt) {
        ok = false;
        break;
      }
      if (inTit) score += 3;
      if (inTxt) score += 1;
    }
    if (ok) scored.push({ score, item });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.item);
}

/** Clave estable para un ejemplo o ejercicio del apunte dentro del proyecto «Apunte». */
export function apunteItemKey(slug: string, id: string): string {
  return `${slug}/${id}`;
}

/** Nombre de archivo `.py` estable y válido para `project.ts` (sin barras). */
export function apunteFileName(slug: string, id: string): string {
  const clean = `${slug}_${id}`
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^[^A-Za-z_]+/, 'e_')
    .slice(0, 56);
  return `${clean}.py`;
}

/** Valida que un slug o ancla venido de `#apunte=` solo tenga caracteres seguros. */
export function sanitizeApunteParam(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (!s || s.length > 120) return undefined;
  if (!/^[A-Za-z0-9_.-]+$/.test(s)) return undefined;
  return s;
}
