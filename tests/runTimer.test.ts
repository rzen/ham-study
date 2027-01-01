import { describe, expect, it } from 'vitest';
import * as H from '../src/lib/history';
import { mergeSessions } from '../src/lib/merge';
import {
  IDLE_LIMIT_MS, activeMs, addActive, averageText, ensureTimer, formatDuration, newActivity, noteInput, restartActivity, runTimes, setForeground, spokenDuration,
} from '../src/lib/runTimer';
import * as S from '../src/lib/session';
import { loadStore, saveSession } from '../src/lib/storage';
import { parseImport, serializeExport } from '../src/lib/transfer';
import type { PoolSession, Question, RunTimer, Store } from '../src/lib/types';
import { memory } from './memory';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 1 });
const questions = [q('E1A01'), q('E1A02'), q('E1B01')];
const all = { order: 'sequential', scope: null, filter: 'all' } as const;
const SEC = 1000;
const MIN = 60 * SEC;
/** seconds into the test */
const at = (s: number) => new Date(Date.UTC(2027, 0, 1) + s * SEC);

/** One tab, with its own clock in seconds. */
function tab(start = 0) {
  let now = start * SEC;
  let a = newActivity();
  const t = {
    to: (s: number) => ((now = s * SEC), t),
    front: () => ((a = setForeground(a, true, now)), t),
    away: () => ((a = setForeground(a, false, now)), t),
    input: () => ((a = noteInput(a, now)), t),
    restart: () => ((a = restartActivity(a, now)), t),
    get seconds() {
      return activeMs(a, now) / SEC;
    },
  };
  return t;
}

describe('active time', () => {
  it('counts only while the page is in front', () => {
    const t = tab().to(5);
    expect(t.seconds).toBe(0);
    t.front().to(15);
    expect(t.seconds).toBe(10);
    // Changing tabs: blur, then hidden.
    t.away().to(16).away().to(600);
    expect(t.seconds).toBe(10);
    // Coming back: visible and focused both say so.
    t.front().to(601).front().to(603);
    expect(t.seconds).toBe(13);
  });

  it('stops at the idle limit after the last input, and resumes at the next', () => {
    const limit = IDLE_LIMIT_MS / SEC;
    const t = tab().front().to(30).input().to(30 + limit - 1);
    expect(t.seconds).toBe(30 + limit - 1);
    t.to(3600);
    expect(t.seconds).toBe(30 + limit);
    t.input().to(3610);
    expect(t.seconds).toBe(30 + limit + 10);
    t.to(9000).away().to(9100).front().to(9101);
    expect(t.seconds).toBe(30 + limit + limit + 1);
  });

  it('ignores input while the page is not in front', () => {
    expect(tab().front().to(10).away().to(20).input().to(30).seconds).toBe(10);
  });

  it('never goes down when the clock is set back, and counts on from the next input', () => {
    const t = tab(1000).front().to(1010).input().to(400);
    expect(t.seconds).toBe(0);
    t.input().to(405);
    expect(t.seconds).toBe(15);
    expect(tab(1000).front().to(400).away().seconds).toBe(0);
  });

  it('starts again from zero, in front or not', () => {
    expect(tab().front().to(50).restart().to(53).seconds).toBe(3);
    expect(tab().front().to(50).away().restart().to(53).seconds).toBe(0);
  });

  it('two tabs: only the one in front counts', () => {
    const [a, b] = [tab().front(), tab()];
    a.to(20).away();
    b.to(20).front().to(50).away();
    a.to(50).front().to(60);
    b.to(60);
    expect([a.seconds, b.seconds]).toEqual([30, 30]);
  });
});

const run = (mode: PoolSession['mode'] = 'study') =>
  S.startRun({ ...S.newSession(questions, at(0)), mode }, questions, all, at(0), () => 0.5);
const answer = (s: PoolSession, t: number) => S.commitAnswer(s, questions.find((x) => x.id === S.currentId(s))!, 1, questions, at(t));
const times = (s: PoolSession, t: number, unsaved = 0) => runTimes(s.timer!, unsaved, at(t));

describe("the run's times", () => {
  it('elapsed is from the start, active what was counted', () => {
    const s = addActive(run(), 40 * SEC);
    expect(times(s, 90, 5 * SEC)).toEqual({ elapsed: 90 * SEC, active: 45 * SEC, average: null });
  });

  it('elapsed is never negative, nor less than active', () => {
    expect(times(run(), -500)).toMatchObject({ elapsed: 0, active: 0 });
    expect(times(addActive(run(), 40 * SEC), -500).elapsed).toBe(40 * SEC);
  });

  it('carry on after a reload', () => {
    const m = memory();
    saveSession(m, 'extra', addActive(run(), 40 * SEC));
    const s = loadStore(m).pools.extra!;
    expect(ensureTimer(s, at(300))).toBe(s);
    expect(times(s, 300, 2 * SEC)).toMatchObject({ elapsed: 300 * SEC, active: 42 * SEC });
  });

  it('start over with a new run', () => {
    const s = S.startRun(S.advance(addActive(run(), 40 * SEC), at(50)), questions, all, at(60));
    expect(s.timer).toEqual({ startedAt: at(60).toISOString(), activeMs: 0, worked: [] });
  });

  it('are not kept for a run without questions', () => {
    const s = S.startRun(run(), questions, { ...all, filter: 'followup' }, at(60));
    expect(s.timer!.endedAt).toBe(at(60).toISOString());
  });

  it('start from now in a run saved before there were any, without its earlier answers', () => {
    let { timer: _, ...old } = answer(run('practice'), 1) as PoolSession;
    old = S.advance(old, at(2));
    expect(old).not.toHaveProperty('timer');
    const s = ensureTimer(old, at(1000));
    expect(times(s, 1010)).toEqual({ elapsed: 10 * SEC, active: 0, average: null });
    expect(answer(s, 1010).timer!.worked).toEqual(['E1A02']);
    const ended = S.advance(S.advance(old, at(3)), at(4));
    expect(ensureTimer(ended, at(1000))).toBe(ended);
  });

  it('stand still at the end and go on after Back', () => {
    let s = run();
    for (const t of [10, 20]) s = S.advance(s, at(t));
    s = S.advance(addActive(s, 25 * SEC), at(30));
    expect(times(s, 5000, 9 * SEC)).toEqual({ elapsed: 30 * SEC, active: 25 * SEC, average: (25 * SEC) / 3 });
    expect(addActive(s, SEC)).toBe(s);
    for (const back of [S.goBack(s, at(40)), S.jumpTo(s, 'E1A01', at(40))]) {
      expect(back.timer).not.toHaveProperty('endedAt');
      expect(times(back, 50).elapsed).toBe(50 * SEC);
    }
  });

  it('end when the pool has lost the questions still to come', () => {
    const s = S.advance(run(), at(10));
    expect(S.reconcile(s, questions).timer).toEqual(s.timer);
    expect(S.reconcile(s, questions.slice(0, 1)).timer).toEqual({ ...s.timer, worked: ['E1A01'], endedAt: at(10).toISOString() });
  });
});

describe('questions worked through', () => {
  const worked = (s: PoolSession) => s.timer!.worked;

  it('in study: those passed with Next, each once', () => {
    let s = S.advance(run(), at(1));
    s = S.advance(S.goBack(s, at(2)), at(3));
    expect(worked(s)).toEqual(['E1A01']);
    // Jumping ahead passes nothing.
    expect(worked(S.jumpTo(s, 'E1B01', at(4)))).toEqual(['E1A01']);
  });

  it('in practice: those answered, not those skipped', () => {
    const s = S.advance(run('practice'), at(1));
    expect(worked(s)).toEqual([]);
    expect(worked(S.advance(answer(s, 2), at(3)))).toEqual(['E1A02']);
  });

  it('in a run of both modes: either, each once', () => {
    let s = S.advance(run(), at(1));
    s = answer(S.setMode(S.goBack(s, at(2)), 'practice', at(2)), 3);
    s = answer(S.advance(s, at(4)), 5);
    expect(worked(s)).toEqual(['E1A01', 'E1A02']);
  });
});

describe('the practice record', () => {
  const finished = () => {
    let s = run('practice');
    for (const t of [10, 20, 30]) s = S.advance(addActive(answer(s, t), 8 * SEC), at(t + 2));
    return s;
  };

  it('gets the times at the end of the run, not before', () => {
    const s = finished();
    expect(S.goBack(s).practice[0]).toEqual(s.practice[0]);
    expect(s.practice).toEqual([expect.objectContaining({ answered: 3, elapsedMs: 32 * SEC, activeMs: 24 * SEC })]);
    expect(answer(run('practice'), 1).practice[0]).not.toHaveProperty('activeMs');
  });

  it('keeps them on coming back to the end, unless there is another answer', () => {
    const s = finished();
    expect(S.advance(S.goBack(s, at(9000)), at(9001)).practice).toEqual(s.practice);

    let skipped = S.advance(answer(run('practice'), 1), at(2));
    skipped = S.advance(S.advance(skipped, at(3)), at(4));
    expect(skipped.practice[0]).toMatchObject({ answered: 1, elapsedMs: 4 * SEC });
    const more = answer(S.goBack(skipped, at(10)), 20);
    expect(more.practice[0]).not.toHaveProperty('elapsedMs');
    expect(S.advance(more, at(21)).practice[0]).toMatchObject({ answered: 2, elapsedMs: 21 * SEC });
  });

  it('gets them from a file that has the same run finished', () => {
    const done = finished();
    const { elapsedMs: _, activeMs: __, ...bare } = done.practice[0]!;
    const here: Store = { version: 1, pools: { extra: { ...S.goBack(done), practice: [bare] } } };
    const file: Store = { version: 1, pools: { extra: done } };
    expect(mergeSessions(here, file, at(99)).pools.extra!.practice).toEqual(done.practice);
    expect(mergeSessions(file, here, at(99)).pools.extra!.practice).toEqual(done.practice);
  });
});

describe('storing the times', () => {
  const done = S.advance(answer(S.advance(answer(S.advance(answer(run('practice'), 1), at(2)), 3), at(4)), 5), at(6));
  const store = (extra: PoolSession): Store => ({ version: 1, pools: { extra } });

  it('round-trips through a session file, storage and a restore point', async () => {
    for (const s of [done, addActive(S.advance(run(), at(1)), 1234)]) {
      expect(parseImport(serializeExport(store(s)))).toEqual({ ok: true, value: store(s) });
      const m = memory();
      saveSession(m, 'extra', s);
      expect(loadStore(m)).toEqual(store(s));
      const h = H.createHistoryStore(m);
      const id = await h.takeSnapshot(H.snapshotOf(store(s), ['extra']), { reason: 'reset' });
      expect(H.applySnapshot(store(run()), (await h.readSnapshot(id!))!)).toEqual(store(s));
    }
  });

  it.each<[string, (t: RunTimer) => unknown]>([
    ['a time that is no date', (t) => ({ ...t, startedAt: 'x' })],
    ['negative active time', (t) => ({ ...t, activeMs: -1 })],
    ['active time that is no number', (t) => ({ ...t, activeMs: null })],
    ['no list of questions', ({ worked: _, ...t }) => t],
    ['an end that is no date', (t) => ({ ...t, endedAt: 5 })],
  ])('a file with %s is refused', (_, change) => {
    const s = { ...done, timer: change(done.timer!) } as PoolSession;
    expect(parseImport(serializeExport(store(s)))).toMatchObject({ ok: false, error: expect.stringContaining('timer') });
  });

  it('merging keeps the timer of the run here', () => {
    const mine = addActive(S.advance(run(), at(1)), 7 * SEC);
    expect(mergeSessions(store(mine), store(done), at(99)).pools.extra!.timer).toEqual(mine.timer);
  });

  it('a timer that has gone on is no change to restore, nor to save again', async () => {
    const [before, later] = [store(run()), store(addActive(run(), 5 * SEC))];
    expect(H.changedPools(before, later)).toEqual([]);
    const h = H.createHistoryStore(memory());
    const save = (s: Store) => h.takeSnapshot(H.snapshotOf(s, ['extra']), { reason: 'save' });
    expect(await save(later)).toBe(await save(before));
    expect(await h.list()).toHaveLength(1);
  });
});

it('formats times', () => {
  const format = (s: number) => formatDuration(s * SEC);
  expect([0, 46.9, 60, 754, 3599.9, 3600, 3723, 36_000].map(format)).toEqual(['0:00', '0:46', '1:00', '12:34', '59:59', '1:00:00', '1:02:03', '10:00:00']);
  expect(formatDuration(-5)).toBe('0:00');
  expect([-1, 1, 46, 550, 3601, 90_000].map((s) => spokenDuration(s * SEC))).toEqual([
    '0 seconds', '1 second', '46 seconds', '9 minutes 10 seconds', '1 hour 1 second', '1 day 1 hour',
  ]);
  expect(averageText({ elapsed: 0, active: 0, average: null })).toBe('–');
  expect(averageText({ elapsed: 0, active: 9 * MIN, average: 46 * SEC })).toBe('0:46');
});
