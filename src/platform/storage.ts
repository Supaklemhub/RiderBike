// RiderBike — stockage local persistant (IndexedDB) et test de durée de vie.
// SPDX-License-Identifier: AGPL-3.0-or-later

const DB = 'riderbike';
const STORE = 'meta';

/** Magasins : meta (divers), rides (sorties terminées), current (sortie en cours, pour la reprise). */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of [STORE, 'rides', 'current']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function metaGet<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function metaSet(key: string, value: unknown): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface StorageReport {
  persisted: boolean | 'non pris en charge';
  usageMo?: number;
  quotaMo?: number;
  firstVisit?: number;
  previousVisit?: number;
  visits: number;
}

/** Note la visite et renvoie l'état du stockage. */
export async function recordVisit(): Promise<StorageReport> {
  const now = Date.now();
  let firstVisit: number | undefined;
  let previousVisit: number | undefined;
  let visits = 0;
  try {
    firstVisit = await metaGet<number>('firstVisit');
    previousVisit = await metaGet<number>('lastVisit');
    visits = ((await metaGet<number>('visits')) ?? 0) + 1;
    if (!firstVisit) {
      firstVisit = now;
      await metaSet('firstVisit', now);
    }
    await metaSet('lastVisit', now);
    await metaSet('visits', visits);
  } catch {
    /* IndexedDB indisponible */
  }
  let persisted: StorageReport['persisted'] = 'non pris en charge';
  let usageMo: number | undefined;
  let quotaMo: number | undefined;
  if (navigator.storage?.persisted) persisted = await navigator.storage.persisted();
  if (navigator.storage?.estimate) {
    const e = await navigator.storage.estimate();
    usageMo = (e.usage ?? 0) / 1e6;
    quotaMo = (e.quota ?? 0) / 1e6;
  }
  return { persisted, usageMo, quotaMo, firstVisit, previousVisit, visits };
}

export async function requestPersist(): Promise<boolean | 'non pris en charge'> {
  if (!navigator.storage?.persist) return 'non pris en charge';
  return navigator.storage.persist();
}

export async function idbPut(store: 'rides' | 'current' | 'meta', key: string, value: unknown): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbGet<T>(store: 'rides' | 'current' | 'meta', key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function idbDelete(store: 'rides' | 'current' | 'meta', key: string): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbAll<T>(store: 'rides' | 'current' | 'meta'): Promise<T[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}
