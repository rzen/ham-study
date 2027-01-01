// How long the run in progress has taken. Two times: elapsed, by the clock on the
// wall, and active, while the study page was in front and in use. What is stored is
// a RunTimer, in the run; the active time since it was last stored is an Activity,
// in memory. Everything here is pure; useRunTimer.ts connects it to the page.
import type { PoolSession, RunTimer } from './types';

/** Active time stops this long after the last key press, pointer, touch or scroll. */
export const IDLE_LIMIT_MS = 2 * 60_000;

// ---- Counting active time. `now` is in ms from any clock. ----

export interface Activity {
  /** counted until `from` */
  ms: number;
  /** when the stretch being counted began; null while the page is not in front */
  from: number | null;
  /** the last input; coming to the front is one */
  input: number;
}

export const newActivity = (): Activity => ({ ms: 0, from: null, input: 0 });

/** Counted up to `now`, but no further than the idle limit after the last input. */
export function activeMs({ ms, from, input }: Activity, now: number): number {
  return from === null ? ms : ms + Math.max(0, Math.min(now, input + IDLE_LIMIT_MS) - from);
}

/** The page came to the front, or left it. */
export function setForeground(a: Activity, front: boolean, now: number): Activity {
  if (front === (a.from !== null)) return a;
  return front ? { ms: a.ms, from: now, input: now } : { ms: activeMs(a, now), from: null, input: a.input };
}

/** A key press, pointer, touch or scroll. After an idle stretch, counting resumes here. */
export function noteInput(a: Activity, now: number): Activity {
  if (a.from === null) return a;
  // A clock set back starts a new stretch too, or nothing would count until it caught up.
  const broken = now > a.input + IDLE_LIMIT_MS || now < a.input;
  return broken ? { ms: activeMs(a, Math.max(now, a.input)), from: now, input: now } : { ...a, input: now };
}

/** Start again from zero, still counting if it was. */
export const restartActivity = (a: Activity, now: number): Activity =>
  a.from === null ? newActivity() : { ms: 0, from: now, input: Math.min(a.input, now) };

// ---- The timer in the run ----

export const newTimer = (now: Date): RunTimer => ({ startedAt: now.toISOString(), activeMs: 0, worked: [] });

/** A run saved before there were timers is timed from now. One at its end is left without. */
export const ensureTimer = (s: PoolSession, now = new Date()): PoolSession =>
  s.timer || s.index >= s.queue.length ? s : { ...s, timer: newTimer(now) };

/** Put active time into the run. A finished run takes no more. */
export function addActive(s: PoolSession, ms: number): PoolSession {
  const add = Math.round(ms);
  return !s.timer || s.timer.endedAt !== undefined || add <= 0
    ? s
    : { ...s, timer: { ...s.timer, activeMs: s.timer.activeMs + add } };
}

/** Count a question as worked through, once. */
export const withWorked = (t: RunTimer, id: string): RunTimer =>
  t.worked.includes(id) ? t : { ...t, worked: [...t.worked, id] };

export interface RunTimes {
  elapsed: number;
  active: number;
  /** active time per question worked through; null until there is one */
  average: number | null;
}

/** `unsaved`: active time that is not in the timer yet. */
export function runTimes(t: RunTimer, unsaved: number, now: Date): RunTimes {
  const ended = t.endedAt !== undefined;
  const active = t.activeMs + (ended ? 0 : unsaved);
  const end = ended ? Date.parse(t.endedAt!) : now.getTime();
  return {
    // Not less than the active time, should the clock have been set back.
    elapsed: Math.max(active, end - Date.parse(t.startedAt)),
    active,
    average: t.worked.length ? active / t.worked.length : null,
  };
}

/** "0:46", "12:34", and from an hour "1:02:03". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const [hours, minutes, seconds] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return hours ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/** "9 minutes 10 seconds", "1 hour 1 second", "4 days 14 hours" */
export function spokenDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts: [number, string][] = [[Math.floor(s / 86_400), 'day'], [Math.floor(s / 3600) % 24, 'hour']];
  if (s < 86_400) parts.push([Math.floor(s / 60) % 60, 'minute'], [s % 60, 'second']);
  return parts.flatMap(([n, unit]) => (n ? [`${n} ${unit}${n === 1 ? '' : 's'}`] : [])).join(' ') || '0 seconds';
}

export const averageText = ({ average }: RunTimes) => (average === null ? '–' : formatDuration(average));
