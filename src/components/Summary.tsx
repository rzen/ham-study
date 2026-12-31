import type { RefObject } from 'preact';
import { practiceResult } from '../lib/history';
import type { RunStats } from '../lib/stats';
import type { PracticeRecord } from '../lib/types';

interface Props {
  stats: RunStats;
  /** this run's practice record, if anything was answered */
  practice: PracticeRecord | undefined;
  /** follow-ups available within the current scope */
  followups: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRestart: () => void;
  onFollowups: () => void;
  onShowAll: () => void;
  onBack: () => void;
}

export function Summary(p: Props) {
  const s = p.stats;
  const empty = s.total === 0;
  const items = [
    ['Questions', s.total],
    ['Know it', s.got],
    ['Need follow-up', s.followup],
    ['Unflagged', s.unflagged],
    ['Practice result', p.practice ? practiceResult(p.practice) : 'No practice in this run'],
  ] as const;
  return (
    <section class="panel mx-auto mt-5 max-w-[640px]">
      <h2 class="question !mt-0" tabIndex={-1} ref={p.headingRef}>
        {empty ? 'Nothing to show in this run' : 'End of run'}
      </h2>
      {empty ? (
        <p class="mt-2 text-muted">No questions match these settings. Change the run options, or show everything.</p>
      ) : (
        <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
          {items.map(([term, value]) => (
            <>
              <dt class="text-muted">{term}</dt>
              <dd class="text-right font-mono">{value}</dd>
            </>
          ))}
        </dl>
      )}
      <div class="mt-5 flex flex-wrap gap-2">
        {empty ? (
          <button type="button" class="btn primary" onClick={p.onShowAll}>Show all questions</button>
        ) : (
          <button type="button" class="btn primary" onClick={p.onRestart}>Restart run</button>
        )}
        {p.followups > 0 && (
          <button type="button" class="btn" onClick={p.onFollowups}>Study follow-ups ({p.followups})</button>
        )}
        {!empty && <button type="button" class="btn" onClick={p.onBack}>Back to last question</button>}
      </div>
    </section>
  );
}
