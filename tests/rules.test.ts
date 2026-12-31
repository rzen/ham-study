import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadRules, nest, serializeRules } from '../scripts/import-rules.mjs';
import { formatCitation, parseCitation, resolveCitation } from '../src/lib/cite';
import { indexSections, ruleLink, ruleQuote, type Rules } from '../src/lib/rules';
import type { Pool } from '../src/lib/types';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const rules: Rules = JSON.parse(read('src/data/rules/part97.json'));
const pool: Pool = JSON.parse(read('src/data/pools/extra.json'));
const sections = indexSections(rules);
const resolve = (text: string) => resolveCitation(parseCitation(text)!, sections);

describe('citations', () => {
  it.each([
    ['97.3(a)(45)', '/rules/97.3/#p-a-45'],
    ['97.221(c)(1)', '/rules/97.221/#p-c-1'],
    ['97.303(h)(1)', '/rules/97.303/#p-h-1'],
    ['97.307(f)(2)', '/rules/97.307/#p-f-2'],
    ['97.313(k)', '/rules/97.313/#p-k'],
    ['97.509(m)', '/rules/97.509/#p-m'],
    ['FCC Part 97.113(a)(4)', '/rules/97.113/#p-a-4'],
    ['97.307', '/rules/97.307/'],
  ])('resolves %s locally', (text, href) => {
    expect(resolve(text)).toMatchObject({ href, exact: true });
  });

  it('parses parts, sections and paragraphs', () => {
    expect(parseCitation('§ 97.3(a)(45)')).toEqual({ part: '97', section: '97.3', paragraphs: ['a', '45'] });
    expect(parseCitation('47 CFR 1.931')).toEqual({ part: '1', section: '1.931', paragraphs: [] });
    expect(parseCitation('see the rules')).toBeNull();
  });

  it('sends other parts to eCFR and falls back to the section page', () => {
    expect(resolve('1.931')).toMatchObject({
      href: null,
      officialUrl: 'https://www.ecfr.gov/current/title-47/section-1.931',
    });
    expect(resolve('97.307(zz)')).toMatchObject({ href: '/rules/97.307/', exact: false });
    expect(resolve('97.999')).toMatchObject({ href: null, exact: false });
  });

  it('every question ref is a canonical citation, and Part 97 ones resolve locally', () => {
    const all = pool.questions.flatMap((q) => (q.refs ?? []).map((ref) => [q.id, ref] as const));
    expect(all.length).toBeGreaterThan(0);
    for (const [id, ref] of all) {
      const c = parseCitation(ref);
      expect(c, `${id}: ${ref}`).not.toBeNull();
      expect(formatCitation(c!), id).toBe(ref);
      if (c!.part === '97') {
        expect(resolve(ref), `${id}: ${ref}`).toMatchObject({ exact: true });
        expect(resolve(ref).href, `${id}: ${ref}`).toMatch(/^\/rules\/97\./);
      }
    }
    for (const q of pool.questions) expect(q.refs?.length).not.toBe(0);
    expect(ruleLink('97.307(b)', rules).href).toBe('/rules/97.307/#p-b');
  });

  it('quotes the cited paragraph and rejects unresolved provisions', () => {
    expect(ruleQuote('97.307(f)(1)', rules)).toMatchObject({
      title: 'Emission standards',
      text: '(1) No angle-modulated emission may have a modulation index greater than 1 at the highest modulation frequency.',
    });
    expect(ruleQuote('97.307', rules).text).toBe('');
    expect(ruleQuote('1.931', rules)).toMatchObject({ href: null, text: '' });
    expect(() => ruleQuote('97.307(f)(99)', rules)).toThrow(/does not resolve/);
    expect(() => ruleQuote('nonsense', rules)).toThrow(/unreadable/);
  });
});

describe('Part 97 import', () => {
  it('is exactly what the importer produces', () => {
    expect(serializeRules(loadRules())).toBe(read('src/data/rules/part97.json'));
  });

  it('tells the letter (i) from the roman numeral', () => {
    const h = [{ token: 'h', ordinal: 8 }];
    expect(nest(h, 'i', 'j')).toEqual([{ token: 'i', ordinal: 9 }]);
    const h1 = [...h, { token: '1', ordinal: 1 }];
    expect(nest(h1, 'i', 'ii')).toHaveLength(3);
    expect(nest(h1, 'i', 'j')).toEqual([{ token: 'i', ordinal: 9 }]);
  });

  it('keeps tables and unique anchors', () => {
    const table = rules.sections.find((s) => s.id === '97.301')!.blocks.filter((b) => b.type === 'table');
    expect(table.length).toBeGreaterThan(0);
    for (const s of rules.sections) {
      const anchors = s.blocks.flatMap((b) => (b.type === 'p' && b.anchor ? [b.anchor] : []));
      expect(new Set(anchors).size).toBe(anchors.length);
    }
  });
});
