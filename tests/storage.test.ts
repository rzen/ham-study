import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logRuns } from '../src/lib/runLog';
import { addActive } from '../src/lib/runTimer';
import * as S from '../src/lib/session';
import { LEGACY_KEY, PARTS, UNREADABLE_KEY, loadStore, migrate, openSession, saveSession, splitSession, workKey, writeStore } from '../src/lib/storage';
import type { PoolSession, PracticeRecord, Question, Store } from '../src/lib/types';
import { keysOf, memory, readOnly, used, type Memory } from './memory';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 1 });
const questions = [q('E1A01'), q('E1A02'), q('E1B01')];
const when = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
const all = { order: 'sequential', scope: null, filter: 'all' } as const;

const fresh = (seed = 7): PoolSession => ({ ...S.newSession(questions, when(0)), seed });
const answer = (s: PoolSession, n: number) => S.commitAnswer(s, questions.find((x) => x.id === S.currentId(s))!, 1, questions, when(n));
/** two runs, the second in progress, and two flags */
const busy = (): PoolSession => {
  let s = answer(S.setMode(fresh(), 'practice', when(1)), 2);
  s = answer(S.advance(S.startRun(s, questions, all, when(3), () => 0.5), when(4)), 5);
  s.runLog = [{
    startedAt: when(1).toISOString(), endedAt: when(3).toISOString(), scope: 'Whole pool',
    total: 3, worked: 1, answered: 1, correct: 1, activeMs: 9000, elapsedMs: 120_000, finished: false,
  }];
  return S.setFlag(S.setFlag(s, 'E1B01', 'got', when(6)), 'E1A01', 'followup', when(7));
};
const store = (pools: Store['pools']): Store => ({ version: 1, pools });
const old = (s: Store) => ({ [LEGACY_KEY]: JSON.stringify(s) });
const contents = (m: Memory) => Object.fromEntries([...m.data].sort());

const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
let warn: ReturnType<typeof quiet>;
beforeEach(() => void (warn = quiet()));
afterEach(() => void vi.restoreAllMocks());

describe('parts', () => {
  it("hold every field of a session once, with the current run's record in the run", () => {
    const texts = splitSession(busy());
    const fields = Object.fromEntries(PARTS.map((p) => [p, Object.keys(JSON.parse(texts[p]))]));
    expect(fields).toEqual({
      flags: ['flags', 'startedAt'],
      practice: ['practice', 'runLog'],
      run: ['answers', 'filter', 'index', 'mode', 'order', 'queue', 'record', 'runAnswered', 'runId', 'scope', 'seed', 'timer', 'updatedAt'],
    });
    const held = PARTS.flatMap((p) => fields[p]!).filter((f) => f !== 'record');
    expect(held.sort()).toEqual(Object.keys(busy()).sort());
    expect(JSON.parse(texts.practice).practice).toHaveLength(1);
  });

  it('come back as the same session, and split into the same bytes', () => {
    const record = (runId: number): PracticeRecord => ({
      runId, startedAt: when(runId).toISOString(), lastAt: when(runId).toISOString(), answered: 1, correct: 1, total: 3, order: 'sequential', scope: 'E1',
    });
    const { seed: _, ...unseeded } = fresh();
    for (const s of [fresh(), busy(), unseeded, { ...busy(), runId: 5, practice: [record(4), record(5), record(3)] }]) {
      const m = memory();
      saveSession(m, 'extra', s);
      const loaded = loadStore(m).pools.extra!;
      expect(loaded).toEqual(s);
      expect(splitSession(loaded)).toEqual(splitSession(s));
    }
  });
});

describe('what a click writes', () => {
  const keys = (change: (s: PoolSession) => PoolSession, start = busy()) => {
    const m = memory();
    writeStore(m, store({ general: fresh(), extra: start }));
    m.log = [];
    saveSession(m, 'extra', change(start));
    return m.log.map((k) => k.replace('ham-study:work:', ''));
  };

  it.each<[string, (s: PoolSession) => PoolSession, string[]]>([
    ['a flag: flags', (s) => S.toggleFlag(s, 'E1A02', 'got', when(9)), ['extra:flags']],
    ['clearing a flag: flags', (s) => S.toggleFlag(s, 'E1B01', 'got', when(9)), ['extra:flags']],
    ['Next: the run', (s) => S.advance(s, when(9)), ['extra:run']],
    ['Back: the run', (s) => S.goBack(s, when(9)), ['extra:run']],
    ['an answer: the run', (s) => answer(S.advance(s, when(9)), 9), ['extra:run']],
    ['a mode change: the run', (s) => S.setMode(s, 'study', when(9)), ['extra:run']],
    ['a new run: practice, then the run', (s) => S.startRun(s, questions, all, when(9)), ['extra:practice', 'extra:run']],
    ['reaching the end, with the times in the practice record: the run', (s) => S.advance(S.advance(s, when(9)), when(10)), ['extra:run']],
    ['ending a run that goes in the run history: practice, then the run', (s) => logRuns(s, S.advance(S.advance(s, when(9)), when(10)), questions), ['extra:practice', 'extra:run']],
    ['active time, on leaving the page: the run', (s) => addActive(s, 5000), ['extra:run']],
    ['nothing: nothing', (s) => s, []],
  ])('%s', (_, change, expected) => {
    expect(keys(change)).toEqual(expected);
  });

  it('the very first answer also notes when study started, with the flags', () => {
    expect(keys((s) => answer(s, 9), S.setMode(fresh(), 'practice', when(1)))).toEqual(['extra:flags', 'extra:run']);
  });
});

describe('damage and interruption', () => {
  it('a damaged part does not take the others with it', () => {
    const m = memory();
    saveSession(m, 'extra', busy());
    m.data.set(workKey('extra', 'practice'), '{"practice":[{}]}');
    expect(loadStore(m).pools.extra).toMatchObject({ flags: busy().flags, practice: [{ runId: 1 }] });
    m.data.set(workKey('extra', 'run'), '{');
    m.data.delete(workKey('extra', 'practice'));
    const { session } = openSession(m, 'extra', questions)!;
    expect(session).toMatchObject({ flags: busy().flags, startedAt: busy().startedAt, index: 0, queue: questions.map((x) => x.id) });
  });

  it('a new run does not reuse the id of a recorded one when the run was lost', () => {
    const m = memory();
    saveSession(m, 'extra', S.startRun(busy(), questions, all, when(9)));
    m.data.delete(workKey('extra', 'run'));
    expect(openSession(m, 'extra', questions)!.session.runId).toBe(2);
  });

  it('starting a run, cut off between its two writes, neither loses nor repeats a record', () => {
    const m = memory();
    saveSession(m, 'extra', busy());
    m.life = 1;
    saveSession(m, 'extra', S.startRun(busy(), questions, all, when(9)));
    expect(m.log.at(-1)).toBe(workKey('extra', 'practice'));
    expect(loadStore(m).pools.extra).toEqual(busy());
  });

  it('a write that does not fit changes nothing', () => {
    const m = memory();
    writeStore(m, store({ general: fresh(), extra: fresh() }));
    const before = contents(m);
    m.quota = used(m) + 450;
    m.log = [];
    expect(writeStore(m, store({ extra: busy() }))).toBe(false);
    expect(m.log.length).toBeGreaterThan(0);
    expect(contents(m)).toEqual(before);
  });
});

describe('migration', () => {
  const legacy = store({ general: fresh(3), extra: busy() });

  it('splits the old entry, then removes it', () => {
    const m = memory({ ...old(legacy), 'ham-study:history:v1': '{}', 'ham-study:theme': 'dark' });
    migrate(m);
    expect(loadStore(m)).toEqual(legacy);
    expect(keysOf(m, '')).toEqual([
      'ham-study:theme',
      ...['extra', 'general'].flatMap((p) => ['flags', 'practice', 'run'].map((x) => `ham-study:work:${p}:${x}`)),
    ]);
    m.log = [];
    migrate(m);
    expect(m.log).toEqual([]);
  });

  it('can stop after any step: nothing is lost, and the next load finishes it', () => {
    const steps = 3 * 2 + 1;
    for (let life = 0; life <= steps; life++) {
      const m = memory(old(legacy));
      m.life = life;
      try {
        migrate(m);
      } catch {
        // Died.
      }
      expect(m.data.has(LEGACY_KEY), `after ${life}`).toBe(life < steps);
      expect(loadStore(m), `after ${life}`).toEqual(legacy);
      m.life = Infinity;
      migrate(m);
      expect(loadStore(m)).toEqual(legacy);
      expect(m.data.has(LEGACY_KEY)).toBe(false);
    }
  });

  it('that does not fit leaves the old entry, which stays in use', () => {
    const m = memory(old(legacy));
    m.quota = used(m) + 300;
    migrate(m);
    expect(m.data.has(LEGACY_KEY)).toBe(true);
    expect(loadStore(m)).toEqual(legacy);
    expect(loadStore(readOnly(old(legacy)))).toEqual(legacy);
  });

  it('keeps the old entry when reading back shows a difference', () => {
    const m = memory(old(legacy));
    const { setItem } = m;
    m.setItem = (k, v) => setItem(k, k === workKey('extra', 'flags') ? v.replace('followup', 'got') : v);
    migrate(m);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(m.data.has(LEGACY_KEY)).toBe(true);
    expect(loadStore(m)).toEqual(legacy);
  });

  it('prefers the new entries, which may have moved on', () => {
    const m = memory(old(legacy));
    const newer = S.advance(S.setFlag(busy(), 'E1A02', 'got', when(20)), when(21));
    saveSession(m, 'extra', newer);
    migrate(m);
    expect(loadStore(m)).toEqual(store({ general: fresh(3), extra: newer }));
    expect(m.data.has(LEGACY_KEY)).toBe(false);
  });

  it('merges progress that only the old entry has, from a tab still running the earlier version', () => {
    const m = memory();
    saveSession(m, 'extra', S.setFlag(fresh(), 'E1A01', 'got', when(8)));
    m.data.set(LEGACY_KEY, JSON.stringify(store({ extra: S.setFlag(fresh(), 'E1A02', 'followup', when(9)) })));
    migrate(m);
    expect(Object.keys(loadStore(m).pools.extra!.flags)).toEqual(['E1A01', 'E1A02']);
  });

  it('sets aside an old entry that cannot be read', () => {
    const m = memory({ [LEGACY_KEY]: '{"version":1' });
    migrate(m);
    expect(contents(m)).toEqual({ [UNREADABLE_KEY]: '{"version":1' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('replacing everything settles it too', () => {
    const m = memory(old(legacy));
    writeStore(m, store({ extra: fresh() }));
    expect(loadStore(m)).toEqual(store({ extra: fresh() }));
  });
});
