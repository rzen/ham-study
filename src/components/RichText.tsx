import type { ComponentChildren } from 'preact';
import { parseRichText, type Inline } from '../lib/richtext';

export const render = (nodes: Inline[]): ComponentChildren[] =>
  nodes.map((n, i) =>
    n.type === 'bold' ? <strong key={i}>{render(n.children)}</strong>
    : n.type === 'code' ? <code key={i}>{n.text}</code>
    : n.text,
  );

export const RichText = ({ source }: { source: string }) => (
  <>{parseRichText(source).map((p, i) => <p key={i}>{render(p)}</p>)}</>
);
