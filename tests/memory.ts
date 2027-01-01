import type { StorageLike } from '../src/lib/cas';

export interface Memory extends StorageLike {
  data: Map<string, string>;
  /** keys written or removed, in order */
  log: string[];
  /** room for this many characters of keys and values */
  quota: number;
  /** changes left before the page "dies": every later one throws */
  life: number;
}

/** A stand-in for localStorage. */
export function memory(initial: Record<string, string> = {}, quota = Infinity): Memory {
  const data = new Map(Object.entries(initial));
  const change = (key: string) => {
    if (m.life-- <= 0) throw new Error('died');
    m.log.push(key);
  };
  const m: Memory = {
    data,
    log: [],
    quota,
    life: Infinity,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      const others = [...data].reduce((n, [key, value]) => n + (key === k ? 0 : key.length + value.length), 0);
      if (others + k.length + v.length > m.quota) throw new Error('QuotaExceededError');
      change(k);
      data.set(k, v);
    },
    removeItem: (k) => {
      change(k);
      data.delete(k);
    },
  };
  return m;
}

/** Storage that can be read but never written. */
export function readOnly(initial: Record<string, string> = {}): Memory {
  const m = memory(initial);
  m.life = 0;
  return m;
}

export const used = (m: Memory) => [...m.data].reduce((n, [k, v]) => n + k.length + v.length, 0);
export const keysOf = (m: Memory, prefix: string) => [...m.data.keys()].filter((k) => k.startsWith(prefix)).sort();
