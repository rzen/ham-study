// The order a practice run or a sample test shows each question's options in. An order lists the
// pool's option indexes by displayed position; answers are always recorded and
// judged by those indexes, never by position.
import { shuffle, type Rng } from './run';
import type { Question } from './types';

/** by displayed position */
export const LETTERS = 'ABCD';

export const MAX_SEED = 0xffffffff;

export const newSeed = (rng: Rng = Math.random): number => Math.floor(rng() * (MAX_SEED + 1));

/** FNV-1a, to turn (seed, question id) into a generator's starting state. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** mulberry32 */
function seededRng(state: number): Rng {
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / (MAX_SEED + 1);
  };
}

// "choice B"; "A and C", "A, B, or C" opening an option; "both A and B" anywhere.
// Capitals only, and not "Class C and D amplifiers" or "standard 14.101(B)".
const BY_LETTER = [
  /\b(?:[Cc]hoices?|[Aa]nswers?|[Oo]ptions?)\s+\(?[A-D]\b(?!['-])/,
  /^(?:(?:Both|Either|Neither|Only)\s+)?\(?[A-D]\)?(?:\s*,\s*\(?[A-D]\)?)*\s*,?\s+(?:and|or|nor|&)\s+\(?[A-D]\b(?!['-])/,
  /\b(?:[Bb]oth|[Ee]ither|[Nn]either)\s+[A-D]\s+(?:and|or|nor)\s+[A-D]\b(?!['-])/,
];

/** An option that names other options by letter, and so only reads right in pool order. */
export const refersByLetter = (option: string): boolean => BY_LETTER.some((re) => re.test(option));

/** "All these choices are correct", "None of the above" and the like. */
export const isAllOrNone = (option: string): boolean =>
  /^(?:all|none)(?:\s+of)?(?:\s+(?:these|the))?(?:\s+(?:above|other))?\s+(?:choices|answers|options)\b/i.test(option) ||
  /^(?:all|none)\s+of\s+(?:these|the above)\s*(?:$|[.;,]|(?:is|are)\b)/i.test(option);

/**
 * Pool order without a seed, or where an option refers to others by letter.
 * "All/none of these" options keep their place and the rest are shuffled.
 */
export function optionOrder({ id, answers }: Pick<Question, 'id' | 'answers'>, seed: number | undefined): number[] {
  const poolOrder = answers.map((_, i) => i);
  if (seed === undefined || answers.some(refersByLetter)) return poolOrder;
  const movable = poolOrder.filter((i) => !isAllOrNone(answers[i]!));
  const shuffled = shuffle(movable, seededRng(hash(`${seed}:${id}`)));
  let next = 0;
  return poolOrder.map((i) => (isAllOrNone(answers[i]!) ? i : shuffled[next++]!));
}
