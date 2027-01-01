import { MAX_SEED } from './scramble';
import { MAX_PRACTICE_RECORDS } from './session';
import { POOL_IDS, type PoolSession, type PracticeRecord, type RunTimer, type Store } from './types';

export const APP_ID = 'ham-study';
export const MAX_IMPORT_BYTES = 5_000_000;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

class Invalid extends Error {}
const fail = (message: string): never => {
  throw new Invalid(message);
};

type Obj = Record<string, unknown>;
const obj = (v: unknown, name: string): Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : fail(`${name} must be an object`);
const str = (v: unknown, name: string): string =>
  typeof v === 'string' ? v : fail(`${name} must be text`);
const int = (v: unknown, min: number, max: number, name: string): number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max
    ? (v as number)
    : fail(`${name} is out of range`);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], name: string): T =>
  allowed.includes(v as T) ? (v as T) : fail(`${name} has an unknown value`);
const strings = (v: unknown, name: string): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, `${name} entry`)) : fail(`${name} must be a list`);
const record = <T>(v: unknown, name: string, each: (x: Obj, name: string) => T): Record<string, T> =>
  Object.fromEntries(
    Object.entries(obj(v, name))
      .filter(([id]) => id !== '__proto__')
      .map(([id, x]) => [id, each(obj(x, `${name}.${id}`), `${name}.${id}`)]),
  );

const time = (v: unknown, name: string): string => {
  const text = str(v, name);
  return Number.isNaN(Date.parse(text)) ? fail(`${name} is not a date`) : text;
};

const MAX_COUNT = 1_000_000;
const duration = (v: unknown, name: string): number => int(v, 0, Number.MAX_SAFE_INTEGER, name);

function practice(v: unknown, name: string): PracticeRecord[] {
  if (!Array.isArray(v)) fail(`${name} must be a list`);
  // The first versions could save one more than the limit. The newest are last.
  return (v as unknown[]).slice(-MAX_PRACTICE_RECORDS).map((entry, i) => {
    const at = `${name}[${i}]`;
    const r = obj(entry, at);
    const total = int(r.total, 1, MAX_COUNT, `${at}.total`);
    const answered = int(r.answered, 1, total, `${at}.answered`);
    return {
      runId: int(r.runId, 0, MAX_COUNT, `${at}.runId`),
      startedAt: time(r.startedAt, `${at}.startedAt`),
      lastAt: time(r.lastAt, `${at}.lastAt`),
      answered,
      correct: int(r.correct, 0, answered, `${at}.correct`),
      total,
      order: oneOf(r.order, ['sequential', 'shuffled'], `${at}.order`),
      scope: str(r.scope, `${at}.scope`),
      ...(r.elapsedMs === undefined ? {} : { elapsedMs: duration(r.elapsedMs, `${at}.elapsedMs`) }),
      ...(r.activeMs === undefined ? {} : { activeMs: duration(r.activeMs, `${at}.activeMs`) }),
    };
  });
}

function timer(v: unknown, name: string): RunTimer {
  const t = obj(v, name);
  return {
    startedAt: time(t.startedAt, `${name}.startedAt`),
    activeMs: duration(t.activeMs, `${name}.activeMs`),
    worked: strings(t.worked, `${name}.worked`),
    ...(t.endedAt === undefined ? {} : { endedAt: time(t.endedAt, `${name}.endedAt`) }),
  };
}

function session(v: unknown, name: string): PoolSession {
  const s = obj(v, name);
  const queue = strings(s.queue, `${name}.queue`);
  return {
    mode: oneOf(s.mode, ['study', 'practice'], `${name}.mode`),
    order: oneOf(s.order, ['sequential', 'shuffled'], `${name}.order`),
    scope: s.scope === null ? null : strings(s.scope, `${name}.scope`),
    filter: oneOf(s.filter, ['all', 'exclude-got', 'followup'], `${name}.filter`),
    queue,
    index: int(s.index, 0, queue.length, `${name}.index`),
    runAnswered: strings(s.runAnswered, `${name}.runAnswered`),
    flags: record(s.flags, `${name}.flags`, (f, n) => ({
      flag: oneOf(f.flag, ['got', 'followup'], `${n}.flag`),
      at: str(f.at, `${n}.at`),
    })),
    answers: record(s.answers, `${name}.answers`, (a, n) => ({
      choice: int(a.choice, 0, 3, `${n}.choice`),
      correct: typeof a.correct === 'boolean' ? a.correct : fail(`${n}.correct must be true or false`),
      at: str(a.at, `${n}.at`),
    })),
    // The next five are absent in files saved by earlier versions.
    ...(s.startedAt === undefined ? {} : { startedAt: time(s.startedAt, `${name}.startedAt`) }),
    runId: s.runId === undefined ? 0 : int(s.runId, 0, MAX_COUNT, `${name}.runId`),
    ...(s.seed === undefined ? {} : { seed: int(s.seed, 0, MAX_SEED, `${name}.seed`) }),
    ...(s.timer === undefined ? {} : { timer: timer(s.timer, `${name}.timer`) }),
    practice: s.practice === undefined ? [] : practice(s.practice, `${name}.practice`),
    updatedAt: str(s.updatedAt, `${name}.updatedAt`),
  };
}

/**
 * Strictly validate a parsed store. Only known fields are copied out. Everything any
 * version of the site has saved must pass: see tests/fixtures/sessions.
 */
export function validateStore(value: unknown): Result<Store> {
  try {
    const root = obj(value, 'The file');
    if (root.version !== 1) fail('Unsupported session version');
    const pools = obj(root.pools, 'pools');
    const out: Store = { version: 1, pools: {} };
    for (const id of POOL_IDS) {
      if (Object.hasOwn(pools, id)) out.pools[id] = session(pools[id], `pools.${id}`);
    }
    return { ok: true, value: out };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, error: e.message };
    throw e;
  }
}

export function parseImport(text: string): Result<Store> {
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'File is too large to be a session file' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON' };
  }
  const app = (value as Obj | null)?.app;
  const result = validateStore(value);
  // Without a name on it, it is a session file if it holds a session.
  if (app !== APP_ID && !(app === undefined && result.ok)) return { ok: false, error: 'This is not a ham-study session file' };
  return result;
}

/** When a session file says it was saved, if it does. */
export function exportedAt(text: string): string | undefined {
  try {
    const at = (JSON.parse(text) as Obj | null)?.exportedAt;
    return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : undefined;
  } catch {
    return undefined;
  }
}

export function serializeExport(store: Store, now = new Date()): string {
  return JSON.stringify({ app: APP_ID, exportedAt: now.toISOString(), ...store }, null, 2);
}

/** Uses the local date and time, to the second. */
export function exportFilename(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return `ham-study-session-${date}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.json`;
}
