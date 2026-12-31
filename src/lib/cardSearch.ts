// Searching the reference card list. The text of each card is built with the
// page; the query is matched against it in the browser.
import type { CardFile } from './cards';
import { parseRichText, type Inline } from './richtext';
import { tableText } from './tableMarkup';
import type { ServedBlock } from './types';

const plain = (nodes: Inline[]): string =>
  nodes.map((n) => (n.type === 'bold' ? plain(n.children) : n.type === 'math' ? n.tex : n.text)).join('');

/** The parts of a served block that carry words: photos need no file or credit here. */
type SearchBlock =
  | Exclude<ServedBlock, { type: 'figure' | 'photos' }>
  | Extract<CardFile['blocks'][number], { type: 'figure' | 'photos' }>;

function blockText(block: SearchBlock): string[] {
  switch (block.type) {
    case 'table': return [...block.columns, ...block.rows.flatMap((r) => r.cells)];
    case 'list': return block.items.flatMap((i) => [i.term, i.text]);
    case 'formulas': return block.items.flatMap((i) => [i.expr, i.label]);
    case 'html': return [tableText(block.html)];
    case 'text': return [block.text];
    case 'figure': return [block.alt, block.caption ?? ''];
    case 'photos': return [...block.items.map((i) => i.label), block.caption ?? ''];
  }
}

/** Everything a card says, lower-cased and without the bold and code markers. */
export const cardSearchText = (card: Pick<CardFile, 'id' | 'title' | 'summary' | 'wanted'> & { blocks: SearchBlock[] }): string =>
  [card.id, card.title, card.summary, ...card.blocks.flatMap(blockText), ...(card.wanted ?? []).map((w) => w.what)]
    .map((source) => parseRichText(source).map(plain).join('\n'))
    .join('\n')
    .toLowerCase();

/** Every word of the query must appear; an empty query matches everything. */
export const matchesCard = (searchText: string, query: string): boolean =>
  searchWords(query).every((word) => searchText.includes(word));

export const searchWords = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);
