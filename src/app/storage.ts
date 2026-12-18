/**
 * Persistencia local en IndexedDB (SPEC §2.6, §3.1, §6.2).
 *
 * - `workspaces`: los proyectos (nombre, archivos y archivo activo; ver `project.ts`).
 * - `projects`: el texto de cada archivo, por su clave (el nombre del almacén
 *   es de cuando había un solo archivo).
 * - `versions`: historial con tope, por clave de archivo.
 * - `layouts`: posiciones de las pilas del lienzo, por clave de archivo. El
 *   layout nunca va en el `.py`.
 */
import { isWorkspace, type Workspace } from './project.js';

const DB_NAME = 'hijitus';
const DB_VERSION = 3;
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

/** Marca de que ya se pidió el almacenamiento persistente (M49), con la respuesta. */
export const PERSIST_KEY = 'hijitus-persistencia';

export type PersistAnswer = 'concedido' | 'rechazado' | 'sin-soporte';
/** Valor de la marca mientras el navegador no respondió (Firefox lo pregunta y puede quedar sin respuesta). */
const ASKED = 'pedido';

/**
 * Pide al navegador que no borre los datos para liberar espacio (§6.2, M49).
 * Se pide una sola vez por navegador, después del primer guardado: Firefox lo
 * pregunta con un aviso, y repetirlo en cada visita molesta. Nunca falla.
 * Devuelve la respuesta, o `null` si ya se había pedido.
 */
export async function requestPersistence(
  api: Pick<StorageManager, 'persist'> | undefined = globalThis.navigator?.storage,
  flags: Pick<globalThis.Storage, 'getItem' | 'setItem'> = localStorage,
): Promise<PersistAnswer | null> {
  if (flags.getItem(PERSIST_KEY) !== null) return null;
  // La marca va antes de esperar: si la pregunta queda abierta, no se repite.
  flags.setItem(PERSIST_KEY, ASKED);
  let answer: PersistAnswer = 'sin-soporte';
  if (typeof api?.persist === 'function') answer = (await api.persist().catch(() => false)) ? 'concedido' : 'rechazado';
  flags.setItem(PERSIST_KEY, answer);
  return answer;
}

/** Lo que el navegador dice hoy del almacenamiento de hijitus, para la ayuda. */
export async function storageStatus(
  api: Pick<StorageManager, 'persisted' | 'estimate'> | undefined = globalThis.navigator?.storage,
): Promise<{ persisted: boolean | null; usage: number | null; quota: number | null }> {
  const persisted = typeof api?.persisted === 'function' ? await api.persisted().catch(() => null) : null;
  const est = typeof api?.estimate === 'function' ? await api.estimate().catch(() => null) : null;
  return { persisted, usage: est?.usage ?? null, quota: est?.quota ?? null };
}

export class Storage {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<Storage> {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = (e) => {
      const db = r.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('projects');
        db.createObjectStore('layouts');
        const v = db.createObjectStore('versions', { autoIncrement: true });
        v.createIndex('project', 'project');
      }
      // v2: proyectos con varios archivos. Lo guardado en v1 queda donde estaba:
      // el primer proyecto usa su clave (`LEGACY_KEY`) para `programa.py`.
      if (e.oldVersion < 2) db.createObjectStore('workspaces', { keyPath: 'id' });
      // v3: notas, pasajes resaltados y marcadores del Apunte (M193, M194).
      if (e.oldVersion < 3) db.createObjectStore('apunte_study');
    };
    const db = await req(r);
    // Otra pestaña quiere borrar la base («Borrar todos mis datos», M50): se suelta.
    db.onversionchange = () => db.close();
    return new Storage(db);
  }

  /** Cierra la conexión (antes de borrar la base). */
  close() {
    this.db.close();
  }

  /** Los proyectos guardados, del abierto más recientemente al más viejo. Descarta registros dañados. */
  async listWorkspaces(): Promise<Workspace[]> {
    const tx = this.db.transaction('workspaces');
    const all = (await req(tx.objectStore('workspaces').getAll())) as unknown[];
    return all.filter(isWorkspace).sort((a, b) => b.abierto - a.abierto);
  }

  async saveWorkspace(ws: Workspace): Promise<void> {
    const tx = this.db.transaction('workspaces', 'readwrite');
    tx.objectStore('workspaces').put(ws);
    await done(tx);
  }

  /** Borra el proyecto y los datos de todos sus archivos. */
  async deleteWorkspace(ws: Workspace): Promise<void> {
    for (const f of ws.archivos) await this.deleteFile(f.clave);
    await this.removeWorkspaceRecord(ws.id);
  }

  /** M90: saca el proyecto de la lista de proyectos sin borrar los archivos (van a la papelera). */
  async removeWorkspaceRecord(id: string): Promise<void> {
    const tx = this.db.transaction('workspaces', 'readwrite');
    tx.objectStore('workspaces').delete(id);
    await done(tx);
  }

  /** Borra el texto, el historial y el layout de un archivo. */
  async deleteFile(clave: string): Promise<void> {
    const tx = this.db.transaction(['projects', 'versions', 'layouts'], 'readwrite');
    tx.objectStore('projects').delete(clave);
    tx.objectStore('layouts').delete(clave);
    const versions = tx.objectStore('versions');
    for (const k of (await req(versions.index('project').getAllKeys(clave))) as number[]) versions.delete(k);
    await done(tx);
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

  /** Datos de estudio del Apunte (notas, resaltados y marcadores: M193, M194). */
  async loadApunteStudy<T>(key: string): Promise<T | null> {
    const tx = this.db.transaction('apunte_study');
    return ((await req(tx.objectStore('apunte_study').get(key))) as T | undefined) ?? null;
  }

  async saveApunteStudy<T>(key: string, value: T): Promise<void> {
    const tx = this.db.transaction('apunte_study', 'readwrite');
    tx.objectStore('apunte_study').put(value, key);
    await done(tx);
  }
}
