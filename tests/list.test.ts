import { describe, expect, it } from 'vitest';
import { buildRows, defaultState, parseListState, queryRows, serializeListState, type ListState } from '../src/lib/list';
import { jumpTo, newSession, peekAnswer, setFlag, setMode } from '../src/lib/session';
import type { Question } from '../src/lib/types';

const q = (id: string, more: Partial<Question> = {}): Question => ({
  id, group: id.slice(0, 3), question: `About ${id}`, answers: ['one', 'two', 'three', 'four'], correct: 0, ...more,
});
const questions = [
  q('E1A01', { question: 'Highest carrier frequency?', refs: ['97.305'] }),
  q('E1A02', { answers: ['modulation index', 'b', 'c', 'd'] }),
  q('E1B01', { figure: { id: 'E1-1', src: '' } }),
  q('E2A01'),
  q('E0A01'),
];
const rows = buildRows(questions, { E1A01: {} });
const session = {
  flags: { E1A01: { flag: 'got', at: '' }, E1B01: { flag: 'followup', at: '' } },
  answers: { E1A02: { choice: 0, correct: true, at: '' }, E2A01: { choice: 1, correct: false, at: '' } },
} as const;
const run = (change: Partial<ListState>) =>
  queryRows(rows, { ...defaultState(), ...change }, session).map((r) => r.id);

describe('question list', () => {
  it('requires every word, across id, text, answers and citations', () => {
    expect(run({ q: 'CARRIER highest' })).toEqual(['E1A01']);
    expect(run({ q: 'index modulation' })).toEqual(['E1A02']);
    expect(run({ q: '§ 97.305' })).toEqual(['E1A01']);
    expect(run({ q: 'carrier index' })).toEqual([]);
  });

  it('puts an exact id first', () => {
    const extra = buildRows([q('E1A01', { question: 'see e2a01' }), q('E2A01')], {});
    expect(queryRows(extra, { ...defaultState(), q: 'e2a01' }, session).map((r) => r.id)).toEqual(['E2A01', 'E1A01']);
  });

  it('combines filters, any-of within one and all-of between them', () => {
    expect(run({ elements: ['E1', 'E0'] })).toEqual(['E1A01', 'E1A02', 'E1B01', 'E0A01']);
    expect(run({ statuses: ['known', 'followup'] })).toEqual(['E1A01', 'E1B01']);
    expect(run({ statuses: ['unflagged'] })).toEqual(['E1A02', 'E2A01', 'E0A01']);
    expect(run({ results: ['wrong'] })).toEqual(['E2A01']);
    expect(run({ results: ['none'], elements: ['E1'] })).toEqual(['E1A01', 'E1B01']);
    expect(run({ figure: true })).toEqual(['E1B01']);
    expect(run({ rule: true })).toEqual(['E1A01']);
    expect(run({ noExplanation: true, elements: ['E1'] })).toEqual(['E1A02', 'E1B01']);
  });

  it('sorts both ways with pool order breaking ties', () => {
    expect(run({})).toEqual(['E1A01', 'E1A02', 'E1B01', 'E2A01', 'E0A01']);
    expect(run({ dir: 'desc' })).toEqual(['E0A01', 'E2A01', 'E1B01', 'E1A02', 'E1A01']);
    expect(run({ sort: 'status' })).toEqual(['E1B01', 'E1A02', 'E2A01', 'E0A01', 'E1A01']);
    expect(run({ sort: 'result' })).toEqual(['E2A01', 'E1A02', 'E1A01', 'E1B01', 'E0A01']);
    expect(run({ sort: 'group', dir: 'desc' })).toEqual(['E0A01', 'E2A01', 'E1B01', 'E1A01', 'E1A02']);
  });

  it('filters by glossary term, and ignores a malformed one', () => {
    const withTerms = buildRows(questions, {}, { E1A02: ['fsk', 'rf'] });
    expect(queryRows(withTerms, { ...defaultState(), term: 'rf' }, session).map((r) => r.id)).toEqual(['E1A02']);
    expect(queryRows(withTerms, { ...defaultState(), term: 'r' }, session)).toEqual([]);
    expect(parseListState(new URLSearchParams('term=<b>')).term).toBe('');
  });

  it('round-trips the URL, omitting defaults and ignoring junk', () => {
    expect(serializeListState(defaultState())).toBe('');
    const state: ListState = {
      q: 'a b', term: 'wsjt-x', elements: ['E1'], statuses: ['known'], results: ['none'],
      figure: true, rule: true, noExplanation: true, sort: 'status', dir: 'desc',
    };
    expect(parseListState(new URLSearchParams(serializeListState(state)))).toEqual(state);
    expect(parseListState(new URLSearchParams('status=skipped&sort=x&dir=y'))).toEqual(defaultState());
  });
});

describe('list and ?q= actions on the session', () => {
  const s = newSession(questions);

  it('flags in place without moving', () => {
    const flagged = setFlag(s, 'E2A01', 'got');
    expect(flagged).toMatchObject({ index: 0, flags: { E2A01: { flag: 'got' } } });
    expect(setFlag(flagged, 'E2A01', null).flags).toEqual({});
  });

  it('records a peek answer without touching the run', () => {
    const practice = setMode(s, 'practice');
    const next = peekAnswer(practice, questions[3]!, 0);
    expect(next.answers.E2A01).toMatchObject({ choice: 0, correct: true });
    expect([next.index, next.queue, next.runAnswered]).toEqual([0, practice.queue, []]);
    expect(peekAnswer(s, questions[3]!, 0)).toBe(s);
  });

  it('jumps only within the run', () => {
    expect(jumpTo(s, 'E1B01')).toMatchObject({ index: 2, queue: s.queue });
    expect(jumpTo(s, 'E9Z99')).toBe(s);
  });
});
