import { ensureSeed, reconcile } from './session';
import { validateStore } from './transfer';
import type { PoolId, PoolSession, Question, Store } from './types';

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

/**
 * The stored session for a pool, ready to use. One saved without a seed is given
 * one and written back at once, so that its option order holds from then on.
 * `unsaved` is true if that write failed.
 */
export function openSession(storage: StorageLike | null, pool: PoolId, questions: readonly Question[]) {
  const stored = loadStore(storage).pools[pool];
  if (!stored) return undefined;
  const session = ensureSeed(reconcile(stored, questions));
  const unsaved = stored.seed === undefined && !saveSession(storage, pool, session);
  return { session, unsaved };
}
