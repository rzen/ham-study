import { validateStore } from './transfer';
import type { PoolId, PoolSession, Store } from './types';

export const STORAGE_KEY = 'ham-study:v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export const emptyStore = (): Store => ({ version: 1, pools: {} });

/** window.localStorage, or null where the browser refuses access. */
export function browserStorage(): StorageLike | null {
  try {
    const s = window.localStorage;
    s.getItem(STORAGE_KEY);
    return s;
  } catch {
    return null;
  }
}

/** Missing or corrupt data yields an empty store. */
export function loadStore(storage: StorageLike | null): Store {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const result = validateStore(JSON.parse(raw));
    return result.ok ? result.value : emptyStore();
  } catch {
    return emptyStore();
  }
}

/** Returns false when the data could not be written. */
export function writeStore(storage: StorageLike | null, store: Store): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/** Re-reads first so that other pools' progress is not overwritten. */
export function saveSession(storage: StorageLike | null, pool: PoolId, session: PoolSession): boolean {
  const store = loadStore(storage);
  store.pools[pool] = session;
  return writeStore(storage, store);
}
