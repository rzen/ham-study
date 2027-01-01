// Searching and filtering /glossary/. Everything is on the page already; the
// view is kept in the URL.
import { GLOSSARY_TAGS, TAG_IDS, type GlossaryTag } from './glossaryTags.ts';
import { POOL_IDS, type PoolId } from './types.ts';

export const CLASS_NAMES: Record<PoolId, string> = { technician: 'Technician', general: 'General', extra: 'Extra' };

export interface GlossaryView {
  search: string;
  /** entries with any of these; none chosen means all */
  tags: GlossaryTag[];
  /** only terms that this license class's questions use */
  pool: PoolId | null;
}

/** An entry as the page shows it. */
export interface GlossaryItem {
  /** the term and its other names, one per line, and the expansion */
  names: string;
  definition: string;
  tags: readonly string[];
  pools: readonly string[];
}

/** `?s=`, `?tag=a,b` and `?class=`; anything unknown is ignored. */
export function parseView(params: URLSearchParams): GlossaryView {
  const wanted = (params.get('tag') ?? '').split(',');
  return {
    search: params.get('s') ?? '',
    tags: TAG_IDS.filter((t) => wanted.includes(t)),
    pool: POOL_IDS.find((p) => p === params.get('class')) ?? null,
  };
}

/** Writes the view into the URL's query, leaving out what is not set. */
export function applyView(url: URL, view: GlossaryView): void {
  const set = (key: string, value: string) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
  set('s', view.search.trim() ? view.search : '');
  set('tag', view.tags.join(','));
  set('class', view.pool ?? '');
}

export const isFiltered = (view: GlossaryView): boolean => view.search.trim() !== '' || view.tags.length > 0 || view.pool !== null;

/** Each word of the search must be in a name, or start a word of the definition: "am" should not find "stream". */
export function matchesView(item: GlossaryItem, view: GlossaryView): boolean {
  if (view.pool && !item.pools.includes(view.pool)) return false;
  if (view.tags.length && !view.tags.some((t) => item.tags.includes(t))) return false;
  const names = item.names.toLowerCase();
  const definition = item.definition.toLowerCase();
  return view.search.toLowerCase().split(/\s+/).filter(Boolean).every((word) => names.includes(word) || startsWord(definition, word));
}

function startsWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!)) return true;
  return false;
}

/** What is printed: "Ham license study glossary: General class, Propagation, “wave” · 12 terms". */
export function printHeading(view: GlossaryView, count: number): string {
  const parts = [
    ...(view.pool ? [`${CLASS_NAMES[view.pool]} class`] : []),
    ...(view.tags.length ? [view.tags.map((t) => GLOSSARY_TAGS[t]).join(' or ')] : []),
    ...(view.search.trim() ? [`“${view.search.trim()}”`] : []),
  ];
  return `Ham license study glossary${parts.length ? `: ${parts.join(', ')}` : ''} · ${count} ${count === 1 ? 'term' : 'terms'}`;
}

/** A style sheet that puts the site's address, the date and the page number under every printed page. */
export const pageFooter = (address: string, date: string): string => `@page {
  margin: 0.45in 0.45in 0.6in;
  @bottom-left { content: "${address}"; font: 7.5pt sans-serif; color: #554e42; }
  @bottom-center { content: "${date}"; font: 6.5pt sans-serif; color: #554e42; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt sans-serif; color: #554e42; }
}`;

/** The heading an entry is filed under. */
export const letterOf = (term: string): string => (/^\p{L}/u.test(term) ? term[0]!.toUpperCase() : '0–9');
export const byTerm = (a: { term: string }, b: { term: string }): number => a.term.localeCompare(b.term, 'en', { numeric: true, sensitivity: 'base' });
