// Adapter for https://github.com/russolsen/ham_radio_question_pool JSON.
// Everything that knows this source's shape lives here. A different source
// only has to produce the same neutral records.

// The app's own citation parser, so importer and runtime agree (Node strips the types).
import { formatCitation, parseCitation } from '../../src/lib/cite.ts';

// Authorities the pools cite that are not CFR sections: FCC Record/Reports,
// PR Docket orders and the ITU Radio Regulations. Kept as plain text.
const OTHER_AUTHORITY = [/^\d+ FCC(?: 2d| Rcd)? \d+(?: \(\d{4}\))?$/, /^PRB-\d+$/, /^ITU Radio Regulations$/];

/**
 * Paragraphs that do not exist, as the source has them, and the ones meant:
 * designators out of order or run together. Read against the rule's text.
 */
const MISPRINTS = {
  '1.1307(1)(b)(3)(i)': ['1.1307(b)(3)(i)'],
  '1.1307(1)(b)(3)(i)(A)': ['1.1307(b)(3)(i)(A)'],
  '97.21(a)(b)': ['97.21(b)'], // the grace period
  '97.111(5)(b)': ['97.111(b)(5)'],
  '97.113(5)(b)': ['97.113(b)'], // news gathering; (b) has no sub-paragraphs
  '97.509(3)(i)(c)': ['97.509(b)(3)(i)', '97.509(c)'],
};

/** The sources' habits, undone before parsing. Returns one or more citation strings. */
function normalize(entry, previous) {
  let text = entry
    .replace(/\({2,}/g, '(') // "97.111((5)(b)"
    .replace(/^(\d+\.\d+)([a-z])$/i, '$1($2)'); // "97.5a"
  if (MISPRINTS[text]) return MISPRINTS[text];
  // "97.305(a), (c)": a bare paragraph belongs to the section before it
  if (text.startsWith('(') && previous) text = previous + text;
  // "97.301(a-e)": every paragraph in the range
  const range = /^(.*)\(([a-z])-([a-z])\)$/.exec(text);
  if (!range || range[2] >= range[3]) return [text];
  const [, head, from, to] = range;
  const length = to.charCodeAt(0) - from.charCodeAt(0) + 1;
  return Array.from({ length }, (_, i) => `${head}(${String.fromCharCode(from.charCodeAt(0) + i)})`);
}

/**
 * "[97.221(c)(1), 97.115(c)]" -> { refs: ["97.221(c)(1)", "97.115(c)"], other: [] }.
 * CFR citations come out in canonical form ("FCC Part 97.113(a)(4)" ->
 * "97.113(a)(4)"), other known authorities in `other`. Throws on anything else.
 */
export function parseRefs(value, id) {
  const list = String(value ?? '').trim().replace(/^\[/, '').replace(/\]$/, '');
  const refs = [];
  const other = [];
  for (const raw of list.split(/,(?![^()]*\))/)) { // commas outside parentheses
    const entry = raw.trim();
    if (!entry) continue;
    if (OTHER_AUTHORITY.some((pattern) => pattern.test(entry))) {
      other.push(entry);
      continue;
    }
    for (const text of normalize(entry, refs.at(-1)?.split('(')[0])) {
      const citation = parseCitation(text);
      if (!citation) throw new Error(`${id}: unreadable rule citation "${entry}"`);
      refs.push(formatCitation(citation));
    }
  }
  return { refs: [...new Set(refs)], other };
}

/** @param {string} text raw file contents */
export function parseRussOlsen(text) {
  const records = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!Array.isArray(records)) throw new Error('russolsen source: expected a top-level array');
  return records.map((r) => {
    const { refs, other } = parseRefs(r.refs, r.id);
    return {
      id: r.id,
      question: r.question,
      answers: r.answers,
      correct: r.correct,
      correctLetter: r.correct_letter,
      refs,
      otherRefs: other,
      figureFile: String(r.figure ?? '').trim(),
    };
  });
}
