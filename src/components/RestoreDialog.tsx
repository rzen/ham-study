import { useEffect, useRef } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import type { ComponentChildren } from 'preact';
import { dayLabel } from '../lib/history';
import type { Losses, PoolComparison, RestoreKind, Sides, Tallies } from '../lib/merge';
import type { Flag, PoolId } from '../lib/types';
import { withBase } from '../lib/url';

export type Choice = 'merge' | 'replace' | 'cancel';

const TITLES: Record<PoolId, string> = { technician: 'Technician', general: 'General', extra: 'Extra' };
const flagText = (flag: Flag | undefined) => (flag === 'got' ? 'Know it' : flag === 'followup' ? 'Need follow-up' : '—');
const day = (iso: string | undefined) => (iso === undefined ? '—' : dayLabel(iso, new Date(), true));

const ROWS: [string, keyof Losses, (t: Tallies) => string | number][] = [
  ['Know it', 'got', (t) => t.got],
  ['Need follow-up', 'followup', (t) => t.followup],
  ['Practice runs', 'runs', (t) => t.runs],
  ['Started', 'started', (t) => day(t.startedAt)],
];

interface View {
  explanation: ComponentChildren;
  /** heading of the last column, and the side it shows: what the primary button leaves you with */
  result: [string, keyof Sides<unknown>];
  /** mark what Replace would discard */
  showLosses: boolean;
  /** [choice, label, button style]; the first is focused */
  buttons: [Choice, string, string][];
}

const CLEARED = 'because a cleared flag leaves nothing to compare.';

const VIEWS: Record<RestoreKind, View> = {
  empty: {
    explanation: <p>This browser has no saved progress yet. The file will be loaded as is.</p>,
    result: ['After restore', 'incoming'],
    showLosses: false,
    buttons: [['replace', 'Restore', 'primary'], ['cancel', 'Cancel', '']],
  },
  identical: {
    explanation: <p>The file matches what is already here. Restoring would change nothing.</p>,
    result: ['Progress', 'current'],
    showLosses: false,
    buttons: [['cancel', 'Close', 'primary']],
  },
  'file-ahead': {
    explanation: (
      <>
        <p>
          Nothing in this browser would be lost: the file has all of its progress, or newer, and adds more. The table
          shows what. Merging and replacing would give the same progress.
        </p>
        <p>
          <strong>Restore</strong> loads the file as it is, so your place in the run and your run settings become the
          file's.
        </p>
        <p class="text-muted">A flag you cleared after saving the file will come back, {CLEARED}</p>
      </>
    ),
    result: ['After restore', 'incoming'],
    showLosses: false,
    buttons: [['replace', 'Restore', 'primary'], ['cancel', 'Cancel', '']],
  },
  'browser-ahead': {
    explanation: (
      <>
        <p>
          The file contains nothing that this browser does not already have, so merging would change nothing.
        </p>
        <p>
          <strong>Keep current</strong> leaves everything as it is. <strong>Replace</strong> discards the progress the
          file lacks and uses the file.
        </p>
      </>
    ),
    result: ['If kept', 'current'],
    showLosses: true,
    buttons: [['cancel', 'Keep current', 'primary'], ['replace', 'Replace', 'danger']],
  },
  diverged: {
    explanation: (
      <>
        <p>This browser already has progress that the file does not contain.</p>
        <p>
          <strong>Merge</strong> keeps both: for each question the most recently set flag wins, practice history is
          combined, and your place in the current run stays where it is. <strong>Replace</strong> discards this
          browser's progress and uses the file.
        </p>
        <p class="text-muted">A flag you cleared after saving the file will come back when merging, {CLEARED}</p>
      </>
    ),
    result: ['After merge', 'merged'],
    showLosses: true,
    buttons: [['merge', 'Merge', 'primary'], ['replace', 'Replace', 'danger'], ['cancel', 'Cancel', '']],
  },
};

/** "identical" needs one column; every other case shows both sides and the result. */
const columns = (kind: RestoreKind): [string, keyof Sides<unknown>][] =>
  kind === 'identical'
    ? [VIEWS[kind].result]
    : [['This browser', 'current'], ['File', 'incoming'], VIEWS[kind].result];

const Head = ({ first, kind }: { first: string; kind: RestoreKind }) => (
  <thead>
    <tr>
      <th scope="col"><span class="sr-only">{first}</span></th>
      {columns(kind).map(([label]) => (
        <th key={label} scope="col">{label}</th>
      ))}
    </tr>
  </thead>
);

/**
 * One row's values. The result stands out where it differs from this browser;
 * the file's value where taking it would discard something here.
 */
function Cells({ kind, values, lost }: { kind: RestoreKind; values: Sides<string | number>; lost: boolean }) {
  const shown = columns(kind);
  return (
    <>
      {shown.map(([label, side], i) => {
        const isResult = i === shown.length - 1;
        const isLoss = !isResult && side === 'incoming' && lost && VIEWS[kind].showLosses;
        const changed = isResult && values[side] !== values.current;
        return (
          <td key={label} class={isLoss ? 'lost' : changed ? 'changed' : undefined}>
            {values[side]}
            {isLoss && <span class="sr-only"> (Replace would discard progress here)</span>}
          </td>
        );
      })}
    </>
  );
}

const sides = <T,>(of: (side: keyof Sides<unknown>) => T): Sides<T> => ({
  current: of('current'),
  incoming: of('incoming'),
  merged: of('merged'),
});

function Pool({ kind, pool, totals, lost, differences }: PoolComparison & { kind: RestoreKind }) {
  const title = TITLES[pool];
  return (
    <section class="restore-pool">
      <h3 class="callsign">{title}</h3>
      <div class="restore-scroll">
        <table class="card-table" aria-label={`${title} totals`}>
          <Head first="Count" kind={kind} />
          <tbody>
            {ROWS.map(([label, key, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <Cells kind={kind} values={sides((side) => value(totals[side]))} lost={lost[key]} />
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
              <Head first="Question" kind={kind} />
              <tbody>
                {differences.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">
                      <a class="link qid" href={withBase(`/${pool}/?q=${d.id}`)} target="_blank" rel="noopener">
                        {d.id}
                      </a>
                    </th>
                    <Cells kind={kind} values={sides((side) => flagText(d[side]))} lost={d.current !== undefined} />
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
  kind: RestoreKind;
  fileName: string;
  savedAt: string | undefined;
  pools: PoolComparison[];
  onChoose: (choice: Choice) => void;
}

/** Says what restoring a session file would do, and asks before doing it. */
export function RestoreDialog({ kind, fileName, savedAt, pools, onChoose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLButtonElement>('.restore-actions button')?.focus();
  }, []);

  // Closing the dialog itself (not just removing it) hands focus back.
  const close = (choice: Choice) => dialog.current?.close(choice);
  const view = VIEWS[kind];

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
        {view.explanation}
        {view.showLosses && pools.some((p) => Object.values(p.lost).some(Boolean)) && (
          <p class="text-muted">
            <span class="swatch lost" aria-hidden="true" />
            Shaded in the File column: Replace would discard something this browser has, even where the number is no smaller.
          </p>
        )}
        {pools.map((p) => (
          <Pool key={p.pool} kind={kind} {...p} />
        ))}
      </div>
      <div class="restore-actions">
        {view.buttons.map(([choice, label, style]) => (
          <button key={label} type="button" class={`btn ${style}`} onClick={() => close(choice)}>{label}</button>
        ))}
      </div>
    </dialog>,
    document.body,
  );
}
