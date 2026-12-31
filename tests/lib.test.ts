import { describe, expect, it } from 'vitest';
import { keyToAction } from '../src/lib/keys';
import { editionLine, label, mergeExplanations, placeOf } from '../src/lib/pool';
import { parseRichText } from '../src/lib/richtext';
import { buildQueue, sameSettings, shuffle, toggleScope } from '../src/lib/run';
import * as S from '../src/lib/session';
import { elementStats, runStats } from '../src/lib/stats';
import { STORAGE_KEY, loadStore, openSession, saveSession, type StorageLike } from '../src/lib/storage';
import { exportFilename, parseImport, serializeExport } from '../src/lib/transfer';
import type { Pool, Question, Store } from '../src/lib/types';

const q = (id: string, correct = 1): Question => ({
  id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct,
});
const questions = [q('E1A01'), q('E1A02', 2), q('E1B01'), q('E2A01')];
const ids = questions.map((x) => x.id);
const now = new Date('2026-01-02T03:04:05Z');
const fresh = () => S.newSession(questions, now, () => 0.5);
const seq = { order: 'sequential', scope: null, filter: 'all' } as const;
const rng = () => {
  const values = [0.1, 0.7, 0.4];
  let i = 0;
  return () => values[i++ % values.length]!;
};

const memory = (initial?: string): StorageLike => {
  const data = new Map(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

/** Flag the current question, then Next. */
const flagNext = (s: ReturnType<typeof S.newSession>, flag: Parameters<typeof S.toggleFlag>[2], now?: Date) =>
  S.advance(S.toggleFlag(s, S.currentId(s)!, flag, now), now);

describe('queue', () => {
  it('shuffles deterministically with an injected RNG, without mutating input', () => {
    const a = shuffle(ids, rng());
    expect(a).toEqual(shuffle(ids, rng()));
    expect([...a].sort()).toEqual(ids);
    expect(a).not.toEqual(ids);
    expect(ids[0]).toBe('E1A01');
  });

  it('applies scope and filter', () => {
    const flags = { E1A01: { flag: 'got', at: '' }, E2A01: { flag: 'followup', at: '' } } as const;
    expect(buildQueue(questions, seq, flags)).toEqual(ids);
    expect(buildQueue(questions, { ...seq, scope: ['E1A'] }, flags)).toEqual(['E1A01', 'E1A02']);
    expect(buildQueue(questions, { ...seq, scope: [] }, flags)).toEqual([]);
    expect(buildQueue(questions, { ...seq, filter: 'exclude-got' }, flags)).toEqual(['E1A02', 'E1B01', 'E2A01']);
    expect(buildQueue(questions, { ...seq, filter: 'followup' }, flags)).toEqual(['E2A01']);
  });
});

describe('pending run settings', () => {
  it('compares settings ignoring scope order', () => {
    const a = { ...seq, scope: ['E1B', 'E1A'] };
    expect(sameSettings(a, { ...seq, scope: ['E1A', 'E1B'] })).toBe(true);
    expect(sameSettings(a, { ...seq, scope: null })).toBe(false);
    expect(sameSettings(seq, { ...seq, order: 'shuffled' })).toBe(false);
    expect(sameSettings(seq, { ...seq, filter: 'followup' })).toBe(false);
  });

  it('toggles scope, returning to the whole pool when nothing is ticked', () => {
    expect(toggleScope(null, ['E1B', 'E1A'], true)).toEqual(['E1A', 'E1B']);
    expect(toggleScope(['E1A', 'E1B'], ['E1A'], false)).toEqual(['E1B']);
    expect(toggleScope(['E1B'], ['E1B'], false)).toBeNull();
  });
});

describe('session', () => {
  it('flags in place; only Next moves; back and clear work', () => {
    let s = S.toggleFlag(fresh(), 'E1A01', 'got', now);
    expect(s).toMatchObject({ index: 0, flags: { E1A01: { flag: 'got' } } });
    expect(S.toggleFlag(s, 'E1A01', 'got', now).flags).toEqual({});
    expect(S.toggleFlag(s, 'E1A01', 'followup', now).flags.E1A01?.flag).toBe('followup');
    s = S.advance(S.toggleFlag(S.advance(s, now), 'E1A02', 'followup', now), now);
    expect(s.index).toBe(2);
    expect(Object.keys(s.flags)).toEqual(['E1A01', 'E1A02']);
    expect(S.clearFlag(s, 'E1A01', now).flags.E1A01).toBeUndefined();
    s = S.advance(S.advance(s));
    expect(s.index).toBe(4);
    expect(S.advance(s)).toBe(s);
    expect(S.goBack(fresh())).toMatchObject({ index: 0 });
  });

  it('commits only in practice mode and locks the answer for the run', () => {
    const first = questions[0]!;
    expect(S.commitAnswer(fresh(), first, 1, questions, now).answers).toEqual({});
    let s = S.setMode(fresh(), 'practice', now);
    s = S.commitAnswer(s, first, 0, questions, now);
    expect(S.runAnswer(s, 'E1A01')).toMatchObject({ choice: 0, correct: false });
    expect(S.commitAnswer(s, first, 1, questions, now)).toBe(s);
    expect(S.commitAnswer(s, questions[1]!, 1, questions, now)).toBe(s);

    const again = S.startRun(s, questions, seq, now);
    expect(S.runAnswer(again, 'E1A01')).toBeUndefined();
    expect(again.answers.E1A01).toBeDefined();
    expect(S.commitAnswer(again, first, 1, questions, now).answers.E1A01!.correct).toBe(true);
  });

  it('keeps flags across runs and reports run stats', () => {
    let s = S.setMode(fresh(), 'practice');
    s = flagNext(S.commitAnswer(s, questions[0]!, 1, questions), 'got');
    s = flagNext(S.commitAnswer(s, questions[1]!, 0, questions), 'followup');
    s = S.commitAnswer(s, questions[2]!, 1, questions);
    expect(runStats(s)).toEqual({
      total: 4, position: 3, answered: 3, correct: 2, percent: 67, got: 1, followup: 1, unflagged: 2,
    });
    const next = S.startRun(s, questions, { ...seq, filter: 'followup' });
    expect(next.queue).toEqual(['E1A02']);
    expect(next.flags).toEqual(s.flags);
    expect(runStats(next)).toMatchObject({ answered: 0, percent: null });
    expect(runStats({ ...next, queue: [] })).toMatchObject({ total: 0, position: 0 });
  });

  it('reconciles against the current pool and re-scores answers', () => {
    const s = S.reconcile(
      {
        ...fresh(),
        queue: ['GONE', 'E1A01', 'E1A02'],
        index: 2,
        flags: { GONE: { flag: 'got', at: '' } },
        answers: { E1A01: { choice: 1, correct: false, at: '' }, GONE: { choice: 0, correct: true, at: '' } },
        runAnswered: ['E1A01', 'GONE'],
      },
      questions,
    );
    expect(s).toMatchObject({ queue: ['E1A01', 'E1A02'], index: 1, flags: {}, runAnswered: ['E1A01'] });
    expect(s.answers).toEqual({ E1A01: { choice: 1, correct: true, at: '' } });
  });

  it('seeds a new run, and keeps the seed for as long as the run lasts', () => {
    let s = S.setMode(S.newSession(questions, now, () => 0.25), 'practice', now);
    expect(s.seed).toBe(2 ** 30);
    const { seed } = s;
    s = S.advance(S.commitAnswer(s, questions[0]!, 0, questions, now), now);
    expect([s.seed, S.reconcile(s, questions).seed, S.jumpTo(s, 'E1A01', now).seed]).toEqual([seed, seed, seed]);
    expect(S.startRun(s, questions, seq, now, () => 0.75).seed).toBe(3 * 2 ** 30);
  });

  it('seeds a session that has no seed, once', () => {
    const { seed, ...old } = fresh();
    const seeded = S.ensureSeed(old, () => 0.25);
    expect(seeded).toEqual({ ...old, seed: 2 ** 30 });
    expect(S.ensureSeed(seeded)).toBe(seeded);
  });

  it('leaves seeding to whoever loads the session', () => {
    const { seed, ...old } = S.setMode(fresh(), 'practice', now);
    const s = S.reconcile(old, questions);
    expect(s).not.toHaveProperty('seed');
    expect(S.commitAnswer(s, questions[0]!, 1, questions, now)).not.toHaveProperty('seed');
    expect(S.startRun(s, questions, seq, now).seed).toBeTypeOf('number');
  });
});

describe('progress by subelement', () => {
  const subelements = [
    { id: 'E1', title: 'One', examQuestions: 1, groups: [{ id: 'E1A', title: '' }, { id: 'E1B', title: '' }] },
    { id: 'E2', title: 'Two', examQuestions: 1, groups: [{ id: 'E2A', title: '' }] },
  ];

  it('tallies known, follow-up and unflagged', () => {
    let s = S.advance(fresh(), now);
    s = flagNext(s, 'got', now);
    s = flagNext(s, 'followup', now);
    expect(elementStats(subelements, questions, s)).toEqual({
      elements: [
        { id: 'E1', title: 'One', total: 3, known: 1, followup: 1, unflagged: 1 },
        { id: 'E2', title: 'Two', total: 1, known: 0, followup: 0, unflagged: 1 },
      ],
      overall: { total: 4, known: 1, followup: 1, unflagged: 2 },
    });
  });

  it('loads older session files and drops the retired "seen" field', () => {
    const v = JSON.parse(serializeExport({ version: 1, pools: { extra: fresh() } }, now));
    v.pools.extra.seen = { E1A01: 't' };
    const result = parseImport(JSON.stringify(v));
    expect(result).toEqual({ ok: true, value: { version: 1, pools: { extra: fresh() } } });
  });
});

describe('export, import and storage', () => {
  const store = (): Store => ({ version: 1, pools: { extra: flagNext(fresh(), 'got', now) } });
  const file = (change: (s: any) => void) => {
    const v = JSON.parse(serializeExport(store(), now));
    change(v);
    return parseImport(JSON.stringify(v));
  };

  it('round-trips', () => {
    const text = serializeExport(store(), now);
    expect(JSON.parse(text)).toMatchObject({ app: 'ham-study', exportedAt: now.toISOString(), version: 1 });
    expect(parseImport(text)).toEqual({ ok: true, value: store() });
    expect(exportFilename(new Date(2026, 0, 5, 9, 4, 7))).toBe('ham-study-session-2026-01-05-090407.json');
    expect(exportFilename(new Date(2026, 11, 31, 23, 59, 59))).toBe('ham-study-session-2026-12-31-235959.json');
  });

  it('accepts a file saved before runs had a seed', () => {
    const result = file((v) => delete v.pools.extra.seed);
    expect(result.ok && result.value.pools.extra).not.toHaveProperty('seed');
    expect(result.ok).toBe(true);
  });

  it.each([
    ['wrong app', (v: any) => (v.app = 'other')],
    ['wrong version', (v: any) => (v.version = 2)],
    ['pools not an object', (v: any) => (v.pools = [])],
    ['bad mode', (v: any) => (v.pools.extra.mode = 'x')],
    ['non-string queue id', (v: any) => (v.pools.extra.queue = [1])],
    ['index past the end', (v: any) => (v.pools.extra.index = 99999)],
    ['bad flag', (v: any) => (v.pools.extra.flags.E1A01.flag = 'nope')],
    ['choice out of range', (v: any) => (v.pools.extra.answers = { E1A01: { choice: 4, correct: true, at: '' } })],
    ['negative seed', (v: any) => (v.pools.extra.seed = -1)],
    ['fractional seed', (v: any) => (v.pools.extra.seed = 1.5)],
    ['seed too large', (v: any) => (v.pools.extra.seed = 2 ** 32)],
    ['non-numeric seed', (v: any) => (v.pools.extra.seed = '7')],
    ['missing field', (v: any) => delete v.pools.extra.queue],
  ])('rejects %s', (_name, change) => {
    expect(file(change).ok).toBe(false);
  });

  it('rejects non-JSON and ignores unknown extras', () => {
    expect(parseImport('nope').ok).toBe(false);
    expect(parseImport('null').ok).toBe(false);
    const result = file((v) => {
      v.pools.bogus = 1;
      v.pools.extra.surprise = true;
    });
    expect(result).toEqual({ ok: true, value: store() });
  });

  it('tolerates missing, corrupt and unavailable storage', () => {
    const empty = { version: 1, pools: {} };
    expect(loadStore(null)).toEqual(empty);
    expect(loadStore(memory())).toEqual(empty);
    expect(loadStore(memory('{bad'))).toEqual(empty);
    expect(loadStore({ getItem: () => { throw new Error('denied'); }, setItem() {} })).toEqual(empty);
    expect(saveSession(null, 'extra', fresh())).toBe(false);
    expect(saveSession({ getItem: () => null, setItem: () => { throw new Error('full'); } }, 'extra', fresh())).toBe(false);
  });

  it('seeds a stored session without a seed at load, and keeps that seed', () => {
    const { seed, ...old } = flagNext(fresh(), 'got', now);
    const m = memory(JSON.stringify({ version: 1, pools: { extra: old } }));
    const first = openSession(m, 'extra', questions)!;
    expect(first.unsaved).toBe(false);
    expect(first.session).toEqual({ ...old, seed: expect.any(Number) });
    expect(loadStore(m).pools.extra).toEqual(first.session);
    expect(openSession(m, 'extra', questions)!.session.seed).toBe(first.session.seed);
  });

  it('writes nothing for a seeded or absent session, and says when a seed could not be saved', () => {
    const { seed, ...old } = fresh();
    const readOnly = (s: object) => ({
      getItem: () => JSON.stringify({ version: 1, pools: { extra: s } }),
      setItem: () => { throw new Error('full'); },
    });
    expect(openSession(readOnly(fresh()), 'extra', questions)!.unsaved).toBe(false);
    expect(openSession(readOnly(old), 'extra', questions)!.unsaved).toBe(true);
    expect(openSession(memory(), 'extra', questions)).toBeUndefined();
  });

  it('saving one pool keeps the others', () => {
    const m = memory(JSON.stringify({ version: 1, pools: { general: fresh() } }));
    expect(saveSession(m, 'extra', fresh())).toBe(true);
    expect(Object.keys(loadStore(m).pools).sort()).toEqual(['extra', 'general']);
  });
});

describe('keys', () => {
  it('maps shortcuts and respects focus', () => {
    expect(keyToAction('3', 'none')).toEqual({ type: 'select', choice: 2 });
    expect(keyToAction('D', 'answer')).toEqual({ type: 'select', choice: 3 });
    expect(keyToAction('Enter', 'answer')).toEqual({ type: 'commit' });
    expect(keyToAction('Enter', 'button')).toBeNull();
    expect(keyToAction('k', 'button')).toEqual({ type: 'got' });
    expect(keyToAction('G', 'none')).toEqual({ type: 'got' });
    expect(keyToAction('F', 'none')).toEqual({ type: 'followup' });
    expect(keyToAction('ArrowRight', 'none')).toEqual({ type: 'skip' });
    expect(keyToAction('n', 'none')).toEqual({ type: 'skip' });
    expect(keyToAction('S', 'none')).toEqual({ type: 'skip' });
    expect(keyToAction('ArrowLeft', 'answer')).toBeNull();
    expect(keyToAction('g', 'field')).toBeNull();
    expect(keyToAction('5', 'none')).toBeNull();
  });
});

describe('text and pool helpers', () => {
  it('parses only paragraphs, bold and code; HTML stays text', () => {
    expect(parseRichText('a **b `c`** <img>\n\n`d**e`')).toEqual([
      [
        { type: 'text', text: 'a ' },
        { type: 'bold', children: [{ type: 'text', text: 'b ' }, { type: 'code', text: 'c' }] },
        { type: 'text', text: ' <img>' },
      ],
      [{ type: 'code', text: 'd**e' }],
    ]);
  });

  it('labels and describes', () => {
    expect(label({ id: 'E1A', title: '' })).toBe('E1A');
    expect(label({ id: 'E1A', title: 'T' })).toBe('E1A: T');
    expect(editionLine({ edition: '2024-2028', validThrough: '2028-06-30' })).toBe(
      '2024–2028 pool, valid through June 30, 2028',
    );
  });

  it('merges explanations, ignoring unknown ids and rejecting malformed entries', () => {
    const pool = { pool: 'extra', questions } as unknown as Pool;
    expect(mergeExplanations(pool, { a: { E1A01: { why: 'w', refs: ['97.1'] } }, b: { E9Z99: { why: 'w' } } })).toEqual({
      E1A01: { why: 'w', refs: ['97.1'] },
    });
    expect(() => mergeExplanations(pool, { a: { E1A01: { tip: 't' } } })).toThrow(/E1A01/);
    expect(() => mergeExplanations(pool, { a: { E1A01: { why: 'w', refs: '97.1' } } })).toThrow(/refs/);
  });
});

describe('placeOf', () => {
  const subelements = [
    { id: 'E1', title: 'One', examQuestions: 1, groups: [{ id: 'E1A', title: 'First' }] },
    { id: 'E2', title: 'Two', examQuestions: 1, groups: [{ id: 'E2A', title: '' }] },
  ];

  it('finds the subelement and group, or nothing', () => {
    expect(placeOf(subelements, 'E2A')).toEqual({ subelement: subelements[1], group: subelements[1]!.groups[0] });
    expect(placeOf(subelements, 'E9Z')).toBeUndefined();
  });
});
