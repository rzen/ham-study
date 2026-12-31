import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowKeys, validateCard } from '../src/lib/cards';
import { tableRows } from './cardTables';
import { MAX_PHOTO_BYTES, allowedLicense, validateCredit } from '../src/lib/photos';

const cardsDir = new URL('../src/data/cards/', import.meta.url);
const photos = new URL('photos/', cardsDir);
const credits: Record<string, unknown> = JSON.parse(readFileSync(new URL('credits.json', photos), 'utf8'));
const names = Object.keys(credits);
const files = readdirSync(photos).filter((f) => f !== 'credits.json' && !f.startsWith('.'));
const shown = readdirSync(cardsDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => validateCard(JSON.parse(readFileSync(new URL(f, cardsDir), 'utf8')), f))
  .flatMap((card) => card.blocks.flatMap((b) => (b.type === 'photos' ? b.items.map((item) => ({ card, item })) : [])));

describe('card photo files', () => {
  it('have a credit for every photo a card shows', () => {
    for (const { card, item } of shown) expect(names, `${card.id}: ${item.image}`).toContain(item.image);
  });

  it('are all shown by some card', () => {
    const used = shown.map((s) => s.item.image);
    expect(names.filter((n) => !used.includes(n)), 'unused credits').toEqual([]);
  });

  it('match the manifest one to one', () => {
    expect(files.sort()).toEqual(names.map((n) => validateCredit(credits[n], n).file).sort());
  });

  it('mark only rows of their own card', () => {
    for (const { card, item } of shown) if (item.row) expect(rowKeys(card, tableRows), card.id).toContain(item.row);
  });

  it.each(names)('%s is licensed, sourced, small and what it says it is', (name) => {
    const credit = validateCredit(credits[name], name);
    expect(allowedLicense(credit.license)).toBe(true);
    expect(credit.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    const path = new URL(credit.file, photos);
    expect(statSync(path).size).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    const head = readFileSync(path).toString('latin1', 0, 12);
    const magic = { jpg: /^\xff\xd8\xff/, png: /^\x89PNG/, webp: /^RIFF....WEBP/s };
    expect(head).toMatch(magic[credit.file.split('.').pop() as keyof typeof magic]);
  });
});

describe('photo licences', () => {
  it.each(['Public domain', 'CC0', 'CC BY 2.0', 'CC BY-SA 4.0', 'CC BY-SA 2.0 de'])('allows %s', (license) => {
    expect(allowedLicense(license)).toBe(true);
  });

  it.each(['CC BY-NC 4.0', 'CC BY-ND 4.0', 'CC BY-NC-SA 3.0', 'GFDL', 'GFDL 1.2', 'Fair use', 'FAL', 'MPL 1.1', ''])(
    'refuses "%s"',
    (license) => {
      expect(allowedLicense(license)).toBe(false);
    },
  );
});

describe('the photos block', () => {
  const card = (items: unknown[]) => ({
    id: 'x',
    title: 'X',
    summary: 'X',
    // the table comes after the photos on purpose
    blocks: [{ type: 'photos', items }, { type: 'table', columns: ['A'], rows: [{ key: 'a', cells: ['a'] }] }],
    sources: [],
  });
  const item = { image: 'a-plug', label: 'A plug', row: 'a' };

  it('takes one to six items', () => {
    expect(() => validateCard(card([item]), 'x')).not.toThrow();
    expect(() => validateCard(card([]), 'x')).toThrow(/non-empty/);
    expect(() => validateCard(card(Array(7).fill(item)), 'x')).toThrow(/at most 6/);
  });

  it('rejects a bad name, a missing label and an unknown row', () => {
    expect(() => validateCard(card([{ ...item, image: '../a' }]), 'x')).toThrow(/image/);
    expect(() => validateCard(card([{ image: 'a' }]), 'x')).toThrow(/label/);
    expect(() => validateCard(card([{ ...item, row: 'b' }]), 'x')).toThrow(/not a row key/);
  });
});
