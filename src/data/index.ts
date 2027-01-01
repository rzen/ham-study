// Build-time access to the committed pools and explanation files.
import { toRef, validateCard, type AttachFile, type PhotoItem } from '../lib/cards';
import { parseCardTable, type CardTable } from '../lib/cardTable';
import { sanitizeFigure } from '../lib/figure';
import { glossaryMatcher, glossaryProblems, glossaryUsage, questionTexts, type GlossaryEntry } from '../lib/glossary';
import { byTerm } from '../lib/glossaryPage';
import { checkExam } from '../lib/exam';
import { writtenExams } from '../lib/licensing';
import { validateCredit } from '../lib/photos';
import { renderMath, renderTex } from '../lib/math';
import { mergeExplanations } from '../lib/pool';
import { withBase } from '../lib/url';
import { ruleLink, ruleQuote, type Rules } from '../lib/rules';
import { POOL_IDS, type CardData, type Explanation, type Pool, type PoolData, type PoolId, type ServedPhoto } from '../lib/types';
import part1 from './rules/part1.json';
import part15 from './rules/part15.json';
import part97 from './rules/part97.json';
import photoCredits from './cards/photos/credits.json';

/** Part 97, complete. */
export const rules = part97 as Rules;
/** Other parts, of which only the sections this site cites are included. */
export const partialRules = [part1, part15] as Rules[];
/** Everything a citation can resolve to. */
export const allRules: readonly Rules[] = [rules, ...partialRules];

/** A citation with its text; one that is not in the local rules fails the build. */
export function localRule(cite: string) {
  const rule = ruleQuote(cite, allRules);
  if (!rule.href) throw new Error(`"${rule.cite}" is not in the local rules: add the section in scripts/import-rules.mjs`);
  return { ...rule, href: rule.href };
}

const pools = import.meta.glob<Pool>('./pools/*.json', { eager: true, import: 'default' });
const explanations = import.meta.glob<unknown>('./explanations/*/*.json', { eager: true, import: 'default' });

const cardFiles = import.meta.glob<unknown>('./cards/*.json', { eager: true, import: 'default' });
const figureFiles = import.meta.glob<string>('./cards/figures/*.svg', { eager: true, query: '?raw', import: 'default' });
const tableFiles = import.meta.glob<string>('./cards/tables/*.html', { eager: true, query: '?raw', import: 'default' });
// Vite emits these as assets; their URLs already carry the base path.
const photoFiles = import.meta.glob<string>('./cards/photos/*.{jpg,png,webp}', { eager: true, query: '?url&no-inline', import: 'default' });
const attachFiles = import.meta.glob<AttachFile>('./cards/attach/*.json', { eager: true, import: 'default' });

export const availablePools: Pool[] = Object.values(pools).sort(
  (a, b) => POOL_IDS.indexOf(a.pool) - POOL_IDS.indexOf(b.pool),
);

/**
 * A drawing, ready to inline. A broken one fails the build; while developing it
 * only shows as a note, so a drawing in progress does not take the site down.
 */
function figure(name: string, card: string): string {
  try {
    const source = figureFiles[`./cards/figures/${name}.svg`];
    if (source === undefined) throw new Error(`${card}: there is no figures/${name}.svg`);
    return sanitizeFigure(source, name);
  } catch (e) {
    if (!import.meta.env.DEV) throw e;
    console.warn((e as Error).message);
    return '';
  }
}

/** A hand-written table, ready to inline. Fails like a drawing does. */
function table(name: string): CardTable {
  try {
    const source = tableFiles[`./cards/tables/${name}.html`];
    if (source === undefined) throw new Error(`there is no tables/${name}.html`);
    return parseCardTable(source, name);
  } catch (e) {
    if (!import.meta.env.DEV) throw e;
    console.warn((e as Error).message);
    return { html: '', rows: [] };
  }
}

/** A photo with its file and credit. Fails like a drawing does: the build stops, dev skips it. */
function photo(item: PhotoItem, card: string): ServedPhoto[] {
  try {
    const entry = (photoCredits as Record<string, unknown>)[item.image];
    if (entry === undefined) throw new Error(`${card}: photos/credits.json has no "${item.image}"`);
    const { file, author, license, licenseUrl, source, width, height } = validateCredit(entry, item.image);
    const src = photoFiles[`./cards/photos/${file}`];
    if (src === undefined) throw new Error(`${card}: there is no photos/${file}`);
    return [{ ...item, src, author, license, ...(licenseUrl ? { licenseUrl } : {}), source, width, height }];
  } catch (e) {
    if (!import.meta.env.DEV) throw e;
    console.warn((e as Error).message);
    return [];
  }
}

/** Typeset formulas. A broken one fails the build; dev shows its source instead. */
function typeset<T>(where: string, make: () => T, otherwise: T): T {
  try {
    return make();
  } catch (e) {
    const error = new Error(`${where}: ${(e as Error).message}`);
    if (!import.meta.env.DEV) throw error;
    console.warn(error.message);
    return otherwise;
  }
}

/** Every written reference card, by title. */
export const cards: CardData[] = Object.entries(cardFiles)
  .map(([path, file]) => {
    const card = validateCard(file, path, (name) => table(name).rows);
    if (!path.endsWith(`/${card.id}.json`)) throw new Error(`${path}: file name must match id "${card.id}"`);
    const sources = card.sources.map(({ label, cite, url }) => {
      if (url !== undefined) return { label, href: url, external: true };
      const { href } = ruleLink(cite!, allRules);
      if (!href) throw new Error(`${path}: cite "${cite}" is not in the local rules`);
      return { label, href: withBase(href), external: false };
    });
    const blocks = card.blocks.map((b) => {
      if (b.type === 'figure') return { ...b, svg: figure(b.name, path) };
      if (b.type === 'html') return { ...b, html: table(b.name).html };
      if (b.type === 'photos') return { ...b, items: b.items.flatMap((item) => photo(item, path)) };
      if (b.type === 'formulas') {
        return {
          ...b,
          items: b.items.map((item) => {
            const html = item.tex && typeset(path, () => renderTex(item.tex!, true), '');
            const math = typeset(path, () => renderMath(item.label), {});
            return { ...item, ...(html ? { html } : {}), ...(math ? { math } : {}) };
          }),
        };
      }
      return b;
    });
    return { ...card, blocks, sources };
  })
  .sort((a, b) => a.title.localeCompare(b.title));

const cardIds = new Set(cards.map((c) => c.id));

/** A pool's attachments, leaving out cards that are not written yet. */
const attachments = (id: PoolId) =>
  Object.fromEntries(
    Object.entries(attachFiles[`./cards/attach/${id}.json`] ?? {}).flatMap(([question, entries]) => {
      const refs = entries.map(toRef).filter((r) => cardIds.has(r.card));
      return refs.length ? [[question, refs] as const] : [];
    }),
  );

/** Which questions, per pool, show a card. */
export const cardUsers = (cardId: string) =>
  availablePools.flatMap((pool) => {
    const attached = attachments(pool.pool);
    const ids = pool.questions.filter((q) => attached[q.id]?.some((r) => r.card === cardId)).map((q) => q.id);
    return ids.length ? [{ pool: pool.pool, title: pool.title, ids }] : [];
  });

const glossaryFiles = import.meta.glob<GlossaryEntry[]>('./glossary/*.json', { eager: true, import: 'default' });
const named = Object.fromEntries(Object.entries(glossaryFiles).map(([path, list]) => [path.replace(/^.*\/|\.json$/g, ''), list]));
const wrong = glossaryProblems(named, cardIds);
if (wrong.length) {
  const error = new Error(`The glossary has problems:\n${wrong.join('\n')}`);
  if (!import.meta.env.DEV) throw error;
  console.warn(error.message);
}

const explanationFiles = (id: PoolId) =>
  Object.fromEntries(Object.entries(explanations).filter(([path]) => path.startsWith(`./explanations/${id}/`)));

const allTerms = Object.values(named).flat().sort(byTerm);
const termsIn = glossaryMatcher(allTerms);
/** For each pool, the glossary ids each question uses, in order of first appearance. */
const questionTerms = Object.fromEntries(
  availablePools.map((pool) => {
    const explained = mergeExplanations(pool, explanationFiles(pool.pool));
    return [
      pool.pool,
      Object.fromEntries(
        pool.questions.map((q) => [q.id, termsIn(questionTexts(q, explained[q.id]), q.id)] as const).filter(([, ids]) => ids.length),
      ),
    ];
  }),
) as Record<PoolId, Record<string, string[]>>;
const usage = glossaryUsage(questionTerms);

/** Every glossary entry, by term, with the number of questions using it in each pool that does. */
export const glossary = allTerms.map((entry) => ({ ...entry, pools: usage[entry.id] ?? {} }));

const exams = writtenExams(rules);

const based = <T extends { href: string | null }>(link: T): T =>
  link.href === null ? link : { ...link, href: withBase(link.href) };

export function poolData(id: PoolId): PoolData {
  const pool = availablePools.find((p) => p.pool === id);
  if (!pool) throw new Error(`No pool "${id}"`);
  const resolved = Object.entries(mergeExplanations(pool, explanationFiles(id))).map(([questionId, { refs, ...entry }]) => {
    const explanation: Explanation = entry;
    try {
      if (refs?.length) explanation.rules = refs.map((r) => based(localRule(r)));
    } catch (e) {
      throw new Error(`Explanation ${questionId}: ${(e as Error).message}`);
    }
    const math = typeset(`Explanation ${questionId}`, () => renderMath(entry.why, entry.tip), {});
    if (math) explanation.math = math;
    return [questionId, explanation] as const;
  });
  const exam = exams.find((e) => e.pool === id);
  if (!exam) throw new Error(`No exam for "${id}"`);
  // What the sample test relies on.
  checkExam(pool, exam);
  const cites = new Set(pool.questions.flatMap((q) => q.refs ?? []));

  const attached = attachments(id);
  const used = new Set(Object.values(attached).flatMap((refs) => refs.map((r) => r.card)));

  return {
    ...pool,
    questions: pool.questions.map((q) => (q.figure ? { ...q, figure: { ...q.figure, src: withBase(q.figure.src) } } : q)),
    cards: Object.fromEntries(cards.filter((c) => used.has(c.id)).map((c) => [c.id, c])),
    attachments: attached,
    glossary: Object.fromEntries(
      glossary.filter((e) => e.pools[id]).map(({ id: key, term, expansion, definition }) => [key, { term, ...(expansion ? { expansion } : {}), definition }]),
    ),
    terms: questionTerms[id],
    exam: { questions: exam.questions, toPass: exam.toPass },
    explanations: Object.fromEntries(resolved),
    refLinks: Object.fromEntries([...cites].map((cite) => [cite, based(ruleLink(cite, allRules))])),
  };
}
