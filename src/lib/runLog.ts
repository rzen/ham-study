// The run history: one entry for each run that has ended, kept with the pool's
// practice records. A run ends at its end screen, or when another run replaces it.
// An entry is found by when its run started, so a run that is reopened and ended
// again keeps its one entry. Everything here is pure.
import { runTimes } from './runTimer';
import { groupsLabel } from './session';
import type { PoolSession, Question, RunLogEntry, RunSettings } from './types';

export const MAX_RUN_LOG = 200;

const FILTERS: Record<RunSettings['filter'], string> = {
  all: '',
  'exclude-got': ' · hide Know it',
  followup: ' · only Need follow-up',
};

/** "T5", "T5A, T5B", "Whole pool", and "T5 · only Need follow-up" with a filter. */
export const runLabel = ({ scope, filter }: RunSettings, questions: readonly Question[]): string =>
  groupsLabel(scope, questions) + FILTERS[filter];

/** The same, unless the run settings did not choose the run's questions. */
const labelOf = (s: PoolSession, questions: readonly Question[]) =>
  s.exam ? 'Whole pool' : (s.title ?? runLabel(s, questions));

const newest = (log: readonly RunLogEntry[]) =>
  [...log].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)).slice(-MAX_RUN_LOG);

/** The log with this session's run in it, as it stood at `endedAt`. Unchanged if no question was worked. */
function withRun(log: RunLogEntry[] | undefined, s: PoolSession, endedAt: string, questions: readonly Question[]) {
  if (!s.timer?.worked.length) return log;
  const { startedAt, worked } = s.timer;
  const atEnd = s.timer.endedAt !== undefined;
  const earlier = log?.find((r) => r.startedAt === startedAt);
  // Finished, looked at again and left: it took as long as it took.
  if (earlier?.finished && !atEnd && earlier.worked === worked.length) return log;
  const { active, elapsed } = runTimes({ ...s.timer, endedAt }, 0, new Date(endedAt));
  const answers = worked.flatMap((id) => (s.runAnswered.includes(id) ? (s.answers[id] ?? []) : []));
  const entry: RunLogEntry = {
    startedAt,
    endedAt,
    scope: labelOf(s, questions),
    total: Math.max(s.queue.length, worked.length),
    worked: worked.length,
    answered: answers.length,
    correct: answers.filter((a) => a.correct).length,
    activeMs: active,
    elapsedMs: elapsed,
    finished: atEnd || !!earlier?.finished,
    ...(s.exam ? { toPass: s.exam.toPass } : {}),
    ...(s.exam?.submittedAt ? { missed: s.queue.filter((id) => !(s.runAnswered.includes(id) && s.answers[id]?.correct)) } : {}),
  };
  return newest([...(log ?? []).filter((r) => r !== earlier), entry]);
}

/** `after`, a change made to the run in `before`, with any run that this ended in the log. */
export function logRuns(before: PoolSession, after: PoolSession, questions: readonly Question[]): PoolSession {
  const [was, now] = [before.timer, after.timer];
  let log = after.runLog;
  if (was && now && was.startedAt !== now.startedAt) log = withRun(log, before, was.endedAt ?? now.startedAt, questions);
  else if (now?.endedAt !== undefined && was?.endedAt === undefined) log = withRun(log, after, now.endedAt, questions);
  return !log || log === after.runLog ? after : { ...after, runLog: log };
}

/** Both histories in one; of the same run, the entry that ended later. */
export function mergeRunLogs(cur: PoolSession, inc: PoolSession): Pick<PoolSession, 'runLog'> {
  if (!cur.runLog && !inc.runLog) return {};
  const runs = new Map(cur.runLog?.map((r) => [r.startedAt, r]));
  for (const theirs of inc.runLog ?? []) {
    const mine = runs.get(theirs.startedAt);
    if (!mine || Date.parse(theirs.endedAt) > Date.parse(mine.endedAt)) runs.set(theirs.startedAt, theirs);
  }
  return { runLog: newest([...runs.values()]) };
}

export const runMode = ({ answered, worked, toPass }: RunLogEntry): string =>
  toPass !== undefined ? 'Sample test' : answered === 0 ? 'Study' : answered === worked ? 'Practice' : 'Both';
