// Content-addressed storage: immutable text kept under the hash of itself, so that
// equal content is stored once. See docs/storage.md.
import { sha256 } from './sha256';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export const CAS_PREFIX = 'ham-study:cas:';

/**
 * JSON with sorted keys: the one serialization of working entries and blobs alike.
 * Equal content gives equal text, and parsing and repeating it changes nothing.
 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v ?? null)).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/** 128 bits of SHA-256, in hex. */
export const hashOf = (text: string) => sha256(text).slice(0, 32);
export const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

// A blob's value starts with a tag that says how the text is stored. The hash is
// always that of the text, so the same content has one key either way.
// Base64 rather than bytes packed into UTF-16 units: that would take 2.5 times
// fewer characters, but this is plain ASCII, so it survives any storage intact.
const GZIP = 'z1:';
const PLAIN = 'j:';

const through = async (bytes: Blob, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(bytes.stream().pipeThrough(transform)).arrayBuffer());

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In pieces: a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Whether this browser can compress blobs. */
export const canCompress = () => typeof globalThis.CompressionStream === 'function';

/** The value to store: compressed, or plain where the browser cannot or it gains nothing. */
export async function encodeBlob(text: string): Promise<string> {
  const plain = PLAIN + text;
  try {
    const zipped = GZIP + toBase64(await through(new Blob([text]), new CompressionStream('gzip')));
    return zipped.length < plain.length ? zipped : plain;
  } catch {
    return plain;
  }
}

/** Rejects if the value is not what it says it is. */
async function decodeBlob(stored: string): Promise<string> {
  if (!stored.startsWith(GZIP)) return stored.startsWith(PLAIN) ? stored.slice(PLAIN.length) : stored;
  const bytes = Uint8Array.from(atob(stored.slice(GZIP.length)), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await through(new Blob([bytes]), new DecompressionStream('gzip')));
}

/** Characters an encoded blob takes up, key included. */
export const blobSize = (stored: string) => CAS_PREFIX.length + 32 + stored.length;

/**
 * Store an encoded blob, unless it is there already. A damaged or differently
 * encoded copy is replaced. Throws when storage is full.
 */
export function putBlob(storage: StorageLike, hash: string, stored: string): void {
  if (storage.getItem(CAS_PREFIX + hash) !== stored) storage.setItem(CAS_PREFIX + hash, stored);
}

/** The text with this hash; null if it is missing or damaged. Reads storage at once, before any waiting. */
export async function getBlob(storage: StorageLike, hash: string): Promise<string | null> {
  const stored = storage.getItem(CAS_PREFIX + hash);
  if (stored === null) return null;
  try {
    const text = await decodeBlob(stored);
    return hashOf(text) === hash ? text : null;
  } catch {
    return null;
  }
}

/** Characters stored for a blob, key included; null if there is none. Does not check it. */
export function storedSize(storage: StorageLike, hash: string): number | null {
  const stored = storage.getItem(CAS_PREFIX + hash);
  return stored === null ? null : blobSize(stored);
}

/**
 * Delete the blobs nothing refers to. `referenced` is asked again before each
 * deletion, as another tab may have come to need one meanwhile.
 */
export function sweep(storage: StorageLike, referenced: () => ReadonlySet<string>): number {
  const known = referenced();
  const orphans: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(CAS_PREFIX) && !known.has(key.slice(CAS_PREFIX.length))) orphans.push(key);
  }
  let removed = 0;
  for (const key of orphans) {
    if (referenced().has(key.slice(CAS_PREFIX.length))) continue;
    storage.removeItem(key);
    removed++;
  }
  return removed;
}
