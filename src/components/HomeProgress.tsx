import { useEffect, useState } from 'preact/hooks';
import { upgrade } from '../lib/session';
import { elementStats, runStats } from '../lib/stats';
import { browserStorage, loadSession, watchSession } from '../lib/storage';
import type { PoolId, PoolSession, Question, Subelement } from '../lib/types';
import { ProgressChart } from './options';
import { StudyHistory } from './StudyHistory';

interface Props {
  poolId: PoolId;
  href: string;
  subelements: Subelement[];
  /** every question id in the pool; an id starts with its group id */
  ids: string[];
}

/** The license card's progress: the rail's chart, and where the run was left. */
export default function HomeProgress({ poolId, href, subelements, ids }: Props) {
  const [session, setSession] = useState<PoolSession | undefined>(undefined);

  useEffect(() => {
    const read = () => {
      const saved = loadSession(browserStorage(), poolId);
      // Only ids and groups are needed to fill in what old sessions lack.
      setSession(saved && upgrade(saved, ids.map((id) => ({ id, group: id.slice(0, 3) }) as Question)));
    };
    read();
    // Also after coming back with the Back button, or progress in another tab.
    window.addEventListener('pageshow', read);
    const unwatch = watchSession(poolId, read);
    return () => {
      window.removeEventListener('pageshow', read);
      unwatch();
    };
  }, [poolId]);

  const questions = ids.map((id) => ({ id, group: id.slice(0, 3) }));
  const progress = elementStats(subelements, questions, session ?? { flags: {} });
  const run = session && runStats(session);

  return (
    // Sits above the card's stretched link so the columns can be hovered and
    // focused; a click here still goes where the card goes.
    <div
      class="home-progress"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) window.open(href, '_blank', 'noopener');
        else location.assign(href);
      }}
    >
      <ProgressChart {...progress} current={undefined} />
      <StudyHistory session={session} />
      {session && run && (
        <p class="mt-2 font-mono text-sm text-accent">
          {session.exam ? 'Sample test' : session.mode === 'study' ? 'Study' : 'Practice'} ·{' '}
          {session.exam
            ? session.exam.submittedAt
              ? 'see the result'
              : `answered ${Object.keys(session.exam.choices).length} of ${run.total}`
            : session.index >= run.total ? `run of ${run.total} complete` : `question ${run.position} of ${run.total}`}
        </p>
      )}
    </div>
  );
}
