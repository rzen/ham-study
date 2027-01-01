# How progress is stored

Everything is in the browser's `localStorage`. There are two kinds of entries:
**working entries**, which are overwritten in place, and **blobs**, which never
change and are named after their content. One **meta** entry lists the restore
points and, through them, the blobs in use.

| Key | Value | Content-addressed |
|---|---|---|
| `ham-study:work:<pool>:flags` | `{ flags, startedAt? }` | no |
| `ham-study:work:<pool>:practice` | `{ practice, runLog? }`: earlier runs' records, and the run history | no |
| `ham-study:work:<pool>:run` | the run in progress, see below | no |
| `ham-study:cas:<hash>` | one part, as it was at some restore point | yes |
| `ham-study:meta` | `{ v: 1, history: [...] }`, newest first | no |
| `ham-study:theme`, `ham-study:reference-layout` | settings; not part of this | no |

`<pool>` is `technician`, `general` or `extra`. Nothing in a session is shared by
the pools, so there is no fourth part.

The code is in `src/lib/`: `cas.ts` (serialization, hash, blobs, sweep), `sha256.ts`,
`storage.ts` (working entries, meta, reconciliation, migration) and `history.ts`
(the `HistoryStore` that the components use). Session data is read and written
nowhere else.

## The three parts

Each field of `PoolSession` is in one part (`splitSession` and `joinParts`):

- **flags**: `flags`, `startedAt`
- **practice**: `runLog`, and `practice` except the record of the run in progress
- **run**: `mode`, `exam`, `title`, `order`, `scope`, `filter`, `queue`, `index`, `runAnswered`,
  `answers`, `runId`, `seed`, `timer`, `updatedAt`, and as `record` the practice record of the
  run in progress (`recordAt` is its place in the list, if it is not the last)

So a flag writes only `flags`; Next, Back, an answer or a change of mode writes only
`run`; starting a new run moves the record over and writes `practice`, then `run`, and so does
reaching the end of one, for the run history. The
first answer of all also writes `flags`, for `startedAt`. `updatedAt` is when the run
last changed: setting a flag leaves it alone.

### A sample test, and a run of picked questions

With `mode: 'exam'` the run is a sample test, and has `exam` (`ExamRun` in `types.ts`, rules in
`exam.ts`): `{ toPass, choices, submittedAt? }`. Neither comes without the other.

- `queue` is the sample: one question from each group, in pool order. `seed` orders the options,
  as in practice.
- `order`, `scope` and `filter` are left from the run before. They do not apply to the test, and
  are used again by the run after it.
- `choices` has the answers, as pool option indexes. Until the test is submitted they are nowhere
  else: `answers`, `runAnswered` and the practice records do not change, so nothing shows a result.
  Each answer writes only `run` (the first of all also `flags`, for `startedAt`).
- `index` equal to the queue's length is the review before submitting. It is not the end of the
  run: the timer goes on.
- Submitting sets `submittedAt`, writes the choices to `answers` and `runAnswered`, makes the
  practice record (with `toPass`, and the scope "Sample test"), sets `worked` to the whole queue and ends the timer. After
  that nothing in the run changes. The result is worked out from `exam` when shown, until another
  run replaces this one.

`title` names a run whose questions were picked instead of chosen by the run settings, such as
"Missed in sample test (8)". Its questions are only in `queue`, and a restart uses them again.

### The run's timer

`timer` is `{ startedAt, activeMs, worked, endedAt? }` (`RunTimer` in `types.ts`, rules in
`runTimer.ts`):

- `startedAt`: when the run started. Elapsed time is from then to now.
- `activeMs`: time with the study page visible, focused, and used in the last 2 minutes
  (`IDLE_LIMIT_MS`; a key, pointer, touch or scroll). After an idle stretch, the time up to
  the last input plus those 2 minutes counts, and counting resumes at the next input.
- `worked`: the questions worked through since `startedAt`, each once: answered in practice
  mode or a sample test, or passed with Next in study mode. The average is active time divided by their number.
- `endedAt`: set while the run is at its end, where both times stand still. Going back
  from there removes it, and elapsed time is again from `startedAt`.

Every new run gets a new timer. Active time since the last write is only in memory
(`useRunTimer.ts`); ticking writes nothing. It goes into `activeMs` whenever the run is
written anyway, and with one write when the page loses focus, is hidden or is left, if there
is any. A flag does not write the run, so it does not write the time either. Only the tab in
front counts, so several tabs do not count twice.

At the end of a run that has a practice record, the record gets `elapsedMs` and `activeMs`.
A further answer in the same run removes them until the end is reached again.

### The run history

`runLog` has one entry for each run that has ended (`RunLogEntry` in `types.ts`, rules in
`runLog.ts`), oldest first, the newest 200: `startedAt`, `endedAt`, `scope` (a label made at that
moment), `total`, `worked`, `answered`, `correct`, `activeMs`, `elapsedMs` and `finished`. The mode
follows from `answered` and `worked`, except that an entry with `toPass` is a sample test. Once
submitted, that has `missed` too: the ids of the questions missed or not answered, to study them later.
One abandoned has no `missed`, and `answered` 0, since it was never judged.

- It is written when a run reaches its end, or is replaced by another run before that
  (`finished: false`), and at no other time. A run with no question worked is left out.
- `startedAt` identifies the run, also across browsers, where `runId` does not. A run reopened
  with Back and ended again replaces its entry. If it is replaced instead, with nothing more
  worked, the entry stays as it was.
- Merge keeps the entries of both, and of the same run the one that ended later.
- Reset erases it with the rest of the pool's progress; the restore point has it.

The times in a practice record are older than this, and stay as they are.

All of this is optional. A run stored without a timer is timed from when the study page
opens it; one stored at its end stays without. Comparing two sessions to see whether there
is anything to restore, or to save again, ignores `timer`.

An entry is written only if its text differs from what is stored. If one part is
damaged the other two are still used.

## Serialization and hash

`canonical()` writes JSON with sorted keys, without undefined fields. Working entries
and blobs are both written with it, so equal content is equal text, and a restore
point put back gives the same bytes. The hash is SHA-256 of that text (UTF-8), cut to
128 bits, 32 hex characters.

Only blobs are compressed, and their value starts with a tag:

- `z1:` gzip, as base64
- `j:` plain, where the browser has no `CompressionStream`, or for parts so small that
  compressing gains nothing. A value without a tag is read as plain.

The hash is always that of the plain text, so content has one key however it is stored.
Storing it again in the other form replaces the value.

## Restore points

An entry in `history` has `id`, `at`, `reason`, `detail`, `scope` (the pools it covers),
`counts` for the list, and `refs`: for each pool in scope the three hashes, or `null`
for a pool that had no session. Listing the history reads no blobs.

Taking one (`takeSnapshot`, then `addEntry`): compress the parts, which takes a moment,
and then without waiting in between

1. write the blobs that are not there yet;
2. write meta. This is the commit: before it, nothing has happened;
3. check that the blobs are still there, and write any that are not;
4. reconcile.

Putting one back unpacks each blob and checks it against its hash, then writes the working entries of
the pools in scope, and removes those of pools recorded as `null`. Other pools are not
touched. An entry with a missing or damaged blob is dropped with a console warning.

## Reconciliation

`reconcileHistory` runs at the end of every change to the history (a save, each restore
point taken before an overwriting action, removing, clearing) and once when a study or
question list page loads. It

1. drops entries with a missing blob, with a console warning;
2. drops the oldest entries beyond 20, or beyond 750,000 characters of blobs (as
   stored, keys included; a blob that several entries share counted once);
3. writes meta if that changed anything;
4. deletes every blob that meta does not refer to. Meta is read again before each
   deletion.

It trusts the keys and hashes nothing. It can stop anywhere: meta is always written
before blobs are deleted, so what is left behind is at worst an unused blob, which the
next pass removes. An overwriting action changes only working entries after its restore
point is taken, and those refer to no blobs, so no second pass follows it.

## Several tabs

Changes to the history run under the Web Lock `ham-study:history`. The only waiting inside
it is for compression, before anything is read or written. Without Web Locks, step 3 above and the rereading in step 4 of
reconciliation stand in for it.

Working entries are written without a lock, at once, and the last writer wins, part by
part. Other tabs hear of it through `storage` events: a page rereads its pool only for
`ham-study:work:<its pool>:*`, and the History list only for `ham-study:meta`.

## When storage is full

If a write does not fit, `withRoom` deletes unused blobs, then drops restore points from
the oldest, trying again each time. Live progress always wins over history. If it cannot
be made to fit at all, the history is put back, a write of several entries is undone, and
the page says that it cannot save. This path cannot wait for the lock; step 3 above
covers a restore point being taken in another tab at that moment.

## Moving from the old layout

Until this layout, the whole session was one entry, `ham-study:v1`. `migrate` runs
whenever a page opens storage:

1. each pool is split and written, `run` last. A pool counts as moved once it has a run;
2. it is read back and compared with the old content;
3. when all are done, `ham-study:v1` is removed.

Until then, a pool without a run is read from the old entry, so stopping anywhere, or
having no room, loses nothing. If a pool is in both, the new one stands. If the old one
then has progress that the new one lacks, a tab still running the earlier version wrote
it, and the two are merged as in Restore. An old entry that cannot be read is kept under
`ham-study:v1:unreadable`.

## Session files

The file format is separate from the layout above: `{ app, exportedAt, version: 1, pools }`
with whole sessions. Fields added since, such as `timer`, `runLog`, `exam` and `title`, are optional. Restore accepts every shape any version of the site has written. One
file of each is in `tests/fixtures/sessions/`, and `tests/oldSessions.test.ts` restores,
merges and migrates them all. When the format gains a field, add a fixture of the shape
before it.

## Looking at it

DevTools → Application → Local Storage. Or in the console:

```js
// sizes
Object.entries(localStorage).filter(([k]) => k.startsWith('ham-study:')).map(([k, v]) => [k, v.length])
// the restore points
JSON.parse(localStorage['ham-study:meta']).history
// unused blobs: should be empty
(() => {
  const used = new Set(JSON.parse(localStorage['ham-study:meta'] ?? '{"history":[]}').history
    .flatMap((e) => Object.values(e.refs).flatMap((r) => Object.values(r ?? {}))));
  return Object.keys(localStorage).filter((k) => k.startsWith('ham-study:cas:') && !used.has(k.slice(14)));
})()
```
