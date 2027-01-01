// Combining a restored session file with the progress already in this browser.
import { mergeRunLogs } from './runLog';
import { MAX_PRACTICE_RECORDS } from './session';
import { POOL_IDS, type Flag, type FlagRecord, type PoolId, type PoolSession, type PracticeRecord, type Store } from './types';

/** An unreadable time counts as the oldest. */
const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
};

/**
 * A practice run's identity. Its counts grow as the run goes on, and runId only
 * counts within one browser, so neither is part of it.
 */
const runKey = (r: PracticeRecord) => JSON.stringify([r.startedAt, r.order, r.scope]);

const hasData = (s: PoolSession | undefined) =>
  !!s && (Object.keys(s.flags).length > 0 || s.practice.length > 0 || !!s.runLog?.length || s.startedAt !== undefined);

/** A session nobody has done anything with, such as the one a pool page makes on first visit. */
const isBlank = (s: PoolSession) =>
  !hasData(s) && !s.exam && s.index === 0 && s.runAnswered.length === 0 && Object.keys(s.answers).length === 0;

/** Any flags, practice history or run history, in any pool. */
export const hasProgress = (store: Store): boolean =>
  Object.values(store.pools).some((s) => Object.keys(s.flags).length > 0 || s.practice.length > 0 || !!s.runLog?.length);

/**
 * True when `incoming` holds all the progress `current` does: every flag (or a
 * newer one), every practice run and entry of the run history (or a later state of
 * it) and as early a start.
 */
export function isSuperset(current: Store, incoming: Store): boolean {
  return POOL_IDS.every((pool) => {
    const cur = current.pools[pool];
    if (!cur || !hasData(cur)) return true;
    const inc = incoming.pools[pool];
    if (!inc) return false;
    const lost = losses(cur, inc);
    return !lost.got && !lost.followup && !lost.runs && !lost.log && !lost.started;
  });
}

export interface Losses {
  got: boolean;
  followup: boolean;
  runs: boolean;
  log: boolean;
  started: boolean;
}

export interface Discards {
  got: number;
  followup: number;
  runs: number;
  /** entries of the run history */
  log: number;
  /** pools whose start date would become later or unknown */
  started: number;
}

/** How much progress in `cur` would be gone with only `inc` left. */
function discarded(cur: PoolSession | undefined, inc: PoolSession | undefined): Discards {
  const gone = Object.entries(cur?.flags ?? {}).filter(([id, mine]) => {
    const theirs = inc && Object.hasOwn(inc.flags, id) ? inc.flags[id] : undefined;
    return !theirs || (theirs.flag !== mine.flag && time(theirs.at) <= time(mine.at));
  });
  const runs = new Map(inc?.practice.map((r) => [runKey(r), r]));
  const sameOrLater = (mine: PracticeRecord) => {
    const theirs = runs.get(runKey(mine));
    if (!theirs) return false;
    if (theirs.answered === mine.answered && theirs.correct === mine.correct && theirs.total === mine.total) return true;
    return time(theirs.lastAt) > time(mine.lastAt) && theirs.answered >= mine.answered;
  };
  const ended = new Map(inc?.runLog?.map((r) => [r.startedAt, time(r.endedAt)]));
  const started = cur?.startedAt;
  return {
    got: gone.filter(([, f]) => f.flag === 'got').length,
    followup: gone.filter(([, f]) => f.flag === 'followup').length,
    runs: (cur?.practice ?? []).filter((r) => !sameOrLater(r)).length,
    log: (cur?.runLog ?? []).filter((r) => !((ended.get(r.startedAt) ?? -Infinity) >= time(r.endedAt))).length,
    started: Number(started !== undefined && !(inc?.startedAt !== undefined && time(inc.startedAt) <= time(started))),
  };
}

/** Which kinds of progress in `cur` would be gone with only `inc` left. */
function losses(cur: PoolSession | undefined, inc: PoolSession | undefined): Losses {
  const { got, followup, runs, log, started } = discarded(cur, inc);
  return { got: got > 0, followup: followup > 0, runs: runs > 0, log: log > 0, started: started > 0 };
}

/** The same over all pools, counted: what replacing `current` with `incoming` discards. */
export function countDiscards(current: Store, incoming: Store): Discards {
  const total: Discards = { got: 0, followup: 0, runs: 0, log: 0, started: 0 };
  for (const pool of POOL_IDS) {
    const d = discarded(current.pools[pool], incoming.pools[pool]);
    for (const key of ['got', 'followup', 'runs', 'log', 'started'] as const) total[key] += d[key];
  }
  return total;
}

/** "42 Know it flags, 7 Need follow-up flags and 3 practice runs", or '' for nothing. */
export function discardText({ got, followup, runs, log, started }: Discards): string {
  const count = (n: number, thing: string) => (n ? [`${n} ${thing}${n === 1 ? '' : 's'}`] : []);
  const parts = [
    ...count(got, 'Know it flag'),
    ...count(followup, 'Need follow-up flag'),
    ...count(runs, 'practice run'),
    ...count(log, 'timed run'),
    ...count(started, 'earlier start date'),
  ];
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');
}

/** How a file stands to what is in this browser. */
export type RestoreKind = 'empty' | 'identical' | 'file-ahead' | 'browser-ahead' | 'diverged';

/** Run state (position, settings, answers) is not progress and does not count. */
export function classifyRestore(current: Store, incoming: Store): RestoreKind {
  if (!hasProgress(current)) return 'empty';
  const fileHasAll = isSuperset(current, incoming);
  const browserHasAll = isSuperset(incoming, current);
  if (fileHasAll) return browserHasAll ? 'identical' : 'file-ahead';
  return browserHasAll ? 'browser-ahead' : 'diverged';
}

function mergeFlags(current: Record<string, FlagRecord>, incoming: Record<string, FlagRecord>) {
  const out = { ...current };
  for (const [id, theirs] of Object.entries(incoming)) {
    if (!Object.hasOwn(out, id) || time(theirs.at) > time(out[id]!.at)) out[id] = theirs;
  }
  return out;
}

/** Union of the two histories, oldest first, and the runId the current run should have. */
function mergePractice(cur: PoolSession, inc: PoolSession): Pick<PoolSession, 'practice' | 'runId'> {
  const runs = new Map(cur.practice.map((r) => [runKey(r), r]));
  for (const theirs of inc.practice) {
    const key = runKey(theirs);
    const mine = runs.get(key);
    if (!mine) runs.set(key, theirs);
    else if (time(theirs.lastAt) > time(mine.lastAt) || (theirs.lastAt === mine.lastAt && mine.activeMs === undefined && theirs.activeMs !== undefined)) {
      // At the same answer, only one of them may have gone on to the end and have its times.
      runs.set(key, { ...theirs, runId: mine.runId });
    }
  }

  const liveRecord = cur.practice.find((r) => r.runId === cur.runId);
  const liveKey = liveRecord && runKey(liveRecord);
  let practice = [...runs.values()].sort((a, b) => time(a.lastAt) - time(b.lastAt));
  if (practice.length > MAX_PRACTICE_RECORDS) {
    // The run in progress keeps its record, however old.
    const live = practice.find((r) => runKey(r) === liveKey);
    const kept = new Set(practice.filter((r) => r !== live).slice(-(MAX_PRACTICE_RECORDS - (live ? 1 : 0))));
    practice = practice.filter((r) => r === live || kept.has(r));
  }

  // A record from the file must not share the current run's id, or one it will
  // reach later: the next committed answer would overwrite that record.
  const others = practice.filter((r) => runKey(r) !== liveKey);
  if (!others.some((r) => r.runId >= cur.runId)) return { practice, runId: cur.runId };
  let n = 0;
  const runId = others.length;
  return {
    practice: practice.map((r) => ({ ...r, runId: runKey(r) === liveKey ? runId : n++ })),
    runId,
  };
}

function mergePool(cur: PoolSession, inc: PoolSession, now: Date): PoolSession {
  // Nothing here to lose, so take the file's place in its run too.
  if (isBlank(cur)) return inc;
  const startedAt = [cur.startedAt, inc.startedAt]
    .filter((t) => t !== undefined)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return {
    ...cur,
    ...mergePractice(cur, inc),
    ...mergeRunLogs(cur, inc),
    flags: mergeFlags(cur.flags, inc.flags),
    ...(startedAt === undefined ? {} : { startedAt }),
    updatedAt: now.toISOString(),
  };
}

/**
 * Keep both: the newer flag wins (the current one on a tie), practice and run
 * histories are combined, and the current run stays where it is.
 */
export function mergeSessions(current: Store, incoming: Store, now: Date): Store {
  const out: Store = { version: 1, pools: {} };
  for (const pool of POOL_IDS) {
    const cur = current.pools[pool];
    const inc = incoming.pools[pool];
    const merged = cur && inc ? mergePool(cur, inc, now) : (cur ?? inc);
    if (merged) out.pools[pool] = merged;
  }
  return out;
}

export interface Tallies {
  got: number;
  followup: number;
  runs: number;
  log: number;
  startedAt: string | undefined;
}

export interface Sides<T> { current: T; incoming: T; merged: T }

export interface FlagDifference extends Sides<Flag | undefined> { id: string }

export interface PoolComparison {
  pool: PoolId;
  totals: Sides<Tallies>;
  /** what replacing this browser's pool with the file's would discard */
  lost: Losses;
  /** questions flagged differently here and in the file, in pool order */
  differences: FlagDifference[];
}

export function tallies(s: PoolSession | undefined): Tallies {
  const flags = Object.values(s?.flags ?? {});
  return {
    got: flags.filter((f) => f.flag === 'got').length,
    followup: flags.filter((f) => f.flag === 'followup').length,
    runs: s?.practice.length ?? 0,
    log: s?.runLog?.length ?? 0,
    startedAt: s?.startedAt,
  };
}

/** Side by side, for every pool with something to show on either side. */
export function compareSessions(current: Store, incoming: Store, merged: Store): PoolComparison[] {
  return POOL_IDS.flatMap((pool) => {
    const cur = current.pools[pool];
    const inc = incoming.pools[pool];
    if (!hasData(cur) && !hasData(inc)) return [];
    const flagOf = (s: PoolSession | undefined, id: string) =>
      s && Object.hasOwn(s.flags, id) ? s.flags[id]!.flag : undefined;
    const ids = [...new Set([...Object.keys(cur?.flags ?? {}), ...Object.keys(inc?.flags ?? {})])].sort();
    const differences = ids.flatMap((id) => {
      const [mine, theirs] = [flagOf(cur, id), flagOf(inc, id)];
      return mine === theirs
        ? []
        : [{ id, current: mine, incoming: theirs, merged: flagOf(merged.pools[pool], id) }];
    });
    return [{
      pool,
      totals: { current: tallies(cur), incoming: tallies(inc), merged: tallies(merged.pools[pool]) },
      lost: losses(cur, inc),
      differences,
    }];
  });
}
