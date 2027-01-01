import { useEffect, useState } from 'preact/hooks';
import { averageText, formatDuration, runTimes, spokenDuration } from '../lib/runTimer';
import type { PoolSession } from '../lib/types';
import type { RunClock } from './useRunTimer';

/** The run's times, in the rail. Ticks by itself, so that nothing else renders with it. */
export function RunTime({ session, clock }: { session: PoolSession; clock: RunClock }) {
  const { timer } = session;
  const [, tick] = useState(0);
  const running = timer !== undefined && timer.endedAt === undefined;

  useEffect(() => {
    if (!running) return;
    let id: number | undefined;
    // Just after each whole second of the run, so that none is skipped or shown twice.
    const next = () => {
      const past = (Date.now() - Date.parse(timer.startedAt)) % 1000;
      id = window.setTimeout(() => {
        tick((n) => n + 1);
        next();
      }, 1010 - Math.max(0, past));
    };
    const onVisibility = () => {
      window.clearTimeout(id);
      if (document.hidden) return;
      tick((n) => n + 1);
      next();
    };
    if (!document.hidden) next();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running, timer?.startedAt]);

  if (!timer || !session.queue.length) return null;
  const times = runTimes(timer, clock.unsaved(), new Date());
  const spoken = `Time spent on this run: ${spokenDuration(times.active)}; ${spokenDuration(times.elapsed)} since it started; ${
    times.average === null ? 'no average per question yet' : `average ${spokenDuration(times.average)} per question`
  }`;
  return (
    <p class="run-time" title={`${spoken}. Time counts only while this page is in front and in use.`}>
      {/* "per question" would not fit the narrow rail once the times pass an hour. */}
      <span aria-hidden="true">
        Run {formatDuration(times.active)} ({formatDuration(times.elapsed)}) · avg {averageText(times)}
      </span>
      <span class="sr-only">{spoken}.</span>
    </p>
  );
}
