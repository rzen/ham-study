import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAS_PREFIX, blobSize, canonical, encodeBlob, getBlob, hashOf, isHash, putBlob, storedSize, sweep } from '../src/lib/cas';
import { sha256 } from '../src/lib/sha256';
import { memory, used } from './memory';

describe('sha256', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ])('matches the published vector for %.20s', (text, digest) => {
    expect(sha256(text)).toBe(digest);
  });

  it('agrees with Node for every length around a block, and beyond ASCII', () => {
    const node = (text: string) => createHash('sha256').update(text).digest('hex');
    for (let n = 0; n < 200; n++) {
      expect(sha256('q'.repeat(n))).toBe(node('q'.repeat(n)));
      expect(sha256('é☃😀x'.repeat(n))).toBe(node('é☃😀x'.repeat(n)));
    }
  });
});

describe('canonical', () => {
  it('does not depend on key order, at any depth', () => {
    expect(canonical({ b: 1, a: { d: [{ y: 1, x: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[{"x":2,"y":1}]},"b":1}');
    expect(canonical({ 10: 1, 9: 1, a: 1 })).toBe(canonical({ a: 1, 9: 1, 10: 1 }));
  });

  it('keeps list order and leaves out what is undefined', () => {
    expect(canonical({ list: [2, 1], gone: undefined })).toBe('{"list":[2,1]}');
  });

  it('is plain JSON that repeats itself exactly', () => {
    const text = canonical({ 'a"\n': 'é "x" \u2028', n: -1.5, t: true, e: {}, l: [], 2: '' });
    expect(canonical(JSON.parse(text))).toBe(text);
  });
});

/** compresses well */
const long = JSON.stringify(Array.from({ length: 9000 }, (_, i) => ({ id: `E${i}`, at: new Date(i * 987_654_321).toISOString() })));
const noGzip = () => vi.stubGlobal('CompressionStream', undefined);
afterEach(() => void vi.unstubAllGlobals());

describe('encoding', () => {
  const roundTrip = async (stored: string, text: string) => getBlob(memory({ [CAS_PREFIX + hashOf(text)]: stored }), hashOf(text));

  it('compresses what gains by it, as tagged base64', async () => {
    const stored = await encodeBlob(long);
    expect(stored).toMatch(/^z1:[A-Za-z0-9+/]+=*$/);
    // More than one piece of base64, and well under half the size.
    expect(stored.length).toBeGreaterThan(0x8000);
    expect(stored.length).toBeLessThan(long.length / 2);
    expect(await roundTrip(stored, long)).toBe(long);
    expect(await encodeBlob(long)).toBe(stored);
  });

  it('handles text beyond ASCII', async () => {
    const text = 'é☃😀'.repeat(500);
    expect(await roundTrip(await encodeBlob(text), text)).toBe(text);
  });

  it('stays plain when compressing would not make it smaller', async () => {
    expect(await encodeBlob('{"flags":{}}')).toBe('j:{"flags":{}}');
    expect(await roundTrip('j:{"flags":{}}', '{"flags":{}}')).toBe('{"flags":{}}');
  });

  it('stays plain where the browser cannot compress, or fails to', async () => {
    noGzip();
    expect(await encodeBlob(long)).toBe(`j:${long}`);
    vi.stubGlobal('CompressionStream', class { constructor() { throw new Error('no gzip'); } });
    expect(await encodeBlob(long)).toBe(`j:${long}`);
    expect(await roundTrip(`j:${long}`, long)).toBe(long);
  });

  it('reads values without a tag as plain', async () => {
    expect(await roundTrip(long, long)).toBe(long);
  });
});

describe('blobs', () => {
  const put = async (m: ReturnType<typeof memory>, text: string) => {
    putBlob(m, hashOf(text), await encodeBlob(text));
    return hashOf(text);
  };

  it('are written once, under a 128-bit hash of the text', async () => {
    const m = memory();
    const hash = await put(m, long);
    expect(isHash(hash)).toBe(true);
    await put(m, long);
    expect(m.log).toEqual([CAS_PREFIX + hash]);
    expect([storedSize(m, hash), blobSize(await encodeBlob(long))]).toEqual([used(m), used(m)]);
  });

  it('have one key however they are encoded', async () => {
    const m = memory();
    noGzip();
    const plain = await put(m, long);
    const before = used(m);
    vi.unstubAllGlobals();
    expect(await put(m, long)).toBe(plain);
    expect(m.data.size).toBe(1);
    expect(used(m)).toBeLessThan(before / 2);
    expect(await getBlob(m, plain)).toBe(long);
  });

  it.each<[string, (stored: string) => string]>([
    ['cut short', (s) => s.slice(0, 400)],
    ['altered', (s) => `${s.slice(0, 2000)}${s[2000] === 'A' ? 'B' : 'A'}${s.slice(2001)}`],
    ['not base64', () => 'z1:***'],
    ['not gzip', () => `z1:${btoa('not gzip')}`],
    ['plain, and altered', () => `j:${long.replace('E1', 'E2')}`],
  ])('are null when %s, and repaired by storing them again', async (_, damage) => {
    const m = memory();
    const hash = await put(m, long);
    m.data.set(CAS_PREFIX + hash, damage(m.data.get(CAS_PREFIX + hash)!));
    expect(await getBlob(m, hash)).toBeNull();
    await put(m, long);
    expect(await getBlob(m, hash)).toBe(long);
  });

  it('are null when missing', async () => {
    expect(await getBlob(memory(), hashOf('x'))).toBeNull();
  });

  it('are swept unless referenced, and nothing else is', async () => {
    const m = memory({ 'ham-study:theme': 'dark' });
    const keep = await put(m, 'keep');
    await put(m, 'a');
    await put(m, 'b');
    expect(sweep(m, () => new Set([keep]))).toBe(2);
    expect([...m.data.keys()]).toEqual(['ham-study:theme', CAS_PREFIX + keep]);
    expect(sweep(m, () => new Set([keep]))).toBe(0);
  });

  it('are spared if another tab comes to refer to them during the sweep', async () => {
    const m = memory();
    const [a, b] = [await put(m, 'a'), await put(m, 'b')];
    let asked = 0;
    expect(sweep(m, () => new Set(asked++ ? [b] : []))).toBe(1);
    expect([await getBlob(m, a), await getBlob(m, b)]).toEqual([null, 'b']);
  });
});
