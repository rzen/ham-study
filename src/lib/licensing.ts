// The exam figures on /licensing/, read from the text of the rules.
import { runsText, type Rules } from './rules';
import type { PoolId } from './types';

export interface Exam {
  pool: PoolId;
  /** the class as the rules name it */
  name: string;
  element: number;
  questions: number;
  toPass: number;
}

const POOL_OF: Record<string, PoolId> = { Technician: 'technician', General: 'general', 'Amateur Extra': 'extra' };

const PARAGRAPH =
  /^\([a-z]\) Element (\d+): (\d+) questions concerning the privileges of an? (.+?) Class operator license\. The minimum passing score is (\d+) questions answered correctly\.$/;

/** The written exams of § 97.503. Throws if its wording is no longer what this reads. */
export function writtenExams(rules: Rules): Exam[] {
  const section = rules.sections.find((s) => s.id === '97.503');
  const exams = (section?.blocks ?? []).flatMap((b) => {
    if (b.type !== 'p' || !b.path) return [];
    const m = PARAGRAPH.exec(runsText(b.runs));
    const pool = m && POOL_OF[m[3]!];
    if (!pool) throw new Error(`§ 97.503${b.path}: cannot read the exam from its text`);
    return [{ pool, name: m[3]!, element: Number(m[1]), questions: Number(m[2]), toPass: Number(m[4]) }];
  });
  if (exams.length !== Object.keys(POOL_OF).length) throw new Error(`§ 97.503: found ${exams.length} exams`);
  return exams;
}
