// Every shape of session file the site has ever written must still restore, and the
// same content must still move over from a browser's old storage entry. The fixtures
// were written by each commit's own code; the commit is in the name.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeSessions } from '../src/lib/merge';
import * as S from '../src/lib/session';
import { LEGACY_KEY, loadStore, migrate, openSession, splitSession, workKey, writeStore } from '../src/lib/storage';
import { parseImport } from '../src/lib/transfer';
import { POOL_IDS, type Pool, type PoolId, type PoolSession, type PracticeRecord, type Store } from '../src/lib/types';
import { memory } from './memory';

const folder = new URL('./fixtures/sessions/', import.meta.url);
const names = readdirSync(folder).filter((f) => f.endsWith('.json'));
const questions = Object.fromEntries(
  POOL_IDS.map((id) => [id, (JSON.parse(readFileSync(new URL(`../src/data/pools/${id}.json`, import.meta.url), 'utf8')) as Pool).questions]),
) as Record<PoolId, Pool['questions']>;

type OldSession = Omit<PoolSession, 'runId' | 'practice'> & { runId?: number; practice?: PracticeRecord[] };
/** the file's own content, with only the defaults for what it never had */
const contentOf = (raw: { pools: Partial<Record<PoolId, OldSession>> }): Store => ({
  version: 1,
  pools: Object.fromEntries(Object.entries(raw.pools).map(([id, s]) => [id, { ...s, runId: s.runId ?? 0, practice: (s.practice ?? []).slice(-100) }])),
});
const runs = (s: PoolSession) => s.practice.map((r) => `${r.startedAt} ${r.scope} ${r.answered}/${r.correct}`).sort();

it('covers the shapes', () => {
  expect(names).toHaveLength(10);
});

describe.each(names)('%s', (name) => {
  const text = readFileSync(new URL(name, folder), 'utf8');
  const raw = JSON.parse(text);
  const content = contentOf(raw);
  const incoming = (): Store => {
    const result = parseImport(text);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
  const pools = Object.keys(content.pools) as PoolId[];

  it('is accepted whole', () => {
    expect(incoming()).toEqual(content);
  });

  const expectInPlace = (m: ReturnType<typeof memory>) => {
    expect(loadStore(m)).toEqual(content);
    for (const pool of pools) {
      const texts = splitSession(content.pools[pool]!);
      for (const part of ['flags', 'practice', 'run'] as const) expect(m.data.get(workKey(pool, part))).toBe(texts[part]);

      // What the study page makes of it: everything kept, and only gaps filled in.
      const was = content.pools[pool]!;
      const { session } = openSession(m, pool, questions[pool])!;
      const { seed, startedAt, practice, ...rest } = session;
      const { seed: oldSeed, startedAt: oldStart, practice: oldPractice, ...oldRest } = was;
      expect(rest).toEqual(oldRest);
      expect(seed).toBe(oldSeed ?? seed);
      expect(seed).toEqual(expect.any(Number));
      if (oldStart) expect(startedAt).toBe(oldStart);
      else expect(startedAt === undefined).toBe(Object.keys(was.flags).length + Object.keys(was.answers).length === 0);
      expect(practice).toEqual(raw.pools[pool].practice ? oldPractice : was.runAnswered.length ? [expect.objectContaining({ answered: was.runAnswered.length })] : []);
    }
  };

  it('replaces an empty store', () => {
    const m = memory();
    expect(writeStore(m, incoming())).toBe(true);
    expectInPlace(m);
  });

  it('moves over from the old storage entry', () => {
    const m = memory({ [LEGACY_KEY]: JSON.stringify({ version: raw.version, pools: raw.pools }) });
    migrate(m);
    expect(m.data.has(LEGACY_KEY)).toBe(false);
    expectInPlace(m);
  });

  it('merges into progress made here', () => {
    const at = new Date('2027-01-05T00:00:00Z');
    const mine = S.startRun(S.setMode(S.newSession(questions.extra, at), 'practice', at), questions.extra, { order: 'sequential', scope: null, filter: 'all' }, at);
    const first = questions.extra[0]!;
    const here: Store = { version: 1, pools: { extra: S.setFlag(S.commitAnswer(mine, first, first.correct, questions.extra, at), 'E9H01', 'got', at) } };
    const m = memory();
    writeStore(m, mergeSessions(here, incoming(), at));
    const merged = loadStore(m);
    for (const pool of pools) {
      const [was, now] = [content.pools[pool]!, merged.pools[pool]!];
      expect(now.flags).toMatchObject(was.flags);
      // The cap of 100 may cost the oldest, never another.
      expect(runs(now)).toEqual(expect.arrayContaining(runs(was)));
      if (was.startedAt) expect(now.startedAt).toBe(was.startedAt);
      if (pool !== 'extra') expect(now).toEqual(was);
    }
    expect(merged.pools.extra!.flags.E9H01).toEqual({ flag: 'got', at: at.toISOString() });
    expect(runs(merged.pools.extra!)).toEqual(expect.arrayContaining(runs(here.pools.extra!)));
    expect(merged.pools.extra!.queue).toEqual(here.pools.extra!.queue);
  });
});

it('a session without the name of the site on it is accepted; another site\'s is not', () => {
  const { app: _, ...bare } = JSON.parse(readFileSync(new URL(names[0]!, folder), 'utf8'));
  expect(parseImport(JSON.stringify(bare)).ok).toBe(true);
  expect(parseImport(JSON.stringify({ ...bare, app: 'other' })).ok).toBe(false);
  expect(parseImport('{"version":1}')).toEqual({ ok: false, error: 'This is not a ham-study session file' });
});
