// The tiny subset used by explanations: blank-line paragraphs, **bold**, `code`
// and, where asked for, $maths$ (docs/explanation-math.md).
// Output is data, rendered as text nodes, so no HTML can be injected; the HTML
// of a formula is made at build time, by lib/math.ts.

export type Inline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'math'; tex: string; display: boolean }
  | { type: 'bold'; children: Inline[] };

const CODE = '`[^`\\n]+`';
/**
 * $…$ touching its contents, on one line, with no digit after it, so that
 * "$5 and $10" stays money. \$ is always a dollar sign.
 */
const MATH = '(?<![\\\\$])\\$(?![\\s$])(?:\\\\.|[^$\\\\\\n`])+(?<!\\s)\\$(?![\\d$])';
const BOLD = '\\*\\*(?:`[^`\\n]*`|[\\s\\S])+?\\*\\*';
const DISPLAY = /^\$\$([^$\n]+)\$\$$/;

/** Everything in backticks and all inline maths: what is left of a source without it is prose. */
export const SPANS = new RegExp(`${CODE}|${MATH}`, 'g');

const pattern = (...parts: string[]) => new RegExp(`(${parts.join('|')})`);

function inline(source: string, math: boolean, allowBold: boolean): Inline[] {
  const spans = pattern(CODE, ...(math ? [MATH] : []), ...(allowBold ? [BOLD] : []));
  return source.split(spans).flatMap((part, i): Inline[] => {
    if (!part) return [];
    if (i % 2 === 0) return [{ type: 'text', text: math ? part.replaceAll('\\$', '$') : part }];
    if (part.startsWith('`')) return [{ type: 'code', text: part.slice(1, -1) }];
    if (part.startsWith('$')) return [{ type: 'math', tex: part.slice(1, -1), display: false }];
    return [{ type: 'bold', children: inline(part.slice(2, -2), math, false) }];
  });
}

/** With `math`, a paragraph that is one $$…$$ becomes a single display formula. */
export function parseRichText(source: string, math = false): Inline[][] {
  return source
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const display = math && DISPLAY.exec(p);
      return display ? [{ type: 'math', tex: display[1]!.trim(), display: true }] : inline(p, math, true);
    });
}

/** Rendered formulas by mathKey(). */
export type MathHtml = Record<string, string>;
export const mathKey = (tex: string, display: boolean) => (display ? `$$${tex}` : tex);
