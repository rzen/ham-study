// The sample test: a run put together as the real exam is, one question from each
// group of the pool, answered without any feedback and judged when it is submitted.
// Until then the choices are only in the run's `exam`; nothing else knows of them.
// Everything here is pure.
import type { Exam } from './licensing';
import type { Rng } from './run';
import { MAX_PRACTICE_RECORDS, finish, newRun, practiceRecord } from './session';
import { withWorked } from './runTimer';
import type { FlagRecord, Pool, PoolSession, Question, Subelement } from './types';

/** Throws unless one question from each group makes an exam of the size the rules set. */
export function checkExam(pool: Pick<Pool, 'pool' | 'subelements' | 'questions'>, exam: Pick<Exam, 'questions'>): void {
  const groups = pool.subelements.flatMap((s) => s.groups);
  if (groups.length !== exam.questions) throw new Error(`${pool.pool}: ${groups.length} groups for ${exam.questions} exam questions`);
  const used = new Set(pool.questions.map((q) => q.group));
  const empty = groups.filter((g) => !used.has(g.id)).map((g) => g.id);
  if (empty.length) throw new Error(`${pool.pool}: no questions in ${empty.join(', ')}`);
}

/** One question of each group, each as likely as the others in its group, in pool order. */
export function drawSample(subelements: readonly Subelement[], questions: readonly Question[], rng: Rng = Math.random): string[] {
  const members = new Map<string, string[]>();
  for (const { id, group } of questions) members.set(group, [...(members.get(group) ?? []), id]);
  return subelements.flatMap((s) => s.groups).flatMap((g) => {
    const ids = members.get(g.id);
    return ids ? [ids[Math.floor(rng() * ids.length)]!] : [];
  });
}

/** A test that has not been submitted: nothing on screen may tell an answer. */
export const takingTest = (s: PoolSession): boolean => s.exam !== undefined && s.exam.submittedAt === undefined;

/**
 * Replace the run with a sample test. The run settings stay as they were: they do
 * not apply to the test, and are there again for the run after it.
 */
export function startExam(s: PoolSession, pool: Pick<Pool, 'subelements' | 'questions'>, toPass: number, now = new Date(), rng?: Rng): PoolSession {
  return newRun(s, drawSample(pool.subelements, pool.questions, rng), { mode: 'exam', exam: { toPass, choices: {} } }, now, rng);
}

/** Answer a question, or change the answer. `choice` is the pool's option index. */
export function choose(s: PoolSession, q: Question, choice: number, now = new Date()): PoolSession {
  if (!s.exam || !takingTest(s) || !s.queue.includes(q.id) || s.exam.choices[q.id] === choice) return s;
  if (!Number.isInteger(choice) || choice < 0 || choice >= q.answers.length) return s;
  const at = now.toISOString();
  return {
    ...s,
    exam: { ...s.exam, choices: { ...s.exam.choices, [q.id]: choice } },
    startedAt: s.startedAt ?? at,
    ...(s.timer ? { timer: withWorked(s.timer, q.id) } : {}),
    updatedAt: at,
  };
}

/** To the list of all questions, from where the test is submitted: the place after the last question. */
export const toReview = (s: PoolSession, now = new Date()): PoolSession =>
  !takingTest(s) || s.index === s.queue.length ? s : { ...s, index: s.queue.length, updatedAt: now.toISOString() };

/**
 * Hand the test in: judge it, lock it and stop its time. Its answers then count as
 * the latest ones, like those of a practice run. A question without an answer is
 * wrong, and counts as worked through like the others.
 */
export function submitExam(s: PoolSession, questions: readonly Question[], now = new Date()): PoolSession {
  if (!s.exam || !takingTest(s)) return s;
  const at = now.toISOString();
  const { choices } = s.exam;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const answered = s.queue.filter((id) => byId.has(id) && choices[id] !== undefined);
  const next: PoolSession = {
    ...s,
    index: s.queue.length,
    exam: { ...s.exam, submittedAt: at },
    runAnswered: answered,
    answers: {
      ...s.answers,
      ...Object.fromEntries(answered.map((id) => [id, { choice: choices[id]!, correct: choices[id] === byId.get(id)!.correct, at }])),
    },
    startedAt: s.startedAt ?? at,
    ...(s.timer ? { timer: { ...s.timer, worked: [...s.queue] } } : {}),
    updatedAt: at,
  };
  const practice = [...s.practice.filter((r) => r.runId !== s.runId), practiceRecord(next, questions, at)].slice(-MAX_PRACTICE_RECORDS);
  return finish({ ...next, practice }, now);
}

export interface ExamItem {
  question: Question;
  /** the pool's option index; unset if not answered */
  choice: number | undefined;
  right: boolean;
}

export interface SubelementScore {
  id: string;
  title: string;
  correct: number;
  total: number;
  /** a smaller share right than it takes to pass the whole test */
  weak: boolean;
}

export interface ExamResult {
  /** in test order */
  items: ExamItem[];
  missed: string[];
  correct: number;
  total: number;
  answered: number;
  toPass: number;
  passed: boolean;
  /** in pool order */
  subelements: SubelementScore[];
}

export const percent = (correct: number, total: number): number => (total ? Math.round((correct / total) * 100) : 0);

/** Null without a submitted test. */
export function examResult(s: PoolSession, { subelements, questions }: Pick<Pool, 'subelements' | 'questions'>): ExamResult | null {
  if (!s.exam?.submittedAt) return null;
  const { choices, toPass } = s.exam;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const items = s.queue.flatMap((id): ExamItem[] => {
    const question = byId.get(id);
    return question ? [{ question, choice: choices[id], right: choices[id] === question.correct }] : [];
  });
  const total = items.length;
  const correct = items.filter((i) => i.right).length;
  return {
    items,
    missed: items.filter((i) => !i.right).map((i) => i.question.id),
    correct,
    total,
    answered: items.filter((i) => i.choice !== undefined).length,
    toPass,
    passed: correct >= toPass,
    subelements: subelements.flatMap(({ id, title, groups }) => {
      const own = new Set(groups.map((g) => g.id));
      const here = items.filter((i) => own.has(i.question.group));
      const right = here.filter((i) => i.right).length;
      return here.length ? [{ id, title, correct: right, total: here.length, weak: right * total < toPass * here.length }] : [];
    }),
  };
}

/** A run of just these questions, in pool order, to study. */
export function studyMissed(s: PoolSession, missed: readonly string[], questions: readonly Question[], now = new Date(), rng?: Rng): PoolSession {
  const picked = new Set(missed);
  const queue = questions.filter((q) => picked.has(q.id)).map((q) => q.id);
  return newRun(s, queue, { mode: 'study', title: `Missed in sample test (${queue.length})` }, now, rng);
}

/** Set Need follow-up on each, whatever its flag was. One that has it already keeps its date. */
export function flagFollowup(s: PoolSession, ids: readonly string[], now = new Date()): PoolSession {
  const at = now.toISOString();
  const change = ids.filter((id) => s.flags[id]?.flag !== 'followup');
  if (!change.length) return s;
  const flags: Record<string, FlagRecord> = { ...s.flags };
  for (const id of change) flags[id] = { flag: 'followup', at };
  return { ...s, flags, startedAt: s.startedAt ?? at };
}
