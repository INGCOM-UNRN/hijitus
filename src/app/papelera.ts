/**
 * Papelera de archivos y proyectos eliminados (M90).
 * Guarda la metadata en `localStorage` (`hijitus-papelera`) durante 30 días,
 * mientras el texto, el historial y el layout siguen intactos en IndexedDB bajo
 * su clave original. Pasados 30 días (o al vaciar), las claves se borran de
 * IndexedDB. «Borrar todos mis datos» (M50) limpia `localStorage` e IndexedDB.
 */
import type { FileEntry, Workspace } from './project.js';

export const TRASH_KEY = 'hijitus-papelera';
export const TRASH_DAYS = 30;
export const TRASH_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;

export type TrashItem =
  | {
      kind: 'file';
      id: string;
      workspaceId: string;
      workspaceName: string;
      file: FileEntry;
      deletedAt: number;
    }
  | {
      kind: 'workspace';
      id: string;
      workspace: Workspace;
      deletedAt: number;
    };

/** Separa los elementos vigentes de los vencidos (>= 30 días). Puro: se prueba en Node. */
export function splitExpired(items: readonly TrashItem[], now: number): { kept: TrashItem[]; expired: TrashItem[] } {
  const kept: TrashItem[] = [];
  const expired: TrashItem[] = [];
  for (const it of items) {
    if (now - it.deletedAt >= TRASH_MS) expired.push(it);
    else kept.push(it);
  }
  return { kept, expired };
}

/** Claves de IndexedDB (projects/versions/layouts) asociadas a un elemento de la papelera. */
export function keysOfTrashItem(item: TrashItem): string[] {
  return item.kind === 'file' ? [item.file.clave] : item.workspace.archivos.map((f) => f.clave);
}

/** Días restantes antes del borrado automático (al menos 1 mientras siga vigente). */
export function daysLeft(item: TrashItem, now: number): number {
  return Math.max(1, Math.ceil((TRASH_MS - (now - item.deletedAt)) / (24 * 60 * 60 * 1000)));
}

export function loadTrash(store: Pick<Storage, 'getItem'> = localStorage): TrashItem[] {
  try {
    const raw = store.getItem(TRASH_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is TrashItem =>
        !!x &&
        typeof x === 'object' &&
        typeof (x as TrashItem).id === 'string' &&
        typeof (x as TrashItem).deletedAt === 'number' &&
        ((x as TrashItem).kind === 'file' || (x as TrashItem).kind === 'workspace'),
    );
  } catch {
    return [];
  }
}

export function saveTrash(items: readonly TrashItem[], store: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    if (items.length) store.setItem(TRASH_KEY, JSON.stringify(items));
    else store.removeItem(TRASH_KEY);
  } catch {
    // Sin espacio: vale solo en esta sesión.
  }
}
