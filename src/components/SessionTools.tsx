import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { classifyRestore, compareSessions, countDiscards, discardText, mergeSessions } from '../lib/merge';
import {
  POOL_NAMES,
  applySnapshot,
  changedPools,
  clock,
  createHistoryStore,
  reasonLabel,
  snapshotOf,
  type HistoryEntry,
  type Reason,
  type Snapshot,
} from '../lib/history';
import { storageStats, type StorageLike, type StorageStats } from '../lib/storage';
import { MAX_IMPORT_BYTES, exportFilename, exportedAt, parseImport, serializeExport } from '../lib/transfer';
import { POOL_IDS, type PoolId, type Store } from '../lib/types';
import { HistoryList } from './HistoryList';
import { RestoreComparison, replaceDiscards, restoreButtons, type Choice } from './RestoreDialog';
import { SessionDialog, type DialogContent } from './SessionDialog';

export interface SessionProps {
  poolId: PoolId;
  storage: StorageLike | null;
  getStore: () => Store;
  onLoad: (store: Store) => void;
  /** drops what a restored file says about questions this pool does not have */
  tidy: (store: Store) => Store;
  onReset: () => void;
  /** receives the way for other parts of the page to ask for an action with a restore point */
  askRef?: RefObject<((ask: Ask) => void) | null>;
}

/** Something that overwrites progress. */
export interface Action {
  reason: Reason;
  detail?: string;
  /** the button that does it, e.g. "Replace" */
  verb: string;
  /** the status line afterwards */
  done: string;
  /** the pools to snapshot; unset: whichever `next` changes */
  scope?: PoolId[];
  next: (current: Store) => Store;
  /** unset: load what `next` returns */
  apply?: () => void;
  /** tells of it elsewhere than in the status line here; `kept`: it can also be undone from History */
  onDone?: (undo: () => void, kept: boolean) => void;
  /** the same for its undoing */
  onUndone?: () => void;
}

/** A question with an action as the answer. */
export interface Ask { title: string; body: ComponentChildren; action: Action }

interface SessionFile { incoming: Store; fileName: string; savedAt: string | undefined }

type View =
  | ({ type: 'file'; confirming: boolean } & SessionFile)
  | { type: 'reset' }
  | ({ type: 'ask' } & Ask)
  | { type: 'history'; focusId?: string; damaged?: boolean }
  | { type: 'point'; entry: HistoryEntry; snapshot: Snapshot }
  | { type: 'clear' }
  /** the restore point could not be stored; `back` is where the question came from */
  | { type: 'unprotected'; action: Action; back: View | null };

export const ASSURANCE = <p>A restore point is saved first, so you can undo this right away, or later from History.</p>;

function Discards({ current, next, place }: { current: Store; next: Store; place: string }) {
  const discards = countDiscards(current, next);
  const text = discardText(discards);
  const one = Object.values(discards).reduce((a, b) => a + b, 0) === 1;
  if (!text) return <p>No flags, practice or run history would be lost.</p>;
  return <p>This discards <strong>{text}</strong> that {one ? 'is' : 'are'} not in {place}.</p>;
}

function downloadStore(store: Store, at: Date): string {
  const name = exportFilename(at);
  const url = URL.createObjectURL(new Blob([serializeExport(store, at)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Save (download), restore (load), history and reset, with their dialog, status line and Undo. */
export function SessionButtons(props: SessionProps) {
  const { poolId, storage, getStore, tidy } = props;
  /** the props as they are now, for use after waiting */
  const live = useRef(props);
  live.current = props;
  if (props.askRef) props.askRef.current = (ask) => setView({ type: 'ask', ...ask });
  const history = useMemo(() => createHistoryStore(storage), [storage]);

  /** a remark that changes nothing about what can be undone */
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  /** the last action that overwrote progress; `kept`: its restore point is in the history */
  const [result, setResult] = useState<{ n: number; text: string; before: Snapshot; kept: boolean } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [{ entries, stats }, setListed] = useState<{ entries: HistoryEntry[]; stats: StorageStats | null }>({ entries: [], stats: null });
  /** the task under way, if any; closing the dialog abandons it */
  const task = useRef<object | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const status = useRef<HTMLDivElement>(null);
  /** what to do once the dialog has closed */
  const afterClose = useRef<(() => void) | null>(null);

  const refresh = async () => setListed({ entries: await history.list(), stats: storageStats(storage) });
  // Another tab may add to the history while it is on screen. Otherwise leave it: the
  // sizes take reading everything stored, and opening the history refreshes them anyway.
  useEffect(() => history.subscribe(() => {
    if (dialog.current?.open) void refresh();
  }), [history]);

  // The question above may have changed height; keep Undo on screen.
  useEffect(() => {
    if (result) status.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  const close = (then?: () => void) => {
    if (dialog.current?.open) {
      afterClose.current = then ?? null;
      dialog.current.close();
    } else then?.();
  };

  const onClosed = () => {
    task.current = null;
    setBusy(false);
    const then = afterClose.current;
    afterClose.current = null;
    if (then) then();
    else if (view?.type === 'file') setNote({ text: 'No changes made.', bad: false });
    setView(null);
  };

  const openHistory = async (extra: { focusId?: string; damaged?: boolean } = {}) => {
    await refresh();
    setView({ type: 'history', ...extra });
  };

  /** One task at a time. `active` turns false when the dialog is closed meanwhile. */
  const start = async (work: (active: () => boolean) => Promise<void>) => {
    if (task.current) return;
    const mine = (task.current = {});
    setBusy(true);
    try {
      await work(() => task.current === mine);
    } finally {
      if (task.current === mine) {
        task.current = null;
        setBusy(false);
      }
    }
  };

  /** What an action would do to the progress as it is now. */
  const plan = (action: Action) => {
    const current = live.current.getStore();
    const next = action.next(current);
    return { current, next, before: snapshotOf(current, action.scope ?? changedPools(current, next)) };
  };

  /**
   * Store a restore point, and only then act. If it cannot be stored, ask first
   * (`anyway`: already asked).
   */
  const run = (action: Action, anyway = false) =>
    start(async (active) => {
      for (;;) {
        const { current, next, before } = plan(action);
        if (!before.scope.length)
          return close(() => setNote({ text: 'Nothing to change: your progress is already the same.', bad: false }));
        const id = await history.takeSnapshot(before, action);
        const outdated = changedPools(current, live.current.getStore()).length > 0;
        if (!active() || outdated) {
          // Cancelled, or another tab saved progress that this snapshot lacks.
          if (id !== null) await history.remove(id);
          if (!active()) return;
          continue;
        }
        if (id === null && !anyway) return setView({ type: 'unprotected', action, back: view });

        if (action.apply) action.apply();
        else live.current.onLoad(next);
        // With storage nearly full, loading may have pushed the restore point out.
        const kept = id !== null && (await history.list()).some((e) => e.id === id);
        close(() => {
          setNote(null);
          if (action.onDone) {
            setResult(null);
            return action.onDone(() => undo(before, action.onUndone), kept);
          }
          setResult((last) => ({ n: (last?.n ?? 0) + 1, text: action.done, before, kept }));
        });
        return;
      }
    });

  const undo = (before: Snapshot, onDone?: Action['onDone']) =>
    run({ reason: 'undo', verb: 'Undo', done: 'Undone.', next: (current) => applySnapshot(current, before), ...(onDone ? { onDone } : {}) });

  /** Read an entry's snapshot; a damaged one is gone from the list afterwards. */
  const open = (entry: HistoryEntry, use: (snapshot: Snapshot) => void) =>
    start(async (active) => {
      const snapshot = await history.readSnapshot(entry.id);
      if (!active()) return;
      if (snapshot) use(snapshot);
      else await openHistory({ damaged: true });
    });

  const save = () => {
    const [store, at] = [getStore(), new Date()];
    const detail = downloadStore(store, at);
    void history.takeSnapshot(snapshotOf(store, POOL_IDS.filter((id) => store.pools[id])), { reason: 'save', detail, at });
  };

  const load = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setNote(null);
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('File is too large to be a session file');
      const text = await file.text();
      const parsed = parseImport(text);
      if (!parsed.ok) throw new Error(parsed.error);
      setView({ type: 'file', confirming: false, incoming: tidy(parsed.value), fileName: file.name, savedAt: exportedAt(text) });
    } catch (e) {
      setNote({ text: `Could not restore from that file. ${e instanceof Error ? e.message : ''}`, bad: true });
    }
  };

  const fileContent = (v: Extract<View, { type: 'file' }>): DialogContent => {
    const { incoming, fileName, savedAt } = v;
    const current = getStore();
    const kind = classifyRestore(current, incoming);
    const discards = replaceDiscards(kind);
    const replace = () =>
      run({
        reason: discards ? 'replace' : 'restore',
        detail: fileName,
        verb: discards ? 'Replace' : 'Restore',
        done: discards ? 'Session replaced.' : 'Session restored.',
        next: () => incoming,
      });
    // Merged from the progress as it is now, not as it was when the file was read.
    const merge = () =>
      run({
        reason: 'merge',
        detail: fileName,
        verb: 'Merge',
        done: 'Session merged.',
        next: (now) => mergeSessions(now, incoming, new Date()),
      });
    if (v.confirming) {
      return {
        step: 'confirm',
        title: "Replace this browser's progress?",
        body: (
          <>
            <p class="restore-file break-all">{fileName}</p>
            <Discards current={current} next={incoming} place="the file" />
            {ASSURANCE}
          </>
        ),
        buttons: [
          { label: 'Replace', style: 'danger', onClick: replace },
          { label: 'Back', focus: true, onClick: () => setView({ ...v, confirming: false }) },
        ],
      };
    }
    const actions: Record<Choice, () => void> = {
      merge,
      replace: discards ? () => setView({ ...v, confirming: true }) : replace,
      cancel: () => close(),
    };
    return {
      step: 'file',
      title: 'Restore session',
      body: (
        <RestoreComparison
          kind={kind}
          fileName={fileName}
          savedAt={savedAt}
          pools={compareSessions(current, incoming, mergeSessions(current, incoming, new Date()))}
        />
      ),
      buttons: restoreButtons(kind).map(([choice, label, style]) => ({ label, style, onClick: actions[choice] })),
    };
  };

  const pointContent = (entry: HistoryEntry, snapshot: Snapshot): DialogContent => {
    const current = getStore();
    const next = applySnapshot(current, snapshot);
    const changes = changedPools(current, next);
    const names = changes.map((id) => POOL_NAMES[id]).join(' and ');
    const back = { label: 'Back', focus: true, onClick: () => openHistory({ focusId: entry.id }) };
    return {
      step: 'point',
      title: 'Go back to this restore point?',
      body: (
        <>
          <p class="restore-file break-all">{reasonLabel(entry)} · {clock(entry.at)}</p>
          {changes.length === 0 ? (
            <p>This matches your progress now. Restoring would change nothing.</p>
          ) : (
            <>
              <p>
                Flags, practice and run history, answers and the current run for <strong>{names}</strong> go back to how they
                were then.{changes.length < 3 && ' Nothing else changes.'}
              </p>
              <Discards current={current} next={next} place="the restore point" />
              {ASSURANCE}
            </>
          )}
        </>
      ),
      buttons: changes.length === 0 ? [back] : [
        {
          label: 'Restore',
          style: 'danger',
          onClick: () =>
            run({
              reason: 'history',
              detail: entry.at,
              verb: 'Restore',
              done: `Went back to ${clock(entry.at)}.`,
              next: (now) => applySnapshot(now, snapshot),
            }),
        },
        back,
      ],
    };
  };

  const content = (v: View): DialogContent => {
    switch (v.type) {
      case 'file':
        return fileContent(v);
      case 'point':
        return pointContent(v.entry, v.snapshot);
      case 'reset':
        return {
          step: 'reset',
          title: `Reset ${POOL_NAMES[poolId]} progress?`,
          body: (
            <>
              <p>Reset all progress for this pool? Flags, answers, run history and the current run are erased.</p>
              {ASSURANCE}
            </>
          ),
          buttons: [
            {
              label: 'Reset progress',
              style: 'danger',
              onClick: () =>
                run({
                  reason: 'reset',
                  detail: POOL_NAMES[poolId],
                  verb: 'Reset',
                  done: 'Progress reset.',
                  scope: [poolId],
                  next: (now) => now,
                  apply: () => live.current.onReset(),
                }),
            },
            { label: 'Cancel', focus: true, onClick: () => close() },
          ],
        };
      case 'ask':
        return {
          step: 'ask',
          title: v.title,
          body: v.body,
          buttons: [
            { label: v.action.verb, style: 'primary', onClick: () => run(v.action) },
            { label: 'Cancel', onClick: () => close() },
          ],
        };
      case 'history':
        return {
          step: 'history',
          title: 'History',
          body: (
            <HistoryList
              entries={entries}
              stats={stats}
              focusId={v.focusId}
              damaged={v.damaged ?? false}
              onRestore={(entry) => open(entry, (snapshot) => setView({ type: 'point', entry, snapshot }))}
              onDownload={(entry) => open(entry, ({ store }) => downloadStore(store, new Date(entry.at)))}
            />
          ),
          buttons: [
            { label: 'Close', style: 'primary', onClick: () => close() },
            { label: 'Clear history', style: 'danger', disabled: entries.length === 0, onClick: () => setView({ type: 'clear' }) },
          ],
        };
      case 'clear':
        return {
          step: 'clear',
          title: 'Clear history?',
          body: (
            <p>
              This erases {entries.length === 1 ? 'the only restore point' : `all ${entries.length} restore points`} in this
              browser and cannot be undone. Your current progress and saved files are not affected.
            </p>
          ),
          buttons: [
            {
              label: 'Clear history',
              style: 'danger',
              onClick: () => start(async () => {
                await history.clear();
                await openHistory();
              }),
            },
            { label: 'Back', focus: true, onClick: () => openHistory() },
          ],
        };
      case 'unprotected':
        return {
          step: 'unprotected',
          title: 'No restore point could be saved',
          body: (
            <p>
              This browser's storage is full or turned off, so this will not be in History. You can still undo it right
              afterwards, but only until you leave or reload this page. To be safe, go back and use Save first.
            </p>
          ),
          buttons: [
            { label: `${v.action.verb} anyway`, style: 'danger', onClick: () => run(v.action, true) },
            { label: v.back ? 'Back' : 'Cancel', focus: true, onClick: () => (v.back ? setView(v.back) : close()) },
          ],
        };
    }
  };

  return (
    <>
      <div class="session-buttons">
        <button type="button" class="btn" onClick={save}>
          Save<span class="long-label"> session</span>
        </button>
        <label class="btn file">
          Restore<span class="long-label"> session</span>
          <input type="file" class="sr-only" accept=".json,application/json" onChange={(e) => load(e.currentTarget)} />
        </label>
        <button type="button" class="btn" onClick={() => openHistory()}>History</button>
        <button type="button" class="btn danger" onClick={() => setView({ type: 'reset' })}>Reset progress</button>
      </div>
      <div ref={status} role="status" class="mt-2 text-sm text-muted">
        {note && <p class={note.bad ? 'text-bad' : undefined}>{note.text}</p>}
        {result && (
          <div class="session-result">
            {/* keyed, so that the same words are announced again */}
            <span key={result.n}>
              {result.text}
              {!result.kept && ' It is not in History: undo it before leaving this page, or not at all.'}
            </span>
            <button type="button" class="btn" aria-disabled={busy || undefined} onClick={() => undo(result.before)}>Undo</button>
          </div>
        )}
      </div>
      {view && <SessionDialog dialog={dialog} busy={busy} onClose={onClosed} {...content(view)} />}
    </>
  );
}
