// What is in localStorage, and the only module besides cas.ts that touches the
// session there. Layout and rules: docs/storage.md.
import { CAS_PREFIX, blobSize, canonical, isHash, putBlob, storedSize, sweep, type StorageLike } from './cas';
import { isSuperset, mergeSessions } from './merge';
import { ensureSeed, newSession, reconcile } from './session';
import { validateStore } from './transfer';
import { POOL_IDS, type PoolId, type PoolSession, type Question, type Store } from './types';

export type { StorageLike };

/** The whole session in one entry, until storage was split up. */
export const LEGACY_KEY = 'ham-study:v1';
/** Where such an entry is put if it cannot be read, rather than thrown away. */
export const UNREADABLE_KEY = 'ham-study:v1:unreadable';
/** Restore points in one entry; never released. */
const LEGACY_HISTORY_KEY = 'ham-study:history:v1';
export const META_KEY = 'ham-study:meta';
export const WORK_PREFIX = 'ham-study:work:';

/** In the order they are written: see `splitSession`. */
export const PARTS = ['practice', 'flags', 'run'] as const;
export type Part = (typeof PARTS)[number];
export const workKey = (pool: PoolId, part: Part) => `${WORK_PREFIX}${pool}:${part}`;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export const emptyStore = (): Store => ({ version: 1, pools: {} });

/** window.localStorage in today's layout, or null where the browser refuses access. */
export function browserStorage(): StorageLike | null {
  try {
    const s = window.localStorage;
    migrate(s);
    return s;
  } catch {
    return null;
  }
}

// ---- A session in parts ----

type RunMarks = { [key in 'runId' | 'startedAt' | 'order' | 'scope']?: unknown };
const sameRun = (a: RunMarks, b: RunMarks) =>
  a.runId === b.runId && a.startedAt === b.startedAt && a.order === b.order && a.scope === b.scope;

/**
 * A pool's session as the text of its three entries. The record of the run in
 * progress goes with the run, so that an answer writes only that; it moves to the
 * practice history when the next run starts. Practice is therefore written before
 * the run: cut off in between, the record is in both, and joining drops one.
 */
export function splitSession(s: PoolSession): Record<Part, string> {
  const { flags, startedAt, practice, runLog, ...run } = s;
  const at = practice.findIndex((r) => r.runId === s.runId);
  const record = practice[at];
  const others = record ? practice.filter((r) => !sameRun(r, record)) : practice;
  return {
    flags: canonical({ flags, startedAt }),
    practice: canonical({ practice: others, runLog }),
    // Its place among the others, where it is not simply the latest.
    run: canonical({ ...run, record, recordAt: record && at < others.length ? at : undefined }),
  };
}

type RawParts = Partial<Record<Part, unknown>>;

const BLANK_RUN = {
  mode: 'study', order: 'sequential', scope: null, filter: 'all', queue: [], index: 0, runAnswered: [], answers: {},
  runId: 0, updatedAt: new Date(0).toISOString(),
};

function joinParts(pool: PoolId, parts: RawParts): PoolSession | null {
  const { record, recordAt, ...run } = isObj(parts.run) ? parts.run : { ...BLANK_RUN, record: undefined, recordAt: undefined };
  const { flags, startedAt } = isObj(parts.flags) ? parts.flags : { flags: {}, startedAt: undefined };
  const { runLog } = isObj(parts.practice) ? parts.practice : { runLog: undefined };
  let practice: unknown = isObj(parts.practice) ? parts.practice.practice : [];
  if (isObj(record) && Array.isArray(practice)) {
    practice = practice.filter((r) => !(isObj(r) && sameRun(r, record)));
    (practice as unknown[]).splice(typeof recordAt === 'number' ? recordAt : Infinity, 0, record);
  }
  const valid = validateStore({ version: 1, pools: { [pool]: { ...run, flags, startedAt, practice, runLog } } });
  return valid.ok ? valid.value.pools[pool]! : null;
}

/** A pool's session from the text of its parts; null unless all three are sound. */
export function joinTexts(pool: PoolId, texts: Record<Part, string>): PoolSession | null {
  try {
    return joinParts(pool, { flags: JSON.parse(texts.flags), practice: JSON.parse(texts.practice), run: JSON.parse(texts.run) });
  } catch {
    return null;
  }
}

/** The pool as stored in parts. `hasRun` is false if the run was missing or damaged, and stands blank. */
function readWork(storage: StorageLike, pool: PoolId): { session: PoolSession; hasRun: boolean } | undefined {
  const raw: RawParts = {};
  for (const part of PARTS) {
    const text = storage.getItem(workKey(pool, part));
    if (text === null) continue;
    try {
      raw[part] = JSON.parse(text);
    } catch {
      console.warn(`${workKey(pool, part)} is not readable; treated as missing.`);
    }
  }
  if (!Object.keys(raw).length) return undefined;
  const whole = joinParts(pool, raw);
  if (whole) return { session: whole, hasRun: isObj(raw.run) };
  // One is damaged: keep the others.
  const sound: RawParts = {};
  for (const part of PARTS) if (raw[part] !== undefined && joinParts(pool, { [part]: raw[part] })) sound[part] = raw[part];
  console.warn(`Saved ${pool} progress was damaged; kept: ${Object.keys(sound).join(', ') || 'nothing'}.`);
  const session = joinParts(pool, sound);
  return session && Object.keys(sound).length ? { session, hasRun: isObj(sound.run) } : undefined;
}

// ---- Working entries ----

function readLegacy(storage: StorageLike): Store | null {
  const raw = storage.getItem(LEGACY_KEY);
  if (raw === null) return null;
  try {
    const result = validateStore(JSON.parse(raw));
    return result.ok ? result.value : null;
  } catch {
    return null;
  }
}

function read(storage: StorageLike | null, pool: PoolId): ReturnType<typeof readWork> {
  if (!storage) return undefined;
  try {
    const work = readWork(storage, pool);
    if (work?.hasRun) return work;
    // Only if moving to the new layout did not finish.
    const legacy = readLegacy(storage)?.pools[pool];
    return legacy ? { session: legacy, hasRun: true } : work;
  } catch {
    return undefined;
  }
}

/** One pool's saved session, if there is one. */
export const loadSession = (storage: StorageLike | null, pool: PoolId): PoolSession | undefined => read(storage, pool)?.session;

/** Every pool's; missing or corrupt data yields nothing. */
export function loadStore(storage: StorageLike | null): Store {
  const store = emptyStore();
  for (const pool of POOL_IDS) {
    const session = loadSession(storage, pool);
    if (session) store.pools[pool] = session;
  }
  return store;
}

type Change = [key: string, text: string | null];

/** Make the changes that are changes. All or, when storage is full, none: false. */
function writeAll(storage: StorageLike, changes: readonly Change[]): boolean {
  const done: Change[] = [];
  const put = ([key, text]: Change) => (text === null ? storage.removeItem(key) : storage.setItem(key, text));
  try {
    for (const [key, text] of changes) {
      const old = storage.getItem(key);
      if (old === text) continue;
      put([key, text]);
      done.push([key, old]);
    }
    return true;
  } catch {
    try {
      done.reverse().forEach(put);
    } catch {
      // Nothing more to be done; the caller reports the failure.
    }
    return false;
  }
}

const sessionChanges = (pool: PoolId, session: PoolSession): Change[] => {
  const texts = splitSession(session);
  return PARTS.map((part) => [workKey(pool, part), texts[part]]);
};

const writeWork = (storage: StorageLike | null, changes: readonly Change[]) =>
  !!storage && withRoom(storage, () => writeAll(storage, changes));

/** Replace every pool. Returns false when the data could not be written. */
export function writeStore(storage: StorageLike | null, store: Store): boolean {
  return writeWork(storage, [
    ...POOL_IDS.flatMap((pool): Change[] => (store.pools[pool] ? sessionChanges(pool, store.pools[pool]) : [])),
    ...POOL_IDS.flatMap((pool): Change[] => (store.pools[pool] ? [] : PARTS.map((part) => [workKey(pool, part), null]))),
    [LEGACY_KEY, null],
  ]);
}

/** Write one pool, and of that only the parts that changed. */
export const saveSession = (storage: StorageLike | null, pool: PoolId, session: PoolSession): boolean =>
  writeWork(storage, sessionChanges(pool, session));

/**
 * The stored session for a pool, ready to use. One saved without a seed is given
 * one and written back at once, so that its option order holds from then on.
 * `unsaved` is true if that write failed.
 */
export function openSession(storage: StorageLike | null, pool: PoolId, questions: readonly Question[]) {
  const stored = read(storage, pool);
  if (!stored) return undefined;
  const { flags, practice, runLog, startedAt } = stored.session;
  const usable: PoolSession = stored.hasRun
    ? stored.session
    : {
        ...newSession(questions),
        flags,
        practice,
        ...(runLog === undefined ? {} : { runLog }),
        ...(startedAt === undefined ? {} : { startedAt }),
        runId: Math.max(-1, ...practice.map((r) => r.runId)) + 1,
      };
  const session = ensureSeed(reconcile(usable, questions));
  const unsaved = usable.seed === undefined && !saveSession(storage, pool, session);
  return { session, unsaved };
}

/** Calls back when another tab changes the pool's session. Returns the way to stop. */
export function watchSession(pool: PoolId, onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(`${WORK_PREFIX}${pool}:`)) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

// ---- Meta: the restore points, and through them the blobs in use ----

export const MAX_ENTRIES = 20;
/**
 * Characters of the blobs in use, as stored, keys included. Browsers allow about
 * 5 million in all, or half that if they count two bytes for each, and the working
 * entries need up to 400,000.
 */
export const MAX_HISTORY_SIZE = 750_000;

export const REASONS = ['replace', 'restore', 'merge', 'reset', 'history', 'undo', 'save', 'flag'] as const;
export type Reason = (typeof REASONS)[number];
export interface Counts { got: number; followup: number; runs: number }

/** A restore point as listed. */
export interface HistoryEntry {
  id: string;
  at: string;
  reason: Reason;
  /** the file name, pool name or time that completes the label */
  detail: string;
  scope: PoolId[];
  /** a pool in scope that had no session has none */
  counts: Partial<Record<PoolId, Counts>>;
}

/** The blobs of each pool in scope; null for a pool that had no session. */
export type Refs = Partial<Record<PoolId, Record<Part, string> | null>>;
export interface MetaEntry extends HistoryEntry { refs: Refs }

const refsOf = (entry: MetaEntry) => Object.values(entry.refs).flatMap((parts) => (parts ? Object.values(parts) : []));
const allRefs = (entries: readonly MetaEntry[]) => new Set(entries.flatMap(refsOf));

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function readEntry(v: unknown): MetaEntry | undefined {
  if (!isObj(v) || !isObj(v.counts) || !isObj(v.refs)) return undefined;
  const { id, at, reason, detail, scope } = v;
  if (![id, at, detail].every((x) => typeof x === 'string') || Number.isNaN(Date.parse(at as string))) return undefined;
  if (!REASONS.includes(reason as Reason)) return undefined;
  if (!Array.isArray(scope) || !scope.every((p) => POOL_IDS.includes(p as PoolId))) return undefined;
  const counts: HistoryEntry['counts'] = {};
  const refs: Refs = {};
  for (const pool of scope as PoolId[]) {
    const [c, r] = [v.counts[pool], v.refs[pool]];
    if (r === null) {
      refs[pool] = null;
      continue;
    }
    if (!isObj(r) || !isHash(r.flags) || !isHash(r.practice) || !isHash(r.run)) return undefined;
    if (!isObj(c) || !isCount(c.got) || !isCount(c.followup) || !isCount(c.runs)) return undefined;
    refs[pool] = { flags: r.flags, practice: r.practice, run: r.run };
    counts[pool] = { got: c.got, followup: c.followup, runs: c.runs };
  }
  return { id, at, reason, detail, scope, counts, refs } as MetaEntry;
}

export function writeMeta(storage: StorageLike, history: readonly MetaEntry[]): boolean {
  try {
    storage.setItem(META_KEY, JSON.stringify({ v: 1, history }));
    return true;
  } catch {
    return false;
  }
}

/** The restore points, newest first. Unreadable ones are discarded. */
export function readMeta(storage: StorageLike | null): MetaEntry[] {
  let raw: string | null | undefined;
  try {
    raw = storage?.getItem(META_KEY);
  } catch {
    return [];
  }
  if (!storage || !raw) return [];
  let entries: MetaEntry[] = [];
  let bad = true;
  try {
    const root: unknown = JSON.parse(raw);
    if (isObj(root) && root.v === 1 && Array.isArray(root.history)) {
      entries = root.history.flatMap((e) => readEntry(e) ?? []);
      bad = entries.length < root.history.length;
    }
  } catch {
    // Not JSON: discarded below.
  }
  if (bad) {
    console.warn(`Session history was damaged; ${entries.length} restore points could be read and the rest is discarded.`);
    writeMeta(storage, entries);
  }
  return entries;
}

/** As many of the newest as the limits allow; a blob that several share counts once. */
export function withinLimits(
  entries: readonly MetaEntry[],
  sizeOf: (hash: string) => number,
  maxEntries = MAX_ENTRIES,
  maxSize = MAX_HISTORY_SIZE,
): MetaEntry[] {
  const counted = new Set<string>();
  let size = 0;
  const kept: MetaEntry[] = [];
  for (const entry of entries.slice(0, maxEntries)) {
    for (const hash of refsOf(entry)) {
      if (counted.has(hash)) continue;
      counted.add(hash);
      size += sizeOf(hash);
    }
    if (size > maxSize) break;
    kept.push(entry);
  }
  return kept;
}

/** Delete the blobs that the stored meta does not refer to. */
const sweepOrphans = (storage: StorageLike) => sweep(storage, () => allRefs(readMeta(storage)));

/**
 * Put the history in order: drop restore points with missing blobs or over the
 * limits, then the blobs nothing refers to. Repeating it, or being cut off
 * anywhere in it, does no harm.
 */
export function reconcileHistory(storage: StorageLike): void {
  try {
    const entries = readMeta(storage);
    const whole = entries.filter((e) => refsOf(e).every((hash) => storedSize(storage, hash) !== null));
    if (whole.length < entries.length) console.warn(`${entries.length - whole.length} restore points had lost their data and are discarded.`);
    const kept = withinLimits(whole, (hash) => storedSize(storage, hash) ?? 0);
    if (kept.length < entries.length) writeMeta(storage, kept);
    sweepOrphans(storage);
  } catch {
    // Left for the next time.
  }
}

/**
 * Do something that may not fit. If it does not, give up what nothing refers to,
 * then restore points from the oldest, until it does. If it never does, the
 * history is put back and the answer is false.
 */
function withRoom(storage: StorageLike, attempt: () => boolean): boolean {
  if (attempt()) return true;
  try {
    const before = readMeta(storage);
    if (sweepOrphans(storage) && attempt()) return true;
    const blobs = [...allRefs(before)].map((hash) => [hash, storage.getItem(CAS_PREFIX + hash)] as const);
    for (let left = before.slice(0, -1); left.length < before.length; left = left.slice(0, -1)) {
      if (!writeMeta(storage, left)) break;
      sweepOrphans(storage);
      if (attempt()) return true;
      if (!left.length) break;
    }
    sweepOrphans(storage);
    for (const [hash, stored] of blobs) if (stored !== null) putBlob(storage, hash, stored);
    if (before.length) writeMeta(storage, before);
  } catch {
    // Storage refuses everything; there is no room to be made.
  }
  return false;
}

/**
 * Commit a restore point: its blobs, encoded, first, then the meta entry that makes
 * them count. Older ones give way to it. False if it cannot be kept, with nothing changed.
 */
export function addEntry(storage: StorageLike, entry: MetaEntry, blobs: ReadonlyMap<string, string>): boolean {
  const sizeOf = (hash: string) => (blobs.has(hash) ? blobSize(blobs.get(hash)!) : (storedSize(storage, hash) ?? 0));
  if (!withinLimits([entry], sizeOf).length) return false;
  const putAll = () => blobs.forEach((stored, hash) => putBlob(storage, hash, stored));
  return withRoom(storage, () => {
    try {
      putAll();
      if (!writeMeta(storage, withinLimits([entry, ...readMeta(storage)], sizeOf))) return false;
      // A tab short of room sweeps without waiting for its turn; now it knows better.
      putAll();
      return true;
    } catch {
      return false;
    }
  });
}

// ---- How much is stored ----

/**
 * Sizes in characters of keys and values. Shown as bytes, one for each: the text is
 * all but entirely ASCII, but some browsers count two, so these are not exact.
 */
export interface StorageStats {
  restorePoints: number;
  /** the blobs in use, a shared one counted once: what MAX_HISTORY_SIZE limits */
  history: number;
  /** the working entries of every pool */
  progress: number;
  /** everything this site stores */
  site: number;
  /** everything at this address, which may hold other sites; they share one limit */
  address: number;
}

/** Roughly what browsers allow one address. */
export const ADDRESS_LIMIT = 5_000_000;

/** Null where storage cannot be read. */
export function storageStats(storage: StorageLike | null): StorageStats | null {
  if (!storage) return null;
  try {
    const entries = readMeta(storage);
    const stats: StorageStats = { restorePoints: entries.length, history: 0, progress: 0, site: 0, address: 0 };
    for (const hash of allRefs(entries)) stats.history += storedSize(storage, hash) ?? 0;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === null) continue;
      const size = key.length + (storage.getItem(key)?.length ?? 0);
      stats.address += size;
      if (key.startsWith('ham-study:')) stats.site += size;
      if (key.startsWith(WORK_PREFIX)) stats.progress += size;
    }
    return stats;
  } catch {
    return null;
  }
}

// ---- From the old layout ----

/**
 * Move the single entry of earlier versions into parts. It is removed only once
 * everything in it has been read back from the new entries, so this can stop
 * anywhere and start over. Where both hold a pool the new one stands; but if the
 * old one has progress the new one lacks (a tab still running the earlier version
 * goes on writing it), the two are merged.
 */
export function migrate(storage: StorageLike): void {
  if (storage.getItem(LEGACY_HISTORY_KEY) !== null) storage.removeItem(LEGACY_HISTORY_KEY);
  const raw = storage.getItem(LEGACY_KEY);
  if (raw === null) return;
  const legacy = readLegacy(storage);
  if (!legacy) {
    console.warn(`Progress saved by an earlier version could not be read. It is kept under ${UNREADABLE_KEY}.`);
    storage.setItem(UNREADABLE_KEY, raw);
    storage.removeItem(LEGACY_KEY);
    return;
  }
  for (const pool of POOL_IDS) {
    const old = legacy.pools[pool];
    if (!old) continue;
    const work = readWork(storage, pool);
    const one = (s: PoolSession): Store => ({ version: 1, pools: { [pool]: s } });
    let target = old;
    if (work?.hasRun) {
      if (isSuperset(one(old), one(work.session))) continue;
      target = mergeSessions(one(work.session), one(old), new Date()).pools[pool]!;
    }
    if (!saveSession(storage, pool, target)) return;
    const written = readWork(storage, pool);
    if (!written?.hasRun || canonical(written.session) !== canonical(target)) {
      console.warn(`Moving ${pool} progress to the new layout failed; the old entry stays.`);
      // Without its run the new copy does not count, and the old one is used.
      if (!work?.hasRun) storage.removeItem(workKey(pool, 'run'));
      return;
    }
  }
  storage.removeItem(LEGACY_KEY);
}
