import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as E from '../src/lib/exam';
import * as H from '../src/lib/history';
import { writtenExams } from '../src/lib/licensing';
import { mergeSessions } from '../src/lib/merge';
import { logRuns, runMode } from '../src/lib/runLog';
import { addActive } from '../src/lib/runTimer';
import type { Rules } from '../src/lib/rules';
import { optionOrder } from '../src/lib/scramble';
import * as S from '../src/lib/session';
import { openSession, saveSession, workKey } from '../src/lib/storage';
import { parseImport, serializeExport } from '../src/lib/transfer';
import { POOL_IDS, type Pool, type PoolId, type PoolSession, type Store } from '../src/lib/types';
import { memory } from './memory';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../src/data/${path}`, import.meta.url), 'utf8'));
const pools = Object.fromEntries(POOL_IDS.map((id) => [id, read(`pools/${id}.json`)])) as Record<PoolId, Pool>;
const exams = writtenExams(read('rules/part97.json') as Rules);
const tech = pools.technician;
const byId = new Map(tech.questions.map((q) => [q.id, q]));
const at = (s: number) => new Date(Date.UTC(2027, 0, 1) + s * 1000);
const iso = (s: number) => at(s).toISOString();

/** mulberry32 */
function seeded(state: number) {
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// As the study page does it: every change to the run goes through logRuns.
const change = (s: PoolSession, f: (s: PoolSession) => PoolSession) => logRuns(s, f(s), tech.questions);
const begin = (seed = 1, from = S.newSession(tech.questions, at(0), seeded(9)), t = 10) =>
  change(from, (s) => E.startExam(s, tech, 26, at(t), seeded(seed)));
/** the first `right` right, the next `wrong` wrong, the rest not answered */
const fill = (s: PoolSession, right: number, wrong: number) =>
  s.queue.slice(0, right + wrong).reduce((acc, id, i) => {
    const q = byId.get(id)!;
    return change(addActive(acc, 1000), (x) => E.choose(x, q, i < right ? q.correct : (q.correct + 1) % 4, at(20 + i)));
  }, s);
const submit = (s: PoolSession, t = 100) => change(s, (x) => E.submitExam(x, tech.questions, at(t)));
const store = (technician: PoolSession): Store => ({ version: 1, pools: { technician } });
const reload = (s: PoolSession) => {
  const m = memory();
  saveSession(m, 'technician', s);
  return openSession(m, 'technician', tech.questions)!.session;
};

describe('the sample', () => {
  it.each(exams)('$name: one question from each group, in pool order, as many as the exam has', ({ pool, questions }) => {
    const { subelements, questions: all } = pools[pool];
    expect(() => E.checkExam(pools[pool], { questions })).not.toThrow();
    const ids = E.drawSample(subelements, all, seeded(3));
    expect(ids).toHaveLength(questions);
    expect(ids.map((id) => id.slice(0, 3))).toEqual(subelements.flatMap((s) => s.groups).map((g) => g.id));
    expect(ids).toEqual(all.map((q) => q.id).filter((id) => ids.includes(id)));
    expect(subelements.map((s) => ids.filter((id) => id.startsWith(s.id)).length)).toEqual(subelements.map((s) => s.examQuestions));
  });

  it('refuses a pool that does not make an exam', () => {
    expect(() => E.checkExam(tech, { questions: 36 })).toThrow('35 groups for 36');
    expect(() => E.checkExam({ ...tech, questions: tech.questions.filter((q) => q.group !== 'T5A') }, { questions: 35 })).toThrow('T5A');
  });

  it('is the same for the same seed and differs for another', () => {
    const draw = (seed: number) => E.drawSample(tech.subelements, tech.questions, seeded(seed));
    expect(draw(5)).toEqual(draw(5));
    expect(draw(5)).not.toEqual(draw(6));
  });

  it('draws every question of a group about equally often', () => {
    const rng = seeded(42);
    const group = tech.questions.filter((q) => q.group === 'T1A').map((q) => q.id);
    const counts = new Map(group.map((id) => [id, 0]));
    const rounds = 500 * group.length;
    for (let i = 0; i < rounds; i++) {
      const [id] = E.drawSample(tech.subelements.slice(0, 1), tech.questions, rng);
      counts.set(id!, counts.get(id!)! + 1);
    }
    for (const n of counts.values()) expect(Math.abs(n - 500)).toBeLessThan(120);
  });

  it('takes no notice of flags or run settings, and keeps the settings', () => {
    const flags = Object.fromEntries(tech.questions.map((q) => [q.id, { flag: 'got' as const, at: iso(0) }]));
    const s = begin(1, { ...S.newSession(tech.questions, at(0)), flags, scope: ['T5A'], filter: 'exclude-got', order: 'shuffled' });
    expect(s).toMatchObject({ mode: 'exam', index: 0, exam: { toPass: 26, choices: {} }, scope: ['T5A'], filter: 'exclude-got', order: 'shuffled' });
    expect(s.queue).toHaveLength(35);
  });
});

describe('taking the test', () => {
  it('keeps choices to itself until it is submitted', () => {
    const s = fill(begin(), 3, 2);
    expect(Object.keys(s.exam!.choices)).toHaveLength(5);
    expect(s).toMatchObject({ answers: {}, runAnswered: [], practice: [] });
    expect(s.runLog).toBeUndefined();
    expect(E.examResult(s, tech)).toBeNull();
  });

  it('lets an answer be changed, and counts the question once', () => {
    let s = begin();
    const q = byId.get(s.queue[0]!)!;
    s = E.choose(E.choose(s, q, 0, at(11)), q, 2, at(12));
    expect(s.exam!.choices).toEqual({ [q.id]: 2 });
    expect(s.timer!.worked).toEqual([q.id]);
    expect(E.choose(s, q, 2)).toBe(s);
    expect(E.choose(s, q, 4)).toBe(s);
    expect(E.choose(s, tech.questions.find((x) => !s.queue.includes(x.id))!, 1)).toBe(s);
  });

  it('goes past the last question to the review with the time running, and back', () => {
    let s = begin();
    for (let i = 0; i < 35; i++) s = change(s, (x) => S.advance(x, at(20 + i)));
    expect(s.index).toBe(35);
    expect(s.timer!.endedAt).toBeUndefined();
    expect(s.runLog).toBeUndefined();
    expect(reload(s).timer).toEqual(s.timer);
    expect(E.toReview(s)).toBe(s);
    expect(S.goBack(s).index).toBe(34);
    expect(E.toReview(S.jumpTo(s, s.queue[4]!)).index).toBe(35);
  });

  it('comes back from storage as it was, option order too, and writes only the run', () => {
    const s = S.jumpTo(fill(begin(), 3, 2), begin().queue[7]!, at(50));
    expect(reload(s)).toEqual(s);
    for (const id of s.queue) expect(optionOrder(byId.get(id)!, reload(s).seed)).toEqual(optionOrder(byId.get(id)!, s.seed));
    const m = memory();
    saveSession(m, 'technician', s);
    m.log.length = 0;
    saveSession(m, 'technician', E.choose(s, byId.get(s.queue[9]!)!, 1, at(60)));
    expect(m.log).toEqual([workKey('technician', 'run')]);
  });

  it('is not left by the mode switch', () => {
    const s = begin();
    expect(S.setMode(s, 'study')).toBe(s);
  });

  it('abandoned, is in the run history as stopped early, without a score', () => {
    const s = change(fill(begin(), 3, 2), (x) => S.startRun({ ...x, mode: 'practice' }, tech.questions, x, at(90)));
    expect(s.mode).toBe('practice');
    expect(s.exam).toBeUndefined();
    expect(s.queue).toHaveLength(tech.questions.length);
    expect(s.runLog).toEqual([expect.objectContaining({ worked: 5, total: 35, answered: 0, correct: 0, finished: false, toPass: 26 })]);
    expect(s.runLog![0]!.missed).toBeUndefined();
    expect(runMode(s.runLog![0]!)).toBe('Sample test');
    expect(s.practice).toEqual([]);
  });
});

describe('the result', () => {
  it('passes at the passing score and fails one below', () => {
    const result = (right: number) => E.examResult(submit(fill(begin(), right, 35 - right)), tech)!;
    expect(result(26)).toMatchObject({ correct: 26, total: 35, toPass: 26, passed: true });
    expect(result(25)).toMatchObject({ correct: 25, passed: false });
  });

  const done = submit(fill(begin(), 27, 6));

  it('counts questions without an answer as wrong', () => {
    const r = E.examResult(done, tech)!;
    expect(r).toMatchObject({ correct: 27, answered: 33, total: 35, passed: true });
    expect(r.missed).toEqual(done.queue.slice(27));
    expect(r.subelements.reduce((n, s) => n + s.correct, 0)).toBe(27);
    expect(r.subelements.map((s) => s.total)).toEqual(tech.subelements.map((s) => s.examQuestions));
    for (const s of r.subelements) expect(s.weak).toBe(s.correct / s.total < 26 / 35);
  });

  it('is recorded with the practice runs and in the run history', () => {
    expect(done.practice).toEqual([
      expect.objectContaining({ startedAt: iso(10), lastAt: iso(100), answered: 33, correct: 27, total: 35, toPass: 26, scope: 'Sample test', elapsedMs: 90_000, activeMs: 33_000 }),
    ]);
    expect(S.lastPractice(done)).toBeUndefined();
    expect(H.testResult(S.lastTest(done)!)).toBe('27 of 35, passed');
    expect(done.runLog).toEqual([
      expect.objectContaining({ worked: 35, answered: 33, correct: 27, total: 35, finished: true, toPass: 26, missed: done.queue.slice(27), endedAt: iso(100) }),
    ]);
    expect(Object.keys(done.answers)).toHaveLength(33);
  });

  it('is locked', () => {
    const q = byId.get(done.queue[0]!)!;
    expect(E.choose(done, q, (q.correct + 1) % 4)).toBe(done);
    expect(E.submitExam(done, tech.questions)).toBe(done);
    expect(S.goBack(done)).toBe(done);
    expect(S.jumpTo(done, done.queue[3]!)).toBe(done);
    expect(S.advance(done)).toBe(done);
  });

  it('can be handed in blank', () => {
    const blank = submit(begin());
    expect(E.examResult(blank, tech)).toMatchObject({ correct: 0, answered: 0, passed: false });
    expect(blank.runLog).toHaveLength(1);
    expect(reload(blank)).toEqual(blank);
  });

  it('leads to a run of exactly the missed questions, which restarts as the same', () => {
    const r = E.examResult(done, tech)!;
    const s = change(done, (x) => E.studyMissed(x, [...r.missed].reverse(), tech.questions, at(200)));
    expect(s).toMatchObject({ mode: 'study', queue: r.missed, title: 'Missed in sample test (8)', index: 0 });
    expect(s.exam).toBeUndefined();
    expect(s.runLog).toEqual(done.runLog);
    let end = s;
    for (let i = 0; i < 8; i++) end = change(end, (x) => S.advance(x, at(210 + i)));
    expect(end.runLog!.at(-1)).toMatchObject({ scope: 'Missed in sample test (8)', worked: 8, finished: true });
    expect(runMode(end.runLog!.at(-1)!)).toBe('Study');
    expect(S.restartRun(end, tech.questions, at(300))).toMatchObject({ queue: r.missed, title: 'Missed in sample test (8)', index: 0 });
    expect(reload(end)).toEqual(end);
    expect(S.startRun(end, tech.questions, end).title).toBeUndefined();
  });

  it('flags the missed ones, and nothing else', () => {
    const [a, b, c] = done.queue.slice(27) as [string, string, string];
    const before = S.setFlag(S.setFlag(S.setFlag(done, a, 'got', at(1)), b, 'followup', at(2)), done.queue[0]!, 'got', at(3));
    const s = E.flagFollowup(before, [a, b, c], at(300));
    expect(s.flags).toEqual({
      [a]: { flag: 'followup', at: iso(300) },
      [b]: { flag: 'followup', at: iso(2) },
      [c]: { flag: 'followup', at: iso(300) },
      [done.queue[0]!]: { flag: 'got', at: iso(3) },
    });
    expect(E.flagFollowup(s, [a, b, c])).toBe(s);
  });
});

describe('files, restore points and merging', () => {
  const running = fill(begin(), 3, 2);
  const done = submit(fill(begin(), 27, 6));

  it.each([['under way', running], ['submitted', done]])('%s: a session file brings it back', (_, s) => {
    expect(parseImport(serializeExport(store(s)))).toEqual({ ok: true, value: store(s) });
    expect(S.reconcile(s, tech.questions)).toEqual(s);
  });

  it.each([['under way', running], ['submitted', done]])('%s: so does a restore point', async (_, s) => {
    const h = H.createHistoryStore(memory());
    const id = await h.takeSnapshot(H.snapshotOf(store(s), ['technician']), { reason: 'flag' });
    expect((await h.readSnapshot(id!))!.store).toEqual(store(s));
    expect((await h.list()).map(H.reasonLabel)).toEqual(['Before flagging missed questions']);
  });

  it('refuses a file with a broken test', () => {
    const bad = (over: object) => parseImport(JSON.stringify({ app: 'ham-study', ...store({ ...running, ...over } as PoolSession) }));
    expect(bad({ exam: undefined }).ok).toBe(false);
    expect(bad({ mode: 'study' }).ok).toBe(false);
    expect(bad({ exam: { toPass: 26, choices: { T1A01: 4 } } }).ok).toBe(false);
    expect(bad({ exam: { toPass: 26, choices: {}, submittedAt: 'x' } }).ok).toBe(false);
  });

  it('merging keeps the test that is here and the records of both', () => {
    const other = change(submit(fill(begin(2, undefined, 400), 20, 15), 500), (x) => S.startRun(x, tech.questions, x, at(600)));
    const merged = mergeSessions(store(running), store(other), at(700)).pools.technician!;
    expect(merged.exam).toEqual(running.exam);
    expect(merged.queue).toEqual(running.queue);
    expect(merged.runLog).toEqual(other.runLog);
    expect(merged.practice[0]).toMatchObject({ toPass: 26, correct: 20 });
    // The run goes on under an id of its own.
    const after = submit(merged, 800);
    expect(after.practice).toHaveLength(2);
    expect(after.runLog).toHaveLength(2);
  });

  it('a test just begun is not overwritten by merging', () => {
    const merged = mergeSessions(store(begin()), store(done), at(700)).pools.technician!;
    expect(merged.exam).toEqual({ toPass: 26, choices: {} });
  });

  it('drops a question that the pool no longer has', () => {
    const gone = running.queue[1]!;
    const s = S.reconcile(running, tech.questions.filter((q) => q.id !== gone));
    expect(s.queue).toHaveLength(34);
    expect(s.exam!.choices).not.toHaveProperty(gone);
  });
});
