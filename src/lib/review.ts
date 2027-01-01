// The list of known issues on /review/, from src/data/review.json. An item
// leaves the file when it has been checked: see CONTRIBUTING.md.
import { LIVE_URL, REPO_URL } from './contribute';

/** The groups of the page, in order. */
export const REVIEW_AREAS = {
  explanations: 'Explanations',
  cards: 'Reference cards',
  glossary: 'Glossary',
  'rules-data': 'FCC rules',
  charts: 'Wall charts',
  site: 'The site itself',
} as const;
export type ReviewArea = keyof typeof REVIEW_AREAS;

export const REVIEW_STATUSES = {
  open: 'To be checked',
  'needs-source': 'Needs a source',
  disputed: 'Sources disagree',
  untested: 'Not tested',
} as const;
export type ReviewStatus = keyof typeof REVIEW_STATUSES;

export interface ReviewLink {
  label: string;
  /** a site path (without the base): a page, a page's anchor, or a question as "/extra/?q=E1A07" */
  href: string;
}

export interface ReviewItem {
  /** the item's anchor on the page */
  id: string;
  area: ReviewArea;
  title: string;
  /** one or two sentences: what is uncertain, and why */
  detail: string;
  where: ReviewLink[];
  status: ReviewStatus;
  /** YYYY-MM-DD */
  added: string;
}

const KEYS = ['id', 'area', 'title', 'detail', 'where', 'status', 'added'];
export const MAX_DETAIL = 420;

const isDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(s);
};

/** Everything wrong with the shape of the file, as readable lines. Dead links are found by deadLink. */
export function reviewProblems(items: readonly ReviewItem[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    const bad = (why: string) => problems.push(`${item.id ?? item.title}: ${why}`);
    for (const key of Object.keys(item)) if (!KEYS.includes(key)) bad(`unknown field "${key}"`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(item.id ?? '')) bad('the id must be lower-case letters, digits and single hyphens');
    // Group headings have these as their anchors.
    if (Object.hasOwn(REVIEW_AREAS, item.id)) bad('the id is the name of an area');
    if (ids.has(item.id)) bad('the id is used twice');
    ids.add(item.id);
    if (!Object.hasOwn(REVIEW_AREAS, item.area)) bad(`unknown area "${item.area}"`);
    if (!Object.hasOwn(REVIEW_STATUSES, item.status)) bad(`unknown status "${item.status}"`);
    if (!isDate(item.added)) bad(`"${item.added}" is not a date`);
    if (!item.title?.trim() || /\.$/.test(item.title)) bad('needs a title without a period at the end');
    if (!/^\S.*\.$/.test(item.detail ?? '')) bad('the detail must be one line that ends with a period');
    if ((item.detail ?? '').length > MAX_DETAIL) bad(`the detail is ${item.detail.length} characters, over ${MAX_DETAIL}`);
    if (!item.where?.length) bad('needs at least one link under "where"');
    for (const { label, href } of item.where ?? []) {
      if (!label?.trim()) bad('a link without a label');
      if (!/^\/(?!\/)/.test(href ?? '')) bad(`"${href}" is not a site path`);
    }
  }
  return problems;
}

/** The file's content, or an error naming every problem. */
export function validateReview(items: readonly ReviewItem[]): readonly ReviewItem[] {
  const problems = reviewProblems(items);
  if (problems.length) throw new Error(`review.json:\n${problems.join('\n')}`);
  return items;
}

/** What a link can point to. */
export interface SiteContent {
  /** paths of the pages that are not made from data, such as "/licensing/" */
  pages: ReadonlySet<string>;
  /** question ids by pool */
  questions: Readonly<Record<string, ReadonlySet<string>>>;
  cards: ReadonlySet<string>;
  glossary: ReadonlySet<string>;
  /** paragraph anchors by section */
  rules: ReadonlyMap<string, ReadonlySet<string>>;
  charts: ReadonlySet<string>;
}

/** Why a "where" link leads nowhere, or null when it is good. */
export function deadLink(href: string, site: SiteContent): string | null {
  const { pathname, search, searchParams, hash } = new URL(href, 'https://site.invalid');
  if (!pathname.endsWith('/')) return 'a page address ends with a slash';
  const [first = '', second, ...rest] = pathname.split('/').filter(Boolean);
  const anchor = decodeURIComponent(hash.slice(1));
  const question = searchParams.get('q');
  if (question !== null) {
    if (second !== undefined || anchor || [...searchParams].length > 1) return 'a question link is "/<pool>/?q=<id>"';
    return site.questions[first]?.has(question) ? null : `no question ${question} in "${first}"`;
  }
  if (search) return 'unknown query';
  if (second === undefined || rest.length) {
    if (!site.pages.has(pathname) && !(Object.hasOwn(site.questions, first) && !rest.length && second === undefined)) return 'no such page';
    if (!anchor) return null;
    return first === 'glossary' && site.glossary.has(anchor) ? null : `no such anchor "${anchor}"`;
  }
  if (first === 'rules') {
    const anchors = site.rules.get(second);
    if (!anchors) return `no local rule ${second}`;
    return !anchor || anchors.has(anchor) ? null : `no paragraph "${anchor}" in ${second}`;
  }
  if (anchor) return `no such anchor "${anchor}"`;
  const known = { reference: site.cards, charts: site.charts }[first];
  return known?.has(second) ? null : 'no such page';
}

/** The day the newest item was added. */
export const lastAdded = (items: readonly ReviewItem[]): string => items.reduce((last, { added }) => (added > last ? added : last), '');

export const NEW_ISSUE_URL = `${REPO_URL}/issues/new`;

/** GitHub's new-issue form, filled in for one item. Nothing is sent until the reader submits it. */
export function reportUrl({ id, title }: Pick<ReviewItem, 'id' | 'title'>): string {
  const body = `About: ${LIVE_URL}review/#${id}\n\n**What I found:**\n\n\n**Source:**\n`;
  return `${NEW_ISSUE_URL}?${new URLSearchParams({ title: `Known issue: ${title}`, body })}`;
}
