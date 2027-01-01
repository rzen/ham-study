import { dayLabel, practiceResult, testResult } from '../lib/history';
import { lastPractice, lastTest } from '../lib/session';
import type { PoolSession } from '../lib/types';

const full = (iso: string) => new Date(iso).toLocaleString();

/**
 * When study started, and how the last practice and the last sample test went. `liveRun` is the run whose
 * numbers are already on screen, so they are not repeated here.
 */
export function StudyHistory({ session, liveRun }: { session: PoolSession | undefined; liveRun?: number | undefined }) {
  const started = session?.startedAt;
  const last = session && lastPractice(session);
  const test = session && lastTest(session);
  return (
    <div class="history">
      <p title={started && full(started)}>{started ? `Started ${dayLabel(started, new Date(), true)}` : 'Not started'}</p>
      {!last ? (
        !test && <p>No practice yet</p>
      ) : (
        last.runId !== liveRun && (
          <p title={`${full(last.lastAt)} · ${last.scope}`}>
            Last practice {dayLabel(last.lastAt)} · {practiceResult(last)}
          </p>
        )
      )}
      {test && (
        <p title={full(test.lastAt)}>
          Last sample test {dayLabel(test.lastAt)} · {testResult(test)}
        </p>
      )}
    </div>
  );
}
