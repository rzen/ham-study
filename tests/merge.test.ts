import { describe, expect, it } from 'vitest';
import { classifyRestore, compareSessions, hasProgress, isSuperset, mergeSessions } from '../src/lib/merge';
import * as S from '../src/lib/session';
import { validateStore } from '../src/lib/transfer';
import type { PoolSession, PracticeRecord, Question, Store } from '../src/lib/types';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 1 });
const questions = [q('E1A01'), q('E1A02'), q('E1B01')];
const now = new Date('2026-03-01T00:00:00.000Z');
const at = (day: number) => `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`;

const pool = (over: Partial<PoolSession> = {}): PoolSession => ({ ...S.newSession(questions, new Date(at(1)), () => 0.5), ...over });
const store = (extra?: PoolSession, general?: PoolSession): Store => ({
  version: 1,
  pools: { ...(extra ? { extra } : {}), ...(general ? { general } : {}) },
});
const got = (day: number) => ({ flag: 'got' as const, at: at(day) });
const follow = (day: number) => ({ flag: 'followup' as const, at: at(day) });
const run = (day: number, over: Partial<PracticeRecord> = {}): PracticeRecord => ({
  runId: day, startedAt: at(day), lastAt: at(day), answered: 2, correct: 1, total: 3, order: 'sequential', scope: 'Whole pool', ...over,
});
const base = () => pool({ flags: { E1A01: got(2) }, practice: [run(3)], startedAt: at(2), runId: 3 });

describe('hasProgress', () => {
  it('needs a flag or a practice record', () => {
    expect(hasProgress(store())).toBe(false);
    expect(hasProgress(store(pool({ index: 2, startedAt: at(1) })))).toBe(false);
    expect(hasProgress(store(pool({ flags: { E1A01: got(2) } })))).toBe(true);
    expect(hasProgress(store(undefined, pool({ practice: [run(3)] })))).toBe(true);
  });
});

describe('isSuperset', () => {
  const current = store(base());
  const file = (over: Partial<PoolSession>) => store({ ...base(), ...over });

  it('holds for the same progress, and for more of it', () => {
    expect(isSuperset(current, current)).toBe(true);
    expect(isSuperset(current, store({
      ...base(),
      flags: { E1A01: follow(4), E1A02: got(4) },
      practice: [run(3, { lastAt: at(4), answered: 3 }), run(5)],
      startedAt: at(1),
    }, pool({ flags: { E1A01: got(1) } })))).toBe(true);
  });

  it('does not care when the same flag was set', () => {
    expect(isSuperset(current, file({ flags: { E1A01: got(1) } }))).toBe(true);
  });

  it('ignores pools with nothing in them', () => {
    expect(isSuperset(store(base(), pool()), current)).toBe(true);
  });

  it.each([
    ['a flag is missing', file({ flags: {} })],
    ['the current flag is newer', file({ flags: { E1A01: follow(1) } })],
    ['a continued run has fewer answers', file({ practice: [run(3, { lastAt: at(4), answered: 1 })] })],
    ['flags differ at the same time', file({ flags: { E1A01: follow(2) } })],
    ['a practice entry is missing', file({ practice: [] })],
    ['the file has an older state of a run', file({ practice: [run(3, { lastAt: at(2), answered: 1 })] })],
    ['the file started later', file({ startedAt: at(3) })],
    ['the file has no start', file({ startedAt: undefined })],
    ['the pool is missing from the file', store(undefined, base())],
  ])('fails when %s', (_, incoming) => {
    expect(isSuperset(current, incoming)).toBe(false);
  });

  it('fails when a pool only here has progress', () => {
    expect(isSuperset(store(base(), base()), current)).toBe(false);
  });
});

describe('classifyRestore', () => {
  const current = store(base());
  const file = (over: Partial<PoolSession>) => store({ ...base(), ...over });
  const more = file({ flags: { E1A01: got(2), E1A02: follow(4) } });

  it('is empty when nothing here would count, whatever the file holds', () => {
    expect(classifyRestore(store(), current)).toBe('empty');
    expect(classifyRestore(store(pool()), current)).toBe('empty');
    expect(classifyRestore(store(pool({ index: 2, startedAt: at(1) })), store())).toBe('empty');
  });

  it.each([
    ['the same session', current],
    ['another place and settings in the run', file({ index: 2, mode: 'practice', order: 'shuffled' })],
    ['the same flag set at another time', file({ flags: { E1A01: got(1) } })],
    ['a blank pool only in the file', store(base(), pool())],
  ])('is identical for %s', (_, incoming) => {
    expect(classifyRestore(current, incoming)).toBe('identical');
  });

  it.each([
    ['another flag', more],
    ['a newer, different flag', file({ flags: { E1A01: follow(4) } })],
    ['a further state of a run', file({ practice: [run(3, { lastAt: at(4), answered: 3 })] })],
    ['an earlier start', file({ startedAt: at(1) })],
    ['a pool this browser does not have', store(base(), base())],
  ])('is file-ahead with %s, and browser-ahead the other way round', (_, incoming) => {
    expect(classifyRestore(current, incoming)).toBe('file-ahead');
    expect(classifyRestore(incoming, current)).toBe('browser-ahead');
  });

  it.each([
    ['a flag on each side only', file({ flags: { E1A02: got(2) } })],
    ['different flags set at the same time', file({ flags: { E1A01: follow(2) } })],
    ['each has a pool the other lacks', store(undefined, base())],
    ['a run further on in one and later in the other', file({ practice: [run(3, { lastAt: at(4), answered: 1 })] })],
  ])('is diverged when %s', (_, incoming) => {
    expect(classifyRestore(current, incoming)).toBe('diverged');
    expect(classifyRestore(incoming, current)).toBe('diverged');
  });

  it('tells what replacing would discard', () => {
    const incoming = file({ flags: { E1A01: got(2) }, practice: [run(5)] });
    const [extra] = compareSessions(more, incoming, mergeSessions(more, incoming, now));
    expect(extra!.lost).toEqual({ got: false, followup: true, runs: true, log: false, started: false });
  });
});

describe('mergeSessions', () => {
  const extra = (current: PoolSession, incoming: PoolSession) =>
    mergeSessions(store(current), store(incoming), now).pools.extra!;

  it('takes the newer flag, and the current one on a tie', () => {
    const merged = extra(
      pool({ flags: { E1A01: got(2), E1A02: got(5), E1B01: got(3) } }),
      pool({ flags: { E1A01: follow(4), E1A02: follow(4), E1B01: follow(3) } }),
    );
    expect(merged.flags).toEqual({ E1A01: follow(4), E1A02: got(5), E1B01: got(3) });
    expect(merged.updatedAt).toBe(now.toISOString());
  });

  it('combines history oldest first, one entry per run, the later state of it', () => {
    const merged = extra(
      pool({ practice: [run(2), run(6)], runId: 6 }),
      pool({ practice: [run(2, { runId: 9, lastAt: at(3), answered: 3 }), run(4), run(6)] }),
    );
    expect(merged.practice.map((r) => [r.startedAt, r.answered])).toEqual([[at(2), 3], [at(4), 2], [at(6), 2]]);
  });

  it('caps history, keeping the run in progress', () => {
    const many = (from: number) =>
      Array.from({ length: 80 }, (_, i) => {
        const t = new Date(Date.UTC(2026, 1, 1, 0, from + i)).toISOString();
        return run(1, { runId: i, startedAt: t, lastAt: t });
      });
    const live = run(2, { runId: 500 });
    const merged = extra(pool({ practice: [live, ...many(0).slice(1)], runId: 500 }), pool({ practice: many(1000) }));
    expect(merged.practice).toHaveLength(S.MAX_PRACTICE_RECORDS);
    expect(merged.practice.find((r) => r.runId === merged.runId)?.startedAt).toBe(at(2));
    expect(merged.practice.at(-1)!.startedAt).toBe(many(1000).at(-1)!.startedAt);
    expect(validateStore(store(merged)).ok).toBe(true);
  });

  it('never lets a later answer here overwrite a run from the file', () => {
    let mine = pool({ mode: 'practice' });
    mine = S.commitAnswer(mine, questions[0]!, 1, questions, new Date(at(2)));
    const theirs = pool({ practice: [run(3, { runId: 0 }), run(4, { runId: 1 })] });
    let merged = extra(mine, theirs);
    expect(new Set(merged.practice.map((r) => r.runId)).size).toBe(3);
    merged = S.commitAnswer({ ...merged, index: 1 }, questions[1]!, 1, questions, new Date(at(5)));
    merged = S.startRun(merged, questions, merged, new Date(at(6)));
    merged = S.commitAnswer(merged, questions[0]!, 1, questions, new Date(at(7)));
    expect(merged.practice.map((r) => r.startedAt)).toEqual([at(3), at(4), at(2), at(7)]);
    // and merging the same file again adds nothing
    expect(extra(merged, theirs).practice).toEqual(merged.practice);
  });

  it('keeps the earlier start', () => {
    expect(extra(pool({ startedAt: at(5) }), pool({ startedAt: at(2) })).startedAt).toBe(at(2));
    expect(extra(pool({ startedAt: at(2) }), pool({ startedAt: at(5) })).startedAt).toBe(at(2));
    expect(extra(pool({ index: 1 }), pool({ startedAt: at(5) })).startedAt).toBe(at(5));
    expect(extra(pool({ index: 1 }), pool())).not.toHaveProperty('startedAt');
  });

  it("keeps the current run", () => {
    const state = {
      mode: 'practice', order: 'shuffled', scope: ['E1A'], filter: 'followup', queue: ['E1A02', 'E1A01'], index: 1,
      runAnswered: ['E1A02'], answers: { E1A02: { choice: 1, correct: true, at: at(2) } }, runId: 4,
    } satisfies Partial<PoolSession>;
    expect(extra(pool(state), pool({ answers: { E1B01: { choice: 0, correct: false, at: at(9) } } }))).toMatchObject(state);
  });

  it("keeps this browser's option order, or its lack of one", () => {
    const theirs = pool({ seed: 2, flags: { E1A02: got(4) } });
    expect(extra(pool({ index: 1, seed: 1 }), theirs).seed).toBe(1);
    const { seed, ...old } = pool({ index: 1 });
    expect(extra(old, theirs)).not.toHaveProperty('seed');
  });

  it("takes the file's pool where there is nothing here", () => {
    const theirs = pool({ index: 2, mode: 'practice', flags: { E1A01: got(2) } });
    expect(mergeSessions(store(), store(theirs), now).pools.extra).toBe(theirs);
    expect(mergeSessions(store(pool()), store(theirs), now).pools.extra).toBe(theirs);
    expect(mergeSessions(store(base()), store(undefined, theirs), now).pools).toEqual({ extra: base(), general: theirs });
  });

  it('passes the same validation as an imported file', () => {
    const merged = mergeSessions(store(base()), store(pool({ flags: { E1A02: follow(4) } }), base()), now);
    expect(validateStore(merged)).toEqual({ ok: true, value: merged });
  });
});

describe('compareSessions', () => {
  it('counts each side and lists the questions that differ, in pool order', () => {
    const current = store(pool({ flags: { E1B01: got(2), E1A01: got(2) }, practice: [run(3)], startedAt: at(2) }));
    const incoming = store(pool({ flags: { E1A01: got(1), E1A02: follow(4), E1B01: follow(5) } }), pool());
    const [extra, ...rest] = compareSessions(current, incoming, mergeSessions(current, incoming, now));
    expect(rest).toEqual([]);
    expect(extra!.totals.current).toEqual({ got: 2, followup: 0, runs: 1, log: 0, startedAt: at(2) });
    expect(extra!.totals.incoming).toEqual({ got: 1, followup: 2, runs: 0, log: 0, startedAt: undefined });
    expect(extra!.totals.merged).toEqual({ got: 1, followup: 2, runs: 1, log: 0, startedAt: at(2) });
    expect(extra!.differences).toEqual([
      { id: 'E1A02', current: undefined, incoming: 'followup', merged: 'followup' },
      { id: 'E1B01', current: 'got', incoming: 'followup', merged: 'followup' },
    ]);
  });
});
