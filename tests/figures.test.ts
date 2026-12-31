import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCard } from '../src/lib/cards';
import { sanitizeFigure } from '../src/lib/figure';

const cards = new URL('../src/data/cards/', import.meta.url);
const figures = new URL('figures/', cards);
const names = existsSync(figures) ? readdirSync(figures).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)) : [];
const used = readdirSync(cards)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => validateCard(JSON.parse(readFileSync(new URL(f, cards), 'utf8')), f).blocks)
  .flatMap((b) => (b.type === 'figure' ? [b.name] : []));

describe('card figure files', () => {
  it('exist for every card that shows one', () => {
    for (const name of used) expect(names, `figures/${name}.svg`).toContain(name);
  });

  it('are all shown by some card', () => {
    expect(names.filter((n) => !used.includes(n)), 'unused figures').toEqual([]);
  });

  it.each(names)('%s passes the allowlist', (name) => {
    expect(() => sanitizeFigure(readFileSync(new URL(`${name}.svg`, figures), 'utf8'), name)).not.toThrow();
  });
});

const svg = (body: string, root = 'viewBox="0 0 400 100"') => `<svg ${root}>${body}</svg>`;
const clean = (body: string, root?: string) => sanitizeFigure(svg(body, root), 'x');

describe('sanitizeFigure', () => {
  it('rewrites what it allows, namespacing ids and dropping comments', () => {
    const out = clean(
      '<!-- note --><defs><marker id="a" orient="auto"><path class="f-fg" d="M0 0L8 4L0 8z"/></marker></defs>' +
        '<line class="s-fg" marker-end="url(#a)" x1="8" y1="8" x2="80" y2="8"/><text class="t-sm" x="8" y="40">a &lt; b</text>',
      'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"',
    );
    expect(out).toContain('id="fig-x-a"');
    expect(out).toContain('marker-end="url(#fig-x-a)"');
    expect(out).toContain('>a &lt; b</text>');
    expect(out).not.toContain('note');
  });

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['style element', '<style>*{}</style>'],
    ['foreignObject', '<foreignObject/>'],
    ['image', '<image href="https://example.org/a.png"/>'],
    ['use', '<use href="https://example.org/a.svg#b"/>'],
    ['link', '<a href="#b"><text>x</text></a>'],
    ['nested svg', '<svg/>'],
    ['event attribute', '<rect onload="alert(1)"/>'],
    ['style attribute', '<rect style="fill:red"/>'],
    ['colour attribute', '<rect fill="#ff0000"/>'],
    ['font size', '<text font-size="4">x</text>'],
    ['href', '<path href="#a"/>'],
    ['external url', '<rect clip-path="url(https://example.org/#a)"/>'],
    ['dangling reference', '<line marker-end="url(#nope)"/>'],
    ['unknown class', '<rect class="hidden"/>'],
    ['scaling', '<g transform="scale(0.5)"/>'],
    ['stray text', '<g>loose</g>'],
  ])('rejects %s', (_, body) => {
    expect(() => clean(body)).toThrow(/figure x:/);
  });

  it.each([
    ['no viewBox', ''],
    ['another width', 'viewBox="0 0 800 100"'],
    ['too tall', 'viewBox="0 0 400 900"'],
    ['a fixed size', 'viewBox="0 0 400 100" width="400"'],
  ])('rejects %s', (_, root) => {
    expect(() => clean('', root)).toThrow(/figure x:/);
  });

  it('rejects declarations and broken XML', () => {
    expect(() => sanitizeFigure(`<!DOCTYPE svg [<!ENTITY a "b">]>${svg('')}`, 'x')).toThrow(/DOCTYPE/);
    expect(() => clean('<rect>')).toThrow(/figure x:/);
    expect(() => clean('<text>&nbsp;</text>')).toThrow(/figure x:/);
  });
});

it('the skeleton in the guide is itself a valid figure', () => {
  const guide = readFileSync(new URL('../docs/card-figures.md', import.meta.url), 'utf8');
  const skeleton = /```svg\n([\s\S]*?)```/.exec(guide)?.[1] ?? '';
  expect(() => sanitizeFigure(skeleton, 'skeleton')).not.toThrow();
});
