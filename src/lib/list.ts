// Searching, filtering and sorting for the question list. View state lives in
// the URL; status and practice results come from the session.
import { statusOf, type Status } from './stats';
import type { PoolSession, Question } from './types';

export type Result = 'right' | 'wrong' | 'none';
export type SortKey = 'id' | 'group' | 'status' | 'result';

export interface ListState {
  q: string;
  /** a glossary id: only questions that use the term */
  term: string;
  elements: string[];
  statuses: Status[];
  results: Result[];
  figure: boolean;
  rule: boolean;
  noExplanation: boolean;
  sort: SortKey;
  dir: 'asc' | 'desc';
}

export const STATUSES: readonly Status[] = ['known', 'followup', 'unflagged'];
export const RESULTS: readonly Result[] = ['right', 'wrong', 'none'];
const SORTS: readonly SortKey[] = ['id', 'group', 'status', 'result'];

export const defaultState = (): ListState => ({
  q: '', term: '', elements: [], statuses: [], results: [],
  figure: false, rule: false, noExplanation: false,
  sort: 'id', dir: 'asc',
});

/** The parts of a question that never change while browsing. */
export interface Row {
  question: Question;
  id: string;
  /** position in the pool, which is what "by id" means (E0 comes last) */
  order: number;
  explained: boolean;
  /** glossary ids */
  terms: readonly string[];
  /** lower-cased id, question, answers and citations */
  text: string;
}

export function buildRows(questions: readonly Question[], explanations: object, terms: Record<string, string[]> = {}): Row[] {
  return questions.map((question, order) => ({
    question,
    id: question.id,
    order,
    explained: Object.hasOwn(explanations, question.id),
    terms: terms[question.id] ?? [],
    text: [question.id, question.question, ...question.answers, ...(question.refs ?? []), ...(question.otherRefs ?? [])].join('\n').toLowerCase(),
  }));
}

export const resultOf = (id: string, { answers }: Pick<PoolSession, 'answers'>): Result => {
  const a = answers[id];
  return a ? (a.correct ? 'right' : 'wrong') : 'none';
};

// Ascending puts what needs attention first.
const STATUS_RANK: Record<Status, number> = { followup: 0, unflagged: 1, known: 2 };
const RESULT_RANK: Record<Result, number> = { wrong: 0, right: 1, none: 2 };

export function queryRows(
  rows: readonly Row[],
  state: ListState,
  session: Pick<PoolSession, 'flags' | 'answers'>,
): Row[] {
  const words = state.q.toLowerCase().replace(/§/g, ' ').split(/\s+/).filter(Boolean);
  const exact = state.q.trim().toUpperCase();
  const matches = rows.filter((row) => {
    const { question } = row;
    return (
      words.every((w) => row.text.includes(w)) &&
      (!state.term || row.terms.includes(state.term)) &&
      (!state.elements.length || state.elements.includes(question.group.slice(0, 2))) &&
      (!state.statuses.length || state.statuses.includes(statusOf(row.id, session))) &&
      (!state.results.length || state.results.includes(resultOf(row.id, session))) &&
      (!state.figure || question.figure !== undefined) &&
      (!state.rule || (question.refs?.length ?? 0) > 0) &&
      (!state.noExplanation || !row.explained)
    );
  });

  // Groups rank in pool order: by where each first appears.
  const groupRank = new Map<string, number>();
  for (const row of rows) if (!groupRank.has(row.question.group)) groupRank.set(row.question.group, row.order);

  const rank = (row: Row): number => {
    switch (state.sort) {
      case 'id': return row.order;
      case 'group': return groupRank.get(row.question.group)!;
      case 'status': return STATUS_RANK[statusOf(row.id, session)];
      case 'result': return RESULT_RANK[resultOf(row.id, session)];
    }
  };
  const sign = state.dir === 'asc' ? 1 : -1;
  return matches.sort(
    (a, b) => Number(b.id === exact) - Number(a.id === exact) || sign * (rank(a) - rank(b)) || a.order - b.order,
  );
}

export function parseListState(params: URLSearchParams): ListState {
  const list = <T extends string>(key: string, allowed?: readonly T[]) =>
    (params.get(key) ?? '').split(',').filter((v): v is T => v !== '' && (!allowed || allowed.includes(v as T)));
  const sort = params.get('sort') as SortKey;
  return {
    q: params.get('q') ?? '',
    term: /^[a-z0-9-]+$/.exec(params.get('term') ?? '')?.[0] ?? '',
    elements: list('el'),
    statuses: list('status', STATUSES),
    results: list('result', RESULTS),
    figure: params.get('figure') === '1',
    rule: params.get('rule') === '1',
    noExplanation: params.get('noexp') === '1',
    sort: SORTS.includes(sort) ? sort : 'id',
    dir: params.get('dir') === 'desc' ? 'desc' : 'asc',
  };
}

/** Query string without the "?"; defaults are left out. */
export function serializeListState(s: ListState): string {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.term) p.set('term', s.term);
  if (s.elements.length) p.set('el', s.elements.join(','));
  if (s.statuses.length) p.set('status', s.statuses.join(','));
  if (s.results.length) p.set('result', s.results.join(','));
  if (s.figure) p.set('figure', '1');
  if (s.rule) p.set('rule', '1');
  if (s.noExplanation) p.set('noexp', '1');
  if (s.sort !== 'id') p.set('sort', s.sort);
  if (s.dir !== 'asc') p.set('dir', s.dir);
  return p.toString();
}
