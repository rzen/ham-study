import type { CardBlock, CardFile, CardRef, FormulaItem, PhotoItem } from './cards';
import type { PhotoCredit } from './photos';
import type { MathHtml } from './richtext';

export type PoolId = 'technician' | 'general' | 'extra';
export const POOL_IDS: readonly PoolId[] = ['technician', 'general', 'extra'];

export interface Group { id: string; title: string }
export interface Subelement { id: string; title: string; examQuestions: number; groups: Group[] }
export interface Figure { id: string; src: string }

export interface Question {
  id: string;
  group: string;
  question: string;
  answers: string[];
  correct: number;
  /** rule citations, e.g. "97.221(c)(1)" */
  refs?: string[];
  /** cited authorities outside the CFR, shown as text */
  otherRefs?: string[];
  figure?: Figure;
}

export interface Pool {
  pool: PoolId;
  title: string;
  edition: string;
  validFrom: string;
  validThrough: string;
  /** the latest errata included */
  errata: { name: string; date: string };
  source: { name: string; url: string; syllabusUrl?: string };
  subelements: Subelement[];
  questions: Question[];
}

/** As written in the explanation files */
export interface ExplanationSource { why: string; tip?: string; refs?: string[] }

export interface RuleLink { cite: string; href: string | null; officialUrl: string }
export interface RuleQuote {
  cite: string;
  title: string;
  href: string | null;
  officialUrl: string;
  /** the cited paragraph; empty for a whole-section or non-Part-97 cite */
  text: string;
}

export type ServedPhoto = PhotoItem &
  Pick<PhotoCredit, 'author' | 'license' | 'licenseUrl' | 'source' | 'width' | 'height'> & { src: string };

/** A reference card as served: source links already resolved. */
export type ServedBlock =
  | Exclude<CardBlock, { type: 'figure' | 'photos' | 'html' | 'formulas' }>
  /** html: the item's `tex`, typeset; math: the formulas in its label */
  | (Omit<Extract<CardBlock, { type: 'formulas' }>, 'items'> & { items: (FormulaItem & { html?: string; math?: MathHtml })[] })
  /** each item with its file's URL (base path included) and credit */
  | (Omit<Extract<CardBlock, { type: 'photos' }>, 'items'> & { items: ServedPhoto[] })
  /** html: the sanitized table, to be inlined */
  | (Extract<CardBlock, { type: 'html' }> & { html: string })
  /** svg: the sanitized drawing, to be inlined */
  | (Extract<CardBlock, { type: 'figure' }> & { svg: string });

export interface CardData extends Omit<CardFile, 'sources' | 'blocks'> {
  blocks: ServedBlock[];
  /** hrefs in served data already carry the base path */
  sources: { label: string; href: string; external: boolean }[];
}

export interface Explanation {
  why: string;
  tip?: string;
  rules?: RuleQuote[];
  /** the formulas in `why` and `tip`, typeset; unset if there are none */
  math?: MathHtml;
}

/** A glossary entry as a question shows it. */
export interface GlossaryTerm { id: string; term: string; expansion?: string; definition: string }

/** Shape served at /data/<pool>.json */
export interface PoolData extends Pool {
  explanations: Record<string, Explanation>;
  /** one link per citation used in any question's `refs` */
  refLinks: Record<string, RuleLink>;
  /** only the written cards that some question here shows */
  cards: Record<string, CardData>;
  /** question id -> cards to show, written ones only */
  attachments: Record<string, CardRef[]>;
  /** only the glossary entries that some question here uses */
  glossary: Record<string, Omit<GlossaryTerm, 'id'>>;
  /** question id -> glossary ids, in order of first appearance; questions without any are left out */
  terms: Record<string, string[]>;
  /** the real exam's size and passing score, from § 97.503 */
  exam: { questions: number; toPass: number };
}

/** exam: a sample test, see exam.ts */
export type Mode = 'study' | 'practice' | 'exam';
export type Order = 'sequential' | 'shuffled';
export type Filter = 'all' | 'exclude-got' | 'followup';
export type Flag = 'got' | 'followup';

export interface RunSettings {
  order: Order;
  /** null = whole pool; otherwise the selected group ids */
  scope: string[] | null;
  filter: Filter;
}

export interface FlagRecord { flag: Flag; at: string }
export interface AnswerRecord { choice: number; correct: boolean; at: string }

/** The answers committed in practice mode within one run, or a submitted sample test. */
export interface PracticeRecord {
  runId: number;
  startedAt: string;
  lastAt: string;
  answered: number;
  correct: number;
  /** questions in the run */
  total: number;
  /** only on a sample test: the right answers it took to pass */
  toPass?: number;
  order: Order;
  /** short label, e.g. "Whole pool", "E5", "Follow-ups" */
  scope: string;
  /** how long the run took; set when it reached its end, if it was timed */
  elapsedMs?: number;
  activeMs?: number;
}

/** How long the run is taking: see runTimer.ts. */
export interface RunTimer {
  startedAt: string;
  /** time with the study page in front and in use, as last stored */
  activeMs: number;
  /** the questions worked through since `startedAt`: answered, or in study mode passed with Next */
  worked: string[];
  /** set while the run is at its end: the times stand still */
  endedAt?: string;
}

/** One run as listed in the run history: see runLog.ts. */
export interface RunLogEntry {
  /** tells the runs apart: a run keeps it, and runId only counts within one browser */
  startedAt: string;
  endedAt: string;
  /** label made when the run ended, e.g. "T5", "T5A, T5B · only Need follow-up", "Missed in sample test (8)" */
  scope: string;
  /** questions in the run */
  total: number;
  /** questions worked through, at least one */
  worked: number;
  /** of those, answered in practice mode; the others were studied */
  answered: number;
  correct: number;
  activeMs: number;
  elapsedMs: number;
  /** reached its end, rather than being replaced by another run */
  finished: boolean;
  /** only on a sample test: the right answers it took to pass */
  toPass?: number;
  /** only on a submitted sample test: the ids of the questions missed or not answered */
  missed?: string[];
}

/** What a run has besides its questions if it is a sample test: see exam.ts. */
export interface ExamRun {
  /** right answers needed, as the rules were when it started */
  toPass: number;
  /** question id -> the pool's option index; only what is answered */
  choices: Record<string, number>;
  /** unset while the test is being taken */
  submittedAt?: string;
}

export interface PoolSession extends RunSettings {
  mode: Mode;
  /** set exactly when `mode` is 'exam'; the run settings do not apply then */
  exam?: ExamRun;
  /** names a run whose questions were picked, rather than chosen by the run settings */
  title?: string;
  queue: string[];
  /** 0..queue.length; queue.length means the end-of-run summary, or a sample test's review or result */
  index: number;
  /** ids committed in practice mode during the current run, or in a submitted test (these are locked) */
  runAnswered: string[];
  flags: Record<string, FlagRecord>;
  answers: Record<string, AnswerRecord>;
  /** first flag or committed answer; unset until there is one */
  startedAt?: string;
  /** counts the runs, to tell their practice records apart */
  runId: number;
  /** orders the options in practice and in a sample test; unset in runs saved before there was one */
  seed?: number;
  /** unset in runs saved before there was one, until the study page opens them */
  timer?: RunTimer;
  /** oldest first, at most 100 */
  practice: PracticeRecord[];
  /** the runs that have ended, oldest first, at most 200; unset until there is one */
  runLog?: RunLogEntry[];
  /** when the run last changed; flags have times of their own */
  updatedAt: string;
}

export interface Store {
  version: 1;
  pools: Partial<Record<PoolId, PoolSession>>;
}
