import { afterEach, describe, expect, it, vi } from 'vitest';
import { countDiscards, discardText, mergeSessions } from '../src/lib/merge';
import * as H from '../src/lib/history';
import * as S from '../src/lib/session';
import { CAS_PREFIX, getBlob, type StorageLike } from '../src/lib/cas';
import { META_KEY, WORK_PREFIX, storageStats, loadStore, readMeta, reconcileHistory, saveSession, withinLimits, writeMeta, writeStore, type MetaEntry } from '../src/lib/storage';
import { parseImport, serializeExport } from '../src/lib/transfer';
import type { PoolId, PoolSession, Question, Store } from '../src/lib/types';
import { keysOf, memory, readOnly, used, type Memory } from './memory';

const q = (id: string): Question => ({ id, group: id.slice(0, 3), question: id, answers: ['a', 'b', 'c', 'd'], correct: 1 });
const questions = [q('E1A01'), q('E1A02'), q('E1B01')];
const when = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));

const fresh = (seed = 7): PoolSession => ({ ...S.newSession(questions, when(0)), seed });
const flagged = (...ids: string[]) => ids.reduce((s, id, i) => S.setFlag(s, id, 'got', when(i)), fresh());
const store = (pools: Store['pools']): Store => ({ version: 1, pools });

const all = store({ extra: flagged('E1A01') });
/** Take a snapshot, `n` minutes in. */
const take = (h: H.HistoryStore, s: Store, scope = Object.keys(s.pools) as PoolId[], reason: H.Reason = 'reset', detail = '', n = 0) =>
  h.takeSnapshot(H.snapshotOf(s, scope), { reason, detail, at: when(n) });
const number = (h: H.HistoryStore, n: number, s = all) => take(h, s, ['extra'], 'reset', `#${n}`, n);
const details = async (h: H.HistoryStore) => (await h.list()).map((e) => e.detail);
/** a session whose JSON is some `size` characters */
const large = (size: number) => store({ extra: { ...fresh(), queue: Array.from({ length: size / 8 }, () => 'E1A01') } });

/** Do to the stored progress what the app does: restore point first, then the change. */
async function act(storage: StorageLike, next: (s: Store) => Store, reason: H.Reason = 'replace') {
  const before = loadStore(storage);
  const after = next(before);
  const id = await take(H.createHistoryStore(storage), before, H.changedPools(before, after), reason, 'x');
  expect(id).not.toBeNull();
  expect(writeStore(storage, after)).toBe(true);
}

const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Store blobs plain, for tests that depend on their size. */
const noGzip = () => vi.stubGlobal('CompressionStream', undefined);
const blobs = (m: Memory) => keysOf(m, CAS_PREFIX);
const working = (m: Memory) => keysOf(m, WORK_PREFIX).map((k): [string, string] => [k, m.data.get(k)!]);
/** What must hold whenever nothing is under way: each blob is referenced, each reference has its blob. */
const expectTidy = (m: Memory) => {
  const refs = readMeta(m).flatMap((e) => Object.values(e.refs).flatMap((x) => Object.values(x ?? {})));
  expect(blobs(m)).toEqual([...new Set(refs.map((h) => CAS_PREFIX + h))].sort());
};

describe('limits', () => {
  it('keeps the newest 20, newest first', async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 25; i++) expect(await number(h, i, store({ extra: fresh(i) }))).not.toBeNull();
    expect(await details(h)).toEqual(Array.from({ length: H.MAX_ENTRIES }, (_, i) => `#${25 - i}`));
    // 20 runs, and one blob each for the flags and practice they share
    expect(blobs(m)).toHaveLength(22);
    expectTidy(m);
  });

  it('counts a blob that restore points share once', () => {
    const entry = (run: string) =>
      ({ refs: { extra: { flags: 'f'.repeat(32), practice: 'a'.repeat(32), run: run.repeat(32) }, general: null } }) as unknown as MetaEntry;
    const entries = ['1', '2', '3'].map(entry);
    // flags 10 + practice 10 + three runs of 10
    expect(withinLimits(entries, () => 10, 20, 50)).toHaveLength(3);
    expect(withinLimits(entries, () => 10, 20, 49)).toHaveLength(2);
    expect(withinLimits(entries, () => 10, 20, 29)).toHaveLength(0);
    expect(withinLimits(entries, () => 10, 1, 50)).toHaveLength(1);
  });

  it('stays within the budget when stored', async () => {
    noGzip();
    const m = memory();
    const h = H.createHistoryStore(m);
    // Each snapshot is a little over a quarter of the budget, so three fit and a fourth does not.
    const each = Math.floor((H.MAX_HISTORY_SIZE * 4) / 15);
    const sized = (n: number) => store({ extra: { ...large(each).pools.extra!, seed: n } });
    for (let i = 1; i <= 6; i++) await number(h, i, sized(i));
    expect(await details(h)).toEqual(['#6', '#5', '#4']);
    expect(used(m) - META_KEY.length - m.data.get(META_KEY)!.length).toBeLessThanOrEqual(H.MAX_HISTORY_SIZE);
    // The same content again costs only its entry.
    for (let i = 7; i <= 12; i++) await number(h, i, sized(6));
    expect(await details(h)).toHaveLength(9);
    expectTidy(m);
  });

  it('counts characters as stored, so compressed ones go further', async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 6; i++) await number(h, i, store({ extra: { ...large(400_000).pools.extra!, seed: i } }));
    expect(await details(h)).toHaveLength(6);
    expect(used(m)).toBeLessThan(100_000);
  });

  it('refuses a snapshot larger than the budget and keeps what is there', async () => {
    noGzip();
    const m = memory();
    const h = H.createHistoryStore(m);
    await number(h, 1);
    m.log = [];
    expect(await number(h, 2, large(H.MAX_HISTORY_SIZE))).toBeNull();
    expect(m.log).toEqual([]);
    expect(await details(h)).toEqual(['#1']);
  });
});

describe('sharing', () => {
  it('stores equal parts once, across restore points and pools', async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    const s = flagged('E1A01', 'E1A02');
    await number(h, 1, store({ extra: s }));
    expect(blobs(m)).toHaveLength(3);
    m.log = [];
    await number(h, 2, store({ extra: s }));
    expect(m.log).toEqual([META_KEY]);
    // Next: only the run differs.
    await number(h, 3, store({ extra: S.advance(s, when(5)) }));
    expect(blobs(m)).toHaveLength(4);
    await take(h, store({ general: s, extra: s }));
    expect(blobs(m)).toHaveLength(4);
  });

  it('hashes the very text of the working entries', async () => {
    const m = memory();
    writeStore(m, all);
    await number(H.createHistoryStore(m), 1, loadStore(m));
    const texts = await Promise.all(blobs(m).map((k) => getBlob(m, k.slice(CAS_PREFIX.length))));
    expect(texts.sort()).toEqual(working(m).map(([, text]) => text).sort());
  });

  it('works across plain and compressed blobs', async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    const [s, other] = [large(4000), store({ extra: { ...large(4000).pools.extra!, seed: 8 } })];
    const run = (i: number) => m.data.get(CAS_PREFIX + readMeta(m)[i]!.refs.extra!.run)!.slice(0, 2);
    noGzip();
    const ids = [await number(h, 1, s), await number(h, 2, other)];
    expect([run(0), run(1)]).toEqual(['j:', 'j:']);
    vi.unstubAllGlobals();
    // The first again: still one blob, now compressed, and good for both.
    ids.push(await number(h, 3, s));
    expect(blobs(m)).toHaveLength(4);
    expect([run(0), run(1), run(2)]).toEqual(['z1', 'j:', 'z1']);
    const read = await Promise.all(ids.map(async (id) => (await h.readSnapshot(id!))!.store));
    expect(read).toEqual([s, other, s]);
    expectTidy(m);
  });
});

describe('reconciliation', () => {
  const filled = async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 3; i++) await number(h, i, store({ extra: fresh(i) }));
    return { m, h };
  };
  const orphan = (n: number) => CAS_PREFIX + String(n).repeat(32);

  it('removes orphans, keeps what is referenced, and does nothing the second time', async () => {
    const { m } = await filled();
    const before = blobs(m);
    m.data.set(orphan(0), 'left behind');
    m.log = [];
    reconcileHistory(m);
    expect(m.log).toEqual([orphan(0)]);
    expect(blobs(m)).toEqual(before);
    m.log = [];
    reconcileHistory(m);
    expect(m.log).toEqual([]);
  });

  it('drops a restore point that lost a blob, with a warning, and what only it used', async () => {
    const warn = quiet();
    const { m, h } = await filled();
    m.data.delete(CAS_PREFIX + readMeta(m)[1]!.refs.extra!.run);
    await H.tidyHistory(m);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await details(h)).toEqual(['#3', '#1']);
    expectTidy(m);
  });

  it('can be cut off after any step', async () => {
    quiet();
    for (let life = 0; life < 6; life++) {
      const { m, h } = await filled();
      for (let i = 0; i < 3; i++) m.data.set(orphan(i), 'orphan');
      m.data.delete(CAS_PREFIX + readMeta(m)[2]!.refs.extra!.run);
      m.life = life;
      reconcileHistory(m);
      m.life = Infinity;
      for (const e of await h.list()) if (e.detail !== '#1') expect(await h.readSnapshot(e.id)).not.toBeNull();
      reconcileHistory(m);
      expect(await details(h)).toEqual(['#3', '#2']);
      expectTidy(m);
    }
  });

  it('taking a restore point can be cut off after any step', async () => {
    quiet();
    for (let life = 0; life <= 4; life++) {
      const { m, h } = await filled();
      m.life = life;
      await number(h, 4, store({ extra: S.setFlag(fresh(4), 'E1A01', 'got', when(1)) })).catch(() => null);
      m.life = Infinity;
      await H.tidyHistory(m);
      // Two new blobs, then the commit.
      expect(await details(h), `after ${life}`).toEqual([...(life > 2 ? ['#4'] : []), '#3', '#2', '#1']);
      expectTidy(m);
    }
  });

  it('follows clearing', async () => {
    const { m, h } = await filled();
    await h.clear();
    expect(blobs(m)).toEqual([]);
  });
});

describe('two tabs', () => {
  it('both add to one history', async () => {
    const m = memory();
    const [a, b] = [H.createHistoryStore(m), H.createHistoryStore(m)];
    await Promise.all([1, 2, 3, 4, 5, 6].map((i) => number(i % 2 ? a : b, i, store({ extra: fresh(i) }))));
    expect((await details(a)).sort()).toEqual(['#1', '#2', '#3', '#4', '#5', '#6']);
    expectTidy(m);
  });

  it('take turns through a lock where the browser has them', async () => {
    const m = memory();
    let last: Promise<unknown> = Promise.resolve();
    let [held, most, asked] = [0, 0, 0];
    const request = (_: string, work: () => unknown) => {
      asked++;
      return (last = last.then(async () => {
        most = Math.max(most, ++held);
        const result = await work();
        await Promise.resolve();
        held--;
        return result;
      }));
    };
    vi.stubGlobal('navigator', { locks: { request } });
    const [a, b] = [H.createHistoryStore(m), H.createHistoryStore(m)];
    await Promise.all([number(a, 1), number(b, 2, store({ extra: fresh(2) })), a.clear(), H.tidyHistory(m), number(b, 3)]);
    expect([asked, most]).toEqual([5, 1]);
    expect(await details(a)).toEqual(['#3']);
    expectTidy(m);
  });

  it('a sweep in between writing blobs and committing them does no lasting harm', async () => {
    const m = memory();
    const h = H.createHistoryStore(m);
    const { setItem } = m;
    m.setItem = (k, v) => {
      // The other tab, having read meta before the commit, deletes just as it happens.
      if (k === META_KEY) for (const key of blobs(m)) m.data.delete(key);
      setItem(k, v);
    };
    const id = await number(h, 1);
    m.setItem = setItem;
    expect((await h.readSnapshot(id!))!.store).toEqual(all);
    expectTidy(m);
  });
});

describe('full or refused storage', () => {
  it('reports failure and leaves the live session alone', async () => {
    expect(await number(H.createHistoryStore(null), 1)).toBeNull();
    expect(await number(H.createHistoryStore(readOnly()), 1)).toBeNull();
    const m = memory();
    writeStore(m, all);
    m.quota = used(m) + 50;
    const live = working(m);
    expect(await number(H.createHistoryStore(m), 1)).toBeNull();
    expect(working(m)).toEqual(live);
    expect(blobs(m)).toEqual([]);
  });

  it('gives up older restore points when the browser has less room than the budget', async () => {
    noGzip();
    const m = memory({}, 7000);
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 4; i++) expect(await number(h, i, store({ extra: { ...large(2000).pools.extra!, seed: i } }))).not.toBeNull();
    const kept = await details(h);
    expect(kept.length).toBeLessThan(4);
    expect(['#4', '#3', '#2', '#1'].slice(0, kept.length)).toEqual(kept);
    expectTidy(m);
  });

  it('keeps the older ones when giving them up would not have been enough', async () => {
    noGzip();
    const m = memory();
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 3; i++) await number(h, i, store({ extra: fresh(i) }));
    m.quota = used(m) + 100;
    expect(await number(h, 4, large(20_000))).toBeNull();
    expect(await details(h)).toEqual(['#3', '#2', '#1']);
    for (const e of await h.list()) expect(await h.readSnapshot(e.id)).not.toBeNull();
    expectTidy(m);
  });

  it('gives up orphans, then restore points from the oldest, rather than lose live progress', async () => {
    noGzip();
    const m = memory();
    const h = H.createHistoryStore(m);
    for (let i = 1; i <= 3; i++) await number(h, i, store({ extra: fresh(i) }));
    saveSession(m, 'extra', fresh(1));
    m.data.set(CAS_PREFIX + '0'.repeat(32), 'x'.repeat(500));
    m.quota = used(m) + 10;
    expect(saveSession(m, 'extra', flagged('E1A01', 'E1A02'))).toBe(true);
    expect(await details(h)).toHaveLength(3);
    m.quota = used(m) + 10;
    const more = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`E9A0${i}`, { flag: 'got' as const, at: when(i).toISOString() }]));
    expect(saveSession(m, 'extra', { ...fresh(1), flags: more })).toBe(true);
    expect(loadStore(m).pools.extra!.flags).toEqual(more);
    const kept = await details(h);
    expect(kept[0]).toBe('#3');
    expect(kept.length).toBeLessThan(3);
    expectTidy(m);
  });
});

describe('scope', () => {
  const before = store({ technician: flagged('E1A01'), general: flagged('E1A02') });

  it('is the pools that change, ignoring key order and the time of last change', () => {
    const { mode, ...rest } = before.pools.technician!;
    const same = { ...rest, mode, updatedAt: when(99).toISOString() };
    expect(H.changedPools(before, { ...before, pools: { ...before.pools, technician: same } })).toEqual([]);
    expect(H.changedPools(before, store({ general: flagged('E1A02'), extra: fresh() }))).toEqual(['technician', 'extra']);
  });

  it('of a merge leaves out pools the file does not change', () => {
    const merged = mergeSessions(before, store({ technician: before.pools.technician!, general: flagged('E1B01') }), when(50));
    expect(H.changedPools(before, merged)).toEqual(['general']);
  });

  it('is all that restoring touches', async () => {
    const m = memory();
    writeStore(m, before);
    await act(m, (s) => ({ ...s, pools: { ...s.pools, technician: fresh() } }));
    const newer = flagged('E1A01', 'E1A02', 'E1B01');
    saveSession(m, 'general', newer);
    const h = H.createHistoryStore(m);
    const [saved] = await h.list();
    expect(saved!.scope).toEqual(['technician']);
    const restored = H.applySnapshot(loadStore(m), (await h.readSnapshot(saved!.id))!);
    expect(restored).toEqual(store({ technician: before.pools.technician!, general: newer }));
  });

  it('removes a pool that did not exist before', async () => {
    const h = H.createHistoryStore(memory());
    const id = await take(h, before, ['extra']);
    expect((await h.list())[0]!.counts).toEqual({});
    expect(H.applySnapshot(store({ ...before.pools, extra: fresh() }), (await h.readSnapshot(id!))!)).toEqual(before);
  });
});

describe('undo', () => {
  it('puts back the exact bytes, and can itself be undone', async () => {
    const m = memory();
    const extra = () => working(m).filter(([k]) => k.includes(':extra:'));
    const h = H.createHistoryStore(m);
    const undo = async () => {
      const snapshot = (await h.readSnapshot((await h.list())[0]!.id))!;
      await act(m, (s) => H.applySnapshot(s, snapshot), 'undo');
    };
    saveSession(m, 'general', flagged('E1B01'));
    saveSession(m, 'extra', flagged('E1A01', 'E1A02'));
    const first = extra();
    await act(m, (s) => ({ ...s, pools: { ...s.pools, extra: fresh(99) } }), 'reset');
    const second = extra();
    expect(second).not.toEqual(first);
    await undo();
    expect(extra()).toEqual(first);
    expect(loadStore(m).pools.extra!.seed).toBe(7);
    await undo();
    expect(extra()).toEqual(second);
    expect((await h.list()).map((e) => e.reason)).toEqual(['undo', 'undo', 'reset']);
  });
});

describe('saves', () => {
  const save = (h: H.HistoryStore, s: Store, name: string) => take(h, s, undefined, 'save', name);

  it('are not listed again when identical to the newest entry, and only then', async () => {
    const h = H.createHistoryStore(memory());
    const id = await save(h, all, 'a.json');
    expect(await save(h, all, 'b.json')).toBe(id);
    expect(await details(h)).toEqual(['a.json']);
    await save(h, store({ extra: flagged('E1A02') }), 'c.json');
    await save(h, all, 'd.json');
    expect(await details(h)).toEqual(['d.json', 'c.json', 'a.json']);
    // Same content, but the newest entry covers only one of two pools.
    await take(h, all, ['extra'], 'reset', 'Extra');
    await save(h, store({ general: fresh(), ...all.pools }), 'e.json');
    expect((await details(h))[0]).toBe('e.json');
  });

  it('hold what the file holds, with counts to list them by', async () => {
    const h = H.createHistoryStore(memory());
    const s = store({ general: fresh(), extra: flagged('E1A01', 'E1A02') });
    const id = await save(h, s, 'a.json');
    expect(await h.list()).toEqual([{
      id, at: when(0).toISOString(), reason: 'save', detail: 'a.json', scope: ['general', 'extra'],
      counts: { general: { got: 0, followup: 0, runs: 0 }, extra: { got: 2, followup: 0, runs: 0 } },
    }]);
    expect(parseImport(serializeExport((await h.readSnapshot(id!))!.store))).toEqual({ ok: true, value: s });
  });
});

describe('damaged history', () => {
  it.each(['{', 'null', '[]', '{"v":2,"history":[]}', '{"v":1,"history":{}}'])('discards %s with one warning', async (raw) => {
    const warn = quiet();
    const m = memory({ [META_KEY]: raw });
    const h = H.createHistoryStore(m);
    expect(await h.list()).toEqual([]);
    expect(await h.list()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await number(h, 1)).not.toBeNull();
  });

  it('drops only the entries with unusable details', async () => {
    quiet();
    const m = memory();
    const h = H.createHistoryStore(m);
    await number(h, 1);
    const [good] = readMeta(m);
    const bad = [
      null,
      { ...good, reason: 'constructor' },
      { ...good, at: 'soon' },
      { ...good, scope: ['novice'] },
      { ...good, scope: ['extra', 'general'] },
      { ...good, refs: { extra: { flags: 'x', practice: 'y', run: 'z' } } },
      { ...good, counts: { extra: { got: '1', followup: 0, runs: 0 } } },
    ];
    writeMeta(m, [...bad, good] as MetaEntry[]);
    expect(await details(h)).toEqual(['#1']);
    expectTidy(m);
  });

  it.each<[string, (m: Memory, key: string) => unknown]>([
    ['altered', (m, key) => m.data.set(key, m.data.get(key)!.replace('E1A01', 'E1A09'))],
    ['missing', (m, key) => m.data.delete(key)],
    ['said to be compressed and is not', (m, key) => m.data.set(key, `z1:${m.data.get(key)!.slice(2)}`)],
  ])('drops a restore point whose blob is %s when it is read, and no other', async (_, damage) => {
    const warn = quiet();
    const m = memory();
    const h = H.createHistoryStore(m);
    const ids: (string | null)[] = [];
    for (const [i, id] of ['E1A02', 'E1A01', 'E1B01'].entries()) ids.push(await number(h, i + 1, store({ extra: flagged(id) })));
    damage(m, CAS_PREFIX + readMeta(m)[1]!.refs.extra!.flags);
    expect(await details(h)).toEqual(['#3', '#2', '#1']);
    expect(await h.readSnapshot(ids[1]!)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await details(h)).toEqual(['#3', '#1']);
    expect((await h.readSnapshot(ids[0]!))!.store).toEqual(store({ extra: flagged('E1A02') }));
    expectTidy(m);
  });
});

describe('usage', () => {
  it('adds up the history, the progress, the site and the address', async () => {
    const m = memory({ 'ham-study:theme': 'dark', other: '12345' });
    const h = H.createHistoryStore(m);
    writeStore(m, { ...all, pools: { ...all.pools, general: fresh() } });
    const size = (keys: string[]) => keys.reduce((n, k) => n + k.length + m.data.get(k)!.length, 0);
    const expected = (restorePoints: number) => ({
      restorePoints,
      history: size(blobs(m)),
      progress: size(keysOf(m, WORK_PREFIX)),
      site: size(keysOf(m, 'ham-study:')),
      address: size(keysOf(m, '')),
    });
    expect(storageStats(m)).toEqual(expected(0));
    await number(h, 1);
    const one = storageStats(m)!;
    expect(one).toEqual(expected(1));
    expect(one.address - one.site).toBe(10);
    // The same again: only the list grows, as its blobs are shared.
    await number(h, 2);
    const two = storageStats(m)!;
    expect(two).toMatchObject({ restorePoints: 2, history: one.history, progress: one.progress });
    expect(two.site).toBeGreaterThan(one.site);
    await h.clear();
    expect(storageStats(m)).toMatchObject({ restorePoints: 0, history: 0, progress: one.progress });
  });

  it('does not count a blob that nothing refers to as history', () => {
    const m = memory({ [CAS_PREFIX + '0'.repeat(32)]: 'j:x' });
    expect(storageStats(m)).toMatchObject({ history: 0, site: used(m) });
  });

  it('is unknown where storage cannot be read', () => {
    expect(storageStats(null)).toBeNull();
    expect(storageStats({ ...memory({ a: 'b' }), getItem: () => { throw new Error('denied'); }, key: () => 'a', length: 1 })).toBeNull();
  });

  it('is worded in KB and MB', () => {
    expect([0, 1, 999, 1000, 212_400, 750_000, 999_499, 999_500, 1_300_000, 5_000_000].map(H.sizeText)).toEqual([
      '0 KB', 'under 1 KB', 'under 1 KB', '1 KB', '212 KB', '750 KB', '999 KB', '1 MB', '1.3 MB', '5 MB',
    ]);
    expect([0, 5, 212_400].map(H.aboutSize)).toEqual(['0 KB', 'under 1 KB', 'about 212 KB']);
  });
});

it('removes one entry, or all', async () => {
  const h = H.createHistoryStore(memory());
  const id = await number(h, 1);
  await number(h, 2);
  await h.remove(id!);
  expect(await details(h)).toEqual(['#2']);
  expect(await h.readSnapshot(id!)).toBeNull();
  await h.clear();
  expect(await h.list()).toEqual([]);
});

describe('wording', () => {
  it('names each reason', () => {
    const label = (reason: H.Reason, detail: string) => H.reasonLabel({ reason, detail });
    expect(label('replace', 'a.json')).toBe('Before replacing from a.json');
    expect(label('restore', 'a.json')).toBe('Before restoring from a.json');
    expect(label('merge', 'a.json')).toBe('Before merging a.json');
    expect(label('reset', 'Technician')).toBe('Before reset (Technician)');
    expect(label('undo', '')).toBe('Before undo');
    expect(label('save', 'a.json')).toBe('Saved to file a.json');
    expect(label('history', when(0).toISOString())).toMatch(/^Before going back to .*20(25|26)/);
    expect(label('history', 'x')).toBe('Before going back to an earlier point');
  });

  it('counts what replacing discards', () => {
    const run = { runId: 0, startedAt: when(1).toISOString(), lastAt: when(2).toISOString(), answered: 1, correct: 1, total: 3, order: 'sequential' as const, scope: 'Whole pool' };
    const current = store({
      extra: { ...S.setFlag(flagged('E1A01', 'E1A02'), 'E1B01', 'followup', when(3)), practice: [run] },
      general: flagged('E1A01'),
    });
    const lost = countDiscards(current, store({ extra: flagged('E1A01') }));
    expect(lost).toEqual({ got: 2, followup: 1, runs: 1, log: 0, started: 1 });
    expect(discardText(lost)).toBe('2 Know it flags, 1 Need follow-up flag, 1 practice run and 1 earlier start date');
    expect(discardText({ got: 3, followup: 0, runs: 0, log: 0, started: 0 })).toBe('3 Know it flags');
    expect(discardText(countDiscards(current, current))).toBe('');
  });

  it('says how long ago', () => {
    const now = new Date(2026, 5, 10, 14, 0);
    const back = (hours: number) => H.ago(new Date(now.getTime() - hours * 3_600_000).toISOString(), now);
    expect([0, -1, 1 / 60, 0.5, 1, 13, 20, 72].map(back)).toEqual([
      'just now', 'just now', '1 minute ago', '30 minutes ago', '1 hour ago', '13 hours ago', 'yesterday', '3 days ago',
    ]);
  });
});
