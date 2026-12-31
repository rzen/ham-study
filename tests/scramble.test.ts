import { describe, expect, it } from 'vitest';
import extra from '../src/data/pools/extra.json';
import general from '../src/data/pools/general.json';
import technician from '../src/data/pools/technician.json';
import { MAX_SEED, isAllOrNone, newSeed, optionOrder, refersByLetter } from '../src/lib/scramble';

const q = (answers: string[], id = 'T1A01') => ({ id, answers });
const plain = q(['one', 'two', 'three', 'four']);
const seeds = Array.from({ length: 500 }, (_, i) => i);
const sorted = (order: number[]) => [...order].sort((a, b) => a - b);

describe('optionOrder', () => {
  it('is pool order without a seed', () => {
    expect(optionOrder(plain, undefined)).toEqual([0, 1, 2, 3]);
  });

  it('is the same for the same seed and question', () => {
    for (const seed of [0, 1, 12345, MAX_SEED]) expect(optionOrder(plain, seed)).toEqual(optionOrder(plain, seed));
  });

  it('is a permutation for any option count', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 9]) {
      const question = q(Array.from({ length: n }, (_, i) => `option ${i}`));
      for (const seed of seeds.slice(0, 50)) {
        expect(sorted(optionOrder(question, seed))).toEqual(question.answers.map((_, i) => i));
      }
    }
  });

  it('reaches every permutation across seeds', () => {
    expect(new Set(seeds.map((s) => optionOrder(plain, s).join())).size).toBe(24);
  });

  it('differs between questions in one run', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `E1A${i}`);
    expect(new Set(ids.map((id) => optionOrder({ ...plain, id }, 7).join())).size).toBeGreaterThan(15);
  });

  it('keeps an "all of these" option in its place', () => {
    for (const at of [0, 3]) {
      const answers = ['one', 'two', 'three'];
      answers.splice(at, 0, 'All these choices are correct');
      const orders = seeds.map((s) => optionOrder(q(answers), s));
      expect(orders.every((o) => o[at] === at)).toBe(true);
      expect(new Set(orders.map((o) => o.join())).size).toBe(6);
    }
  });

  it('leaves a question with a by-letter option alone', () => {
    const question = q(['one', 'two', 'Both A and B', 'None of these choices is correct']);
    expect(seeds.every((s) => optionOrder(question, s).join() === '0,1,2,3')).toBe(true);
  });
});

describe('option wording', () => {
  it('spots references by letter', () => {
    for (const text of ['Both A and B', 'A and C', 'Either A or B', 'A, B, and C', 'Choices A and B are correct', 'Neither A nor B']) {
      expect(refersByLetter(text), text).toBe(true);
    }
    for (const text of ['Class C and D amplifiers', 'IEEE standard 14.101(B)', 'The D region', 'With the letter C', 'A dipole or a loop']) {
      expect(refersByLetter(text), text).toBe(false);
    }
  });

  it('spots "all" and "none of these"', () => {
    for (const text of [
      'All these choices are correct', 'All these answers are correct', 'All of these', 'None of the above',
      'None of these choices is correct; a non-US citizen cannot be a Volunteer Examiner',
    ]) {
      expect(isAllOrNone(text), text).toBe(true);
    }
    for (const text of ['None', 'All HF bands', 'In at least some segment of all these bands', 'None, they must obtain a US license']) {
      expect(isAllOrNone(text), text).toBe(false);
    }
  });

  it('covers every pool: no by-letter options, and "all/none" ones are last', () => {
    for (const pool of [technician, general, extra]) {
      for (const { id, answers } of pool.questions) {
        expect(answers.some(refersByLetter), id).toBe(false);
        expect(answers.findIndex(isAllOrNone), id).toBeOneOf([-1, answers.length - 1]);
      }
    }
  });
});

describe('newSeed', () => {
  it('spans 0..MAX_SEED', () => {
    expect(newSeed(() => 0)).toBe(0);
    expect(newSeed(() => 1 - Number.EPSILON)).toBe(MAX_SEED);
  });
});
