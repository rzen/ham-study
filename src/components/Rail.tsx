import type { ReferenceLayout } from '../lib/referenceLayout';
import type { ElementTally, RunStats, Tally } from '../lib/stats';
import type { Mode, PoolSession, Question, RunLogEntry, RunSettings, Subelement } from '../lib/types';
import { takingTest } from '../lib/exam';
import { JumpControl, type JumpProps } from './JumpControl';
import { FilterField, ModeSwitch, OrderField, ProgressChart, ReferenceLayoutSwitch, ScopeField, ShortcutList, useRunDraft } from './options';
import { RunHistory } from './RunHistory';
import { RunTime } from './RunTime';
import { SessionButtons, type SessionProps } from './SessionTools';
import { StudyHistory } from './StudyHistory';
import type { RunClock } from './useRunTimer';

interface Props extends SessionProps {
  session: PoolSession;
  clock: RunClock;
  stats: RunStats;
  progress: { elements: ElementTally[]; overall: Tally };
  /** subelement of the current question */
  element: string | undefined;
  subelements: Subelement[];
  questions: Question[];
  onMode: (mode: Mode) => void;
  referenceLayout: ReferenceLayout;
  onReferenceLayout: (layout: ReferenceLayout) => void;
  onStart: (settings: RunSettings) => void;
  onStudyMissed: (run: RunLogEntry) => void;
  onJump: JumpProps['onJump'];
}

/**
 * After a mouse or touch click, give focus back to the page so the study
 * shortcuts keep working. Keyboard users (click detail 0) keep their place.
 */
function releasePointerFocus(e: MouseEvent) {
  if (e.detail === 0) return;
  const rail = e.currentTarget as HTMLElement;
  setTimeout(() => {
    const active = document.activeElement;
    // Except where the click was to type or to choose.
    if (active instanceof HTMLElement && rail.contains(active) && !active.matches('input[type="text"], select')) active.blur();
  });
}

export function Rail(p: Props) {
  const { session, stats } = p;
  const testing = takingTest(session);
  const { draft, setDraft, revert, dirty } = useRunDraft(session, session.queue);
  return (
    <aside class="rail" aria-label="Options" data-options onClick={releasePointerFocus}>
      <h2 class="rail-title callsign">Options</h2>
      <div class="rail-col rail-a">
        <section>
          <h3 class="callsign">Mode</h3>
          <ModeSwitch mode={session.mode} onChange={p.onMode} />
        </section>
        <section>
          <div class="rail-head">
            <h3 class="callsign">Progress</h3>
            <RunHistory log={session.runLog} onStudyMissed={p.onStudyMissed} />
          </div>
          <div class="progress-line">
            <JumpControl session={session} questions={p.questions} subelements={p.subelements} onJump={p.onJump} />
          </div>
          <ProgressChart {...p.progress} current={p.element} />
          <StudyHistory session={session} liveRun={session.mode === 'practice' ? session.runId : undefined} />
          <RunTime session={session} clock={p.clock} />
          {session.mode === 'practice' && (
            <p class="progress-line">
              Answered {stats.answered} · Correct {stats.correct} · {stats.percent === null ? '—' : `${stats.percent}%`}
            </p>
          )}
          {testing && <p class="progress-line">Answered {Object.keys(session.exam!.choices).length} of {session.queue.length}</p>}
        </section>
        {!session.exam && (
          <>
            <OrderField draft={draft} onChange={setDraft} />
            <FilterField draft={draft} onChange={setDraft} />
          </>
        )}
      </div>
      <div class="rail-col rail-b">
        {session.exam ? (
          <p class="text-muted">Order, filter and scope do not apply to a sample test: it has one question from each group of the pool.</p>
        ) : (
          <ScopeField draft={draft} onChange={setDraft} subelements={p.subelements} questions={p.questions} />
        )}
      </div>
      {!dirty && session.title !== undefined && (
        <div class="pending">
          <p>This run: {session.title}</p>
          <div class="mt-1.5">
            <button type="button" class="btn" onClick={() => p.onStart(draft)}>Start a run with the options above</button>
          </div>
        </div>
      )}
      {dirty && !session.exam && (
        <div class="pending">
          <p role="status">Changes apply to a new run.</p>
          <div class="mt-1.5 flex flex-wrap gap-2">
            <button type="button" class="btn primary" onClick={() => p.onStart(draft)}>Start new run</button>
            <button type="button" class="btn" onClick={revert}>Revert</button>
          </div>
        </div>
      )}
      <div class="rail-col rail-c">
        <section>
          <h3 class="callsign">Session</h3>
          <SessionButtons poolId={p.poolId} storage={p.storage} getStore={p.getStore} onLoad={p.onLoad} tidy={p.tidy} onReset={p.onReset} askRef={p.askRef} />
        </section>
        {!session.exam && (
          <section class="theme-row">
            <h3 class="callsign">Reference</h3>
            <ReferenceLayoutSwitch layout={p.referenceLayout} onChange={p.onReferenceLayout} />
          </section>
        )}
        {(!session.exam || testing) && (
          <section>
            <h3 class="callsign">Keyboard</h3>
            <ShortcutList test={testing} />
          </section>
        )}
      </div>
    </aside>
  );
}
