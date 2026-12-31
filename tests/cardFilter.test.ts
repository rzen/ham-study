import { describe, expect, it } from 'vitest';
import { cardKinds, matchesShow, parseShow, wantedLine, wantedTags } from '../src/lib/cardFilter';

const figure = { type: 'figure' };
const photos = { type: 'photos' };
const table = { type: 'html' };

describe('card illustration filter', () => {
  it('classifies drawings, photos and wanted entries; tables are neither', () => {
    expect(cardKinds({ blocks: [table] })).toEqual([]);
    expect(cardKinds({ blocks: [figure, table] })).toEqual(['drawings']);
    expect(cardKinds({ blocks: [photos], wanted: [{ kind: 'drawing', what: 'x' }] })).toEqual(['photos', 'wanted']);
  });

  it('matches each choice', () => {
    expect(matchesShow([], 'all')).toBe(true);
    expect(matchesShow(['drawings'], 'illustrated')).toBe(true);
    expect(matchesShow(['photos'], 'illustrated')).toBe(true);
    expect(matchesShow(['wanted'], 'illustrated')).toBe(false);
    expect(matchesShow(['drawings'], 'photos')).toBe(false);
    expect(matchesShow(['drawings'], 'drawings')).toBe(true);
    expect(matchesShow(['photos', 'wanted'], 'wanted')).toBe(true);
  });

  it('reads the URL value, falling back to all', () => {
    expect(parseShow('wanted')).toBe('wanted');
    expect(parseShow(null)).toBe('all');
    expect(parseShow('nonsense')).toBe('all');
  });

  it('words the wanted entries, merged by kind', () => {
    const one = [{ kind: 'photo', what: 'SO-239 socket' }] as const;
    expect(wantedTags([...one])).toEqual(['Wanted: SO-239 socket photo']);
    expect(wantedLine([...one])).toBe('Illustration wanted: SO-239 socket (photo).');
    const many = ['trap', 'screwdriver', 'halo'].map((what) => ({ kind: 'photo' as const, what }));
    expect(wantedTags([...many, { kind: 'drawing', what: 'pattern' }])).toEqual([
      'Wanted: trap, screwdriver and halo photos',
      'Wanted: pattern drawing',
    ]);
    expect(wantedLine(many)).toBe('Illustration wanted: trap, screwdriver and halo (photos).');
    expect(wantedTags(undefined)).toEqual([]);
    expect(wantedLine(undefined)).toBeUndefined();
  });
});
