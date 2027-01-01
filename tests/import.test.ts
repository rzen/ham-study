import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POOLS, buildPool, loadPool, serializePool } from '../scripts/import-pool.mjs';
import { parseRefs } from '../scripts/sources/russolsen.mjs';
import { mergeExplanations } from '../src/lib/pool';
import { ruleLink, ruleQuote, type Rules } from '../src/lib/rules';
import type { Pool } from '../src/lib/types';

const root = new URL('..', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const load = (id: string): Pool => JSON.parse(read(`src/data/pools/${id}.json`));
const config = (id: string) => POOLS.find((p) => p.pool === id)!;
const rules: Rules = JSON.parse(read('src/data/rules/part97.json'));

// [pool, questions, groups, figure questions, figure files, exam questions]
const EXPECTED = [
  ['technician', 409, 35, 12, 3, 35],
  ['general', 423, 35, 5, 1, 35],
  ['extra', 599, 50, 28, 10, 50],
] as const;

describe.each(EXPECTED)('imported %s pool', (id, size, groupCount, figureQuestions, figureFiles, exam) => {
  const pool = load(id);
  const prefix = config(id).idPrefix;

  it('has the expected size and shape', () => {
    expect(pool.questions).toHaveLength(size);
    expect(new Set(pool.questions.map((q) => q.id)).size).toBe(size);
    const groups = pool.subelements.flatMap((s) => s.groups.map((g) => g.id));
    expect(groups).toHaveLength(groupCount);
    expect(new Set(pool.questions.map((q) => q.group))).toEqual(new Set(groups));
    expect(pool.subelements.map((s) => s.id)).toEqual([...'1234567890'].map((n) => prefix + n));
    expect(pool.subelements.reduce((n, s) => n + s.examQuestions, 0)).toBe(exam);
    for (const q of pool.questions) {
      expect(q.id.startsWith(q.group)).toBe(true);
      expect(q.answers).toHaveLength(4);
      expect([0, 1, 2, 3]).toContain(q.correct);
    }
  });

  it('has its figure questions and figure files', () => {
    const figured = pool.questions.filter((q) => q.figure);
    expect(figured).toHaveLength(figureQuestions);
    const files = new Set(figured.map((q) => q.figure!.src));
    expect(files.size).toBe(figureFiles);
    for (const src of files) expect(existsSync(new URL(`public${src}`, root))).toBe(true);
    // the figure a question names is the one attached to it
    for (const q of figured) expect(q.question.toUpperCase(), q.id).toContain(q.figure!.id);
  });

  it('cites only rules that exist locally or lie outside Part 97', () => {
    for (const cite of pool.questions.flatMap((q) => q.refs ?? [])) {
      const link = ruleLink(cite, rules);
      if (cite.startsWith('97.')) expect(link.href, cite).not.toBeNull();
    }
  });

  it('is exactly what the importer produces', () => {
    expect(serializePool(loadPool(config(id)))).toBe(read(`src/data/pools/${id}.json`));
  });
});

it('leaves the withdrawn General questions out', () => {
  const ids = new Set(load('general').questions.map((q) => q.id));
  for (const id of ['G1A04', 'G1C08', 'G1C09', 'G1C10', 'G1E09', 'G6B09', 'G8C01', 'G9C06', 'G9D13'])
    expect(ids.has(id), id).toBe(false);
});

describe('import validation', () => {
  it('fails loudly on bad input', () => {
    const extra = config('extra');
    const good = { id: 'E1A01', question: 'q', answers: ['a', 'b', 'c', 'd'], correct: 0, correctLetter: 'A', refs: [], figureFile: '' };
    const syllabus = { subelements: [{ id: 'E1', title: '', examQuestions: 0, groups: [{ id: 'E1A', title: '' }] }] };
    const build = (records: object[], s = syllabus) => () => buildPool(extra, records, s, []);
    expect(build([good])).not.toThrow();
    expect(build([{ ...good, id: 'What' }])).toThrow(/malformed id/);
    expect(build([good, good])).toThrow(/duplicate/);
    expect(build([{ ...good, answers: ['a'] }])).toThrow(/4 non-empty/);
    expect(build([{ ...good, correct: 4 }])).toThrow(/out of range/);
    expect(build([{ ...good, correctLetter: 'B' }])).toThrow(/disagrees/);
    expect(build([{ ...good, figureFile: 'e1-1.png' }])).toThrow(/missing/);
    expect(build([good], { subelements: [] })).toThrow(/group E1A is missing/);
  });
});

describe('source refs', () => {
  const refs = (value: string) => parseRefs(value, 'x').refs;

  it('splits into canonical citations and fails on anything else', () => {
    expect(refs('[97.221(c)(1), 97.115(c)]')).toEqual(['97.221(c)(1)', '97.115(c)']);
    expect(refs('[FCC Part 97.113(a)(4)]')).toEqual(['97.113(a)(4)']);
    expect(refs('')).toEqual([]);
    expect(() => parseRefs('[97.1, see rules]', 'E1A01')).toThrow(/E1A01: unreadable/);
  });

  it('undoes the sources’ shorthand', () => {
    expect(refs('[1.1307(1)(b)(3)(i)(A)]')).toEqual(['1.1307(b)(3)(i)(A)']);
    expect(refs('[97.509(3)(i)(c)]')).toEqual(['97.509(b)(3)(i)', '97.509(c)']);
    expect(refs('[97.305(a), (c)]')).toEqual(['97.305(a)', '97.305(c)']);
    expect(refs('[97.301(a-c)]')).toEqual(['97.301(a)', '97.301(b)', '97.301(c)']);
    expect(refs('[97.111((5)(b)]')).toEqual(['97.111(b)(5)']);
    expect(refs('[97.5a]')).toEqual(['97.5(a)']);
  });

  it('keeps known authorities outside the CFR as text', () => {
    expect(parseRefs('[97.15(b), PRB-1, 101 FCC 2d 952 (1985), ITU Radio Regulations]', 'x')).toEqual({
      refs: ['97.15(b)'],
      other: ['PRB-1', '101 FCC 2d 952 (1985)', 'ITU Radio Regulations'],
    });
  });
});

describe.each(EXPECTED)('%s explanation files', (poolId) => {
  it('are well formed, filed under the matching group, and cite real rules', () => {
    const pool = load(poolId);
    const dir = `src/data/explanations/${poolId}/`;
    // not every pool has them yet
    if (!existsSync(new URL(dir, root))) return;
    const known = new Set(pool.questions.map((q) => q.id));
    for (const name of readdirSync(new URL(dir, root)).filter((n) => n.endsWith('.json'))) {
      const file = JSON.parse(read(dir + name));
      for (const [id, entry] of Object.entries(mergeExplanations(pool, { [name]: file }))) {
        for (const ref of entry.refs ?? []) expect(() => ruleQuote(ref, rules), `${id}: ${ref}`).not.toThrow();
      }
      for (const id of Object.keys(file)) {
        expect(known.has(id), `${name}: unknown id ${id}`).toBe(true);
        expect(`${id.slice(0, 3)}.json`, `${id} is in the wrong file`).toBe(name);
      }
    }
  });
});
