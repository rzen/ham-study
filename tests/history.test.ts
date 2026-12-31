import { describe, expect, it } from 'vitest';
import { dayLabel, practiceResult } from '../src/lib/history';
import * as S from '../src/lib/session';
import { parseImport, serializeExport } from '../src/lib/transfer';
import type { PoolSession, Question } from '../src/lib/types';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 0 });
const questions = ['E1A01', 'E1B01', 'E2A01', 'E5A01'].map(q);
const day = (n: number) => new Date(2026, 11, n, 12);
const all = { order: 'sequential', scope: null, filter: 'all' } as const;
const practising = () => S.setMode(S.newSession(questions, day(1)), 'practice', day(1));
const answer = (s: PoolSession, choice: number, n: number) =>
  S.commitAnswer(s, questions.find((x) => x.id === S.currentId(s))!, choice, questions, day(n));

/** Flag the current question, then Next. */
const flagNext = (s: ReturnType<typeof S.newSession>, flag: Parameters<typeof S.toggleFlag>[2], now?: Date) =>
  S.advance(S.toggleFlag(s, S.currentId(s)!, flag, now), now);

describe('study started', () => {
  it('is set by the first flag or answer, not by moving on', () => {
    let s = S.advance(S.newSession(questions, day(1)), day(2));
    expect(s.startedAt).toBeUndefined();
    s = flagNext(s, 'got', day(3));
    s = flagNext(s, 'followup', day(4));
    expect(s.startedAt).toBe(day(3).toISOString());
    expect(answer(practising(), 0, 5).startedAt).toBe(day(5).toISOString());
  });

  it('is derived once for older sessions, from the earliest activity', () => {
    const old: PoolSession = {
      ...S.newSession(questions, day(9)),
      flags: { E1A01: { flag: 'got', at: day(4).toISOString() } },
      answers: { E2A01: { choice: 0, correct: true, at: day(2).toISOString() } },
    };
    expect(S.upgrade(old, questions).startedAt).toBe(day(2).toISOString());
    const none = S.newSession(questions, day(1));
    expect(S.upgrade(none, questions)).toBe(none);
  });
});

describe('practice history', () => {
  it('keeps one record per run, updated by each answer', () => {
    let s = answer(practising(), 0, 2);
    s = answer(S.advance(s, day(2)), 1, 3);
    expect(s.practice).toEqual([
      {
        runId: 0, startedAt: day(2).toISOString(), lastAt: day(3).toISOString(),
        answered: 2, correct: 1, total: 4, order: 'sequential', scope: 'Whole pool',
      },
    ]);
    s = answer(S.startRun(s, questions, { ...all, scope: ['E5A'] }, day(4)), 0, 5);
    expect(s.practice).toHaveLength(2);
    expect(S.lastPractice(s)).toMatchObject({ runId: 1, answered: 1, total: 1, scope: 'E5' });
  });

  it('keeps the latest 100', () => {
    let s = practising();
    for (let i = 0; i < 103; i++) s = answer(S.startRun(s, questions, all, day(2)), 0, 2);
    expect(s.practice).toHaveLength(100);
    expect(s.practice[0]!.runId).toBe(4);
  });

  it('is rebuilt for a run that was under way in an older session', () => {
    const s = answer(practising(), 0, 2);
    const { startedAt: _, ...rest } = s;
    const rebuilt = S.reconcile({ ...rest, practice: [] }, questions);
    expect(rebuilt.practice).toEqual(s.practice);
    expect(rebuilt.startedAt).toBe(s.startedAt);
  });

  it('labels the scope', () => {
    const label = (scope: string[] | null, filter: 'all' | 'followup' = 'all') =>
      S.scopeLabel({ order: 'sequential', scope, filter }, questions);
    expect(label(['E1A', 'E1B', 'E5A'])).toBe('E1, E5');
    expect(label(['E1B'])).toBe('E1B');
    expect(label(null, 'followup')).toBe('Follow-ups');
    expect(label(['E2A'], 'followup')).toBe('Follow-ups in E2');
  });
});

describe('saved files', () => {
  const file = (s: object) => serializeExport({ version: 1, pools: { extra: s as PoolSession } });

  it('round-trips the new fields and accepts files without them', () => {
    const s = answer(practising(), 0, 2);
    const back = parseImport(file(s));
    expect(back.ok && back.value.pools.extra).toEqual(s);
    const { runId: _r, practice: _p, startedAt: _s, ...old } = s;
    const loaded = parseImport(file(old));
    expect(loaded.ok && loaded.value.pools.extra).toMatchObject({ runId: 0, practice: [] });
    expect(loaded.ok && 'startedAt' in loaded.value.pools.extra!).toBe(false);
  });

  it('rejects bad values', () => {
    const s = answer(practising(), 0, 2);
    const record = s.practice[0]!;
    for (const bad of [
      { startedAt: 'soon' },
      { runId: -1 },
      { practice: {} },
      { practice: [{ ...record, correct: 2 }] },
      { practice: [{ ...record, lastAt: 5 }] },
      { practice: Array(101).fill(record) },
    ])
      expect(parseImport(file({ ...s, ...bad })).ok, JSON.stringify(bad).slice(0, 80)).toBe(false);
  });
});

describe('wording', () => {
  it('uses today, yesterday, then a date', () => {
    const at = (n: number) => dayLabel(day(n).toISOString(), day(10), false, 'en-US');
    expect([at(10), at(9), at(7)]).toEqual(['today', 'yesterday', 'Dec 7']);
    expect(dayLabel(day(7).toISOString(), day(10), true, 'en-US')).toBe('Dec 7, 2026');
  });

  it('says when a run is unfinished', () => {
    const record = { ...answer(practising(), 0, 2).practice[0]!, correct: 18, answered: 25, total: 25 };
    expect(practiceResult(record)).toBe('18 of 25 correct (72%)');
    expect(practiceResult({ ...record, correct: 14, answered: 18 })).toBe('14 of 18 answered correct (78%) · 25 in run');
  });
});
