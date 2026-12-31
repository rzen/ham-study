import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import part97 from '../src/data/rules/part97.json';
import { buildAttach, rowKeys, toRef, validateCard, type AttachFile } from '../src/lib/cards';
import { parseCitation, resolveCitation } from '../src/lib/cite';
import { indexSections, type Rules } from '../src/lib/rules';

const rules = part97 as Rules;
const dir = new URL('../src/data/cards/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, dir), 'utf8'));
const json = (sub: string) => readdirSync(new URL(sub, dir)).filter((f) => f.endsWith('.json'));
const cards = new Map(json('./').map((f) => [f.slice(0, -5), validateCard(read(f), f)]));

describe('reference card files', () => {
  it('are named after their id and cite rules we have locally', () => {
    for (const [name, card] of cards) {
      expect(card.id).toBe(name);
      for (const { cite } of card.sources) {
        if (cite === undefined) continue;
        const resolved = resolveCitation(parseCitation(cite)!, indexSections(rules));
        expect(resolved.exact && resolved.href, `${name}: ${cite}`).toBeTruthy();
      }
    }
  });

  it('are attached to real questions and real rows', () => {
    for (const file of json('attach/')) {
      const pool = JSON.parse(readFileSync(new URL(`../src/data/pools/${file}`, import.meta.url), 'utf8'));
      const ids = new Set(pool.questions.map((q: { id: string }) => q.id));
      for (const [id, entries] of Object.entries(read(`attach/${file}`) as AttachFile)) {
        expect(ids.has(id), `${file}: ${id}`).toBe(true);
        for (const { card, row } of entries.map(toRef)) {
          const known = cards.get(card);
          // cards in the catalog that are not written yet have no file
          if (known && row !== undefined) expect(rowKeys(known), `${id} ${card}`).toContain(row);
        }
      }
    }
  });

  it('reject malformed content', () => {
    const good = { id: 'a', title: 't', summary: 's', sources: [], blocks: [{ type: 'text', text: 'x' }] };
    expect(() => validateCard(good, 'a')).not.toThrow();
    const table = { type: 'table', columns: ['a', 'b'], rows: [{ cells: ['1'] }] };
    expect(() => validateCard({ ...good, blocks: [table] }, 'a')).toThrow(/2 cells/);
    expect(() => validateCard({ ...good, blocks: [{ type: 'html', html: '<b>' }] }, 'a')).toThrow(/unknown type/);
    expect(() => validateCard({ ...good, sources: [{ label: 'x', url: 'javascript:alert(1)' }] }, 'a')).toThrow(/https/);
  });

  it('keep hand-written row highlights when attachments are regenerated', () => {
    const catalog = { cards: [{ id: 'one', questions: ['q1', 'q2'] }, { id: 'two', questions: ['q1', 'gone'] }] };
    const first = buildAttach(catalog, ['q1', 'q2']);
    expect(first).toEqual({ q1: ['one', 'two'], q2: ['one'] });
    expect(buildAttach(catalog, ['q1', 'q2'], { ...first, q1: [{ card: 'two', row: 'x' }, 'one'] })).toEqual({
      q1: ['one', { card: 'two', row: 'x' }],
      q2: ['one'],
    });
  });
});

// The band table was generated from the rules; this keeps it honest when they change.
describe('US amateur band card against Part 97', () => {
  const card = cards.get('us-amateur-bands')!;
  const table = card.blocks.find((b) => b.type === 'table')!;
  const section = rules.sections.find((s) => s.id === '97.301')!;

  /** ITU Region 2 ranges an Extra gets: the tables of 97.301 (a) and (b). */
  const region2 = new Map<string, string[]>();
  let paragraph: string | undefined;
  for (const block of section.blocks) {
    if (block.type === 'p' && block.level === 1) paragraph = block.path;
    if (block.type !== 'table' || (paragraph !== '(a)' && paragraph !== '(b)')) continue;
    let last = '';
    for (const row of [...block.head, ...block.body]) {
      const [name = '', , range] = row.map((c) => c.text.trim());
      const band = name === 'Do' ? last : name;
      if (!/^[\d.]+ c?m$/.test(band)) continue;
      last = band;
      if (range) region2.set(band, [...(region2.get(band) ?? []), range.replace('-', '–')]);
    }
  }

  it('lists every band up to 13 cm with the ranges in the rule', () => {
    expect(table.rows).toHaveLength(20);
    for (const { key, cells } of table.rows) {
      const [band, range] = cells as [string, string];
      expect(key).toBe(band.replace(' ', ''));
      expect(range.replace(/ [kMG]Hz$/, '').split(', '), band).toEqual(region2.get(band));
    }
  });

  it('mentions every higher band', () => {
    const text = JSON.stringify(card.blocks);
    for (const [band, ranges] of region2) {
      if (table.rows.some((r) => r.cells[0] === band)) continue;
      for (const range of ranges) expect(text, band).toContain(range);
    }
  });
});
