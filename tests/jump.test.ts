import { describe, expect, it } from 'vitest';
import { jumpMessage, resolveJump, runGroups } from '../src/lib/jump';
import type { Question } from '../src/lib/types';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 0 });
const questions = ['E1A01', 'E1A02', 'E1B01', 'E2A01', 'E2A02'].map(q);
const inOrder = ['E1A01', 'E1A02', 'E2A01', 'E2A02'];
const shuffled = ['E2A02', 'E1A02', 'E2A01', 'E1A01'];
const go = (input: string, queue = inOrder) => resolveJump(input, queue, questions);

describe('resolveJump', () => {
  it('takes a position within the run', () => {
    expect(go('1')).toEqual({ index: 0 });
    expect(go('4')).toEqual({ index: 3 });
    for (const out of ['0', '5', '999']) expect(go(out)).toEqual({ error: 'range', input: out });
  });

  it('takes a question id in the run, whatever its case or spacing', () => {
    expect(go('E2A01')).toEqual({ index: 2 });
    expect(go(' e2a 01 ')).toEqual({ index: 2 });
    expect(go('E1B01')).toEqual({ error: 'not-in-run', input: 'E1B01' });
    expect(go('e9a99')).toEqual({ error: 'not-in-run', input: 'E9A99' });
  });

  it('takes a group id as its first question in the run', () => {
    expect(go('e2a')).toEqual({ index: 2 });
    expect(go('E1B')).toEqual({ error: 'not-in-run', input: 'E1B' });
  });

  it('follows the queue of a shuffled run', () => {
    expect(go('E1A01', shuffled)).toEqual({ index: 3 });
    expect(go('E1A', shuffled)).toEqual({ index: 1 });
    expect(go('1', shuffled)).toEqual({ index: 0 });
  });

  it('rejects anything else', () => {
    for (const bad of ['', '  ', '-1', '1.5', 'E1', 'hello'])
      expect(go(bad)).toMatchObject({ error: 'invalid' });
  });

  it('explains what went wrong', () => {
    expect(jumpMessage({ error: 'not-in-run', input: 'E9A04' }, 599)).toBe('E9A04 is not in this run');
    expect(jumpMessage({ error: 'range', input: '600' }, 599)).toBe('Enter 1–599');
  });
});

describe('runGroups', () => {
  it('lists the groups in the run, in pool order, with counts and first positions', () => {
    expect(runGroups(inOrder, questions)).toEqual([
      { id: 'E1A', count: 2, first: 0 },
      { id: 'E2A', count: 2, first: 2 },
    ]);
    expect(runGroups(shuffled, questions)).toEqual([
      { id: 'E1A', count: 2, first: 1 },
      { id: 'E2A', count: 2, first: 0 },
    ]);
  });
});
