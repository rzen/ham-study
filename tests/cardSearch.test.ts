import { describe, expect, it } from 'vitest';
import { cardSearchText, matchesCard } from '../src/lib/cardSearch';

const card: Parameters<typeof cardSearchText>[0] = {
  id: 'dipole-length',
  title: 'Dipole length',
  summary: 'Cutting a **half-wave** antenna.',
  blocks: [
    { type: 'table', columns: ['Band', 'Length'], rows: [{ key: 'hidden-key', cells: ['**20** m', '`33` ft'] }] },
    { type: 'list', items: [{ term: 'Balun', text: 'Feeds it' }] },
    { type: 'formulas', items: [{ expr: '468 / f', label: 'feet' }] },
    { type: 'text', text: 'First paragraph.\n\nTrim the **e**nds.' },
    { type: 'figure', name: 'drawing-name', alt: 'Wire between insulators', caption: 'Inverted V' },
    { type: 'html', name: 'table-name', html: '<table><tr data-row="hidden-key"><td>3000 kHz</td><td><strong>Fifty</strong>-one &lt; 52</td></tr></table>' },
    { type: 'photos', items: [{ image: 'file-name', label: 'Ladder line' }], caption: 'Seen outdoors' },
  ],
  wanted: [{ kind: 'photo', what: 'SO-239 socket' }],
};
const text = cardSearchText(card);

describe('card search', () => {
  it('indexes the id, title, summary and every block', () => {
    for (const q of ['dipole-length', 'Dipole', 'half-wave', 'band', '33 ft', 'balun', 'feeds', '468', 'feet', 'paragraph', 'insulators', 'inverted', 'ladder', 'outdoors', '3000 kHz', 'fifty-one', '< 52', 'so-239 socket']) {
      expect(matchesCard(text, q), q).toBe(true);
    }
  });

  it('drops the bold and code markers', () => {
    expect(text).not.toMatch(/\*\*|`/);
    expect(matchesCard(text, '20 m')).toBe(true);
    expect(matchesCard(text, 'ends')).toBe(true);
  });

  it('needs every word, in any order and any case', () => {
    expect(matchesCard(text, '  BALUN   dipole ')).toBe(true);
    expect(matchesCard(text, 'dipole yagi')).toBe(false);
  });

  it('matches everything when the query is empty', () => {
    expect(matchesCard(text, '')).toBe(true);
    expect(matchesCard(text, '   ')).toBe(true);
  });

  it('leaves out row keys and drawing names', () => {
    expect(matchesCard(text, 'hidden-key')).toBe(false);
    expect(matchesCard(text, 'drawing-name')).toBe(false);
    expect(matchesCard(text, 'table-name')).toBe(false);
    expect(matchesCard(text, 'data-row')).toBe(false);
  });
});
