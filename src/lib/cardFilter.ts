// Filtering the reference card list by illustration. A card is classified when
// the page is built; the choice is matched against that in the browser.
import type { CardFile, WantedIllustration } from './cards';

export type CardKind = 'drawings' | 'photos' | 'wanted';

export const SHOW_OPTIONS = [
  ['all', 'All'],
  ['illustrated', 'Illustrated'],
  ['photos', 'Photos'],
  ['drawings', 'Drawings'],
  ['wanted', 'Illustration wanted'],
] as const;

export type Show = (typeof SHOW_OPTIONS)[number][0];

/** Tables are not illustrations, hand-written ones included. */
export function cardKinds(card: { blocks: { type: string }[]; wanted?: WantedIllustration[] }): CardKind[] {
  const has = (type: string) => card.blocks.some((b) => b.type === type);
  const kinds: CardKind[] = [];
  if (has('figure')) kinds.push('drawings');
  if (has('photos')) kinds.push('photos');
  if (card.wanted?.length) kinds.push('wanted');
  return kinds;
}

export function matchesShow(kinds: readonly string[], show: Show): boolean {
  if (show === 'all') return true;
  if (show === 'illustrated') return kinds.includes('drawings') || kinds.includes('photos');
  return kinds.includes(show);
}

/** The `?show=` value; anything unknown or absent shows everything. */
export const parseShow = (value: string | null): Show => SHOW_OPTIONS.find(([show]) => show === value)?.[0] ?? 'all';

export const showLabel = (show: Show): string => SHOW_OPTIONS.find(([s]) => s === show)![1];

const listed = (items: string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const byKind = (wanted: CardFile['wanted'] = []) =>
  (['photo', 'drawing'] as const).flatMap((kind) => {
    const whats = wanted.filter((w) => w.kind === kind).map((w) => w.what);
    return whats.length ? [{ kind, whats }] : [];
  });

/** The list's tags, one per kind: "Wanted: trap antenna and halo antenna photos". */
export const wantedTags = (wanted: CardFile['wanted']): string[] =>
  byKind(wanted).map(({ kind, whats }) => `Wanted: ${listed(whats)} ${kind}${whats.length > 1 ? 's' : ''}`);

/** The line on the card's own page, or nothing when the card wants nothing. */
export function wantedLine(wanted: CardFile['wanted']): string | undefined {
  const parts = byKind(wanted).map(({ kind, whats }) => `${listed(whats)} (${kind}${whats.length > 1 ? 's' : ''})`);
  return parts.length ? `Illustration wanted: ${parts.join('; ')}.` : undefined;
}
