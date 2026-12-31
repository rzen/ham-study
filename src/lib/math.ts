// Typesets formulas at build time. Import this only from code that runs in the
// build: KaTeX must not reach the browser, which gets the HTML made here.
import katex from 'katex';
import { SPANS, mathKey, parseRichText, type Inline, type MathHtml } from './richtext';

/** One formula as HTML plus MathML. Throws on anything KaTeX or the authoring rules do not allow. */
export function renderTex(tex: string, display: boolean): string {
  const fail = (what: string): never => {
    throw new Error(`${what} in "${tex}"`);
  };
  const control = /[\x00-\x1f]/.exec(tex);
  if (control) fail('control character (write \\\\ for a backslash in JSON)');
  const foreign = /[^\x20-\x7eµ]/.exec(tex);
  if (foreign) fail(`"${foreign[0]}" needs its LaTeX command`);
  if (/\d,\d/.test(tex)) fail('digit groups need {,}');
  const bare = tex.replace(/\\(?:text|mathrm|operatorname)\{[^{}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ');
  const word = /[a-z]{3,}/.exec(bare);
  if (word) fail(`the word "${word[0]}" needs \\text{} (or a dollar sign needs \\$)`);

  // Lines may break after a relation, but not inside "3 × 10^6" nor after a first "f =".
  const source = tex.replace(/\\(times|div)(?![a-zA-Z])\s*/g, '\\$1\\nobreak ').replace(/=\s*/, '=\\nobreak ');
  const html = katex.renderToString(source, {
    displayMode: display,
    output: 'htmlAndMathml',
    throwOnError: true,
    trust: false,
    // KaTeX's fonts have no upright µ; the next font in its stack does.
    strict: (_code: string, message: string) => (message.includes('µ') ? 'ignore' : 'error'),
  });
  // The annotation is to hold the formula as written.
  return html.replace(/(<annotation[^>]*>)[^<]*/, (_, tag: string) => tag + tex.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
}

const formulas = (nodes: Inline[]): Extract<Inline, { type: 'math' }>[] =>
  nodes.flatMap((n) => (n.type === 'bold' ? formulas(n.children) : n.type === 'math' ? [n] : []));

/**
 * The formulas of some rich text, typeset. Undefined if there is no dollar sign
 * at all, in which case the text is to be parsed without maths.
 */
export function renderMath(...sources: (string | undefined)[]): MathHtml | undefined {
  const texts = sources.filter((s) => s?.includes('$')) as string[];
  if (!texts.length) return undefined;
  const out: MathHtml = {};
  for (const text of texts) {
    const control = /[\x00-\x09\x0b-\x1f]/.exec(text);
    if (control) throw new Error('control character in the text (write \\\\ for a backslash in JSON)');
    for (const paragraph of parseRichText(text, true)) {
      for (const { tex, display } of formulas(paragraph)) out[mathKey(tex, display)] ??= renderTex(tex, display);
    }
    const prose = text
      .split(/\n\s*\n/)
      .filter((p) => !/^\s*\$\$[^$\n]+\$\$\s*$/.test(p))
      .join('\n\n')
      .replace(SPANS, ' ');
    const stray = /(?<!\\)\$(?!\d).{0,30}/.exec(prose);
    if (stray) throw new Error(`"${stray[0]}": a formula is not closed, $$…$$ is not a paragraph of its own, or \\$ is needed`);
  }
  return out;
}
