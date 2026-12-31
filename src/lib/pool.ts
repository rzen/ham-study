import type { ExplanationSource, Group, Pool, Subelement } from './types';

/** "E1A: Operating standards", or just "E1A" while the title is empty. */
export const label = (item: { id: string; title: string }) =>
  item.title ? `${item.id}: ${item.title}` : item.id;

export interface Place { subelement: Subelement; group: Group }

/** The subelement and group a question's group id belongs to. */
export function placeOf(subelements: readonly Subelement[], groupId: string): Place | undefined {
  for (const subelement of subelements) {
    const group = subelement.groups.find((g) => g.id === groupId);
    if (group) return { subelement, group };
  }
  return undefined;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/** "2026-02-19" -> "February 19, 2026" */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${d}, ${y}`;
}

export const editionLine = (pool: Pick<Pool, 'edition' | 'validThrough'>): string =>
  `${pool.edition.replace('-', '–')} pool, valid through ${longDate(pool.validThrough)}`;

/**
 * Merge explanation files ({ questionId: { why, tip?, refs? } }) keyed by path.
 * Throws on a malformed entry; ignores ids the pool does not have.
 */
export function mergeExplanations(
  pool: Pool,
  files: Record<string, unknown>,
): Record<string, ExplanationSource> {
  const known = new Set(pool.questions.map((q) => q.id));
  const out: Record<string, ExplanationSource> = {};
  for (const [path, file] of Object.entries(files)) {
    if (typeof file !== 'object' || file === null || Array.isArray(file))
      throw new Error(`${path}: expected an object keyed by question id`);
    for (const [id, entry] of Object.entries(file as Record<string, unknown>)) {
      const { why, tip, refs } = (entry ?? {}) as Record<string, unknown>;
      if (typeof why !== 'string' || !why.trim()) throw new Error(`${path}: ${id} needs a "why" string`);
      if (tip !== undefined && typeof tip !== 'string') throw new Error(`${path}: ${id} "tip" must be a string`);
      if (refs !== undefined && !(Array.isArray(refs) && refs.every((r) => typeof r === 'string')))
        throw new Error(`${path}: ${id} "refs" must be a list of strings`);
      if (!known.has(id)) {
        console.warn(`${path}: ${id} is not in the ${pool.pool} pool; ignored`);
        continue;
      }
      out[id] = { why, ...(tip ? { tip } : {}), ...(refs ? { refs: refs as string[] } : {}) };
    }
  }
  return out;
}
