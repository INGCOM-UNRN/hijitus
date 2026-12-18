import { describe, expect, it } from 'vitest';
import { daysLeft, keysOfTrashItem, loadTrash, saveTrash, splitExpired, TRASH_KEY, TRASH_MS, type TrashItem } from '../src/app/papelera.js';
import { addFile, legacyWorkspace } from '../src/app/project.js';

describe('papelera (M90)', () => {
  const ws = addFile(legacyWorkspace(1), 'b.py').ws;
  const fItem = (deletedAt: number): TrashItem => ({
    kind: 'file',
    id: 't1',
    workspaceId: ws.id,
    workspaceName: ws.nombre,
    file: ws.archivos[1]!,
    deletedAt,
  });
  const wItem = (deletedAt: number): TrashItem => ({
    kind: 'workspace',
    id: 't2',
    workspace: ws,
    deletedAt,
  });

  it('separa los vencidos a los 30 días y calcula días restantes', () => {
    const now = 1_700_000_000_000;
    const reciente = fItem(now - 5 * 24 * 60 * 60 * 1000);
    const vencido = wItem(now - TRASH_MS - 1000);
    const { kept, expired } = splitExpired([reciente, vencido], now);
    expect(kept).toEqual([reciente]);
    expect(expired).toEqual([vencido]);
    expect(daysLeft(reciente, now)).toBe(25);
  });

  it('devuelve las claves de IndexedDB de un archivo o de un proyecto', () => {
    expect(keysOfTrashItem(fItem(0))).toEqual([ws.archivos[1]!.clave]);
    expect(keysOfTrashItem(wItem(0))).toEqual(ws.archivos.map((f) => f.clave));
  });

  it('guarda y carga en storage, y queda vacía tras limpiar', () => {
    const map = new Map<string, string>();
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
    const items = [fItem(100), wItem(200)];
    saveTrash(items, store);
    expect(map.has(TRASH_KEY)).toBe(true);
    expect(loadTrash(store)).toEqual(items);
    saveTrash([], store);
    expect(map.has(TRASH_KEY)).toBe(false);
    expect(loadTrash(store)).toEqual([]);
  });
});
