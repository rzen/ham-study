import { useEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { dayLabel } from '../lib/history';
import type { PoolComparison, Sides, Tallies } from '../lib/merge';
import type { Flag, PoolId } from '../lib/types';
import { withBase } from '../lib/url';

export type Choice = 'merge' | 'replace' | 'cancel';

const TITLES: Record<PoolId, string> = { technician: 'Technician', general: 'General', extra: 'Extra' };
const SIDES: (keyof Sides<unknown>)[] = ['current', 'incoming', 'merged'];
const flagText = (flag: Flag | undefined) => (flag === 'got' ? 'Know it' : flag === 'followup' ? 'Need follow-up' : '—');
const day = (iso: string | undefined) => (iso === undefined ? '—' : dayLabel(iso, new Date(), true));

const ROWS: [string, (t: Tallies) => string | number][] = [
  ['Know it', (t) => t.got],
  ['Need follow-up', (t) => t.followup],
  ['Practice runs', (t) => t.runs],
  ['Started', (t) => day(t.startedAt)],
];

const Head = ({ first }: { first: string }) => (
  <thead>
    <tr>
      <th scope="col"><span class="sr-only">{first}</span></th>
      <th scope="col">This browser</th>
      <th scope="col">File</th>
      <th scope="col">After merge</th>
    </tr>
  </thead>
);

/** One row; the "After merge" cell stands out where it changes what this browser has. */
const Cells = ({ values }: { values: (string | number)[] }) => (
  <>
    <td>{values[0]}</td>
    <td>{values[1]}</td>
    <td class={values[2] === values[0] ? undefined : 'changed'}>{values[2]}</td>
  </>
);

function Pool({ pool, totals, differences }: PoolComparison) {
  const title = TITLES[pool];
  return (
    <section class="restore-pool">
      <h3 class="callsign">{title}</h3>
      <div class="restore-scroll">
        <table class="card-table" aria-label={`${title} totals`}>
          <Head first="Count" />
          <tbody>
            {ROWS.map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <Cells values={SIDES.map((side) => value(totals[side]))} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {differences.length > 0 && (
        <details>
          <summary>
            {differences.length} {differences.length === 1 ? 'question differs' : 'questions differ'}
          </summary>
          <div class="restore-scroll restore-list" tabIndex={0} role="group" aria-label={`${title} questions that differ`}>
            <table class="card-table">
              <Head first="Question" />
              <tbody>
                {differences.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">
                      <a class="link qid" href={withBase(`/${pool}/?q=${d.id}`)} target="_blank" rel="noopener">
                        {d.id}
                      </a>
                    </th>
                    <Cells values={SIDES.map((side) => flagText(d[side]))} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

interface Props {
  fileName: string;
  savedAt: string | undefined;
  pools: PoolComparison[];
  onChoose: (choice: Choice) => void;
}

/** Asks what to do with a session file that does not hold everything this browser does. */
export function RestoreDialog({ fileName, savedAt, pools, onChoose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    primary.current?.focus();
  }, []);

  // Closing the dialog itself (not just removing it) hands focus back.
  const close = (choice: Choice) => dialog.current?.close(choice);

  // In <body>, out of reach of the rail's styles and click handling.
  return createPortal(
    <dialog
      ref={dialog}
      class="restore-dialog"
      aria-labelledby="restore-title"
      onClose={() => onChoose((dialog.current?.returnValue || 'cancel') as Choice)}
    >
      <div class="restore-body">
        <h2 id="restore-title" class="text-lg font-semibold">Restore session</h2>
        <p class="restore-file">
          <span class="break-all">{fileName}</span>
          {savedAt !== undefined && <> · saved {day(savedAt)}</>}
        </p>
        <p>This browser already has progress that the file does not contain.</p>
        <p>
          <strong>Merge</strong> keeps both: for each question the most recently set flag wins, practice history is
          combined, and your place in the current run stays where it is. <strong>Replace</strong> discards this browser's
          progress and uses the file.
        </p>
        <p class="text-muted">
          A flag you cleared after saving the file will come back when merging, because a cleared flag leaves nothing to
          compare.
        </p>
        {pools.map((p) => (
          <Pool key={p.pool} {...p} />
        ))}
      </div>
      <div class="restore-actions">
        <button ref={primary} type="button" class="btn primary" onClick={() => close('merge')}>Merge</button>
        <button type="button" class="btn danger" onClick={() => close('replace')}>Replace</button>
        <button type="button" class="btn" onClick={() => close('cancel')}>Cancel</button>
      </div>
    </dialog>,
    document.body,
  );
}
