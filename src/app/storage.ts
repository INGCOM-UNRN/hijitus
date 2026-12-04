/**
 * Persistencia local en IndexedDB (SPEC §2.6, §3.1, §6.2): el texto del
 * proyecto, un historial de versiones con tope, y el layout del lienzo.
 * El layout nunca va en el `.py`.
 */

const DB_NAME = 'hijitus';
const DB_VERSION = 1;
export const MAX_VERSIONS = 50;

export interface Layout {
  /** Posición de cada pila, por su clave estable (ver `stackKeys`). */
  positions: Record<string, { x: number; y: number }>;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class Storage {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<Storage> {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('projects');
      db.createObjectStore('layouts');
      const v = db.createObjectStore('versions', { autoIncrement: true });
      v.createIndex('project', 'project');
    };
    const db = await req(r);
    // Pedido de almacenamiento persistente al navegador (§6.2), best-effort.
    void navigator.storage?.persist?.();
    return new Storage(db);
  }

  async loadText(project: string): Promise<string | null> {
    return (await this.loadProject(project))?.text ?? null;
  }

  /** Texto y marca de "archivo externo" (de terceros: se ejecuta aislado, §5). */
  async loadProject(project: string): Promise<{ text: string; external: boolean; consigna: string; consignaUrl: string } | null> {
    const tx = this.db.transaction('projects');
    const v = (await req(tx.objectStore('projects').get(project))) as
      | { text: string; external?: boolean; consigna?: string; consignaUrl?: string }
      | undefined;
    return v ? { text: v.text, external: v.external === true, consigna: v.consigna ?? '', consignaUrl: v.consignaUrl ?? '' } : null;
  }

  /**
   * Guarda el texto. Si se alcanza la cuota de IndexedDB, poda el historial
   * más viejo (LRU) y reintenta (§6.2); devuelve cuántas versiones se podaron.
   */
  async saveText(project: string, text: string, external = false, consigna = '', consignaUrl = ''): Promise<number> {
    for (let pruned = 0; ; ) {
      try {
        await this.saveOnce(project, text, external, consigna, consignaUrl);
        return pruned;
      } catch (e) {
        if ((e as DOMException | null)?.name !== 'QuotaExceededError') throw e;
        const n = await this.pruneOldest(project, 10);
        if (n === 0) throw e;
        pruned += n;
      }
    }
  }

  /** Borra las `count` versiones más viejas del historial; devuelve cuántas borró. */
  async pruneOldest(project: string, count: number): Promise<number> {
    const tx = this.db.transaction('versions', 'readwrite');
    const versions = tx.objectStore('versions');
    const keys = (await req(versions.index('project').getAllKeys(project))) as number[];
    // Siempre se conserva al menos la última versión.
    const victims = keys.slice(0, Math.max(0, Math.min(count, keys.length - 1)));
    for (const k of victims) versions.delete(k);
    await done(tx);
    return victims.length;
  }

  private async saveOnce(project: string, text: string, external: boolean, consigna: string, consignaUrl: string): Promise<void> {
    const tx = this.db.transaction(['projects', 'versions'], 'readwrite');
    // La consigna (y de dónde se descargó) va con el proyecto, no con cada versión del historial.
    tx.objectStore('projects').put({ text, external, consigna, consignaUrl, savedAt: Date.now() }, project);
    const versions = tx.objectStore('versions');
    const keys = (await req(versions.index('project').getAllKeys(project))) as number[];
    const last = keys.length ? ((await req(versions.get(keys[keys.length - 1]!))) as { text: string }) : null;
    if (last?.text !== text) {
      versions.add({ project, text, savedAt: Date.now() });
      // Poda: se conservan las últimas MAX_VERSIONS.
      for (const k of keys.slice(0, Math.max(0, keys.length + 1 - MAX_VERSIONS))) versions.delete(k);
    }
    await done(tx);
  }

  async versions(project: string): Promise<{ text: string; savedAt: number }[]> {
    const tx = this.db.transaction('versions');
    return (await req(tx.objectStore('versions').index('project').getAll(project))) as { text: string; savedAt: number }[];
  }

  async loadLayout(project: string): Promise<Layout | null> {
    const tx = this.db.transaction('layouts');
    return ((await req(tx.objectStore('layouts').get(project))) as Layout | undefined) ?? null;
  }

  async saveLayout(project: string, layout: Layout): Promise<void> {
    const tx = this.db.transaction('layouts', 'readwrite');
    tx.objectStore('layouts').put(layout, project);
    await done(tx);
  }
}
