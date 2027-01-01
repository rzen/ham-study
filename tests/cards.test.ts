import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import part1 from '../src/data/rules/part1.json';
import part15 from '../src/data/rules/part15.json';
import part97 from '../src/data/rules/part97.json';
import { buildAttach, rowKeys, toRef, validateCard, type AttachFile } from '../src/lib/cards';
import { parseCitation, resolveCitation } from '../src/lib/cite';
import { readTable, tableRows } from './cardTables';
import { indexSections, type Rules } from '../src/lib/rules';

const rules = part97 as Rules;
const allRules = [part97, part1, part15] as Rules[];
const dir = new URL('../src/data/cards/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, dir), 'utf8'));
const json = (sub: string) => readdirSync(new URL(sub, dir)).filter((f) => f.endsWith('.json'));
const cards = new Map(json('./').map((f) => [f.slice(0, -5), validateCard(read(f), f, tableRows)]));

describe('reference card files', () => {
  it('are named after their id and cite rules we have locally', () => {
    for (const [name, card] of cards) {
      expect(card.id).toBe(name);
      for (const { cite } of card.sources) {
        if (cite === undefined) continue;
        const resolved = resolveCitation(parseCitation(cite)!, indexSections(allRules));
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
          if (known && row !== undefined) expect(rowKeys(known, tableRows), `${id} ${card}`).toContain(row);
        }
      }
    }
  });

  it('reject malformed content', () => {
    const good = { id: 'a', title: 't', summary: 's', sources: [], blocks: [{ type: 'text', text: 'x' }] };
    expect(() => validateCard(good, 'a')).not.toThrow();
    const table = { type: 'table', columns: ['a', 'b'], rows: [{ cells: ['1'] }] };
    expect(() => validateCard({ ...good, blocks: [table] }, 'a')).toThrow(/2 cells/);
    expect(() => validateCard({ ...good, blocks: [{ type: 'video' }] }, 'a')).toThrow(/unknown type/);
    expect(() => validateCard({ ...good, blocks: [{ type: 'html', html: '<b>' }] }, 'a')).toThrow(/name/);
    expect(() => validateCard({ ...good, blocks: [{ type: 'html', name: 'nope' }] }, 'a', tableRows)).toThrow(/nope/);
    const twice = [{ type: 'html', name: 'x' }, { type: 'table', columns: ['a'], rows: [{ key: 'k', cells: ['1'] }] }];
    expect(() => validateCard({ ...good, blocks: twice }, 'a', () => ['k'])).toThrow(/used twice/);
    expect(() => validateCard({ ...good, sources: [{ label: 'x', url: 'javascript:alert(1)' }] }, 'a')).toThrow(/https/);
  });

  it('take wanted illustrations alongside existing ones', () => {
    const card = {
      id: 'a', title: 't', summary: 's', sources: [],
      blocks: [{ type: 'photos', items: [{ image: 'x', label: 'X' }] }, { type: 'figure', name: 'a', alt: 'A' }],
    };
    const wanted = [{ kind: 'photo', what: 'SO-239 socket' }, { kind: 'drawing', what: 'cutaway' }];
    expect(() => validateCard({ ...card, wanted }, 'a')).not.toThrow();
    expect(() => validateCard({ ...card, wanted: [] }, 'a')).toThrow(/non-empty/);
    expect(() => validateCard({ ...card, wanted: [{ kind: 'video', what: 'x' }] }, 'a')).toThrow(/kind/);
    expect(() => validateCard({ ...card, wanted: [{ kind: 'photo', what: ' ' }] }, 'a')).toThrow(/what/);
    expect(() => validateCard({ ...card, wanted: [{ kind: 'photo', what: 'A socket.' }] }, 'a')).toThrow(/period/);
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

// The band table is written by hand; the rules are what it has to agree with.
describe('US amateur band card against Part 97', () => {
  const card = cards.get('us-amateur-bands')!;
  const section = (id: string) => rules.sections.find((s) => s.id === id)!;
  const clean = (range: string) => range.replace(/ [kMG]Hz$/, '').replace('-', '–');

  /** ITU Region 2 ranges an Extra gets: the tables of 97.301 (a) and (b). */
  const region2 = new Map<string, string[]>();
  let paragraph: string | undefined;
  for (const block of section('97.301').blocks) {
    if (block.type === 'p' && block.level === 1) paragraph = block.path;
    if (block.type !== 'table' || (paragraph !== '(a)' && paragraph !== '(b)')) continue;
    let last = '';
    for (const row of [...block.head, ...block.body]) {
      const [name = '', , range] = row.map((c) => c.text.trim());
      const band = name === 'Do' ? last : name;
      if (!/^[\d.]+ [cm]?m$/.test(band)) continue;
      last = band;
      if (range) region2.set(band, [...(region2.get(band) ?? []), clean(range)]);
    }
  }

  /** Where 97.305(c) allows phone, joined up where ranges touch. */
  const phone = new Map<string, string[]>();
  for (const block of section('97.305').blocks) {
    if (block.type !== 'table') continue;
    for (const [name, range, emissions] of block.body.map((row) => row.map((c) => c.text))) {
      if (!/phone/i.test(emissions!)) continue;
      const band = name!.replace(/^\(\w+\) /, '').replace(/(\d)([cm]?m)$/, '$1 $2');
      const [low, high] = clean(range!).split('–');
      const list = phone.get(band) ?? [];
      const before = list.at(-1)?.split('–');
      if (before && Number(before[1]) === Number(low)) list[list.length - 1] = `${before[0]}–${high}`;
      else list.push(clean(range!));
      phone.set(band, list);
    }
  }

  /** One entry per table line, the band and spectrum part carried down. */
  const lines: Record<string, string>[] = [];
  let carried: Record<string, string> = {};
  for (const [, key, body] of readTable('us-amateur-bands').html.matchAll(/<tr data-row="([^"]*)"[^>]*>(.*?)<\/tr>/g)) {
    const cells = Object.fromEntries(
      [...body!.matchAll(/<t[hd] class="([\w-]+)[^>]*>(.*?)<\/t[hd]>/g)].map(([, name, html]) => [name, html!.replace(/<[^>]*>/g, '').replace(/\u00a0/g, '')]),
    );
    carried = { spine: cells.spine ?? carried.spine!, name: cells.name ?? carried.name! };
    lines.push({ ...carried, ...cells, key: key! });
  }
  const bands = [...new Set(lines.map((l) => l.name!))];
  const same = (ranges: string[]) => ranges.map((r) => r.split('–').map(Number));

  it('lists every band with the ranges in the rule', () => {
    expect(bands).toHaveLength(28);
    for (const { name, key } of lines) expect(key).toBe(name!.replace(' ', ''));
    for (const band of bands) {
      expect(lines.filter((l) => l.name === band).map((l) => `${l.lo}–${l.hi}`), band).toEqual(region2.get(band));
    }
  });

  it('gives the phone segments in the rule', () => {
    for (const { name, lo, hi, seg, 'seg-lo': low, 'seg-hi': high } of lines) {
      const allowed = phone.get(name!) ?? [];
      if (low) expect(same(allowed), name).toContainEqual(same([`${low}–${high}`])[0]);
      else if (seg === 'Entire band') expect(allowed[0], name).toBe('Entire band');
      else if (seg === 'None') expect(allowed, name).not.toContain(`${lo}–${hi}`);
      else expect(name).toBe('60 m');
    }
  });

  it('puts each band in its part of the spectrum', () => {
    for (const { name, spine, lo, hi } of lines) {
      const [, from, to, unit] = /([\d]+)–([\d]+) ([kMG]Hz)\b/.exec(spine!)!;
      expect(unit, name).toBe(/^(LF|MF)/.test(spine!) ? 'kHz' : /^(SHF|EHF)/.test(spine!) ? 'GHz' : 'MHz');
      expect(Number(lo), name).toBeGreaterThanOrEqual(Number(from));
      expect(Number(hi), name).toBeLessThanOrEqual(Number(to));
    }
  });

  it('says that everything above the last band is open', () => {
    expect(JSON.stringify(section('97.301').blocks)).toContain('Above 275');
    expect(lines.at(-1)!.note).toContain('above 275 GHz');
  });
});
