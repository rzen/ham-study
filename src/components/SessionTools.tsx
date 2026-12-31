import { useState } from 'preact/hooks';
import { MAX_IMPORT_BYTES, exportFilename, parseImport, serializeExport } from '../lib/transfer';
import type { Store } from '../lib/types';

export interface SessionProps {
  getStore: () => Store;
  onLoad: (store: Store) => void;
  onReset: () => void;
}

/** Save (download), restore (load) and reset, with their confirmations and status line. */
export function SessionButtons({ getStore, onLoad, onReset }: SessionProps) {
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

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
      const result = parseImport(await file.text());
      if (!result.ok) throw new Error(result.error);
      if (!confirm('Replace all progress saved in this browser with the contents of this file?')) return;
      onLoad(result.value);
      setMessage({ text: 'Session restored.', bad: false });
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
    </>
  );
}

/** The "bar" layout's collapsible session tools. */
export const SessionTools = (props: SessionProps) => (
  <details class="drawer" name="settings">
    <summary><span class="font-semibold">Session</span></summary>
    <div class="drawer-body panel">
      <SessionButtons {...props} />
    </div>
  </details>
);
