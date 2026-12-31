// Going to a question within the current run. Only the run's index ever moves.
import type { Question } from './types';

export type JumpError = 'invalid' | 'range' | 'not-in-run';
export type Jump = { index: number } | { error: JumpError; input: string };

/**
 * What the reader typed: a position (1…N), a question id ("E1C09") or a group
 * id ("E5B", its first question in this run). Case and spaces do not matter.
 */
export function resolveJump(input: string, queue: readonly string[], questions: readonly Question[]): Jump {
  const text = input.replace(/\s+/g, '').toUpperCase();
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return n >= 1 && n <= queue.length ? { index: n - 1 } : { error: 'range', input: text };
  }
  if (/^[A-Z]\d[A-Z]\d\d$/.test(text)) {
    const index = queue.indexOf(text);
    return index < 0 ? { error: 'not-in-run', input: text } : { index };
  }
  if (/^[A-Z]\d[A-Z]$/.test(text)) {
    const members = new Set(questions.filter((q) => q.group === text).map((q) => q.id));
    const index = queue.findIndex((id) => members.has(id));
    return index < 0 ? { error: 'not-in-run', input: text } : { index };
  }
  return { error: 'invalid', input: text };
}

export function jumpMessage({ error, input }: { error: JumpError; input: string }, total: number): string {
  if (error === 'not-in-run') return `${input} is not in this run`;
  if (error === 'range') return `Enter 1–${total}`;
  return `Enter 1–${total}, a question id or a group id`;
}

export interface RunGroup {
  id: string;
  /** questions of this group in the run */
  count: number;
  /** queue index of the first of them */
  first: number;
}

/** The groups present in the run, in pool order (a shuffled run interleaves them). */
export function runGroups(queue: readonly string[], questions: readonly Question[]): RunGroup[] {
  const at = new Map(queue.map((id, i) => [id, i]));
  const groups = new Map<string, RunGroup>();
  for (const q of questions) {
    const index = at.get(q.id);
    if (index === undefined) continue;
    const g = groups.get(q.group);
    if (!g) groups.set(q.group, { id: q.group, count: 1, first: index });
    else {
      g.count++;
      g.first = Math.min(g.first, index);
    }
  }
  return [...groups.values()];
}
