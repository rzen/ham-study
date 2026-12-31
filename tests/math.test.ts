import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderMath, renderTex } from '../src/lib/math';
import { parseRichText } from '../src/lib/richtext';

const math = (tex: string, display = false) => ({ type: 'math', tex, display });
const text = (value: string) => ({ type: 'text', text: value });

describe('maths in rich text', () => {
  it('finds inline formulas, also in bold, but not in code', () => {
    expect(parseRichText('So $Q = X / R$, **now $f_0$** `$x$`', true)).toEqual([[
      text('So '), math('Q = X / R'), text(', '),
      { type: 'bold', children: [text('now '), math('f_0')] },
      text(' '), { type: 'code', text: '$x$' },
    ]]);
  });

  it('makes a paragraph of $$…$$ a display formula', () => {
    expect(parseRichText('Then\n\n$$f = 1$$\n\nend', true)).toEqual([[text('Then')], [math('f = 1', true)], [text('end')]]);
  });

  it('leaves money alone', () => {
    for (const s of ['from $5 to $10', 'less than $25', 'US$5-$10', '$1,000 per day, or $2,000'])
      expect(parseRichText(s, true), s).toEqual([[text(s)]]);
    expect(parseRichText('\\$5 or $Q$', true)).toEqual([[text('$5 or '), math('Q')]]);
  });

  it('is off unless asked for', () => {
    expect(parseRichText('a $x$ b')).toEqual([[text('a $x$ b')]]);
    expect(renderMath('no formulas, `f = 1`', undefined)).toBeUndefined();
  });
});

describe('typesetting', () => {
  it('gives HTML with MathML for screen readers, and the source as written', () => {
    const html = renderTex('f = 3 \\times 10^{6}\\,\\text{Hz}', true);
    expect(html).toContain('<math');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('>f = 3 \\times 10^{6}\\,\\text{Hz}</annotation>');
    expect(renderTex('50\\,\\text{µH}', false)).toContain('µH');
  });

  it('refuses what would come out wrong', () => {
    expect(() => renderTex('\\foo', false)).toThrow(/foo/);
    expect(() => renderTex('\\frac{1}{2', false)).toThrow();
    expect(() => renderTex('3 × 2', false)).toThrow(/LaTeX command/);
    expect(() => renderTex('7,100', false)).toThrow(/\{,\}/);
    // an unescaped % would silently drop the rest
    expect(() => renderTex('100% = 1', false)).toThrow(/%|comment/);
    expect(() => renderTex('gain = 3', false)).toThrow(/\\text/);
    // "\times" and "\frac" in JSON with one backslash
    expect(() => renderMath('$3 \times 2$')).toThrow(/backslash/);
    expect(() => renderMath('$\frac{1}{2}$')).toThrow(/backslash/);
    expect(() => renderMath('an open $x')).toThrow(/not closed/);
    expect(() => renderMath('beside text $$x = 1$$')).toThrow(/not closed/);
  });
});

describe('formulas in the data', () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(`../src/data/${path}`, import.meta.url), 'utf8'));
  const list = (path: string) => readdirSync(new URL(`../src/data/${path}`, import.meta.url)).filter((f) => f.endsWith('.json'));

  it('typeset in every explanation', () => {
    const broken: string[] = [];
    for (const pool of ['technician', 'general', 'extra'])
      for (const file of list(`explanations/${pool}/`))
        for (const [id, { why, tip }] of Object.entries<{ why: string; tip?: string }>(read(`explanations/${pool}/${file}`)))
          try {
            renderMath(why, tip);
          } catch (e) {
            broken.push(`${id}: ${(e as Error).message}`);
          }
    expect(broken).toEqual([]);
  });

  it('typeset on every card', () => {
    const broken: string[] = [];
    for (const file of list('cards/'))
      for (const block of read(`cards/${file}`).blocks)
        for (const { tex, label } of block.type === 'formulas' ? block.items : [])
          try {
            if (tex) renderTex(tex, true);
            renderMath(label);
          } catch (e) {
            broken.push(`${file}: ${(e as Error).message}`);
          }
    expect(broken).toEqual([]);
  });
});

describe('KaTeX', () => {
  it('has the woff2 fonts its stylesheet names, which math.css.ts serves', () => {
    const dist = new URL('../node_modules/katex/dist/', import.meta.url);
    const names = [...readFileSync(new URL('katex.min.css', dist), 'utf8').matchAll(/url\((fonts\/[\w-]+\.woff2)\)/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) expect(existsSync(new URL(name, dist)), name).toBe(true);
  });

  it('is imported only by code that runs in the build', () => {
    const src = new URL('../src/', import.meta.url);
    const users = readdirSync(src, { recursive: true }).map(String)
      .filter((f) => /\.(ts|tsx|astro)$/.test(f) && /from '(katex|[./\w]*\/math)'/.test(readFileSync(new URL(f, src), 'utf8')));
    expect(users.sort()).toEqual(['data/index.ts', 'layouts/Base.astro', 'lib/math.ts']);
  });
});
