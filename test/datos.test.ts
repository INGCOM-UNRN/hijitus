/** «Borrar todos mis datos» (M50), con dependencias falsas. */
import { describe, expect, it } from 'vitest';
import { eraseAll, type EraseDeps } from '../src/app/datos.js';

function fakes(dbs: string[] | null, blocked = false) {
  const log: string[] = [];
  const deps: EraseDeps = {
    indexedDB: {
      deleteDatabase(name: string) {
        log.push(`db:${name}`);
        const r = {} as IDBOpenDBRequest;
        queueMicrotask(() => {
          if (blocked) (r.onblocked as () => void)?.();
          (r.onsuccess as () => void)?.();
        });
        return r;
      },
      ...(dbs ? { databases: async () => dbs.map((name) => ({ name })) } : {}),
    },
    caches: { keys: async () => ['a', 'b'], delete: async (k: string) => {
      log.push(`cache:${k}`);
      return true;
    } },
    serviceWorker: { getRegistrations: async () => [{ unregister: async () => {
      log.push('sw');
      return true;
    } }] },
    localStorage: { clear: () => void log.push('local') },
    sessionStorage: { clear: () => void log.push('session') },
  };
  return { deps, log };
}

describe('eraseAll', () => {
  it('borra las bases del origen, la caché, el Service Worker y, al final, el almacenamiento web', async () => {
    const { deps, log } = fakes(['hijitus', 'otra']);
    await eraseAll(deps);
    expect(log).toEqual(['db:hijitus', 'db:otra', 'cache:a', 'cache:b', 'sw', 'local', 'session']);
  });

  it('sin `databases()` borra la base de hijitus', async () => {
    const { deps, log } = fakes(null);
    await eraseAll(deps);
    expect(log.filter((l) => l.startsWith('db:'))).toEqual(['db:hijitus']);
  });

  it('avisa si otra pestaña retiene la base', async () => {
    const { deps } = fakes(['hijitus'], true);
    let avisos = 0;
    await eraseAll(deps, () => avisos++);
    expect(avisos).toBe(1);
  });
});
