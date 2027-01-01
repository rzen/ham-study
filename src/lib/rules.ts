import { formatCitation, openingBlock, parseCitation, resolveCitation } from './cite';
import type { RuleLink, RuleQuote } from './types';

/** Plain text, or italics; subscripts and superscripts are italic too. */
export type Run = string | { i: string; sub?: boolean; sup?: boolean };
export interface Cell { text: string; header?: boolean; colspan?: number; rowspan?: number }
export type Block =
  | { type: 'p'; level: number; path?: string; anchor?: string; runs: Run[] }
  | { type: 'table'; caption?: string; head: Cell[][]; body: Cell[][]; foot?: string[] }
  /** typed out from a printed graphic, which `graphic` names */
  | { type: 'formula'; graphic: string; lines: Run[][] }
  | { type: 'note'; title: string; paragraphs: string[] }
  | { type: 'cite'; text: string };
export interface Section { id: string; title: string; subpart: string; blocks: Block[] }
export interface Rules {
  part: string;
  title?: string;
  /** set when only some sections of the part are included; says which */
  partial?: string;
  asOf: string;
  subparts: { id: string; title: string }[];
  sections: Section[];
}

/** Longest quote that still pulls in the cited paragraph's sub-paragraphs. */
const MAX_WITH_CHILDREN = 1500;

export const runsText = (runs: Run[]) => runs.map((r) => (typeof r === 'string' ? r : r.i)).join('');

/** One part, or all the parts there are local copies of. */
export type RuleSet = Rules | readonly Rules[];

const sectionsOf = (rules: RuleSet) => ('sections' in rules ? [rules] : rules).flatMap((r) => r.sections);

export const indexSections = (rules: RuleSet) =>
  new Map(sectionsOf(rules).map((s) => [s.id, { ...s, blocks: s.blocks as { path?: string; anchor?: string }[] }]));

function paragraphText(section: Section, path: string): string {
  const paragraphs = section.blocks.filter((b) => b.type === 'p');
  const own = openingBlock(paragraphs, path);
  if (!own) return '';
  // "(b)" may open as "(b)(1) … (i) …": when all of (b) is too long, try that much of it
  for (const head of [path, own.path!]) {
    const joined = paragraphs.filter((b) => b.path?.startsWith(head)).map((b) => runsText(b.runs)).join('\n');
    if (joined.length <= MAX_WITH_CHILDREN) return joined;
  }
  return runsText(own.runs);
}

/** Link for one question citation. Unresolvable paragraphs fall back to the section. */
export function ruleLink(text: string, rules: RuleSet): RuleLink {
  const c = parseCitation(text);
  if (!c) throw new Error(`unreadable rule citation "${text}"`);
  const { cite, href, officialUrl } = resolveCitation(c, indexSections(rules));
  return { cite, href, officialUrl };
}

/** Resolve an explanation's citation. Throws if the paragraph is not in a section we have, or the section not in Part 97. */
export function ruleQuote(text: string, rules: RuleSet): RuleQuote {
  const c = parseCitation(text);
  if (!c) throw new Error(`unreadable rule citation "${text}"`);
  const { cite, href, officialUrl, exact } = resolveCitation(c, indexSections(rules));
  if (!exact) throw new Error(`rule citation "${formatCitation(c)}" does not resolve in Part ${c.part}`);
  const section = sectionsOf(rules).find((s) => s.id === c.section);
  const path = c.paragraphs.map((p) => `(${p})`).join('');
  return {
    cite,
    title: section?.title ?? '',
    href,
    officialUrl,
    text: section && path ? paragraphText(section, path) : '',
  };
}
