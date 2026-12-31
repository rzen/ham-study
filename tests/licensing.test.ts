import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writtenExams } from '../src/lib/licensing';
import { UTILITY_LINKS } from '../src/lib/links';
import type { Rules } from '../src/lib/rules';
import type { Pool } from '../src/lib/types';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const rules: Rules = JSON.parse(read('src/data/rules/part97.json'));
const page = read('src/pages/licensing.astro');
const exams = writtenExams(rules);

describe('the licensing page', () => {
  it('reads the exams from § 97.503', () => {
    expect(exams).toEqual([
      { pool: 'technician', name: 'Technician', element: 2, questions: 35, toPass: 26 },
      { pool: 'general', name: 'General', element: 3, questions: 35, toPass: 26 },
      { pool: 'extra', name: 'Amateur Extra', element: 4, questions: 50, toPass: 37 },
    ]);
  });

  it('refuses a § 97.503 it cannot read', () => {
    const changed: Rules = JSON.parse(JSON.stringify(rules).replace('The minimum passing score is 37', 'You must get 37'));
    expect(() => writtenExams(changed)).toThrow('97.503(c)');
  });

  it.each(exams)('$name: the pool has the exam’s number of questions, one group for each', ({ pool, questions }) => {
    const { subelements }: Pool = JSON.parse(read(`src/data/pools/${pool}.json`));
    expect(subelements.reduce((n, s) => n + s.examQuestions, 0)).toBe(questions);
    expect(subelements.reduce((n, s) => n + s.groups.length, 0)).toBe(questions);
  });

  it('agrees with the volunteer examiner card', () => {
    const card = JSON.parse(read('src/data/cards/volunteer-exam-system.json'));
    const table = card.blocks.find((b: { type: string }) => b.type === 'table');
    expect(table.rows.map((r: { cells: string[] }) => r.cells)).toEqual(
      exams.map((e) => [`${e.element} (${e.name})`, `${e.questions}`, `${e.toPass}`]),
    );
  });

  it('takes pool sizes and dates from the data', () => {
    for (const { pool } of exams) {
      const { questions, validFrom, validThrough }: Pool = JSON.parse(read(`src/data/pools/${pool}.json`));
      expect(page).not.toMatch(new RegExp(`\\b${questions.length}\\b`));
      for (const year of [validFrom, validThrough].map((d) => d.slice(0, 4))) {
        expect(page).not.toMatch(new RegExp(`(June|July) \\d+, ${year}`));
      }
    }
  });

  it('is the first footer link', () => {
    expect(UTILITY_LINKS[0]).toEqual({ label: 'Licensing basics', href: '/licensing/' });
  });
});
