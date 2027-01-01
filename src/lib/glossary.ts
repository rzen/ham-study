// The glossary's data format, and finding its terms in questions. Runs at build
// time and in scripts (Node loads it as it is); the browser only gets the result.
// The matching rules are explained in docs/glossary.md.
import { GLOSSARY_TAGS, type GlossaryTag } from './glossaryTags.ts';
import { parseRichText, type Inline } from './richtext.ts';
import type { ExplanationSource, PoolId, Question } from './types';

export interface GlossaryMatch {
  /** other spellings in the questions that mean the same, e.g. "U.S." for "US" */
  forms?: string[];
  caseInsensitive?: boolean;
  /** not a use of the term if the word right after it is one of these (any case) */
  notWhenFollowedBy?: string[];
  /** the same for the word right before it */
  notWhenPrecededBy?: string[];
  /** question ids where the term means something else */
  exclude?: string[];
}

export interface GlossaryEntry {
  id: string;
  /** as it appears in questions */
  term: string;
  /** what the letters stand for; left out for a name that stands for nothing */
  expansion?: string;
  /** one or two plain sentences */
  definition: string;
  /** the first one is the file the entry is in */
  tags: GlossaryTag[];
  /** other names, for the page's search; not looked for in questions */
  aliases?: string[];
  match?: GlossaryMatch;
  /** ids of related entries */
  see?: string[];
  /** id of a reference card */
  card?: string;
  /** why the entry is kept although no question uses it */
  unused?: string;
}

/** Every string of a question a reader sees, in the order it is read. Rule quotes are not included. */
export const questionTexts = (q: Pick<Question, 'question' | 'answers'>, e?: Pick<ExplanationSource, 'why' | 'tip'>): string[] =>
  [q.question, ...q.answers, ...(e ? [plainText(e.why), plainText(e.tip ?? '')] : [])];

/**
 * Explanation markup as the reader sees it: no ** or backticks, and of a formula
 * only the words in \text{…}, so that no LaTeX command is taken for a term.
 */
export function plainText(source: string): string {
  const words = (tex: string) => ` ${[...tex.matchAll(/\\(?:text|mathrm|operatorname)\{([^{}]*)\}/g)].map((m) => m[1]).join(' ; ')} `;
  const plain = (nodes: Inline[]): string =>
    nodes.map((n) => (n.type === 'bold' ? plain(n.children) : n.type === 'math' ? words(n.tex) : n.text)).join('');
  return parseRichText(source, source.includes('$')).map(plain).join('\n');
}

const PLURAL = "(?:'?s|s')?";
/** Not inside a longer word, nor the letters of a part number such as PL-259. */
const END = '(?![\\p{L}\\p{N}_]|[-.]\\d)';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const tidy = (s: string) => s.replace(/[‘’]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\u00a0/g, ' ');

const wordAfter = (text: string) => /^[\s-]+([\p{L}\p{N}]+)/u.exec(text)?.[1]?.toLowerCase();
const wordBefore = (text: string) => /([\p{L}\p{N}]+)[\s-]+$/u.exec(text)?.[1]?.toLowerCase();

/** A function giving the ids of the entries used in a question's texts, in order of first appearance. */
export function glossaryMatcher(entries: readonly GlossaryEntry[]): (texts: readonly string[], questionId?: string) => string[] {
  /** by first letter, lower-cased; the longest form first */
  const byLetter = new Map<string, { form: string; pattern: RegExp; entry: GlossaryEntry }[]>();
  for (const entry of entries)
    for (const form of [entry.term, ...(entry.match?.forms ?? [])].map(tidy)) {
      const key = form[0]!.toLowerCase();
      const pattern = new RegExp(escape(form) + PLURAL + END, entry.match?.caseInsensitive ? 'yiu' : 'yu');
      byLetter.set(key, [...(byLetter.get(key) ?? []), { form, pattern, entry }]);
    }
  for (const list of byLetter.values()) list.sort((a, b) => b.form.length - a.form.length);

  return (texts, questionId) => {
    const found = new Set<string>();
    for (const text of texts.map(tidy)) {
      // A term starts where a word does, or a unit right after its number ("3dB").
      const starts = /(?<![\p{L}\p{N}_])[\p{L}\p{N}]|(?<=(?<![\p{L}\p{N}_])\d+)\p{Ll}/gu;
      for (let start; (start = starts.exec(text)); ) {
        const at = start.index;
        const hit = byLetter.get(start[0].toLowerCase())?.find(({ pattern, entry: { match } }) => {
          pattern.lastIndex = at;
          const m = pattern.exec(text);
          if (!m) return false;
          const after = match?.notWhenFollowedBy && wordAfter(text.slice(at + m[0].length));
          const before = match?.notWhenPrecededBy && wordBefore(text.slice(0, at));
          return (
            !(questionId && match?.exclude?.includes(questionId)) &&
            !(after && match!.notWhenFollowedBy!.some((w) => w.toLowerCase() === after)) &&
            !(before && match!.notWhenPrecededBy!.some((w) => w.toLowerCase() === before))
          );
        });
        if (!hit) continue;
        found.add(hit.entry.id);
        starts.lastIndex = hit.pattern.lastIndex;
      }
    }
    return [...found];
  };
}

/** How many questions of each pool use each entry; pools without any are left out. */
export function glossaryUsage(termsByPool: Partial<Record<PoolId, Record<string, string[]>>>): Record<string, Partial<Record<PoolId, number>>> {
  const usage: Record<string, Partial<Record<PoolId, number>>> = {};
  for (const [pool, questions] of Object.entries(termsByPool) as [PoolId, Record<string, string[]>][])
    for (const ids of Object.values(questions))
      for (const id of ids) {
        const counts = (usage[id] ??= {});
        counts[pool] = (counts[pool] ?? 0) + 1;
      }
  return usage;
}

export const DEFINITION_LENGTH = { min: 40, max: 320 } as const;
const KEYS = ['id', 'term', 'expansion', 'definition', 'tags', 'aliases', 'match', 'see', 'card', 'unused'];
const MATCH_KEYS = ['forms', 'caseInsensitive', 'notWhenFollowedBy', 'notWhenPrecededBy', 'exclude'];

/** Everything wrong with the files (entries by file name without ".json"); empty when all is well. */
export function glossaryProblems(files: Record<string, GlossaryEntry[]>, cardIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const entries = Object.values(files).flat();
  const ids = new Set(entries.map((e) => e.id));
  const seenIds = new Set<string>();
  const forms = new Map<string, string>();
  for (const [file, list] of Object.entries(files)) {
    for (const e of list) {
      const say = (what: string) => problems.push(`${file}.json: ${e.id ?? e.term}: ${what}`);
      for (const key of Object.keys(e)) if (!KEYS.includes(key)) say(`unknown field "${key}"`);
      for (const key of Object.keys(e.match ?? {})) if (!MATCH_KEYS.includes(key)) say(`unknown match rule "${key}"`);
      if (typeof e.term !== 'string' || typeof e.definition !== 'string' || !Array.isArray(e.tags)) {
        say('needs a term, a definition and tags');
        continue;
      }
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.id ?? '')) say('the id must be lower-case letters, digits and single hyphens');
      if (seenIds.has(e.id)) say('the id is used twice');
      seenIds.add(e.id);
      if (!e.tags.length) say('needs a tag');
      for (const tag of e.tags) if (!Object.hasOwn(GLOSSARY_TAGS, tag)) say(`unknown tag "${tag}"`);
      if (new Set(e.tags).size !== e.tags.length) say('a tag is there twice');
      if (e.tags[0] !== file) say(`belongs in ${e.tags[0]}.json, the file of its first tag`);
      for (const form of [e.term, ...(e.match?.forms ?? [])]) {
        if (!/^[\p{L}\p{N}](.*[\p{L}\p{N}])?$/u.test(form)) say(`"${form}" must start and end with a letter or digit`);
        const key = e.match?.caseInsensitive ? form.toLowerCase() : form;
        if (forms.has(key)) say(`"${form}" is already matched by ${forms.get(key)}`);
        forms.set(key, e.id);
      }
      const { min, max } = DEFINITION_LENGTH;
      if (e.definition.length < min || e.definition.length > max) say(`the definition has ${e.definition.length} characters, not ${min} to ${max}`);
      if (!/^\S.*\.$/.test(e.definition)) say('the definition must be one line that ends with a period');
      for (const text of [e.expansion ?? 'x', e.definition]) {
        if (!text.trim()) say('an empty text');
        if (/\*\*|[`$<>]/.test(text)) say('texts are plain: no markup or formulas');
      }
      for (const id of e.see ?? []) if (!ids.has(id) || id === e.id) say(`"see" has "${id}", which is not another entry`);
      if (e.card !== undefined && !cardIds.has(e.card)) say(`there is no card "${e.card}"`);
      if (e.unused !== undefined && !String(e.unused).trim()) say('"unused" must say why');
    }
  }
  return problems;
}
