// Where the study screen puts the reference cards: in the explanation pane, or
// at full width under both panes. Kept like the theme, apart from the session.
import type { CardData } from './types';

export type ReferenceLayout = 'beside' | 'below';

export const REFERENCE_LAYOUT_KEY = 'ham-study:reference-layout';

export const effectiveReferenceLayout = (chosen: string | null | undefined): ReferenceLayout =>
  chosen === 'beside' ? 'beside' : 'below';

/** Cards that need the whole width: wide tables and rows of photos. */
const isWide = (card: Pick<CardData, 'blocks'>) =>
  card.blocks.some(
    (b) => b.type === 'html' || (b.type === 'table' && b.columns.length >= 4) || (b.type === 'photos' && b.items.length > 2),
  );

/**
 * For each card, whether it takes a full row in the "below" layout. Two
 * neighbouring narrow cards share a row; a narrow one left over gets its own.
 */
export function fullRows(cards: readonly Pick<CardData, 'blocks'>[]): boolean[] {
  const full = cards.map(isWide);
  for (let i = 0; i < cards.length; i++) {
    if (full[i]) continue;
    if (full[i + 1] === false) i++;
    else full[i] = true;
  }
  return full;
}
