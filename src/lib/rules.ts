import { formatCitation, parseCitation, resolveCitation } from './cite';
import type { RuleLink, RuleQuote } from './types';

export type Run = string | { i: string };
export interface Cell { text: string; header?: boolean; colspan?: number; rowspan?: number }
export type Block =
  | { type: 'p'; level: number; path?: string; anchor?: string; runs: Run[] }
  | { type: 'table'; head: Cell[][]; body: Cell[][] }
  | { type: 'note'; title: string; paragraphs: string[] }
  | { type: 'cite'; text: string };
export interface Section { id: string; title: string; subpart: string; blocks: Block[] }
export interface Rules {
  part: string;
  asOf: string;
  subparts: { id: string; title: string }[];
  sections: Section[];
}

/** Longest quote that still pulls in the cited paragraph's sub-paragraphs. */
const MAX_WITH_CHILDREN = 1500;

export const runsText = (runs: Run[]) => runs.map((r) => (typeof r === 'string' ? r : r.i)).join('');

export const indexSections = (rules: Rules) =>
  new Map(rules.sections.map((s) => [s.id, { ...s, blocks: s.blocks as { path?: string; anchor?: string }[] }]));

function paragraphText(section: Section, path: string): string {
  const paragraphs = section.blocks.filter((b) => b.type === 'p');
  const own = paragraphs.find((b) => b.path === path);
  if (!own) return '';
  const all = paragraphs.filter((b) => b.path?.startsWith(path)).map((b) => runsText(b.runs));
  const joined = all.join('\n');
  return joined.length <= MAX_WITH_CHILDREN ? joined : runsText(own.runs);
}

/** Link for one question citation. Unresolvable paragraphs fall back to the section. */
export function ruleLink(text: string, rules: Rules): RuleLink {
  const c = parseCitation(text);
  if (!c) throw new Error(`unreadable rule citation "${text}"`);
  const { cite, href, officialUrl } = resolveCitation(c, indexSections(rules));
  return { cite, href, officialUrl };
}

/** Resolve an explanation's citation. Throws if a Part 97 provision does not exist. */
export function ruleQuote(text: string, rules: Rules): RuleQuote {
  const c = parseCitation(text);
  if (!c) throw new Error(`unreadable rule citation "${text}"`);
  const { cite, href, officialUrl, exact } = resolveCitation(c, indexSections(rules));
  if (!exact) throw new Error(`rule citation "${formatCitation(c)}" does not resolve in Part 97`);
  const section = c.part === '97' ? rules.sections.find((s) => s.id === c.section) : undefined;
  const path = c.paragraphs.map((p) => `(${p})`).join('');
  return {
    cite,
    title: section?.title ?? '',
    href,
    officialUrl,
    text: section && path ? paragraphText(section, path) : '',
  };
}
