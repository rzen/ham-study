// Wording for "when did I start" and "how did the last practice go".
import type { PracticeRecord } from './types';

/** "today", "yesterday", otherwise a short date (with the year when asked or needed). */
export function dayLabel(iso: string, now = new Date(), year = false, locale?: string): string {
  const date = new Date(iso);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const ago = day(now) - day(date);
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  const withYear = year || date.getFullYear() !== now.getFullYear();
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
}

/** "18 of 25 correct (72%)", or "14 of 18 answered correct (78%) · 25 in run" when unfinished. */
export function practiceResult({ correct, answered, total }: PracticeRecord): string {
  const percent = `(${Math.round((correct / answered) * 100)}%)`;
  return answered >= total
    ? `${correct} of ${total} correct ${percent}`
    : `${correct} of ${answered} answered correct ${percent} · ${total} in run`;
}
