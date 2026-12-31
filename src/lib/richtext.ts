// The tiny subset used by explanations: blank-line paragraphs, **bold**, `code`.
// Output is data, rendered as text nodes, so no HTML can be injected.

export type Inline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'bold'; children: Inline[] };

function inline(source: string, allowBold: boolean): Inline[] {
  const pattern = allowBold ? /(`[^`\n]+`|\*\*(?:`[^`\n]*`|[\s\S])+?\*\*)/ : /(`[^`\n]+`)/;
  return source.split(pattern).flatMap((part, i): Inline[] => {
    if (!part) return [];
    if (i % 2 === 0) return [{ type: 'text', text: part }];
    if (part.startsWith('`')) return [{ type: 'code', text: part.slice(1, -1) }];
    return [{ type: 'bold', children: inline(part.slice(2, -2), false) }];
  });
}

export function parseRichText(source: string): Inline[][] {
  return source
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => inline(p, true));
}
