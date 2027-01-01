import { buildQueue, type Rng } from './run';
import { newTimer, runTimes, withWorked } from './runTimer';
import { newSeed } from './scramble';
import type { Flag, Mode, PoolSession, PracticeRecord, Question, RunSettings } from './types';

// Every function here is pure: it returns a new session (or the same object
// when nothing changes).

const iso = (now: Date) => now.toISOString();

export const MAX_PRACTICE_RECORDS = 100;

/** "Whole pool", "E5", "E1, E2A", or "12 groups" where that would name more than four. */
export function groupsLabel(scope: RunSettings['scope'], questions: readonly Question[]): string {
  if (scope === null) return 'Whole pool';
  const picked = new Set(scope);
  const groups = new Map<string, Set<string>>();
  for (const { group } of questions) {
    const element = group.slice(0, 2);
    groups.set(element, (groups.get(element) ?? new Set()).add(group));
  }
  const parts = [...groups].flatMap(([element, all]) => {
    const chosen = [...all].filter((g) => picked.has(g));
    return chosen.length === all.size ? [element] : chosen;
  });
  return parts.length > 4 ? `${scope.length} groups` : parts.join(', ') || 'Nothing';
}

/** The same, or "Follow-ups", for a practice record. */
export function scopeLabel({ scope, filter }: RunSettings, questions: readonly Question[]): string {
  const label = groupsLabel(scope, questions);
  if (filter !== 'followup') return label;
  return scope === null ? 'Follow-ups' : `Follow-ups in ${label}`;
}

/** The current run's record, rebuilt from its locked answers. */
export function practiceRecord(s: PoolSession, questions: readonly Question[], lastAt: string): PracticeRecord {
  const answers = s.runAnswered.flatMap((id) => s.answers[id] ?? []);
  return {
    runId: s.runId,
    startedAt: s.practice.find((r) => r.runId === s.runId)?.startedAt ?? (s.exam && s.timer?.startedAt) ?? earliest(answers.map((a) => a.at)) ?? lastAt,
    lastAt,
    answered: answers.length,
    correct: answers.filter((a) => a.correct).length,
    total: Math.max(s.queue.length, answers.length),
    ...(s.exam ? { toPass: s.exam.toPass } : {}),
    order: s.exam ? 'sequential' : s.order,
    scope: s.exam ? 'Sample test' : (s.title ?? scopeLabel(s, questions)),
  };
}

const earliest = (times: string[]) =>
  times.filter((t) => !Number.isNaN(Date.parse(t))).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
const latest = (times: string[]) =>
  times.filter((t) => !Number.isNaN(Date.parse(t))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];

const lastOf = (records: PracticeRecord[]) =>
  records.reduce<PracticeRecord | undefined>(
    (best, r) => (!best || Date.parse(r.lastAt) >= Date.parse(best.lastAt) ? r : best),
    undefined,
  );
/** Sample tests are not practice here: see lastTest. */
export const lastPractice = (s: Pick<PoolSession, 'practice'>) => lastOf(s.practice.filter((r) => r.toPass === undefined));
export const lastTest = (s: Pick<PoolSession, 'practice'>) => lastOf(s.practice.filter((r) => r.toPass !== undefined));

/** Fill in what sessions saved by earlier versions did not record. */
export function upgrade(s: PoolSession, questions: readonly Question[]): PoolSession {
  let out = s;
  if (out.startedAt === undefined) {
    const startedAt = earliest([...Object.values(s.flags), ...Object.values(s.answers)].map((r) => r.at));
    if (startedAt !== undefined) out = { ...out, startedAt };
  }
  if (out.runAnswered.length && !out.practice.some((r) => r.runId === out.runId)) {
    const lastAt = latest(out.runAnswered.flatMap((id) => out.answers[id]?.at ?? []));
    if (lastAt !== undefined) out = { ...out, practice: [...out.practice, practiceRecord(out, questions, lastAt)].slice(-MAX_PRACTICE_RECORDS) };
  }
  return out;
}

export function newSession(questions: readonly Question[], now = new Date(), rng?: Rng): PoolSession {
  const settings: RunSettings = { order: 'sequential', scope: null, filter: 'all' };
  return {
    mode: 'study',
    ...settings,
    queue: buildQueue(questions, settings, {}, rng),
    index: 0,
    runAnswered: [],
    flags: {},
    answers: {},
    runId: 0,
    seed: newSeed(rng),
    practice: [],
    updatedAt: iso(now),
  };
}

/**
 * Replace the run by one of these questions. Of the old one only the run settings stay,
 * and its mode, unless that was a sample test.
 */
export function newRun(
  s: PoolSession,
  queue: string[],
  kind: Partial<Pick<PoolSession, 'mode' | 'order' | 'scope' | 'filter' | 'title' | 'exam'>>,
  now = new Date(),
  rng?: Rng,
): PoolSession {
  const { exam: _, title: __, ...kept } = s;
  return {
    ...kept,
    mode: s.mode === 'exam' ? 'study' : s.mode,
    ...kind,
    queue,
    index: 0,
    runAnswered: [],
    runId: s.runId + 1,
    seed: newSeed(rng),
    timer: { ...newTimer(now), ...(queue.length ? {} : { endedAt: iso(now) }) },
    updatedAt: iso(now),
  };
}

/** Build a new queue. Flags and answers are kept. */
export function startRun(
  s: PoolSession,
  questions: readonly Question[],
  settings: RunSettings,
  now = new Date(),
  rng?: Rng,
): PoolSession {
  const { order, scope, filter } = settings;
  const queue = buildQueue(questions, { order, scope, filter }, s.flags, rng);
  return newRun(s, queue, { order, scope: scope === null ? null : [...scope], filter }, now, rng);
}

/** The same run from the start: one of picked questions has the same ones again. */
export const restartRun = (s: PoolSession, questions: readonly Question[], now = new Date(), rng?: Rng): PoolSession =>
  s.title === undefined ? startRun(s, questions, s, now, rng) : newRun(s, s.queue, { title: s.title }, now, rng);

/** A seed for a session saved, here or in a file, before runs had one. */
export const ensureSeed = (s: PoolSession, rng?: Rng): PoolSession =>
  s.seed === undefined ? { ...s, seed: newSeed(rng) } : s;

export const currentId = (s: PoolSession): string | undefined => s.queue[s.index];

/** Between study and practice, within the run. A sample test is a run of its own. */
export function setMode(s: PoolSession, mode: Exclude<Mode, 'exam'>, now = new Date()): PoolSession {
  return s.mode === mode || s.mode === 'exam' ? s : { ...s, mode, updatedAt: iso(now) };
}

/** The committed answer for this run, if any. Committed answers are locked. */
export function runAnswer(s: PoolSession, id: string) {
  return s.runAnswered.includes(id) ? s.answers[id] : undefined;
}

export function commitAnswer(
  s: PoolSession,
  q: Question,
  choice: number,
  questions: readonly Question[],
  now = new Date(),
): PoolSession {
  if (s.mode !== 'practice' || currentId(s) !== q.id || s.runAnswered.includes(q.id)) return s;
  if (!Number.isInteger(choice) || choice < 0 || choice >= q.answers.length) return s;
  const at = iso(now);
  const next: PoolSession = {
    ...s,
    runAnswered: [...s.runAnswered, q.id],
    answers: { ...s.answers, [q.id]: { choice, correct: choice === q.correct, at } },
    startedAt: s.startedAt ?? at,
    ...(s.timer ? { timer: withWorked(s.timer, q.id) } : {}),
    updatedAt: at,
  };
  const record = practiceRecord(next, questions, at);
  const practice = [...s.practice.filter((r) => r.runId !== s.runId), record].slice(-MAX_PRACTICE_RECORDS);
  return { ...next, practice };
}

/** A practice answer to a question outside the run: recorded, but the run is untouched. */
export function peekAnswer(s: PoolSession, q: Question, choice: number, now = new Date()): PoolSession {
  if (s.mode !== 'practice' || !Number.isInteger(choice) || choice < 0 || choice >= q.answers.length) return s;
  const at = iso(now);
  return {
    ...s,
    answers: { ...s.answers, [q.id]: { choice, correct: choice === q.correct, at } },
    startedAt: s.startedAt ?? at,
    updatedAt: at,
  };
}

export function clearFlag(s: PoolSession, id: string): PoolSession {
  if (!s.flags[id]) return s;
  const flags = { ...s.flags };
  delete flags[id];
  return { ...s, flags };
}

/** Set or clear a flag in place. The run, and `updatedAt` with it, stays as it is. */
export function setFlag(s: PoolSession, id: string, flag: Flag | null, now = new Date()): PoolSession {
  if (flag === null) return clearFlag(s, id);
  const at = iso(now);
  return { ...s, flags: { ...s.flags, [id]: { flag, at } }, startedAt: s.startedAt ?? at };
}

/** A submitted sample test: it stays at its result. */
const isOver = (s: PoolSession) => s.exam?.submittedAt !== undefined;

/** Move the run to a question. Unchanged if it is not in the queue. */
export function jumpTo(s: PoolSession, id: string, now = new Date()): PoolSession {
  const index = s.queue.indexOf(id);
  return index < 0 || index === s.index || isOver(s) ? s : { ...s, ...resumed(s), index, updatedAt: iso(now) };
}

/** A flag button: set this flag, or clear it if it is already set. The run does not move. */
export function toggleFlag(s: PoolSession, id: string, flag: Flag, now = new Date()): PoolSession {
  return setFlag(s, id, s.flags[id]?.flag === flag ? null : flag, now);
}

/** Away from the end of the run, its timer goes on. */
function resumed({ timer }: PoolSession): Pick<PoolSession, 'timer'> {
  if (!timer) return {};
  const { endedAt: _, ...rest } = timer;
  return { timer: rest };
}

/** At the end of the run: stop the timer, and note the times with the practice record, if any. */
export function finish(s: PoolSession, now: Date): PoolSession {
  if (!s.timer) return s;
  const timer = { ...s.timer, endedAt: iso(now) };
  const { elapsed, active } = runTimes(timer, 0, now);
  return {
    ...s,
    timer,
    // Coming back to the end without another answer does not change the record.
    practice: s.practice.map((r) =>
      r.runId === s.runId && r.activeMs === undefined ? { ...r, elapsedMs: elapsed, activeMs: active } : r,
    ),
  };
}

/** "Next": move on, past the last question to the end of the run. Flags are untouched. */
export function advance(s: PoolSession, now = new Date()): PoolSession {
  const id = currentId(s);
  if (id === undefined) return s;
  const next: PoolSession = { ...s, index: s.index + 1, updatedAt: iso(now) };
  // In practice only an answer counts.
  if (next.timer && s.mode === 'study') next.timer = withWorked(next.timer, id);
  // After a sample test's last question comes the review; submitting is what ends it.
  if (s.exam) return next;
  return next.index === s.queue.length ? finish(next, now) : next;
}

export function goBack(s: PoolSession, now = new Date()): PoolSession {
  return s.index === 0 || isOver(s) ? s : { ...s, ...resumed(s), index: s.index - 1, updatedAt: iso(now) };
}

/** Drop anything referring to questions the current pool does not have. */
export function reconcile(s: PoolSession, questions: readonly Question[]): PoolSession {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const queued = new Set<string>();
  const queue: string[] = [];
  let index = 0;
  s.queue.forEach((id, i) => {
    if (!byId.has(id) || queued.has(id)) return;
    queued.add(id);
    queue.push(id);
    if (i < s.index) index++;
  });
  const flags = Object.fromEntries(Object.entries(s.flags).filter(([id]) => byId.has(id)));
  const answers = Object.fromEntries(
    Object.entries(s.answers)
      .filter(([id]) => byId.has(id))
      .map(([id, a]) => [id, { ...a, correct: a.choice === byId.get(id)!.correct }]),
  );
  const runAnswered = [...new Set(s.runAnswered)].filter((id) => Object.hasOwn(answers, id));
  const timer = s.timer && { ...s.timer, worked: [...new Set(s.timer.worked)].filter((id) => byId.has(id)) };
  const exam = s.exam && { ...s.exam, choices: Object.fromEntries(Object.entries(s.exam.choices).filter(([id]) => queued.has(id))) };
  // The questions still to come may all be gone. A sample test only ends by being submitted.
  if (timer && index >= queue.length && !(exam && !exam.submittedAt)) timer.endedAt ??= s.updatedAt;
  return upgrade({ ...s, queue, index, flags, answers, runAnswered, ...(timer ? { timer } : {}), ...(exam ? { exam } : {}) }, questions);
}
