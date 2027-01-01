import { describe, expect, it } from 'vitest';
import * as H from '../src/lib/history';
import { classifyRestore, mergeSessions } from '../src/lib/merge';
import { MAX_RUN_LOG, logRuns, mergeRunLogs, runLabel, runMode } from '../src/lib/runLog';
import { addActive } from '../src/lib/runTimer';
import * as S from '../src/lib/session';
import { loadStore, openSession, saveSession, workKey } from '../src/lib/storage';
import { parseImport, serializeExport } from '../src/lib/transfer';
import type { PoolSession, Question, RunLogEntry, RunSettings, Store } from '../src/lib/types';
import { memory } from './memory';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 1 });
const questions = [q('T5A01'), q('T5A02'), q('T5B01'), q('T6A01'), q('T7A01'), q('T8A01'), q('T9A01')];
const T5: RunSettings = { order: 'sequential', scope: ['T5A', 'T5B'], filter: 'all' };
/** seconds into the test */
const at = (s: number) => new Date(Date.UTC(2027, 0, 1) + s * 1000);
const iso = (s: number) => at(s).toISOString();

// As the study page does it: every change to the run goes through logRuns.
const start = (s: PoolSession, t: number, settings = T5) => logRuns(s, S.startRun(s, questions, settings, at(t), () => 0.5), questions);
const next = (s: PoolSession, t: number) => {
  const timed = addActive(s, 5000);
  return logRuns(timed, S.advance(timed, at(t)), questions);
};
const back = (s: PoolSession, t: number) => logRuns(s, S.goBack(s, at(t)), questions);
const answer = (s: PoolSession, t: number, choice = 1) => S.commitAnswer(s, q(S.currentId(s)!), choice, questions, at(t));
const begin = (mode: PoolSession['mode'] = 'study') => start({ ...S.newSession(questions, at(0)), mode }, 0);
const finished = () => next(next(next(begin(), 10), 20), 30);
const store = (technician: PoolSession): Store => ({ version: 1, pools: { technician } });
const entry = (n: number, over: Partial<RunLogEntry> = {}): RunLogEntry => ({
  startedAt: iso(n), endedAt: iso(n + 1), scope: 'T5', total: 3, worked: 1, answered: 0, correct: 0, activeMs: 1, elapsedMs: 1000, finished: true, ...over,
});

describe('when a run is logged', () => {
  it('at its end, not before', () => {
    expect(next(next(begin(), 10), 20)).not.toHaveProperty('runLog');
    expect(finished().runLog).toEqual([
      { startedAt: iso(0), endedAt: iso(30), scope: 'T5', total: 3, worked: 3, answered: 0, correct: 0, activeMs: 15_000, elapsedMs: 30_000, finished: true },
    ]);
  });

  it('when another replaces it after a question was worked, as not finished', () => {
    const s = start(next(next(begin(), 10), 20), 60);
    expect(s.runLog).toEqual([expect.objectContaining({ worked: 2, total: 3, activeMs: 10_000, elapsedMs: 60_000, endedAt: iso(60), finished: false })]);
    expect(s.timer!.startedAt).toBe(iso(60));
  });

  it('not when no question was worked', () => {
    expect(start(begin(), 60)).not.toHaveProperty('runLog');
    const skipped = next(next(next(begin('practice'), 1), 2), 3);
    expect(skipped.timer!.endedAt).toBeDefined();
    expect(skipped).not.toHaveProperty('runLog');
    expect(start(begin(), 60, { ...T5, filter: 'followup' })).not.toHaveProperty('runLog');
  });

  it('once: restarting from the end screen adds nothing', () => {
    expect(start(finished(), 500).runLog).toEqual(finished().runLog);
  });

  it('once: ended again after Back, its entry is brought up to date', () => {
    const s = next(back(finished(), 40), 50);
    expect(s.runLog).toEqual([expect.objectContaining({ startedAt: iso(0), endedAt: iso(50), worked: 3, activeMs: 20_000, finished: true })]);
  });

  it('once: reopened and then replaced, it stays finished, and as it was unless more was worked', () => {
    expect(start(back(finished(), 40), 9000).runLog).toEqual(finished().runLog);
    const skipped = next(next(answer(next(begin('practice'), 1), 2), 3), 4);
    expect(skipped.runLog).toEqual([expect.objectContaining({ worked: 1, endedAt: iso(4) })]);
    const more = start(answer(back(skipped, 5), 6), 7);
    expect(more.runLog).toEqual([expect.objectContaining({ worked: 2, endedAt: iso(7), finished: true })]);
  });

  it('on replacement, if it had ended before there was a history', () => {
    const { runLog: _, ...old } = finished();
    expect(start(old, 500).runLog).toEqual(finished().runLog);
  });

  it('with the mode and score of what was worked', () => {
    let s = answer(begin('practice'), 1, 0);
    s = next(answer(next(s, 2), 3), 4);
    expect(start(s, 9).runLog![0]).toMatchObject({ worked: 2, answered: 2, correct: 1 });
    expect(runMode(start(s, 9).runLog![0]!)).toBe('Practice');
    const both = next(S.setMode(s, 'study', at(5)), 6).runLog![0]!;
    expect(both).toMatchObject({ worked: 3, answered: 2, correct: 1, finished: true });
    expect(runMode(both)).toBe('Both');
    expect(runMode(finished().runLog![0]!)).toBe('Study');
  });

  it('leaves other changes alone', () => {
    const s = begin();
    const jumped = S.jumpTo(s, 'T5B01', at(3));
    expect(logRuns(s, jumped, questions)).toBe(jumped);
  });

  it(`keeps the newest ${MAX_RUN_LOG}`, () => {
    const full = { ...begin(), runLog: Array.from({ length: MAX_RUN_LOG }, (_, i) => entry(i - 1000)) };
    const log = next(next(next(full, 1), 2), 3).runLog!;
    expect(log).toHaveLength(MAX_RUN_LOG);
    expect([log[0]!.startedAt, log.at(-1)!.startedAt]).toEqual([iso(-999), iso(0)]);
  });
});

it.each<[Partial<RunSettings>, string]>([
  [{ scope: null }, 'Whole pool'],
  [{}, 'T5'],
  [{ scope: ['T5A'] }, 'T5A'],
  [{ scope: ['T5A', 'T6A'] }, 'T5A, T6'],
  [{ scope: ['T5A', 'T6A', 'T7A', 'T8A', 'T9A'] }, '5 groups'],
  [{ filter: 'followup' }, 'T5 · only Need follow-up'],
  [{ scope: null, filter: 'exclude-got' }, 'Whole pool · hide Know it'],
])('labels %j as %s', (settings, label) => {
  expect(runLabel({ ...T5, ...settings }, questions)).toBe(label);
});

describe('storing the history', () => {
  it('round-trips through a session file, storage and a restore point', async () => {
    const s = start(finished(), 500);
    expect(parseImport(serializeExport(store(s)))).toEqual({ ok: true, value: store(s) });
    const m = memory();
    saveSession(m, 'technician', s);
    expect(loadStore(m)).toEqual(store(s));
    const h = H.createHistoryStore(m);
    const reset = store(S.newSession(questions, at(600)));
    const id = await h.takeSnapshot(H.snapshotOf(store(s), ['technician']), { reason: 'reset' });
    expect(H.applySnapshot(reset, (await h.readSnapshot(id!))!)).toEqual(store(s));
  });

  it('survives the loss of the run', () => {
    const m = memory();
    saveSession(m, 'technician', finished());
    m.data.delete(workKey('technician', 'run'));
    expect(openSession(m, 'technician', questions)!.session.runLog).toEqual(finished().runLog);
  });

  it.each<[string, object]>([
    ['a date that is none', { endedAt: 'x' }],
    ['no question worked', { worked: 0 }],
    ['more answered than worked', { answered: 2 }],
    ['negative time', { activeMs: -1 }],
    ['no finished', { finished: undefined }],
  ])('a file with %s is refused', (_, change) => {
    const s = { ...begin(), runLog: [{ ...entry(1), ...change }] } as PoolSession;
    expect(parseImport(serializeExport(store(s)))).toMatchObject({ ok: false, error: expect.stringContaining('runLog') });
  });
});

describe('merging', () => {
  const having = (...runLog: RunLogEntry[]): PoolSession => ({ ...begin(), runLog });

  it('keeps the runs of both, oldest first, and of the same run the later state', () => {
    const later = entry(3, { endedAt: iso(90), worked: 3 });
    expect(mergeRunLogs(having(entry(1), entry(3)), having(later, entry(2))).runLog).toEqual([entry(1), entry(2), later]);
    expect(mergeRunLogs(having(later), having(entry(3))).runLog).toEqual([later]);
    expect(mergeRunLogs(begin(), begin())).toEqual({});
    expect(mergeRunLogs(begin(), having(entry(1))).runLog).toEqual([entry(1)]);
  });

  it('caps the result at the newest', () => {
    const many = (from: number) => Array.from({ length: 150 }, (_, i) => entry(from + i));
    const log = mergeRunLogs(having(...many(1000)), having(...many(0))).runLog!;
    expect(log).toHaveLength(MAX_RUN_LOG);
    expect(log[0]).toEqual(entry(100));
  });

  it('is offered when only the run histories differ', () => {
    const [a, b] = [store(having(entry(1))), store(having(entry(2)))];
    expect(classifyRestore(a, b)).toBe('diverged');
    expect(classifyRestore(a, a)).toBe('identical');
    expect(classifyRestore(store(begin()), a)).toBe('empty');
    expect(mergeSessions(a, b, at(9)).pools.technician!.runLog).toEqual([entry(1), entry(2)]);
  });
});
