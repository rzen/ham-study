import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import part97 from '../src/data/rules/part97.json';
import { CHARTS, MAY_SPILL } from '../src/lib/chartList';
import { PARTS, alignment, bandChart, classRows, higherParts, partOf, position, powerParts, wavelengths, type Band, type ExamChart, type Kind, type License, type Segment } from '../src/lib/charts';
import type { CardFile } from '../src/lib/cards';
import { readCaption, readCodes, readSignals } from '../src/lib/codeCharts';
import { tableText } from '../src/lib/tableMarkup';
import { readTable } from './cardTables';
import { indexSections, type Rules } from '../src/lib/rules';
import { POOL_IDS, type Pool } from '../src/lib/types';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../src/data/${path}`, import.meta.url), 'utf8'));
const sections = indexSections(part97 as Rules);
const blocks = (id: string) => (part97 as Rules).sections.find((s) => s.id === id)!.blocks;

// The band map is written by hand. Everything it says is worked out again here
// from the tables and paragraphs of Part 97.
describe('band map against Part 97', () => {
  type Range = [number, number];
  const numbers = (text: string): Range => {
    const [low, high] = text.replace(/ [kMG]Hz$/, '').split('-').map(Number);
    return [low!, high!];
  };

  /** 97.301: ITU Region 2 ranges per paragraph and band, in the order of the rule. */
  const allowed = new Map<string, Map<string, Range[]>>();
  let paragraph = '';
  for (const block of blocks('97.301')) {
    if (block.type === 'p' && block.level === 1) paragraph = block.path!;
    if (block.type !== 'table') continue;
    const bands = allowed.get(paragraph) ?? new Map<string, Range[]>();
    allowed.set(paragraph, bands);
    let last = '';
    for (const row of block.body) {
      const [name = '', , range = ''] = row.map((c) => c.text.trim());
      if (name && name !== 'Do') last = name;
      if (/^[\d.]+-[\d.]+$/.test(range)) bands.set(last, [...(bands.get(last) ?? []), numbers(range)]);
    }
  }
  // (e) covers Novice and Technician; Technicians also have all of (a).
  const PARAGRAPHS: Record<License, string[]> = { extra: ['(a)', '(b)'], general: ['(a)', '(d)'], technician: ['(a)', '(e)'] };
  const rangesOf = (license: License, band: string): Range[] => {
    const all = PARAGRAPHS[license].flatMap((p) => allowed.get(p)!.get(band) ?? []);
    return all.filter(([lo, hi], i) => !all.some(([a, b], j) => i !== j && a <= lo && b >= hi && (a < lo || b > hi || j < i)));
  };

  /** 97.305(c), one entry per line of the table. */
  const emissions = blocks('97.305').flatMap((block) =>
    block.type !== 'table' ? [] : block.body.flatMap((row) => {
      const [name = '', where = '', types = '', standards = ''] = row.map((c) => c.text.trim());
      if (!types) return [];
      const band = name.replace(/^\(\w+\) /, '').replace(/(\d)(c?m)$/, '$1 $2');
      const list = where === 'Entire band' || /^Above/.test(where) ? null : where.replace(/ [kMG]Hz$/, '').split(', ');
      return [{ band, list, types: types.toLowerCase(), standards: [...standards.matchAll(/\((\d+)\)/g)].map((m) => m[1]!) }];
    }),
  );
  const said = (id: string, path: string) => {
    const at = blocks(id).findIndex((b) => b.type === 'p' && b.path === path);
    expect(at, `${id}${path}`).toBeGreaterThan(-1);
    return JSON.stringify(blocks(id)[at]);
  };

  function kindAt(license: License, band: string, mhz: number): Kind {
    const types = new Set<string>();
    const standards = new Set<string>();
    for (const e of emissions) {
      if (e.band !== band) continue;
      if (e.standards.includes('11')) continue; // only outside most of Region 2
      const inside = e.list === null || e.list.some((r) => r.includes('-') && numbers(r)[0] < mhz && mhz < numbers(r)[1]);
      if (!inside) continue;
      for (const t of ['rtty', 'data', 'phone', 'image']) if (e.types.includes(t)) types.add(t);
      e.standards.forEach((s) => standards.add(s));
    }
    if (license === 'technician' && standards.has('9')) return 'cw';
    if (license === 'technician' && standards.has('10')) return 'ssb';
    const key = [...types].sort().join(' ');
    const kinds: Record<string, Kind> = { '': 'cw', data: 'dataonly', 'data rtty': 'data', 'image phone': 'phone', 'data phone rtty': 'noimage', 'data image phone rtty': 'all' };
    expect(kinds[key], `${band} ${mhz}: ${key}`).toBeDefined();
    return kinds[key]!;
  }

  function expected(license: License, b: Band): [Kind, number, number][] {
    const out: [Kind, number, number][] = [];
    for (const [low, high] of rangesOf(license, b.band)) {
      if (low < Number(b.low) || high > Number(b.high)) continue; // the band's other piece
      const edges = emissions
        .filter((e) => e.band === b.band && e.list)
        .flatMap((e) => e.list!.filter((r) => r.includes('-')).flatMap(numbers));
      const cuts = [...new Set([low, high, ...edges.filter((x) => x > low && x < high)])].sort((x, y) => x - y);
      for (let i = 1; i < cuts.length; i++) {
        const kind = kindAt(license, b.band, (cuts[i - 1]! + cuts[i]!) / 2);
        const before = out.at(-1);
        if (before && before[0] === kind && before[2] === cuts[i - 1]) before[2] = cuts[i]!;
        else out.push([kind, cuts[i - 1]!, cuts[i]!]);
      }
    }
    return out;
  }
  const plain = (segments: Segment[]) => segments.map((s) => [s.kind, Number(s.low), Number(s.high)]);

  it('has the standards that single out Technicians and part of Region 2', () => {
    expect(said('97.307', '(f)(9)')).toMatch(/Technician Class operator license may only transmit a CW emission/);
    expect(said('97.307', '(f)(10)')).toMatch(/Technician Class operator license may only transmit a CW emission.*or phone emissions J3E and R3E/);
    expect(said('97.307', '(f)(11)')).toMatch(/west of 130° West longitude or south of 20° North latitude/);
  });

  it('lists every band and edge', () => {
    const rule = new Map([...allowed.get('(a)')!, ...allowed.get('(b)')!]);
    const mine = new Map<string, Range[]>();
    for (const b of [...bandChart.bands, ...bandChart.higher.bands]) mine.set(b.band, [...(mine.get(b.band) ?? []), [Number(b.low), Number(b.high)]]);
    expect(Object.fromEntries(mine)).toEqual(Object.fromEntries(rule));
    expect(JSON.stringify(blocks('97.301'))).toContain(`Above ${bandChart.higher.above}`);
  });

  for (const license of ['extra', 'general', 'technician'] as const) {
    it(`gives ${license} the segments and modes in the rules`, () => {
      for (const b of bandChart.bands) expect(plain(b.use[license]), b.band).toEqual(expected(license, b));
      for (const b of bandChart.higher.bands) {
        expect(rangesOf(license, b.band), b.band).toEqual([[Number(b.low), Number(b.high)]]);
        expect(kindAt(license, b.band, Number(b.low)), b.band).toBe('all');
      }
    });
  }

  it('puts the bands above UHF in the part of the spectrum the rules list them under', () => {
    const rule: Record<string, string[]> = {};
    let part = '';
    for (const block of blocks('97.301')) {
      if (block.type === 'p' && block.path === '(b)') break;
      if (block.type !== 'table') continue;
      for (const [cell] of block.body) {
        const name = cell!.text.trim();
        if (/^[A-Z]HF$/.test(name)) part = name;
        else if (name && name !== 'Do') (rule[part] ??= []).push(name);
      }
    }
    expect(Object.fromEntries(higherParts().map((p) => [p.part, p.bands.map((b) => b.band)]))).toEqual({ SHF: rule.SHF, EHF: rule.EHF });
  });

  it('gives each part of the spectrum its frequencies and wavelengths', () => {
    expect(PARTS.map((p) => `${p.part} ${p.range} ${wavelengths(p)}`)).toEqual([
      'LF 30–300 kHz 10–1 km', 'MF 300–3000 kHz 1000–100 m', 'HF 3–30 MHz 100–10 m', 'VHF 30–300 MHz 10–1 m',
      'UHF 300–3000 MHz 100–10 cm', 'SHF 3–30 GHz 10–1 cm', 'EHF 30–300 GHz 10–1 mm',
    ]);
    const card = readFileSync(new URL('../src/data/cards/tables/us-amateur-bands.html', import.meta.url), 'utf8');
    const shown = [...card.matchAll(/>([A-Z]+F)<\/abbr> <span>([^<]+)<\/span> <span>([^<]+)<\/span>/g)].map((m) => m.slice(1).join(' '));
    expect(shown).toEqual(PARTS.map((p) => `${p.part} ${p.range} ${wavelengths(p)}`));
  });

  it('leaves only 60 m out of the alignment of its group', () => {
    const decimals = (b: Band) => Math.max(...[b.low, b.high].map((v) => v.split('.')[1]?.length ?? 0));
    expect(bandChart.bands.filter((b) => b.shifted).map((b) => b.band)).toEqual(['60 m']);
    expect(bandChart.bands.filter((b) => b.part === 'HF' && decimals(b) > 3).map((b) => b.band)).toEqual(['60 m']);
    expect(classRows('general').filter((r) => r.shifted).map((r) => r.band)).toEqual(['60 m']);
  });

  it('lines up VHF with UHF and nothing else', () => {
    expect((['LF', 'MF', 'HF', 'VHF', 'UHF', 'SHF', 'EHF'] as const).map(alignment)).toEqual(['LF', 'MF', 'HF', 'VHF', 'VHF', 'SHF', 'EHF']);
  });

  it('has the 60 m channels', () => {
    const list = emissions.find((e) => e.band === '60 m')!.list!;
    expect(bandChart.bands.find((b) => b.band === '60 m')!.channels).toEqual(list.filter((f) => !f.includes('-')));
  });

  it('has power limits that line up in three parts', () => {
    expect(['1.5 kW PEP', '9.15 W ERP'].map(powerParts)).toEqual([{ number: '1.5', unit: 'kW', kind: 'PEP' }, { number: '9.15', unit: 'W', kind: 'ERP' }]);
    expect(() => powerParts('9.15 W ERP; channels 100 W')).toThrow();
    for (const b of bandChart.bands) for (const p of [b.power, b.channelPower, ...Object.values(b.classPower ?? {})]) if (p) expect(powerParts(p).number).toMatch(/^\d/);
  });

  it('gives the power limits', () => {
    const power = (band: string) => bandChart.bands.filter((b) => b.band === band).map((b) => b.power);
    expect(said('97.313', '(b)')).toContain('1.5 kW PEP');
    expect(said('97.313', '(c)')).toContain('200 W PEP');
    expect(said('97.313', '(c)(1)')).toContain('10.10-10.15 MHz');
    const technician = said('97.313', '(c)(2)');
    for (const b of bandChart.bands.filter((x) => x.part === 'HF')) {
      const own = rangesOf('technician', b.band)[0];
      if (!own) continue;
      const listed = [...technician.matchAll(/([\d.]+)-([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(listed, b.band).toContainEqual(own);
    }
    expect(said('97.313', '(h)')).toMatch(/50 W PEP on the 219-220 MHz/);
    expect(said('97.313', '(i)')).toMatch(/5\.332, 5\.348, 5\.373, and 5\.405 MHz .* 100 W ERP.*5\.3515-5\.3665 MHz .* 9\.15 W ERP/);
    expect(said('97.313', '(k)')).toMatch(/1 W EIRP/);
    expect(said('97.313', '(l)')).toMatch(/500 W PEP or a radiated power exceeding 5 W EIRP.*800 kilometers.*1 W EIRP/);
    expect(said('97.313', '(m)')).toMatch(/316 W in the 76-81 GHz/);
    const special: Record<string, string[]> = {
      '2200 m': ['1 W EIRP'], '630 m': ['5 W EIRP'], '60 m': ['9.15 W ERP'], '30 m': ['200 W PEP'], '1.25 m': ['50 W PEP', '1.5 kW PEP'],
    };
    for (const b of bandChart.bands) expect(special[b.band] ?? ['1.5 kW PEP'], b.band).toEqual(expect.arrayContaining(power(b.band)));
    expect(power('1.25 m')).toEqual(special['1.25 m']);
    expect(bandChart.higher.bands.filter((b) => b.power).map((b) => [b.band, b.power])).toEqual([['4 mm', '316 W EIRP']]);
    expect(bandChart.bands.filter((b) => b.channelPower).map((b) => [b.band, b.channelPower])).toEqual([['60 m', '100 W ERP']]);
    expect(sections.get('97.313')).toBeDefined();
  });

  describe.each(['extra', 'general', 'technician'] as const)('the %s map', (license) => {
    const rows = classRows(license);

    it('has every band and edge 97.301 gives the class, and no other', () => {
      const mine: Record<string, Range[]> = {};
      for (const { band, segments } of rows) {
        const ranges = (mine[band] ??= []);
        for (const [, low, high] of plain(segments) as [Kind, number, number][]) {
          const before = ranges.at(-1);
          if (before && before[1] === low) before[1] = high;
          else ranges.push([low, high]);
        }
      }
      const higher = new Set(bandChart.higher.bands.map((b) => b.band));
      const names = new Set(PARAGRAPHS[license].flatMap((p) => [...allowed.get(p)!.keys()]).filter((b) => !higher.has(b)));
      expect(mine).toEqual(Object.fromEntries([...names].map((b) => [b, rangesOf(license, b)])));
    });

    it('gives the power limit of the class', () => {
      // 97.313(c): 200 W on 30 m for everyone, and on the segments listed in (2) for Technicians
      const limited = [...said('97.313', '(c)(2)').matchAll(/([\d.]+)-([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as Range);
      expect(limited).toHaveLength(4);
      const everyone: Record<string, string> = { '2200 m': '1 W EIRP', '630 m': '5 W EIRP', '60 m': '9.15 W ERP', '30 m': '200 W PEP' };
      for (const { band, segments, channels, power } of rows) {
        if (channels) {
          expect([band, power]).toEqual(['60 m', '100 W ERP']);
          continue;
        }
        const inside = segments.filter((s) => limited.some(([lo, hi]) => Number(s.low) >= lo && Number(s.high) <= hi));
        const low = license === 'technician' && inside.length > 0;
        if (low) expect(inside, band).toHaveLength(segments.length);
        const usual = segments[0]!.low === '219' ? '50 W PEP' : everyone[band] ?? '1.5 kW PEP';
        expect(power, band).toBe(low ? '200 W PEP' : usual);
      }
    });

    it('marks the secondary bands', () => {
      const noted = rows.filter((r) => r.notes.includes('Secondary.')).map((r) => `${r.band} ${r.segments[0]!.low}`);
      const all = ['2200 m 135.7', '630 m 472', '60 m 5.3515', '30 m 10.100', '1.25 m 219', '70 cm 420', '33 cm 902', '23 cm 1240', '13 cm 2300', '13 cm 2390'];
      expect(noted).toEqual(license === 'technician' ? all.slice(4) : all);
      expect(rows.find((r) => r.band === '40 m')!.notes.join(' ').includes('Secondary in 7.200–7.300')).toBe(license !== 'technician');
    });
  });

  it('has the sharing rules the notes of the class maps rest on', () => {
    const yields = /must not cause harmful interference to, and must accept interference from|shall not cause harmful interference to, and shall accept interference from/;
    const shared: [string, RegExp][] = [
      ['(b)', /70 cm band, the 33 cm band, the 23 cm band/], ['(d)', /13 cm band/], ['(g)(3)', /2200 m/], ['(g)(4)', /630 m/],
      ['(h)', /60 m band/], ['(i)', /7\.2-7\.3 MHz/], ['(j)', /30 m band/], ['(l)(2)', /Amateur stations/],
    ];
    for (const [path, band] of shared) {
      expect(said('97.303', path)).toMatch(yields);
      expect(said('97.303', path)).toMatch(band);
    }
    expect(said('97.303', '(h)(3)')).toMatch(/phone, data, and RTTY.* 1\.5 kHz below the center frequency.*For CW emissions.*set to the center frequency/);
    const far = emissions.filter((e) => e.standards.includes('11'));
    expect(far.map((e) => [e.band, e.list, e.types])).toEqual([['40 m', ['7.075-7.100'], 'phone, image']]);
  });
});

describe.each(POOL_IDS)('%s exam chart', (id) => {
  const chart = read(`charts/${id}.json`) as ExamChart;
  const pool = read(`pools/${id}.json`) as Pool;
  const questions = new Map(pool.questions.map((q) => [q.id, q]));
  const why = Object.assign({}, ...readdirSync(new URL(`../src/data/explanations/${id}/`, import.meta.url)).map((f) => read(`explanations/${id}/${f}`)));
  const values = (text: string) => (text.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

  /** Numbers in the question, its keyed answer and its explanation. */
  const known = (ids: string[]) =>
    new Set(ids.flatMap((q) => {
      const { question, answers, correct } = questions.get(q)!;
      return values([question, answers[correct], why[q]?.why, why[q]?.tip].join('\n'));
    }));

  it('cites questions in the pool', () => {
    expect(chart.pool).toBe(id);
    for (const row of [...chart.rows, ...chart.across]) {
      expect(row.questions.length, row.fact).toBeGreaterThan(0);
      for (const q of row.questions) expect(questions.has(q), q).toBe(true);
    }
  });

  it('uses only numbers those questions have', () => {
    for (const row of chart.rows) {
      const numbers = known(row.questions);
      const mine = values([row.low, row.high, row.freq, row.fact].filter(Boolean).join(' '));
      for (const n of mine) expect(numbers, `${row.questions}: ${n}`).toContain(n);
    }
    for (const row of chart.across) {
      const numbers = known(row.questions);
      for (const n of values(`${row.bands} ${row.fact}`)) expect(numbers, `${row.questions}: ${n}`).toContain(n);
    }
  });

  it('is in frequency order, with every frequency inside the band it is listed under', () => {
    const at = chart.rows.map(position);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const row of chart.rows) {
      expect(row.unit !== undefined, row.fact).toBe((row.low ?? row.high ?? row.freq) !== undefined);
      expect(row.edge !== undefined, row.fact).toBe((row.low === undefined) !== (row.high === undefined));
      if (row.unit === 'kHz') expect(position(row)).toBeLessThan(3);
      if (row.unit === 'MHz') expect(position(row)).toBeGreaterThanOrEqual(2.9);
      if (!row.band) continue;
      if (row.band === partOf(row)) continue;
      const pieces = bandChart.bands.filter((b) => b.band === row.band);
      expect(pieces.length, row.band).toBeGreaterThan(0);
      const scale = row.unit === 'GHz' ? 1000 : 1;
      for (const f of [row.low, row.high, row.freq]) {
        if (f === undefined) continue;
        const inside = pieces.some((b) => Number(f) * scale >= Number(b.low) && Number(f) * scale <= Number(b.high));
        expect(inside, `${f} in ${row.band}`).toBe(true);
      }
    }
  });
});

describe('code charts', () => {
  const plain = (s: string) => s.replace(/\*\*/g, '');

  it('show every Q signal on the card', () => {
    const { html, rows } = readTable('q-signals-full');
    const signals = readSignals(html);
    expect(signals.map((s) => s.code.toLowerCase())).toEqual(rows);
    // nothing on the card is lost: the parts put back together are the table's text
    const text = signals.map((s) => [s.code, s.ask ?? '—', s.say, s.everyday, s.exam].filter(Boolean).join(' ')).join(' ');
    expect(tableText(html.slice(html.indexOf('<tbody')))).toBe(text);
    expect(signals.filter((s) => s.common)).toHaveLength(html.split('class="common"').length - 1);
    expect(readCaption(html)).toMatch(/●.*T, G and E/);
  });

  it('show everything on the CW card', () => {
    const { blocks } = read('cards/cw-codes-and-phonetics.json') as CardFile;
    const shown = JSON.stringify(readCodes(blocks));
    for (const block of blocks) {
      if (block.type === 'text') expect(shown).toContain(JSON.stringify(block.text.replace(/ For Q signals see .*$/, '')).slice(1, -1));
      if (block.type === 'table')
        for (const cell of block.rows.flatMap((r) => r.cells)) expect(shown).toContain(JSON.stringify(plain(cell).replace(/ · [TGE ]+$/, '')));
    }
    const { abbreviations, phonetics, rst } = readCodes(blocks);
    expect(abbreviations.rows.filter((r) => r.exam).map((r) => [r.sent, r.exam])).toEqual([['CQ', 'T G'], ['DX', 'G E']]);
    expect(phonetics.rows.map((r) => r.letter).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(rst.rows).toHaveLength(9);
  });

  it('refuse a card whose shape changed', () => {
    expect(() => readCodes([{ type: 'text', text: 'x' }])).toThrow(/blocks changed/);
    expect(() => readSignals('<tr data-row="qra"><th class="name">QRA</th></tr>')).toThrow(/no "say" cell/);
  });
});

it('has a committed PDF for every chart, with the right number of pages', () => {
  for (const { slug, pdf, pages } of CHARTS) {
    const file = new URL(`../public/charts/${pdf}`, import.meta.url);
    expect(existsSync(file), `${pdf}: run npm run charts:pdf`).toBe(true);
    const count = readFileSync(file, 'latin1').match(/\/Type\s*\/Page\b/g)!.length;
    if (MAY_SPILL.has(slug)) expect(count, pdf).toBeGreaterThanOrEqual(pages);
    else expect(count, pdf).toBe(pages);
  }
});
