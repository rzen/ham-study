// Every rule cited anywhere on the site has its text here, whichever part it is in.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PARTIAL, buildPartial, loadPartial, serializeRules } from '../scripts/import-rules.mjs';
import { parseCitation, resolveCitation } from '../src/lib/cite';
import { indexSections, ruleLink, ruleQuote, type Block, type Rules } from '../src/lib/rules';

const url = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(url(path), 'utf8');
const json = (path: string) => JSON.parse(read(path));
const files = (dir: string) => readdirSync(url(dir)).filter((f) => f.endsWith('.json')).map((f) => `${dir}/${f}`);

const all: Rules[] = files('src/data/rules').map(json);
const part = (id: string) => all.find((r) => r.part === id)!;
const sections = indexSections(all);

/** Why a citation would not show its text, or null when it does. */
function problem(cite: string): string | null {
  const c = parseCitation(cite);
  if (!c) return 'unreadable';
  const { href, exact } = resolveCitation(c, sections);
  return !href ? 'no local section' : !exact ? 'no such paragraph' : null;
}

/** [where, citation] for every one in the site's content. */
const citations: [string, string][] = [
  ...readdirSync(url('src/data/explanations')).flatMap((pool) =>
    files(`src/data/explanations/${pool}`).flatMap((f) =>
      Object.entries(json(f) as Record<string, { refs?: string[] }>).flatMap(([id, e]) =>
        (e.refs ?? []).map((ref): [string, string] => [`explanation ${id}`, ref])))),
  ...files('src/data/pools').flatMap((f) =>
    (json(f).questions as { id: string; refs?: string[] }[]).flatMap((q) =>
      (q.refs ?? []).map((ref): [string, string] => [`question ${q.id}`, ref]))),
  ...files('src/data/cards').flatMap((f) =>
    ((json(f).sources ?? []) as { cite?: string }[]).flatMap(({ cite }): [string, string][] => (cite ? [[f, cite]] : []))),
  ...[...read('src/pages/licensing.astro').matchAll(/<RuleRef cite="([^"]+)"/g)].map((m): [string, string] => ['licensing page', m[1]!]),
];

describe('citations across the site', () => {
  it('all resolve to a local paragraph', () => {
    for (const where of ['explanation', 'question', 'src/data/cards', 'licensing'])
      expect(citations.filter(([w]) => w.startsWith(where)).length, where).toBeGreaterThan(10);
    const unresolved = citations.flatMap(([where, cite]) => {
      const why = problem(cite);
      return why ? [`${where}: ${cite} (${why})`] : [];
    });
    expect(unresolved).toEqual([]);
  });

  it('would notice one that does not', () => {
    expect(problem('1.1310(z)')).toBe('no such paragraph');
    expect(problem('2.106')).toBe('no local section');
  });

  it('go to the local copy, not to an eCFR section page, on cards and the licensing page', () => {
    for (const f of [...files('src/data/cards'), 'src/pages/licensing.astro'])
      expect(read(f), f).not.toMatch(/ecfr\.gov\/current\/title-47\/section-/);
  });

  it('only keep sections of other parts that something cites', () => {
    const cited = new Set(citations.map(([, cite]) => parseCitation(cite)!.section));
    for (const r of all.filter((r) => r.partial)) for (const s of r.sections) expect(cited, s.id).toContain(s.id);
  });
});

describe('selected sections of other parts', () => {
  it.each(PARTIAL)('Part $part is exactly what the importer produces, and says it is partial', (config) => {
    expect(serializeRules(loadPartial(config))).toBe(read(`src/data/rules/part${config.part}.json`));
    expect(part(config.part)).toMatchObject({ part: config.part, asOf: config.asOf, partial: expect.stringContaining('only') });
    expect(part('97').partial).toBeUndefined();
  });

  it.each([
    ['1.1310', '/rules/1.1310/'],
    ['1.1310(e)(1)', '/rules/1.1310/#p-e-1'],
    ['1.1310(d)(4)', '/rules/1.1310/#p-d-4'],
    ['1.1307(b)(3)(i)(A)', '/rules/1.1307/#p-b-3-i-A'],
    ['1.931(b)(2)(iii)', '/rules/1.931/#p-b-2-iii'],
    ['1.949(a)', '/rules/1.949/#p-a'],
    ['15.5(b)', '/rules/15.5/#p-b'],
    // these have no text of their own and open with their first sub-paragraph
    ['1.1307(b)', '/rules/1.1307/#p-b-1-i'],
    ['1.1307(b)(3)(i)', '/rules/1.1307/#p-b-3-i'],
    ['1.1307(b)(5)', '/rules/1.1307/#p-b-5-i'],
  ])('resolves %s', (cite, href) => {
    const section = cite.split('(')[0];
    expect(ruleLink(cite, all)).toEqual({ cite, href, officialUrl: `https://www.ecfr.gov/current/title-47/section-${section}` });
  });

  it('quotes the cited paragraphs', () => {
    expect(ruleQuote('1.1307(b)(3)(i)(A)', all).text).toMatch(/^\(A\) The available maximum time-averaged power is no more than 1 mW/);
    expect(ruleQuote('1.1307(b)(5)', all).text).toMatch(/^\(5\) Responsibility for compliance\. \(i\) .*exceed 5% of the applicable exposure limit/);
    expect(ruleQuote('15.5(b)', all)).toMatchObject({ title: 'General conditions of operation', text: expect.stringContaining('no harmful interference') });
    expect(ruleQuote('1.949(a)', all).text).toContain('no sooner than 90 days prior to the expiration date');
    // all of (b) is pages long: the quote is its opening with the three options, not half a sentence
    expect(ruleQuote('1.1307(b)', all).text.split('\n').map((l) => l.slice(0, 6))).toEqual(['(b)(1)', '(A) De', '(B) Pr', '(C) Pr']);
  });

  const blocks = (id: string) => part('1').sections.find((s) => s.id === id)!.blocks;
  const isTable = (b: Block) => b.type === 'table';

  it('keeps the exposure tables, with their powers', () => {
    expect(blocks('1.1310').find(isTable)).toMatchObject({
      caption: 'Table 1 to § 1.1310(e)(1)—Limits for Maximum Permissible Exposure (MPE)',
      foot: ['f = frequency in MHz. * = Plane-wave equivalent power density.'],
      body: expect.arrayContaining([['1.34-30', '824/f', '2.19/f', '*(180/f²)', '<30'].map((text) => ({ text }))]),
    });
    expect(blocks('1.1307').find(isTable)).toMatchObject({
      body: expect.arrayContaining([[{ text: '1.34-30' }, { text: '3,450 R²/f².' }]]),
    });
  });

  it('has text for the formula pictures, and stops on one it does not know', () => {
    expect(blocks('1.1307').flatMap((b) => (b.type === 'formula' ? [b.graphic] : []))).toEqual(['ER01AP20.004', 'ER01AP20.005']);
    const xml = '<DIV8 N="1.1"><HEAD>§ 1.1 X.</HEAD><img src="/graphics/new.gif"/></DIV8>';
    const config = { part: '1', title: '', asOf: '', subparts: [{ id: 'A', title: '', sections: ['1.1'] }] };
    expect(() => buildPartial(config, () => xml)).toThrow(/no text for the formula picture/);
  });
});
