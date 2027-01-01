import { canCompress } from '../lib/cas';
import { MAX_ENTRIES, MAX_HISTORY_SIZE, POOL_NAMES, aboutSize, ago, clock, reasonLabel, sizeText, type Counts, type HistoryEntry } from '../lib/history';
import { ADDRESS_LIMIT, type StorageStats } from '../lib/storage';

const counts = (t: Counts | undefined) =>
  t ? `${t.got} Know it · ${t.followup} Need follow-up · ${t.runs} practice ${t.runs === 1 ? 'run' : 'runs'}` : 'not started';

function Usage({ stats }: { stats: StorageStats }) {
  const limit = ` of roughly ${sizeText(ADDRESS_LIMIT)} browsers allow`;
  const shared = stats.address > stats.site;
  return (
    <div class="history-usage">
      <dl>
        <div><dt>Restore points</dt><dd>{stats.restorePoints} of {MAX_ENTRIES}</dd></div>
        <div><dt>History storage</dt><dd>{aboutSize(stats.history)} of {sizeText(MAX_HISTORY_SIZE)}</dd></div>
      </dl>
      <progress
        class="meter"
        max={MAX_HISTORY_SIZE}
        value={stats.history}
        aria-label="History storage used"
        aria-valuetext={`${aboutSize(stats.history)} of ${sizeText(MAX_HISTORY_SIZE)}`}
      />
      <dl>
        <div><dt>Current progress</dt><dd>{aboutSize(stats.progress)}</dd></div>
        <div><dt>All data of this site</dt><dd>{aboutSize(stats.site)}{!shared && limit}</dd></div>
        {shared && (
          <div><dt>All data stored for this address</dt><dd>{aboutSize(stats.address)}{limit}</dd></div>
        )}
      </dl>
      {!canCompress() && <p>This browser stores restore points uncompressed.</p>}
    </div>
  );
}

interface Props {
  entries: HistoryEntry[];
  /** null where storage cannot be read */
  stats: StorageStats | null;
  /** the entry whose Restore button takes focus, when coming back from it */
  focusId: string | undefined;
  /** a restore point could not be read */
  damaged: boolean;
  onRestore: (entry: HistoryEntry) => void;
  onDownload: (entry: HistoryEntry) => void;
}

/** The restore points, newest first. */
export function HistoryList({ entries, stats, focusId, damaged, onRestore, onDownload }: Props) {
  return (
    <>
      <p class="text-muted">
        History is kept only in this browser, holds up to {MAX_ENTRIES} restore points (fewer if they are large), and is
        erased if site data is cleared. Use Save for a real backup.
      </p>
      {stats && <Usage stats={stats} />}
      <p role="status" class="text-bad">
        {damaged && 'That restore point could not be read and is no longer in the history. The others are not affected.'}
      </p>
      {entries.length === 0 ? (
        <p>
          No restore points yet. One is added whenever you save, and before anything that overwrites your progress:
          restoring a file, resetting or undoing.
        </p>
      ) : (
        <ol class="history-list">
          {entries.map((entry) => {
            const label = reasonLabel(entry);
            const time = clock(entry.at);
            return (
              <li key={entry.id}>
                <p class="history-label">{label}</p>
                <p class="restore-file">
                  <time dateTime={entry.at}>{ago(entry.at)} · {time}</time>
                </p>
                <dl>
                  {entry.scope.map((pool) => (
                    <div key={pool}>
                      <dt>{POOL_NAMES[pool]}</dt>
                      <dd>{counts(entry.counts[pool])}</dd>
                    </div>
                  ))}
                </dl>
                <div class="history-actions">
                  <button
                    type="button"
                    class="btn"
                    data-focus={entry.id === focusId || undefined}
                    aria-label={`Restore: ${label}, ${time}`}
                    onClick={() => onRestore(entry)}
                  >
                    Restore
                  </button>
                  <button type="button" class="btn" aria-label={`Download: ${label}, ${time}`} onClick={() => onDownload(entry)}>
                    Download
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
