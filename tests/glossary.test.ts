import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { availablePools, cards, glossary, poolData } from '../src/data';
import { GLOSSARY_PDFS } from '../src/lib/chartList';
import { DEFINITION_LENGTH, glossaryMatcher, glossaryProblems, glossaryUsage, plainText, questionTexts, type GlossaryEntry, type GlossaryMatch } from '../src/lib/glossary';
import { applyView, byTerm, letterOf, matchesView, pageFooter, parseView, printHeading, type GlossaryItem, type GlossaryView } from '../src/lib/glossaryPage';
import { TAG_IDS } from '../src/lib/glossaryTags';
import { UTILITY_LINKS } from '../src/lib/links';

const entry = (term: string, match?: GlossaryMatch, more: Partial<GlossaryEntry> = {}): GlossaryEntry => ({
  id: term.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  term,
  definition: 'A definition that is long enough to pass the check.',
  tags: ['radios'],
  ...(match ? { match } : {}),
  ...more,
});
/** The ids found in a text when the glossary has these terms. */
const find = (text: string, ...terms: (string | GlossaryEntry)[]) => glossaryMatcher(terms.map((t) => (typeof t === 'string' ? entry(t) : t)))([text]);

describe('matching', () => {
  it.each([
    ['Use FSK here.', 'FSK'],
    ['(FSK)', 'FSK'],
    ['“FSK”', 'FSK'],
    ['FSK', 'FSK'],
    // plurals and possessives
    ['two LEDs', 'LED'],
    ["the VFO's knob", 'VFO'],
    ['the VFO’s knob', 'VFO'],
    ['the VFOs’ knobs', 'VFO'],
    ['FTDX 10 dBs', 'dB'],
    // compounds
    ['CW/data', 'CW'],
    ['an FM-only radio', 'FM'],
    ['anti-VOX', 'VOX'],
    ['16-QAM', 'QAM'],
    ['FM\u2011only', 'FM'],
    // punctuation and digits of the term's own
    ['the WSJT-X suite', 'WSJT-X'],
    ['the WSJT\u2011X suite', 'WSJT-X'],
    ['FT8 or FT4', 'FT8'],
    ['uses AX.25.', 'AX.25'],
    ['AX.25’s frames', 'AX.25'],
    ['D-STAR', 'D-STAR'],
    ['an RS-232 port', 'RS-232'],
    // a unit against its number
    ['+3dB', 'dB'],
    ['-8.5dB', 'dB'],
  ])('finds a term in %j', (text, term) => {
    expect(find(text, term)).toHaveLength(1);
  });

  it.each([
    // case
    ['If it is, if not', 'IF'],
    ['I am here', 'AM'],
    ['use us', 'US'],
    ['DB-25', 'dB'],
    // parts of other words
    ['AFSK', 'FSK'],
    ['QPSK31 and PSK31', 'PSK'],
    ['PSKs31', 'PSK'],
    ['VEC', 'VE'],
    ['dBm and dBi', 'dB'],
    ['IF_x', 'IF'],
    // part numbers and figure labels
    ['a PL-259 plug', 'PL'],
    ['AX.25', 'AX'],
    ['2FM', 'FM'],
    ['R2dB', 'dB'],
  ])('finds nothing in %j', (text, term) => {
    expect(find(text, term)).toEqual([]);
  });

  it('takes the longest term, and not a shorter one inside it', () => {
    expect(find('the X.25 and AX.25 protocols', 'AX.25', 'X.25')).toEqual(['x-25', 'ax-25']);
    expect(find('WSJT-X', 'WSJT', 'X', 'WSJT-X')).toEqual(['wsjt-x']);
    expect(find('SSB-SC', 'SSB', 'SC', 'SSB-SC')).toEqual(['ssb-sc']);
    expect(find('SSB and SSB-SC', 'SSB', 'SC', 'SSB-SC')).toEqual(['ssb', 'ssb-sc']);
    expect(find('SSB/CW', 'SSB', 'CW')).toEqual(['ssb', 'cw']);
  });

  it('lists each term once, in order of first appearance across the texts', () => {
    const terms = glossaryMatcher(['CW', 'FM', 'SSB'].map((t) => entry(t)));
    expect(terms(['About SSB', 'FM', 'SSB', 'CW', 'FM'])).toEqual(['ssb', 'fm', 'cw']);
    expect(terms(['nothing'])).toEqual([]);
  });

  it('takes other forms and, when asked, any case', () => {
    expect(find('in the U.S. today', entry('US', { forms: ['U.S'] }))).toEqual(['us']);
    const balun = entry('balun', { caseInsensitive: true });
    expect(find('Balun', balun)).toEqual(['balun']);
    expect(find('BALUNS', balun)).toEqual(['balun']);
    expect(find('Balun', 'balun')).toEqual([]);
  });

  it('looks at the neighbouring word', () => {
    const am = entry('AM', { notWhenPrecededBy: ['eight'], notWhenFollowedBy: ['Pacific'] });
    expect(find('at Eight AM', am)).toEqual([]);
    expect(find('at 8 AM pacific', am)).toEqual([]);
    expect(find('AM (Pacific)', am)).toEqual(['am']);
    expect(find('an AM signal', am)).toEqual(['am']);
    expect(find('eight AM, then an AM signal', am)).toEqual(['am']);
    // a longer term that is refused leaves the place to a shorter one
    expect(find('PSK31 mode', 'PSK31', entry('PSK31 mode', { notWhenPrecededBy: ['x'] }))).toEqual(['psk31-mode']);
    expect(find('x PSK31 mode', 'PSK31', entry('PSK31 mode', { notWhenPrecededBy: ['x'] }))).toEqual(['psk31']);
  });

  it('leaves out excluded questions', () => {
    const terms = glossaryMatcher([entry('RF', { exclude: ['E7G07'] })]);
    expect(terms(['RF is 470 ohms'], 'E7G07')).toEqual([]);
    expect(terms(['RF is strong'], 'E7G08')).toEqual(['rf']);
  });
});

describe('the text that is searched', () => {
  it('drops markup but not what it marks', () => {
    expect(plainText('**AFSK** is `FSK` with **A**udio')).toBe('AFSK is FSK with Audio');
    expect(find(plainText('press `VFO`, **RIT**'), 'VFO', 'RIT')).toEqual(['vfo', 'rit']);
  });

  it('keeps only the words of a formula', () => {
    expect(find(plainText('$LC = \\Delta MUF$ and $$\n\n$$\\frac{RF}{IF}$$'), 'LC', 'MUF', 'RF', 'IF')).toEqual([]);
    expect(find(plainText('$f_\\text{IF} = 10\\,\\text{dB}$\n\n$$\\text{SWR} = 2$$'), 'IF', 'dB', 'SWR')).toEqual(['if', 'db', 'swr']);
  });

  it('takes dollars for money where there is no formula', () => {
    expect(plainText('from $5 to $10 RF')).toBe('from $5 to $10 RF');
  });

  it('is the question, its answers, the explanation and the memory aid, in that order', () => {
    expect(questionTexts({ question: 'q', answers: ['a', 'b'] }, { why: '**w**', tip: 't' })).toEqual(['q', 'a', 'b', 'w', 't']);
    expect(questionTexts({ question: 'q', answers: ['a'] })).toEqual(['q', 'a']);
  });
});

describe('the format check', () => {
  const check = (e: Partial<GlossaryEntry> & Record<string, unknown>, file = 'radios') =>
    glossaryProblems({ [file]: [{ ...entry('IF'), ...e } as GlossaryEntry, entry('RF')] }, new Set(['a-card'])).join('\n');

  it('accepts a complete entry', () => {
    expect(check({ expansion: 'X', see: ['rf'], card: 'a-card', aliases: ['i.f.'], unused: 'Asked in the 2019 pool.' })).toBe('');
  });

  it.each([
    [{ id: 'I F' }, 'the id must be'],
    [{ id: 'rf' }, 'the id is used twice'],
    [{ term: 'RF' }, '"RF" is already matched by if'],
    [{ match: { forms: ['RF'] } }, 'already matched'],
    [{ tags: [] }, 'needs a tag'],
    [{ tags: ['radios', 'cheese'] }, 'unknown tag "cheese"'],
    [{ tags: ['safety'] }, 'belongs in safety.json'],
    [{ definition: 'Short.' }, 'characters'],
    [{ definition: `${'x'.repeat(DEFINITION_LENGTH.max)}.` }, 'characters'],
    [{ definition: 'There is no full stop at the end of this definition' }, 'ends with a period'],
    [{ definition: 'This has **bold** in it, which would show as asterisks.' }, 'plain'],
    [{ see: ['nothing'] }, '"see" has "nothing"'],
    [{ see: ['if'] }, 'not another entry'],
    [{ card: 'none' }, 'no card "none"'],
    [{ unused: ' ' }, 'must say why'],
    [{ tag: 'x' }, 'unknown field "tag"'],
    [{ match: { form: ['x'] } }, 'unknown match rule "form"'],
  ])('refuses %j', (change, message) => {
    expect(check(change as Partial<GlossaryEntry>)).toContain(message);
  });
});

describe('the glossary', () => {
  const data = availablePools.map((p) => poolData(p.pool));

  it('has unique terms and covers every topic', () => {
    expect(new Set(glossary.map((e) => e.term)).size).toBe(glossary.length);
    expect(TAG_IDS.filter((t) => !glossary.some((e) => e.tags.includes(t)))).toEqual([]);
    for (const e of glossary) if (e.card) expect(cards.some((c) => c.id === e.card), e.id).toBe(true);
  });

  it('only has terms that a question uses, unless it says why', () => {
    expect(glossary.filter((e) => !Object.keys(e.pools).length && !e.unused).map((e) => e.id)).toEqual([]);
    expect(glossary.filter((e) => Object.keys(e.pools).length && e.unused).map((e) => e.id)).toEqual([]);
  });

  it('only excludes questions that would match', () => {
    const questions = new Map(data.flatMap((d) => d.questions.map((q) => [q.id, questionTexts(q, d.explanations[q.id])] as const)));
    const needless = glossary.flatMap((e) =>
      (e.match?.exclude ?? []).filter((id) => {
        const { exclude: _, ...match } = e.match!;
        return !questions.has(id) || !glossaryMatcher([{ ...e, match }])(questions.get(id)!, id).length;
      }).map((id) => `${e.id}: ${id}`));
    expect(needless).toEqual([]);
  });

  it('is in the pool data as the matcher finds it', () => {
    const terms = glossaryMatcher(glossary);
    for (const d of data) {
      for (const q of d.questions) expect(d.terms[q.id] ?? [], q.id).toEqual(terms(questionTexts(q, d.explanations[q.id]), q.id));
      expect(Object.keys(d.glossary).sort()).toEqual([...new Set(Object.values(d.terms).flat())].sort());
      for (const e of glossary) expect(Object.values(d.terms).filter((ids) => ids.includes(e.id)).length, `${d.pool} ${e.id}`).toBe(e.pools[d.pool] ?? 0);
    }
  });

  it('finds what a reader would, in some known questions', () => {
    const extra = data.find((d) => d.pool === 'extra')!;
    const general = data.find((d) => d.pool === 'general')!;
    expect(general.terms['G8A01']).toEqual(['fsk', 'fm', 'cw', 'rf', 'afsk']);
    expect(extra.terms['E2D07']).toEqual(['aprs', 'pactor', 'qam', 'ax-25', 'amtor', 'x-25', 'hf']);
    // RF is a resistor there, and an amplifier here
    expect(extra.terms['E7G07'] ?? []).not.toContain('rf');
    expect(extra.terms['E7G12']).toContain('rf');
  });

  it('is linked from the footer, after the reference cards', () => {
    const links = UTILITY_LINKS.map((l) => l.href);
    expect(links.indexOf('/glossary/')).toBe(links.indexOf('/reference/') + 1);
  });

  it.each(GLOSSARY_PDFS)('has an up-to-date $pdf', ({ query, pdf }) => {
    const file = new URL(`../public/charts/${pdf}`, import.meta.url);
    expect(existsSync(file), pdf).toBe(true);
    const hex = /\/Title <FEFF([0-9A-F]+)>/.exec(readFileSync(file, 'latin1'))?.[1] ?? '';
    const title = (hex.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join('');
    const view = parseView(new URLSearchParams(query));
    const count = glossary.filter((e) => !view.pool || e.pools[view.pool]).length;
    expect(title, 'run npm run charts:pdf -- --only glossary').toBe(printHeading(view, count));
  });
});

it('counts the questions per license class', () => {
  expect(glossaryUsage({ technician: { T1: ['cw', 'fm'], T2: ['cw'] }, general: {}, extra: { E1: ['fm'] } })).toEqual({
    cw: { technician: 2 },
    fm: { technician: 1, extra: 1 },
  });
});

describe('the glossary page', () => {
  const all: GlossaryView = { search: '', tags: [], pool: null };
  const fsk: GlossaryItem = { names: 'AFSK\nAudio frequency-shift keying\ntone FSK', definition: 'Data sent over AM or a stream of tones.', tags: ['digital-modes', 'modulation'], pools: ['general', 'extra'] };
  const shows = (change: Partial<GlossaryView>) => matchesView(fsk, { ...all, ...change });

  it('reads search, topics and class from the URL, and ignores junk', () => {
    expect(parseView(new URLSearchParams('s=noise+figure&tag=safety,digital-modes&class=general'))).toEqual({
      search: 'noise figure', tags: ['digital-modes', 'safety'], pool: 'general',
    });
    expect(parseView(new URLSearchParams('tag=cheese,,toString&class=novice'))).toEqual(all);
    expect(parseView(new URLSearchParams())).toEqual(all);
  });

  it('writes them back, leaving the rest of the URL alone', () => {
    const url = new URL('https://x.example/glossary/?keep=1&class=extra#cw');
    const view: GlossaryView = { search: 'a b', tags: ['modulation', 'safety'], pool: 'technician' };
    applyView(url, view);
    expect(parseView(url.searchParams)).toEqual(view);
    expect(url.searchParams.get('keep')).toBe('1');
    expect(url.hash).toBe('#cw');
    applyView(url, { ...all, search: '  ' });
    expect(url.search).toBe('?keep=1');
  });

  it('searches names anywhere and definitions by the start of a word', () => {
    for (const search of ['', 'fsk', 'FSK', 'tone', 'shift audio', 'am', 'stre', 'data keying']) expect(shows({ search }), search).toBe(true);
    for (const search of ['ream', 'ata', 'fsk nothing']) expect(shows({ search }), search).toBe(false);
  });

  it('combines the filters: any of the topics, and the class, and the search', () => {
    expect(shows({ tags: ['modulation', 'safety'] })).toBe(true);
    expect(shows({ tags: ['safety'] })).toBe(false);
    expect(shows({ pool: 'general' })).toBe(true);
    expect(shows({ pool: 'technician' })).toBe(false);
    expect(shows({ pool: 'extra', tags: ['modulation'], search: 'fsk' })).toBe(true);
    expect(shows({ pool: 'technician', tags: ['modulation'], search: 'fsk' })).toBe(false);
    expect(matchesView({ ...fsk, pools: [''] }, { ...all, pool: 'extra' })).toBe(false);
  });

  it('says what it prints', () => {
    expect(printHeading(all, 143)).toBe('Ham license study glossary · 143 terms');
    expect(printHeading({ ...all, pool: 'general' }, 143)).toBe('Ham license study glossary: General class · 143 terms');
    expect(printHeading({ search: ' wave ', tags: ['antennas', 'propagation'], pool: 'extra' }, 1)).toBe(
      'Ham license study glossary: Extra class, Antennas and feed lines or Propagation, “wave” · 1 term');
  });

  it('puts the address and date under every printed page', () => {
    expect(pageFooter('x.example/y', 'May 1, 2027')).toMatch(/@bottom-left { content: "x.example\/y".*@bottom-center { content: "May 1, 2027"/s);
  });

  it('sorts and files terms by letter, whatever their case', () => {
    expect(['dBm', 'FT8', 'DX', 'AM', 'FT4', '73'].map((term) => ({ term })).sort(byTerm).map((t) => t.term)).toEqual(['73', 'AM', 'dBm', 'DX', 'FT4', 'FT8']);
    expect([letterOf('dBm'), letterOf('73')]).toEqual(['D', '0–9']);
  });
});
