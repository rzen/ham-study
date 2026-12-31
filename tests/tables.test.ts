import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCard } from '../src/lib/cards';
import { TABLE_CLASSES, parseCardTable } from '../src/lib/cardTable';
import { bandName, pointColumn } from '../src/lib/monospace';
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

  it('lines up the decimal points and units of a mono table', () => {
    const row = (name: string, low: string) => `<tr><th class="name" scope="row">${name}</th><td class="lo hang-1">${low}</td><td class="note">1.8</td></tr>`;
    const mono = (rows: string) => parse(`<table class="mono"><caption>c</caption><tbody>${rows}</tbody></table>`).html;
    const cells = [...mono(row('60 m', '5.3515') + row('2 m', '144') + row('70 cm', '420.5')).matchAll(/<(?:th|td class="lo)[^>]*>([^<]*)</g)].map((m) => m[1]!.replace(/\u00a0/g, '_'));
    expect(cells).toEqual(['60_m_', '__5.3515', '2_m_', '144_____', '70_cm', '420.5___']);
    expect(() => mono(row('60 m', 'about 5'))).toThrow(/not a number/);
    expect(parse(`<table><caption>c</caption><tbody>${row('60 m', '5.35')}</tbody></table>`).html).toContain('>5.35<');
  });

  it('keeps every decimal point of the band table in one column', () => {
    const { html } = readTable('us-amateur-bands');
    for (const column of ['lo', 'hi', 'seg-lo', 'seg-hi']) {
      const cells = [...html.matchAll(new RegExp(`<td class="${column}[ "][^>]*>([^<]*)<`, 'g'))].map((m) => m[1]!);
      expect(cells.length, column).toBeGreaterThan(8);
      expect(new Set(cells.map((c) => c.length)).size, column).toBe(1);
      expect(new Set(cells.filter((c) => c.includes('.')).map((c) => c.indexOf('.'))).size, column).toBe(1);
    }
  });

  it('pads without changing the number', () => {
    const values = ['135.7', '1800', '5.3515'];
    const point = pointColumn(values);
    for (const v of values) expect(point(v)).toHaveLength(9);
    expect(values.map((v) => point(v).trim())).toEqual(values);
    expect([bandName('20 m'), bandName('70 cm')].map((n) => n.length)).toEqual([5, 5]);
  });

  it('labels notes whose heading says more than "Notes"', () => {
    const noted = (heading: string) =>
      parse(`<table><caption>c</caption><thead><tr><th class="note" scope="col">${heading}</th></tr></thead><tbody><tr><td class="note">1.8</td><td class="note"></td></tr></tbody></table>`).html;
    expect(noted('Not for General')).toContain('<td class="note" role="cell" data-label="Not for General">1.8</td><td class="note" role="cell"></td>');
    expect(noted('Notes')).not.toContain('data-label');
  });
});
