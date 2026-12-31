import type { ComponentChildren } from 'preact';
import { mathKey, parseRichText, type Inline, type MathHtml } from '../lib/richtext';

export const render = (nodes: Inline[], math?: MathHtml): ComponentChildren[] =>
  nodes.map((n, i) => {
    switch (n.type) {
      case 'bold': return <strong key={i}>{render(n.children, math)}</strong>;
      case 'code': return <code key={i}>{n.text}</code>;
      case 'text': return n.text;
      case 'math': {
        // Markup from src/lib/math.ts, made at build time.
        const html = math?.[mathKey(n.tex, n.display)];
        return html ? <span key={i} class="math" dangerouslySetInnerHTML={{ __html: html }} /> : <code key={i}>{n.tex}</code>;
      }
    }
  });

/** `math`: the text's formulas, typeset; without it dollar signs are just dollar signs. */
export const RichText = ({ source, math }: { source: string; math?: MathHtml | undefined }) => (
  <>
    {parseRichText(source, math !== undefined).map((p, i) =>
      p[0]?.type === 'math' && p[0].display ? <div key={i} class="math-display">{render(p, math)}</div> : <p key={i}>{render(p, math)}</p>,
    )}
  </>
);
