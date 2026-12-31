// Searching the reference card list. The text of each card is built with the
// page; the query is matched against it in the browser.
import type { CardBlock, CardFile } from './cards';
import { parseRichText, type Inline } from './richtext';

const plain = (nodes: Inline[]): string =>
  nodes.map((n) => (n.type === 'bold' ? plain(n.children) : n.text)).join('');

function blockText(block: CardBlock): string[] {
  switch (block.type) {
    case 'table': return [...block.columns, ...block.rows.flatMap((r) => r.cells)];
    case 'list': return block.items.flatMap((i) => [i.term, i.text]);
    case 'formulas': return block.items.flatMap((i) => [i.expr, i.label]);
    case 'text': return [block.text];
    case 'figure': return [block.alt, block.caption ?? ''];
    case 'photos': return [...block.items.map((i) => i.label), block.caption ?? ''];
  }
}

/** Everything a card says, lower-cased and without the bold and code markers. */
export const cardSearchText = (card: Pick<CardFile, 'id' | 'title' | 'summary' | 'blocks'>): string =>
  [card.id, card.title, card.summary, ...card.blocks.flatMap(blockText)]
    .map((source) => parseRichText(source).map(plain).join('\n'))
    .join('\n')
    .toLowerCase();

/** Every word of the query must appear; an empty query matches everything. */
export const matchesCard = (searchText: string, query: string): boolean =>
  searchWords(query).every((word) => searchText.includes(word));

export const searchWords = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);
