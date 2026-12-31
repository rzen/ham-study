import { useState } from 'preact/hooks';
import { classifyRestore, compareSessions, mergeSessions } from '../lib/merge';
import { MAX_IMPORT_BYTES, exportFilename, exportedAt, parseImport, serializeExport } from '../lib/transfer';
import type { Store } from '../lib/types';
import { RestoreDialog, type Choice } from './RestoreDialog';

export interface SessionProps {
  getStore: () => Store;
  onLoad: (store: Store) => void;
  /** drops what a restored file says about questions this pool does not have */
  tidy: (store: Store) => Store;
  onReset: () => void;
}

/** Save (download), restore (load) and reset, with their confirmations and status line. */
export function SessionButtons({ getStore, onLoad, tidy, onReset }: SessionProps) {
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  /** a file that has been read, waiting for the user to say what to do with it */
  const [pending, setPending] = useState<{ incoming: Store; fileName: string; savedAt: string | undefined } | null>(null);

  const restore = (store: Store, text: string) => {
    onLoad(store);
    setMessage({ text, bad: false });
  };

  const choose = (choice: Choice) => {
    if (!pending) return;
    setPending(null);
    // Merged from the progress as it is now, not as it was when the file was read.
    if (choice === 'merge') restore(mergeSessions(getStore(), pending.incoming, new Date()), 'Session merged.');
    else if (choice === 'replace') restore(pending.incoming, 'Session restored.');
    else setMessage({ text: 'No changes made.', bad: false });
  };

  const dialog = ({ incoming, fileName, savedAt }: NonNullable<typeof pending>) => {
    const current = getStore();
    return (
      <RestoreDialog
        kind={classifyRestore(current, incoming)}
        fileName={fileName}
        savedAt={savedAt}
        pools={compareSessions(current, incoming, mergeSessions(current, incoming, new Date()))}
        onChoose={choose}
      />
    );
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([serializeExport(getStore())], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const load = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setMessage(null);
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('File is too large to be a session file');
      const text = await file.text();
      const result = parseImport(text);
      if (!result.ok) throw new Error(result.error);
      setPending({ incoming: tidy(result.value), fileName: file.name, savedAt: exportedAt(text) });
    } catch (e) {
      setMessage({ text: `Could not restore from that file. ${e instanceof Error ? e.message : ''}`, bad: true });
    }
  };

  return (
    <>
      <div class="session-buttons">
        <button type="button" class="btn" onClick={download}>
          Save<span class="long-label"> session</span>
        </button>
        <label class="btn file">
          Restore<span class="long-label"> session</span>
          <input type="file" class="sr-only" accept=".json,application/json" onChange={(e) => load(e.currentTarget)} />
        </label>
        <button
          type="button"
          class="btn danger"
          onClick={() => {
            if (!confirm('Reset all progress for this pool? Flags, answers and the current run are erased.')) return;
            onReset();
            setMessage({ text: 'Progress reset.', bad: false });
          }}
        >
          Reset progress
        </button>
      </div>
      <p role="status" class={`mt-2 text-sm ${message?.bad ? 'text-bad' : 'text-muted'}`}>{message?.text}</p>
      {pending && dialog(pending)}
    </>
  );
}
