import type { FlagRecord, Question, RunSettings } from './types';

export type Rng = () => number;

/** Fisher–Yates on a copy. */
export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Whether two settings would select the same run (scope order is irrelevant). */
export function sameSettings(a: RunSettings, b: RunSettings): boolean {
  const key = (s: RunSettings) => JSON.stringify([s.order, s.filter, s.scope === null ? null : [...s.scope].sort()]);
  return key(a) === key(b);
}

/** Tick or untick groups. Unticking the last one means the whole pool again. */
export function toggleScope(scope: string[] | null, groups: string[], on: boolean): string[] | null {
  const next = new Set(scope ?? []);
  for (const id of groups) on ? next.add(id) : next.delete(id);
  return next.size ? [...next].sort() : null;
}

export function buildQueue(
  questions: readonly Question[],
  settings: RunSettings,
  flags: Record<string, FlagRecord>,
  rng: Rng = Math.random,
): string[] {
  const groups = settings.scope === null ? null : new Set(settings.scope);
  const ids = questions
    .filter((q) => groups === null || groups.has(q.group))
    .filter((q) => {
      const flag = flags[q.id]?.flag;
      if (settings.filter === 'exclude-got') return flag !== 'got';
      if (settings.filter === 'followup') return flag === 'followup';
      return true;
    })
    .map((q) => q.id);
  return settings.order === 'shuffled' ? shuffle(ids, rng) : ids;
}
