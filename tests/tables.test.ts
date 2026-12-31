import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCard } from '../src/lib/cards';
import { TABLE_CLASSES, parseCardTable } from '../src/lib/cardTable';
import { pointColumn, hangingNumber, rangeColumn, splitBand } from '../src/lib/monospace';
import { markRow, stacksWhenNarrow, tableText } from '../src/lib/tableMarkup';
import { readTable, tableRows, tablesDir } from './cardTables';

const cards = new URL('../src/data/cards/', import.meta.url);
const names = readdirSync(tablesDir).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
const used = readdirSync(cards)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => validateCard(JSON.parse(readFileSync(new URL(f, cards), 'utf8')), f, tableRows).blocks)
  .flatMap((b) => (b.type === 'html' ? [b.name] : []));

describe('card table files', () => {
  it('exist for every card that shows one, and none are left over', () => {
    expect([...new Set(used)].sort()).toEqual(names.sort());
  });

  it.each(names)('%s passes the allowlist', (name) => {
    expect(() => readTable(name)).not.toThrow();
  });
});

const table = (body: string) => `<table><caption>c</caption>${body}</table>`;
const cell = (inner: string) => table(`<tbody><tr><td>${inner}</td></tr></tbody>`);
const parse = (source: string) => parseCardTable(source, 'x');

describe('parseCardTable', () => {
  it('rewrites what it allows, with roles and without comments', () => {
    const { html, rows } = parse(
      table(`<!-- note --><colgroup><col class="name"/></colgroup><tbody>
        <tr class="cont" data-row="1.25m"><th scope="row">a &lt; b</th><td colspan="2"> <abbr title="high frequency">HF</abbr><br/>x </td></tr>
        <tr data-row="1.25m"><td></td></tr><tr data-row="b"><td/></tr></tbody>`),
    );
    expect(html).toContain('<tr data-row="1.25m" class="cont" role="row"><th scope="row" role="rowheader">a &lt; b</th>');
    expect(html).toContain('<td colspan="2" role="cell"><abbr title="high frequency">HF</abbr><br>x</td>');
    expect(html).not.toContain('note');
    expect(rows).toEqual(['1.25m', 'b']);
  });

  it.each([
    ['script', cell('<script>alert(1)</script>')],
    ['style element', cell('<style>*{}</style>')],
    ['link', cell('<a href="#b">x</a>')],
    ['image', cell('<img src="https://example.org/a.png"/>')],
    ['nested table', cell(table(''))],
    ['div', cell('<div>x</div>')],
    ['event attribute', cell('<span onclick="alert(1)">x</span>')],
    ['style attribute', cell('<span style="color:red">x</span>')],
    ['id', cell('<span id="a">x</span>')],
    ['title off abbr', cell('<span title="a">x</span>')],
    ['unknown class', cell('<span class="hidden">x</span>')],
    ['bad colspan', table('<tbody><tr><td colspan="0">x</td></tr></tbody>')],
    ['bad row key', table('<tbody><tr data-row="a b"><td>x</td></tr></tbody>')],
    ['data-row off a row', table('<tbody><tr><td data-row="a">x</td></tr></tbody>')],
    ['header without scope', table('<tbody><tr><th>x</th></tr></tbody>')],
    ['separated rows with one key', table('<tbody><tr data-row="a"><td/></tr><tr data-row="b"><td/></tr><tr data-row="a"><td/></tr></tbody>')],
    ['stray text', table('<tbody>loose</tbody>')],
    ['row outside a section', table('<tr><td>x</td></tr>')],
    ['no caption', '<table><tbody/></table>'],
    ['another root', '<div/>'],
    ['doctype', `<!DOCTYPE table>${table('')}`],
    ['broken markup', '<table><tr>'],
    ['named entity', cell('&nbsp;')],
  ])('rejects %s', (_, source) => {
    expect(() => parse(source)).toThrow(/table x:/);
  });
});

describe('the class list', () => {
  const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
  const guide = readFileSync(new URL('../docs/card-tables.md', import.meta.url), 'utf8');
  it.each([...TABLE_CLASSES])('%s is styled and documented', (name) => {
    expect(css).toMatch(new RegExp(`\\.card-html [^{\\n]*\\.${name}\\b`));
    expect(guide).toContain(`\`${name}\``);
  });

  it('the examples in the guide are themselves valid tables', () => {
    const examples = [...guide.matchAll(/```html\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(examples).toHaveLength(2);
    for (const example of examples) expect(() => parse(example)).not.toThrow();
  });
});

describe('table markup', () => {
  const { html } = parse(
    table('<tbody><tr data-row="a"><th scope="rowgroup">G</th><th scope="row">A</th></tr><tr data-row="a"><td>more</td></tr><tr data-row="ab"><th scope="row">B</th></tr></tbody>'),
  );

  it('marks every line of the row and names it once', () => {
    const marked = markRow(html, 'a');
    expect(marked.match(/data-hit/g)).toHaveLength(2);
    expect(marked).toContain('G</th>');
    expect(marked.match(/A<span class="sr-only"> \(this question\)<\/span>/g)).toHaveLength(1);
    expect(marked.match(/this question/g)).toHaveLength(1);
    expect(markRow(html, undefined)).toBe(html);
    expect(markRow(html, 'nope')).toBe(html);
  });

  it('reads as text with cells apart and inline markup joined', () => {
    expect(tableText('<tr><td>7.<strong>1</strong></td><td>a<br>b &amp;lt; &lt;</td></tr>')).toBe('7.1 a b &lt; <');
  });

  it('stacks wordy tables of three or more columns, and only those', () => {
    const long = 'x'.repeat(40);
    expect(stacksWhenNarrow(['a', 'b'], [{ cells: [long, long] }])).toBe(false);
    expect(stacksWhenNarrow(['a', 'b', 'c'], [{ cells: ['1', '2', '3'] }])).toBe(false);
    expect(stacksWhenNarrow(['a', 'b', 'c'], [{ cells: [long, '', ''] }, { cells: ['', long, ''] }])).toBe(true);
  });

  it('labels the cells of a terms table with several text columns', () => {
    const terms = (heads: string, cells: string) =>
      parse(`<table class="terms"><caption>c</caption><thead><tr>${heads}</tr></thead><tbody><tr><th class="name" scope="row">N</th>${cells}</tr></tbody></table>`).html;
    const head = (text: string) => `<th class="text" scope="col">${text}</th>`;
    const two = terms(head('A &lt; 1') + head('B'), '<td class="text">x</td><td class="text"><em>y</em></td>');
    expect(two).toContain('<td class="text" role="cell" data-label="A &lt; 1"><span>x</span></td>');
    expect(two).toContain('data-label="B"><span><em>y</em></span></td>');
    expect(terms(head('A') + head('B'), '<td class="text" colspan="2">x</td>')).not.toContain('data-label');
    expect(terms(head('A'), '<td class="text">x</td>')).not.toContain('data-label');
  });

  const shown = (text: string) => text.replace(/\u00a0/g, '_');

  it('lines up a mono table: decimal points within a tbody, and with the one above where it says so', () => {
    const row = (name: string, low: string, more = '') => `<tr><th class="name" scope="row">${name}</th><td class="lo${more}">${low}</td><td class="note">1.8</td></tr>`;
    const mono = (...bodies: string[]) => parse(`<table class="mono"><caption>c</caption>${bodies.join('')}</table>`).html;
    const lows = (html: string) => [...html.matchAll(/<td class="lo[^>]*>([^<]*)</g)].map((m) => shown(m[1]!));
    const hf = `<tbody>${row('10 m', '28.000')}${row('60 m', '5.3515', ' shift-1')}${row('40 m', '7.000')}</tbody>`;
    const vhf = `<tbody>${row('2 m', '144.1')}</tbody>`;
    const uhf = row('23 cm', '1240');
    expect(lows(mono(hf, vhf, `<tbody>${uhf}</tbody>`))).toEqual(['28.000', '5.3515', '_7.000', '144.1', '1240']);
    const line = '<tbody class="divider"><tr><td colspan="3"><span>x</span></td></tr></tbody>';
    expect(lows(mono(hf, vhf, line, `<tbody class="with-above">${uhf}</tbody>`))).toEqual(['28.000', '5.3515', '_7.000', '_144.1', '1240__']);
    expect(() => mono(`<tbody>${row('60 m', 'about 5')}</tbody>`)).toThrow(/not a number/);
    expect(() => mono(`<tbody>${row('sixty', '5')}</tbody>`)).toThrow(/not a band/);
    expect(parse(`<table><caption>c</caption><tbody>${row('60 m', '5.35')}</tbody></table>`).html).toContain('>5.35<');
  });

  it('leaves the unit of a band to screen readers and search, and says where it changes', () => {
    const { html } = readTable('us-amateur-bands');
    const text = tableText(html);
    expect(html).toContain('>20<span class="sr-only"> m</span></th>');
    expect(html).toContain('>70<span class="sr-only"> cm</span></th>');
    expect(text).toContain('20 m 14.000 14.350');
    // every band stands between the lines that name its unit
    let unit = 'm';
    for (const row of html.split('<tr').slice(1)) {
      const line = /bands in (\w+) above .* in (\w+) below/.exec(tableText(`<tr${row}`));
      if (line) {
        expect(line[1]).toBe(unit);
        unit = line[2]!;
      }
      const name = />[\d.]+(?:<\/span>)?<span class="sr-only"> ([cm]?m)</.exec(row);
      if (name) expect(name[1]).toBe(unit);
    }
    expect(unit).toBe('mm');
  });

  it('keeps the decimal points of the band table in line within each group, but for 60 m', () => {
    const { html } = readTable('us-amateur-bands');
    const groups = html.split('<tbody').slice(1).filter((g) => g.includes('data-row'));
    expect(groups).toHaveLength(7);
    const whole = (part: string, column: string) => new RegExp(`>${part}<[^]*?<td class="${column}[ "][^>]*>([^<]*)<`).exec(html)![1]!.length;
    for (const column of ['lo', 'hi']) expect(whole('VHF', column)).toBe(whole('UHF', column));
    let shifted = 0;
    for (const group of groups) for (const column of ['lo', 'hi', 'seg-lo', 'seg-hi']) {
      const cells = [...group.matchAll(new RegExp(`<td class="${column}([ "][^>]*)>([^<]*)<`, 'g'))].map((m) => ({ shift: m[1]!.includes('shift-1'), text: m[2]! }));
      expect(new Set(cells.map((c) => c.text.length)).size, column).toBeLessThan(2);
      const points = new Set(cells.filter((c) => !c.shift && c.text.includes('.')).map((c) => c.text.indexOf('.')));
      expect(points.size, column).toBeLessThan(2);
      for (const c of cells.filter((x) => x.shift)) {
        shifted++;
        expect(c.text).toMatch(/^5\.3[56]\d5$/);
        expect(c.text.indexOf('.')).toBe([...points][0]! - 1);
      }
    }
    expect(shifted).toBe(2);
  });

  it('ends every whole band number on one edge, and starts the decimals of the others two characters before it', () => {
    // characters past the edge; the cell is right-aligned, so what has no negative margin ends on it
    const past = (html: string) => Number(/margin-right:-(\d)ch/.exec(html)?.[1] ?? 0);
    const text = (html: string) => html.replace(/<[^>]*>/g, '');
    const { html } = readTable('us-amateur-bands');
    const names = [...html.matchAll(/<th class="name" scope="row"[^>]*>(.*?)<span class="sr-only">/g)].map((m) => m[1]!);
    expect(names).toHaveLength(28);
    for (const name of names) {
      const [, fraction] = text(name).split('.');
      expect(past(name), name).toBe(fraction === undefined ? 0 : fraction.length + 1 - 2);
    }
    expect(names.filter((n) => text(n).includes('.')).map((n) => [text(n), past(n)])).toEqual([['1.25', 1], ['1.2', 0], ['2.5', 0]]);
    expect(hangingNumber('6 m')).toBe('6');
    expect(tableText(html)).toContain('1.25 m 219 220');
  });

  it('ends the low numbers of every group in one place', () => {
    const ranges = [
      { group: 'MF', low: '472', high: '479' }, { group: 'MF', low: '1800', high: '2000' },
      { group: 'HF', low: '3.500', high: '3.600' }, { group: 'HF', low: '5.3515', high: '5.3665', shifted: true }, { group: 'HF', low: '28.000', high: '29.700' },
      { group: 'VHF', low: '50.0', high: '54' }, { group: 'VHF', low: '144', high: '148' },
    ];
    const place = rangeColumn(ranges);
    expect(ranges.map((r) => shown(`${place(r).low}–${place(r).high}`))).toEqual([
      '___472–_479', '__1800–2000',
      '_3.500–_3.600', '5.3515–5.3665', '28.000–29.700',
      '__50.0–_54', '_144__–148',
    ]);
  });

  it('pads without changing the number', () => {
    const values = ['135.7', '1800', '5.3515'];
    const point = pointColumn(values);
    for (const v of values) expect(point(v)).toHaveLength(9);
    expect(values.map((v) => point(v).trim())).toEqual(values);
    expect([splitBand('1.25 m'), splitBand('70 cm')]).toEqual([{ number: '1.25', unit: 'm' }, { number: '70', unit: 'cm' }]);
  });

  it('labels notes whose heading says more than "Notes"', () => {
    const noted = (heading: string) =>
      parse(`<table><caption>c</caption><thead><tr><th class="note" scope="col">${heading}</th></tr></thead><tbody><tr><td class="note">1.8</td><td class="note"></td></tr></tbody></table>`).html;
    expect(noted('Not for General')).toContain('<td class="note" role="cell" data-label="Not for General">1.8</td><td class="note" role="cell"></td>');
    expect(noted('Notes')).not.toContain('data-label');
  });
});
