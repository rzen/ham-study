// Reference cards: reusable background shown with explanations. Cards are shared
// between pools; each pool says which questions show which card.

export type CardBlock =
  | { type: 'table'; columns: string[]; rows: { key?: string; cells: string[] }[] }
  | { type: 'formulas'; items: FormulaItem[] }
  | { type: 'list'; items: { term: string; text: string }[] }
  | { type: 'text'; text: string }
  /** a drawing, src/data/cards/figures/<name>.svg; see docs/card-figures.md */
  | { type: 'figure'; name: string; alt: string; caption?: string }
  /** a hand-written table, src/data/cards/tables/<name>.html; see docs/card-tables.md */
  | { type: 'html'; name: string }
  /** photographs, src/data/cards/photos/; see docs/card-photos.md */
  | { type: 'photos'; items: PhotoItem[]; caption?: string };

/** `tex` is `expr` in LaTeX and is shown in its place; `expr` stays, for searching. `label` may hold $maths$. See docs/explanation-math.md */
export interface FormulaItem { expr: string; label: string; tex?: string }

/** `image` names an entry in photos/credits.json; `row` is a table row of the same card */
export interface PhotoItem { image: string; label: string; row?: string }

/** An illustration a card should have and does not yet. `what` is a short noun phrase. */
export interface WantedIllustration { kind: 'photo' | 'drawing'; what: string }

export interface CardSource { label: string; cite?: string; url?: string }

export interface CardFile {
  id: string;
  title: string;
  summary: string;
  blocks: CardBlock[];
  sources: CardSource[];
  wanted?: WantedIllustration[];
}

export interface CardRef { card: string; row?: string }
/** question id -> cards, as written in attach/<pool>.json */
export type AttachFile = Record<string, (string | CardRef)[]>;

export const toRef = (entry: string | CardRef): CardRef => (typeof entry === 'string' ? { card: entry } : entry);

const PHOTO_NAME = /^[a-z0-9-]+$/;

/** The data-row keys of tables/<name>.html; throws if there is no such file. */
export type TableRows = (name: string) => readonly string[];

/** Every key a question can highlight. `html` blocks hold theirs in their own file, which `tableRows` reads. */
export const rowKeys = (card: CardFile, tableRows: TableRows = () => []): string[] =>
  card.blocks.flatMap((b) => {
    if (b.type === 'html') return [...tableRows(b.name)];
    return b.type === 'table' ? b.rows.flatMap((r) => (r.key ? [r.key] : [])) : [];
  });

/**
 * Throws, naming the file, unless the value is a well-formed card. Without
 * `tableRows` the contents of `html` blocks are not looked at.
 */
export function validateCard(value: unknown, path: string, tableRows?: TableRows): CardFile {
  const fail = (what: string): never => {
    throw new Error(`${path}: ${what}`);
  };
  const object = (v: unknown, what: string) =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${what} must be an object`);
  const string = (v: unknown, what: string, empty = false): string =>
    typeof v === 'string' && (empty || v.trim()) ? v : fail(`${what} must be a string`);
  const list = (v: unknown, what: string): unknown[] => (Array.isArray(v) && v.length ? v : fail(`${what} must be a non-empty list`));

  const card = object(value, 'card');
  const id = string(card.id, 'id');
  if (!/^[a-z0-9-]+$/.test(id)) fail('id must be lower-case words joined by hyphens');
  string(card.title, 'title');
  string(card.summary, 'summary');

  const keys = new Set<string>();
  // checked after the blocks, since a table may follow the photos
  let unread = false;
  const photoRows: { row: string; at: string }[] = [];
  const addKey = (key: string) => {
    if (keys.has(key)) fail(`row key "${key}" is used twice`);
    keys.add(key);
  };
  list(card.blocks, 'blocks').forEach((raw, i) => {
    const at = `blocks[${i}]`;
    const b = object(raw, at);
    switch (b.type) {
      case 'table': {
        const columns = list(b.columns, `${at}.columns`);
        columns.forEach((c) => string(c, `${at} column`));
        list(b.rows, `${at}.rows`).forEach((r, n) => {
          const row = object(r, `${at}.rows[${n}]`);
          const cells = list(row.cells, `${at}.rows[${n}].cells`);
          if (cells.length !== columns.length) fail(`${at}.rows[${n}] needs ${columns.length} cells`);
          cells.forEach((c) => string(c, `${at}.rows[${n}] cell`, true));
          if (row.key === undefined) return;
          addKey(string(row.key, `${at}.rows[${n}].key`));
        });
        break;
      }
      case 'formulas':
      case 'list': {
        const fields = b.type === 'list' ? ['term', 'text'] : ['expr', 'label'];
        list(b.items, `${at}.items`).forEach((item) => {
          const o = object(item, `${at} item`);
          for (const field of fields) string(o[field], `${at}.${field}`);
          if (b.type === 'formulas' && o.tex !== undefined) string(o.tex, `${at}.tex`);
        });
        break;
      }
      case 'text':
        string(b.text, `${at}.text`);
        break;
      case 'figure':
        if (!/^[a-z0-9-]+$/.test(string(b.name, `${at}.name`))) fail(`${at}.name must be lower-case words joined by hyphens`);
        string(b.alt, `${at}.alt`);
        if (b.caption !== undefined) string(b.caption, `${at}.caption`);
        break;
      case 'html': {
        const name = string(b.name, `${at}.name`);
        if (!/^[a-z0-9-]+$/.test(name)) fail(`${at}.name must be lower-case words joined by hyphens`);
        if (tableRows) tableRows(name).forEach(addKey);
        else unread = true;
        break;
      }
      case 'photos': {
        const items = list(b.items, `${at}.items`);
        if (items.length > 6) fail(`${at}.items takes at most 6 photos`);
        items.forEach((item, n) => {
          const o = object(item, `${at}.items[${n}]`);
          if (!PHOTO_NAME.test(string(o.image, `${at}.items[${n}].image`)))
            fail(`${at}.items[${n}].image must be lower-case words joined by hyphens`);
          string(o.label, `${at}.items[${n}].label`);
          if (o.row !== undefined) photoRows.push({ row: string(o.row, `${at}.items[${n}].row`), at: `${at}.items[${n}]` });
        });
        if (b.caption !== undefined) string(b.caption, `${at}.caption`);
        break;
      }
      default:
        fail(`${at} has unknown type "${String(b.type)}"`);
    }
  });

  for (const { row, at } of photoRows) if (!keys.has(row) && !unread) fail(`${at}.row "${row}" is not a row key of this card`);

  if (card.wanted !== undefined) {
    list(card.wanted, 'wanted').forEach((raw, i) => {
      const w = object(raw, `wanted[${i}]`);
      if (w.kind !== 'photo' && w.kind !== 'drawing') fail(`wanted[${i}].kind must be "photo" or "drawing"`);
      if (string(w.what, `wanted[${i}].what`).trim().endsWith('.')) fail(`wanted[${i}].what takes no trailing period`);
    });
  }

  if (!Array.isArray(card.sources)) fail('sources must be a list');
  (card.sources as unknown[]).forEach((raw, i) => {
    const s = object(raw, `sources[${i}]`);
    string(s.label, `sources[${i}].label`);
    if ((s.cite === undefined) === (s.url === undefined)) fail(`sources[${i}] needs exactly one of "cite" or "url"`);
    if (s.cite !== undefined) string(s.cite, `sources[${i}].cite`);
    else if (!string(s.url, `sources[${i}].url`).startsWith('https://')) fail(`sources[${i}].url must be https`);
  });
  return value as CardFile;
}

/**
 * Attachments for one pool from the catalog, in catalog order. Row highlights
 * are hand-written in the existing file and carried over.
 */
export function buildAttach(
  catalog: { cards: { id: string; questions: string[] }[] },
  questionIds: readonly string[],
  existing: AttachFile = {},
): AttachFile {
  const out: AttachFile = {};
  for (const id of questionIds) {
    const rows = new Map((existing[id] ?? []).map(toRef).map((r) => [r.card, r.row]));
    const entries = catalog.cards
      .filter((c) => c.questions.includes(id))
      .map((c) => (rows.get(c.id) ? { card: c.id, row: rows.get(c.id)! } : c.id));
    if (entries.length) out[id] = entries;
  }
  return out;
}
