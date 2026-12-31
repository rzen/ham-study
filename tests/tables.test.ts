import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCard } from '../src/lib/cards';
import { TABLE_CLASSES, parseCardTable } from '../src/lib/cardTable';
import { markRow, tableText } from '../src/lib/tableMarkup';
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

  it('the skeleton in the guide is itself a valid table', () => {
    expect(() => parse(/```html\n([\s\S]*?)```/.exec(guide)?.[1] ?? '')).not.toThrow();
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
});
