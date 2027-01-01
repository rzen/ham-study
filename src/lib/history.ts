// Study history. First, wording for "when did I start", "how did the last
// practice go" and "how long ago". Then session history: copies of the progress an
// action is about to overwrite, kept in this browser so that it can be undone.
import { canonical, encodeBlob, getBlob, hashOf, type StorageLike } from './cas';
import { percent } from './exam';
import { tallies } from './merge';
import {
  META_KEY,
  PARTS,
  addEntry,
  joinTexts,
  readMeta,
  reconcileHistory,
  splitSession,
  writeMeta,
  type HistoryEntry,
  type MetaEntry,
  type Reason,
} from './storage';
import { POOL_IDS, type PoolId, type PoolSession, type PracticeRecord, type Store } from './types';

/** "today", "yesterday", otherwise a short date (with the year when asked or needed). */
export function dayLabel(iso: string, now = new Date(), year = false, locale?: string): string {
  const date = new Date(iso);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const ago = day(now) - day(date);
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  const withYear = year || date.getFullYear() !== now.getFullYear();
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
}

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago". */
export function ago(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  const text = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return text(minutes, 'minute');
  const day = dayLabel(iso, now);
  if (day === 'today' || minutes < 6 * 60) return text(Math.floor(minutes / 60), 'hour');
  return day === 'yesterday' ? day : text(Math.max(2, Math.round(minutes / 1440)), 'day');
}

/** "0 KB", "under 1 KB", "212 KB", "1.3 MB"; in thousands, not 1,024s. */
export function sizeText(bytes: number): string {
  if (bytes === 0) return '0 KB';
  if (bytes < 1000) return 'under 1 KB';
  const kb = Math.round(bytes / 1000);
  return kb < 1000 ? `${kb} KB` : `${Number((bytes / 1_000_000).toFixed(1))} MB`;
}

/** A measured size: "about 212 KB". */
export const aboutSize = (bytes: number) => (bytes < 1000 ? '' : 'about ') + sizeText(bytes);

/** "18 of 25 correct (72%)", or "14 of 18 answered correct (78%) · 25 in run" when unfinished. */
export function practiceResult({ correct, answered, total }: PracticeRecord): string {
  const percent = `(${Math.round((correct / answered) * 100)}%)`;
  return answered >= total
    ? `${correct} of ${total} correct ${percent}`
    : `${correct} of ${answered} answered correct ${percent} · ${total} in run`;
}

/** "27 of 35, passed" */
export const testResult = ({ correct, total, toPass = 0 }: Pick<PracticeRecord, 'correct' | 'total' | 'toPass'>): string =>
  `${correct} of ${total}, ${correct >= toPass ? 'passed' : 'failed'}`;

/** "27 of 35 (77%)" */
export const scoreText = (correct: number, total: number): string => `${correct} of ${total} (${percent(correct, total)}%)`;

export const POOL_NAMES: Record<PoolId, string> = { technician: 'Technician', general: 'General', extra: 'Extra' };

const LABELS: Record<Reason, (detail: string) => string> = {
  replace: (file: string) => `Before replacing from ${file}`,
  restore: (file: string) => `Before restoring from ${file}`,
  merge: (file: string) => `Before merging ${file}`,
  reset: (pool: string) => `Before reset (${pool})`,
  history: (at: string) => `Before going back to ${Number.isNaN(Date.parse(at)) ? 'an earlier point' : clock(at)}`,
  undo: () => 'Before undo',
  flag: () => 'Before flagging missed questions',
  save: (file: string) => `Saved to file ${file}`,
};

export { MAX_ENTRIES, MAX_HISTORY_SIZE, type Counts, type HistoryEntry, type Reason } from './storage';

/** A copy of some pools' progress. */
export interface Snapshot {
  /** what restoring this puts back; other pools are left alone */
  scope: PoolId[];
  /** the pools in scope as they were; one that is missing had no session */
  store: Store;
}

/**
 * All the app knows about how restore points are kept. Every method is
 * asynchronous so that what is behind it can change.
 */
export interface HistoryStore {
  /** newest first */
  list(): Promise<HistoryEntry[]>;
  /**
   * Resolves once the snapshot is stored, with its id, or with null if it could
   * not be. A 'save' with the same progress as the newest entry gives that entry's id instead.
   */
  takeSnapshot(snapshot: Snapshot, why: { reason: Reason; detail?: string; at?: Date }): Promise<string | null>;
  /** Null if there is no such entry, or it is damaged; a damaged one is removed. */
  readSnapshot(id: string): Promise<Snapshot | null>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  /** Calls back when another tab changes the history. Returns the way to stop. */
  subscribe(onChange: () => void): () => void;
}

/** "Jan 3, 2027, 2:15 PM" */
export const clock = (iso: string, locale?: string) =>
  new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

export const reasonLabel = ({ reason, detail }: Pick<HistoryEntry, 'reason' | 'detail'>) => LABELS[reason](detail);

/** Two sessions that differ only in when the run last changed, or how long it took, are the same. */
const comparable = (s: PoolSession | undefined) => canonical(s ? { ...s, updatedAt: '', timer: undefined } : null);

/** The pools an action turning `before` into `after` overwrites. */
export const changedPools = (before: Store, after: Store): PoolId[] =>
  POOL_IDS.filter((id) => comparable(before.pools[id]) !== comparable(after.pools[id]));

/** The part of `store` an action is about to overwrite. */
export function snapshotOf(store: Store, scope: readonly PoolId[]): Snapshot {
  const copy: Store = { version: 1, pools: {} };
  for (const id of scope) if (store.pools[id]) copy.pools[id] = store.pools[id];
  return { scope: [...scope], store: copy };
}

/** `store` with the pools the snapshot covers put back as they were. */
export function applySnapshot(store: Store, { scope, store: from }: Snapshot): Store {
  const pools = { ...store.pools };
  for (const id of scope) {
    if (from.pools[id]) pools[id] = from.pools[id];
    else delete pools[id];
  }
  return { version: 1, pools };
}

// The backing store: blobs and meta entries, see storage.ts and docs/storage.md.

const MAX_DETAIL = 200;

/**
 * Alone among all tabs, where the browser has locks. Where it has none, what the
 * work does after its last wait still happens in one go.
 */
async function exclusive<T>(work: () => T | Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return work();
  let started = false;
  try {
    return await locks.request('ham-study:history', () => {
      started = true;
      return work();
    });
  } catch (e) {
    if (started) throw e;
    return work();
  }
}

/** Tidy the history once, on page load. */
export const tidyHistory = (storage: StorageLike | null): Promise<void> =>
  exclusive(() => {
    if (storage) reconcileHistory(storage);
  });

export function createHistoryStore(storage: StorageLike | null): HistoryStore {
  /** Change the list of entries, then tidy up what that leaves behind. */
  const change = (edit: (entries: MetaEntry[]) => MetaEntry[]) =>
    exclusive(() => {
      if (!storage) return;
      writeMeta(storage, edit(readMeta(storage)));
      reconcileHistory(storage);
    });

  return {
    list: async () => readMeta(storage).map(({ refs: _, ...entry }) => entry),

    async takeSnapshot(snapshot, { reason, detail = '', at = new Date() }) {
      const texts = new Map<string, string>();
      const entry: MetaEntry = {
        id: `${at.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        at: at.toISOString(),
        reason,
        detail: detail.slice(0, MAX_DETAIL),
        scope: snapshot.scope,
        counts: {},
        refs: {},
      };
      for (const pool of snapshot.scope) {
        const session = snapshot.store.pools[pool];
        if (!session) {
          entry.refs[pool] = null;
          continue;
        }
        const { got, followup, runs } = tallies(session);
        entry.counts[pool] = { got, followup, runs };
        const parts = splitSession(session);
        const hashes = { flags: hashOf(parts.flags), practice: hashOf(parts.practice), run: hashOf(parts.run) };
        for (const part of PARTS) texts.set(hashes[part], parts[part]);
        entry.refs[pool] = hashes;
      }
      // By content, not hashes: the run's timer has moved on since the last save.
      const last = reason === 'save' ? readMeta(storage)[0] : undefined;
      const saved = last && canonical(last.scope) === canonical(snapshot.scope) ? await this.readSnapshot(last.id) : null;
      const repeated = saved && !changedPools(saved.store, snapshot.store).length;
      return exclusive(async () => {
        if (!storage) return null;
        const encoded = await Promise.all([...texts].map(async ([hash, text]) => [hash, await encodeBlob(text)] as const));
        // No waiting from here on.
        const newest = readMeta(storage)[0];
        const id = repeated && newest?.id === last!.id ? newest.id : addEntry(storage, entry, new Map(encoded)) ? entry.id : null;
        reconcileHistory(storage);
        return id;
      });
    },

    async readSnapshot(id) {
      const entry = readMeta(storage).find((e) => e.id === id);
      if (!storage || !entry) return null;
      // All read at once, then unpacked.
      const sessions = await Promise.all(
        entry.scope.map(async (pool) => {
          const refs = entry.refs[pool];
          if (!refs) return undefined;
          const [flags, practice, run] = await Promise.all([refs.flags, refs.practice, refs.run].map((hash) => getBlob(storage, hash)));
          return flags && practice && run ? joinTexts(pool, { flags, practice, run }) : null;
        }),
      );
      if (sessions.includes(null)) {
        console.warn(`Restore point ${id} was damaged and is discarded.`);
        await this.remove(id);
        return null;
      }
      const store: Store = { version: 1, pools: {} };
      entry.scope.forEach((pool, i) => {
        if (sessions[i]) store.pools[pool] = sessions[i];
      });
      return { scope: entry.scope, store };
    },

    remove: (id) => change((entries) => entries.filter((e) => e.id !== id)),

    clear: () => change(() => []),

    subscribe(onChange) {
      const onStorage = (e: StorageEvent) => {
        if (e.key === META_KEY || e.key === null) onChange();
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}
