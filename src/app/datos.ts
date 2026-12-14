/**
 * «Borrar todos mis datos» (M50): todo lo que hijitus guarda en este
 * navegador, para este origen. Después de borrar hay que recargar: la página
 * arranca como en la primera visita.
 *
 * Las dependencias se inyectan para probarlo en Node; por defecto son las del
 * navegador.
 */

export interface EraseDeps {
  indexedDB: Pick<IDBFactory, 'deleteDatabase'> & { databases?: () => Promise<{ name?: string }[]> };
  caches?: Pick<CacheStorage, 'keys' | 'delete'>;
  serviceWorker?: { getRegistrations(): Promise<readonly { unregister(): Promise<boolean> }[]> };
  localStorage: Pick<Storage, 'clear'>;
  sessionStorage: Pick<Storage, 'clear'>;
}

/** Base de datos de hijitus, si el navegador no sabe listar las del origen. */
const KNOWN_DBS = ['hijitus'];

function deleteDb(f: EraseDeps['indexedDB'], name: string, onBlocked: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const r = f.deleteDatabase(name);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    // Otra pestaña la tiene abierta: se resuelve cuando la suelte (`onversionchange`).
    r.onblocked = onBlocked;
  });
}

/**
 * Borra IndexedDB, la caché y el registro del Service Worker, `localStorage`
 * y `sessionStorage`. El llamador cierra antes su conexión a la base y deja de
 * guardar. `onBlocked` avisa que otra pestaña retiene la base.
 */
export async function eraseAll(deps: EraseDeps = browserDeps(), onBlocked: () => void = () => {}): Promise<void> {
  const listed = deps.indexedDB.databases ? await deps.indexedDB.databases().catch(() => []) : [];
  const names = new Set([...KNOWN_DBS, ...listed.map((d) => d.name).filter((n): n is string => !!n)]);
  for (const n of names) await deleteDb(deps.indexedDB, n, onBlocked);
  if (deps.caches) for (const k of await deps.caches.keys()) await deps.caches.delete(k);
  if (deps.serviceWorker) for (const r of await deps.serviceWorker.getRegistrations()) await r.unregister();
  // Al final: hasta acá, algo de la página todavía podría escribir una preferencia.
  deps.localStorage.clear();
  deps.sessionStorage.clear();
}

function browserDeps(): EraseDeps {
  const d: EraseDeps = { indexedDB, localStorage, sessionStorage };
  if (typeof caches !== 'undefined') d.caches = caches;
  if ('serviceWorker' in navigator) d.serviceWorker = navigator.serviceWorker;
  return d;
}
