import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allRules, availablePools, cards, glossary } from '../src/data';
import data from '../src/data/review.json';
import { CHARTS } from '../src/lib/chartList';
import { UTILITY_LINKS } from '../src/lib/links';
import { deadLink, lastAdded, MAX_DETAIL, reportUrl, reviewProblems, validateReview, type ReviewItem, type SiteContent } from '../src/lib/review';

const items = data as ReviewItem[];
const pagesDir = new URL('../src/pages/', import.meta.url);
/** "licensing.astro" and "rules/index.astro"; not the pages made from data. */
const pages = new Set(
  readdirSync(pagesDir, { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.astro') && !f.includes('[') && f !== '404.astro')
    .map((f) => `/${f.replace(/\.astro$/, '/').replace(/(^|\/)index\/$/, '$1')}`),
);
const site: SiteContent = {
  pages,
  questions: Object.fromEntries(availablePools.map((p) => [p.pool, new Set(p.questions.map((q) => q.id))])),
  cards: new Set(cards.map((c) => c.id)),
  glossary: new Set(glossary.map((e) => e.id)),
  rules: new Map(
    allRules.flatMap((part) => part.sections.map((s) => [s.id, new Set(s.blocks.flatMap((b) => ('anchor' in b && b.anchor ? [b.anchor] : [])))] as const)),
  ),
  charts: new Set(CHARTS.map((c) => c.slug)),
};

describe('review.json', () => {
  it('has nothing wrong with it', () => {
    expect(items.length).toBeGreaterThan(0);
    expect(reviewProblems(items)).toEqual([]);
  });

  it('links only to things that exist', () => {
    const dead = items.flatMap((i) => i.where.map(({ href }) => [`${i.id}: ${href}`, deadLink(href, site)] as const)).filter(([, why]) => why);
    expect(dead).toEqual([]);
  });

  it('names each question by the id it links to', () => {
    for (const { where } of items)
      for (const { label, href } of where) if (href.includes('?q=')) expect(href.endsWith(`?q=${label}`), href).toBe(true);
  });

  it('follows Contribute in the footer', () => {
    const hrefs = UTILITY_LINKS.map((l) => l.href);
    expect(hrefs[hrefs.indexOf('/contribute/') + 1]).toBe('/review/');
    expect(existsSync(new URL('review.astro', pagesDir))).toBe(true);
  });
});

describe('the review check', () => {
  const item: ReviewItem = { id: 'a-b', area: 'cards', title: 'A', detail: 'B.', where: [{ label: 'C', href: '/rules/' }], status: 'open', added: '2027-01-01' };

  it('accepts a good item', () => {
    expect(validateReview([item])).toEqual([item]);
  });

  it.each<[string, object, RegExp]>([
    ['a bad id', { id: 'A b' }, /the id must be/],
    ['the name of an area as id', { id: 'glossary' }, /name of an area/],
    ['an unknown area', { area: 'toString' }, /unknown area/],
    ['an unknown status', { status: 'done' }, /unknown status/],
    ['a date that is none', { added: '2027-02-30' }, /not a date/],
    ['a title with a period', { title: 'A.' }, /title/],
    ['a detail without one', { detail: 'B' }, /period/],
    ['a long detail', { detail: `${'x'.repeat(MAX_DETAIL)}.` }, /characters/],
    ['no links', { where: [] }, /at least one link/],
    ['a link to another site', { where: [{ label: 'C', href: 'https://a.example/' }] }, /not a site path/],
    ['an unknown field', { note: 'x' }, /unknown field/],
  ])('refuses %s', (_, change, why) => {
    const problems = reviewProblems([{ ...item, ...change } as ReviewItem]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(why);
  });

  it('refuses an id used twice', () => {
    expect(() => validateReview([item, item])).toThrow(/used twice/);
  });

  it('finds the newest date', () => {
    expect(lastAdded([item, { ...item, added: '2027-03-01' }, { ...item, added: '2026-12-31' }])).toBe('2027-03-01');
  });
});

describe('a "where" link', () => {
  it.each(['/licensing/', '/rules/', '/', '/extra/', '/extra/?q=E1A07', '/glossary/#eirp', '/reference/rf-exposure-limits/', '/charts/extra/', '/rules/97.207/#p-c', '/rules/1.1307/'])(
    'finds %s',
    (href) => expect(deadLink(href, site)).toBeNull(),
  );

  it.each([
    '/nowhere/', '/licensing', '/licensing/#nope', '/general/?q=E1A07', '/extra/?q=E9Z99', '/extra/?id=E1A07', '/glossary/#nope', '/reference/nope/',
    '/reference/rf-exposure-limits/#nope', '/charts/nope/', '/rules/97.207/#p-zz', '/rules/97.999/', '/rules/97.207/more/',
  ])('refuses %s', (href) => expect(deadLink(href, site)).toEqual(expect.any(String)));
});

describe('the "Report on this" link', () => {
  it('opens a new issue with the title and the item’s address filled in', () => {
    const url = new URL(reportUrl({ id: 'a-b', title: 'What “RMS” & co. mean' }));
    expect(url.origin + url.pathname).toBe('https://github.com/rzen/ham-study/issues/new');
    expect(url.searchParams.get('title')).toBe('Known issue: What “RMS” & co. mean');
    expect(url.searchParams.get('body')).toContain('https://rzen.github.io/ham-study/review/#a-b');
  });
});
