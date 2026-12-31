import type { PoolSession, Question, Subelement } from './types';

export interface RunStats {
  total: number;
  /** 1-based; equals total on the summary screen */
  position: number;
  answered: number;
  correct: number;
  /** null until something is answered */
  percent: number | null;
  got: number;
  followup: number;
  unflagged: number;
}

export function runStats(s: PoolSession): RunStats {
  let answered = 0;
  let correct = 0;
  const locked = new Set(s.runAnswered);
  let got = 0;
  let followup = 0;
  for (const id of s.queue) {
    const a = s.answers[id];
    if (locked.has(id) && a) {
      answered++;
      if (a.correct) correct++;
    }
    const flag = s.flags[id]?.flag;
    if (flag === 'got') got++;
    if (flag === 'followup') followup++;
  }
  const total = s.queue.length;
  return {
    total,
    position: Math.min(s.index + 1, total),
    answered,
    correct,
    percent: answered ? Math.round((correct / answered) * 100) : null,
    got,
    followup,
    unflagged: total - got - followup,
  };
}

export type Status = 'known' | 'followup' | 'unflagged';

/** A question's standing is its flag, if any. */
export function statusOf(id: string, { flags }: Pick<PoolSession, 'flags'>): Status {
  const flag = flags[id]?.flag;
  return flag === 'got' ? 'known' : flag === 'followup' ? 'followup' : 'unflagged';
}

export type Tally = Record<Status, number> & { total: number };
export interface ElementTally extends Tally { id: string; title: string }

const emptyTally = (): Tally => ({ total: 0, known: 0, followup: 0, unflagged: 0 });

/** Progress over the whole pool (not just the current run), per subelement in pool order. */
export function elementStats(
  subelements: readonly Subelement[],
  questions: readonly Pick<Question, 'id' | 'group'>[],
  session: Pick<PoolSession, 'flags'>,
): { elements: ElementTally[]; overall: Tally } {
  const elements = subelements.map((s) => ({ id: s.id, title: s.title, ...emptyTally() }));
  const byGroup = new Map(subelements.flatMap((s, i) => s.groups.map((g) => [g.id, elements[i]!] as const)));
  const overall = emptyTally();
  for (const q of questions) {
    const status = statusOf(q.id, session);
    for (const tally of [byGroup.get(q.group), overall]) {
      if (!tally) continue;
      tally.total++;
      tally[status]++;
    }
  }
  return { elements, overall };
}
