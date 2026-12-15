/** Pedido de almacenamiento persistente (M49). */
import { describe, expect, it } from 'vitest';
import { PERSIST_KEY, requestPersistence, storageStatus } from '../src/app/storage.js';

function flags() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('requestPersistence', () => {
  it('pide una sola vez y guarda la respuesta', async () => {
    let calls = 0;
    const api = {
      persist: async () => {
        calls++;
        return true;
      },
    };
    const f = flags();
    expect(await requestPersistence(api, f)).toBe('concedido');
    expect(await requestPersistence(api, f)).toBeNull();
    expect(calls).toBe(1);
    expect(f.m.get(PERSIST_KEY)).toBe('concedido');
  });

  it('si el navegador no responde, no lo vuelve a pedir (Firefox pregunta)', async () => {
    let calls = 0;
    const api = {
      persist: () => {
        calls++;
        return new Promise<boolean>(() => {});
      },
    };
    const f = flags();
    void requestPersistence(api, f);
    expect(await requestPersistence(api, f)).toBeNull();
    expect(calls).toBe(1);
    expect(f.m.get(PERSIST_KEY)).toBe('pedido');
  });

  it('un rechazo o un error no se propagan', async () => {
    expect(await requestPersistence({ persist: async () => false }, flags())).toBe('rechazado');
    expect(await requestPersistence({ persist: () => Promise.reject(new Error('x')) }, flags())).toBe('rechazado');
  });

  it('sin la API no falla', async () => {
    expect(await requestPersistence(undefined, flags())).toBe('sin-soporte');
    expect(await requestPersistence({} as never, flags())).toBe('sin-soporte');
  });

  it('storageStatus tolera que falte la API', async () => {
    expect(await storageStatus(undefined)).toEqual({ persisted: null, usage: null, quota: null });
    expect(await storageStatus({ persisted: async () => true, estimate: async () => ({ usage: 10, quota: 100 }) })).toEqual({
      persisted: true,
      usage: 10,
      quota: 100,
    });
  });
});
