import { useRef, useState } from 'preact/hooks';
import { dayLabel, scoreText } from '../lib/history';
import { MAX_RUN_LOG, runMode } from '../lib/runLog';
import { formatDuration } from '../lib/runTimer';
import type { RunLogEntry } from '../lib/types';
import { SessionDialog } from './SessionDialog';

const COLUMNS = ['Started', 'Run', 'Mode', 'Questions', 'Time (total)', 'Average', 'Score'];

const started = (iso: string) => `${dayLabel(iso)}, ${new Date(iso).toLocaleTimeString(undefined, { timeStyle: 'short' })}`;

// The roles are spelled out because the narrow layout is not displayed as a table.
function Row({ run, onStudyMissed }: { run: RunLogEntry; onStudyMissed: () => void }) {
  const score = () => {
    // A submitted test is scored out of all its questions.
    if (run.missed) return `${scoreText(run.correct, run.total)}, ${run.correct >= run.toPass! ? 'passed' : 'failed'}`;
    return run.answered ? scoreText(run.correct, run.answered) : '–';
  };
  return (
    <tr role="row">
      <th scope="row" role="rowheader" title={new Date(run.startedAt).toLocaleString()}>{started(run.startedAt)}</th>
      <td role="cell" class="scope">{run.scope}</td>
      <td role="cell">{runMode(run)}</td>
      <td role="cell">
        {run.worked} of {run.total}
        {!run.finished && <span class="stopped">stopped early</span>}
      </td>
      <td role="cell" data-label="Time">{formatDuration(run.activeMs)} ({formatDuration(run.elapsedMs)})</td>
      <td role="cell" data-label="Average">{formatDuration(run.activeMs / run.worked)}</td>
      <td role="cell" data-label="Score" class={run.answered || run.missed ? undefined : 'none'}>
        {score()}
        {!!run.missed?.length && (
          <button type="button" class="link study-missed" onClick={onStudyMissed}>Study the {run.missed.length} missed</button>
        )}
      </td>
    </tr>
  );
}

/** The button for the list of ended runs, and the list. */
export function RunHistory({ log = [], onStudyMissed }: {
  log: RunLogEntry[] | undefined;
  /** start a run of the questions missed in a sample test */
  onStudyMissed: (run: RunLogEntry) => void;
}) {
  /** chosen in the list; acted on once it has closed and given focus back */
  const picked = useRef<RunLogEntry | null>(null);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" class="run-history-open" onClick={() => setOpen(true)}>Run history</button>
      {open && (
        <SessionDialog
          dialog={dialog}
          busy={false}
          onClose={() => {
            setOpen(false);
            const run = picked.current;
            picked.current = null;
            if (run) onStudyMissed(run);
          }}
          step="runs"
          title="Run history"
          body={log.length === 0 ? (
            <p>No runs yet. A run is added here when you reach its end, or start another after working on at least one question.</p>
          ) : (
            <>
              <p class="text-sm text-muted">
                Time is what you spent on the run, with the total since it started in parentheses. The newest {MAX_RUN_LOG} runs
                are kept.
              </p>
              <table class="card-table run-table" role="table" aria-label="Run history">
                <thead role="rowgroup">
                  <tr role="row">{COLUMNS.map((c) => <th key={c} scope="col" role="columnheader">{c}</th>)}</tr>
                </thead>
                <tbody role="rowgroup">{[...log].reverse().map((run) => (
                  <Row
                    key={run.startedAt}
                    run={run}
                    onStudyMissed={() => {
                      picked.current = run;
                      dialog.current?.close();
                    }}
                  />
                ))}</tbody>
              </table>
            </>
          )}
          buttons={[{ label: 'Close', style: 'primary', onClick: () => dialog.current?.close() }]}
        />
      )}
    </>
  );
}
