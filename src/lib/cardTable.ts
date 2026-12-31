// Hand-authored card tables: a strict allowlist, applied when the site is
// built. The output is re-written from the parsed tree, so nothing that is not
// named here can reach a page. The guide is docs/card-tables.md.
import { DOMParser } from '@xmldom/xmldom';
import { hangingNumber, pointColumn, splitBand } from './monospace';

/** The only way a table gets a look: see "Card tables" in src/styles/global.css. */
export const TABLE_CLASSES: ReadonlySet<string> = new Set([
  'spine', 'name', 'lo', 'hi', 'seg-lo', 'seg-hi', 'range', 'seg', 'note',
  'hang-1', 'hang-d1', 'mono', 'shift-1', 'with-above', 'compact',
  'cont', 'divider',
  'terms', 'text', 'quiet',
  'codes', 'ask', 'say', 'exam', 'common',
]);

/** the columns of numbers */
const NUMBERS = ['lo', 'hi', 'seg-lo', 'seg-hi'];

const INLINE = ['span', 'strong', 'em', 'abbr', 'sub', 'sup', 'br'];
const TEXT = ['#text', ...INLINE];
/** element -> what may be directly inside it */
const CONTENT: Record<string, string[]> = {
  table: ['caption', 'colgroup', 'thead', 'tbody', 'tfoot'],
  colgroup: ['col'],
  thead: ['tr'],
  tbody: ['tr'],
  tfoot: ['tr'],
  tr: ['th', 'td'],
  caption: TEXT,
  th: TEXT,
  td: TEXT,
  ...Object.fromEntries(INLINE.map((tag) => [tag, TEXT])),
  col: [],
  br: [],
};
const ATTRIBUTES: Record<string, string[]> = {
  th: ['colspan', 'rowspan', 'scope'],
  td: ['colspan', 'rowspan'],
  tr: ['data-row'],
  abbr: ['title'],
};
const VALUES: Record<string, RegExp> = {
  colspan: /^[1-9]\d?$/,
  rowspan: /^[1-9]\d?$/,
  scope: /^(row|col|rowgroup|colgroup)$/,
  'data-row': /^[\w.-]+$/,
  title: /\S/,
};
/** Written out because the narrow layout's CSS grid drops the built-in roles in some browsers. */
const ROLES: Record<string, string> = { table: 'table', thead: 'rowgroup', tbody: 'rowgroup', tfoot: 'rowgroup', tr: 'row', td: 'cell' };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface XmlNode {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  childNodes: ArrayLike<XmlNode>;
  attributes?: ArrayLike<{ name: string; value: string }>;
}

const classesOf = (node: XmlNode): string[] =>
  Array.from(node.attributes ?? []).find((a) => a.name === 'class')?.value.split(/\s+/) ?? [];

export interface CardTable {
  html: string;
  /** the data-row keys, in order; neighbouring rows may share one */
  rows: string[];
}

/** The sanitized markup and row keys of table `name`. Throws on anything not allowed. */
export function parseCardTable(source: string, name: string): CardTable {
  const fail = (what: string): never => {
    throw new Error(`table ${name}: ${what}`);
  };
  if (!/^[a-z0-9-]+$/.test(name)) fail('the name must be lower-case words joined by hyphens');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[|<\?/i.test(source)) fail('no DOCTYPE, entity, CDATA or <?…?> declarations');

  let root: XmlNode | null;
  try {
    const parser = new DOMParser({
      onError: (_level: string, message: string) => {
        throw new Error(message);
      },
    });
    root = parser.parseFromString(source, 'text/xml').documentElement as unknown as XmlNode | null;
  } catch (e) {
    return fail(`not well-formed: ${(e as Error).message.split('\n')[0]}`);
  }
  if (root?.nodeName !== 'table') return fail('the root element must be <table>');

  const rows: string[] = [];
  let caption = false;
  /** headings of the text columns of a `terms` table */
  const headings: string[] = [];
  let terms = false;
  let mono = false;
  /** in a `mono` table, how to pad the numbers of each column, for this tbody */
  let points = new Map<string, (value: string) => string>();
  const pointsOf = new Map<XmlNode, typeof points>();
  /** what the note column holds, when its heading says more than "Notes" */
  let noteHeading = '';

  const write = (node: XmlNode): string => {
    const tag = node.nodeName;
    const given = new Map(Array.from(node.attributes ?? []).map((a) => [a.name, a.value]));
    // data-row comes first, where markRow looks for it
    let attributes = '';
    for (const [key, value] of [...given].sort(([a], [b]) => Number(b === 'data-row') - Number(a === 'data-row'))) {
      if (key === 'class') {
        for (const c of value.split(/\s+/).filter(Boolean)) if (!TABLE_CLASSES.has(c)) fail(`unknown class "${c}"`);
      } else if (!ATTRIBUTES[tag]?.includes(key)) fail(`attribute "${key}" is not allowed on <${tag}>`);
      else if (!VALUES[key]!.test(value)) fail(`${key}="${value}" is not allowed on <${tag}>`);
      attributes += ` ${key}="${escape(value)}"`;
    }
    const scope = given.get('scope');
    if (tag === 'th' && !scope) fail('every <th> needs a scope');
    const role = tag === 'th' ? (scope!.startsWith('col') ? 'columnheader' : 'rowheader') : ROLES[tag];
    if (role) attributes += ` role="${role}"`;

    const classes = given.get('class')?.split(/\s+/) ?? [];
    if (tag === 'table') {
      terms = classes.includes('terms');
      mono = classes.includes('mono');
      if (mono) {
        const groups: XmlNode[][] = [];
        for (const body of Array.from(node.childNodes).filter((n) => n.nodeName === 'tbody' && !classesOf(n).includes('divider'))) {
          if (classesOf(body).includes('with-above') && groups.length) groups.at(-1)!.push(body);
          else groups.push([body]);
        }
        for (const bodies of groups) {
          const cells = bodies.flatMap((body) => Array.from(body.childNodes).flatMap((row) => Array.from(row.childNodes))).filter((n) => n.nodeName === 'td');
          const having = (...wanted: string[]) =>
            cells
              .filter((td) => wanted.every((c) => classesOf(td).includes(c)))
              .map((td) => (td as XmlNode & { textContent: string }).textContent.trim());
          const own = new Map(NUMBERS.map((column) => [column, pointColumn(having(column), having(column, 'shift-1'))]));
          for (const body of bodies) pointsOf.set(body, own);
        }
      }
    }
    if (tag === 'tbody') points = pointsOf.get(node) ?? points;

    const key = given.get('data-row');
    if (key && key !== rows.at(-1)) {
      if (rows.includes(key)) fail(`rows with data-row="${key}" must follow one another`);
      rows.push(key);
    }

    let inner = '';
    let column = 0;
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 8) continue;
      if (child.nodeType !== 1 && child.nodeType !== 3) fail(`unexpected content in <${tag}>`);
      const text = child.nodeType === 3 ? (child.nodeValue ?? '') : '';
      if (child.nodeType === 3 && !text.trim() && !CONTENT[tag]!.includes('#text')) continue;
      if (!Object.hasOwn(CONTENT, child.nodeName) && child.nodeType === 1) fail(`<${child.nodeName}> is not allowed`);
      if (!CONTENT[tag]!.includes(child.nodeName))
        fail(child.nodeType === 3 ? `stray text in <${tag}>: "${text.trim().slice(0, 30)}"` : `<${child.nodeName}> does not belong in <${tag}>`);
      if (child.nodeName === 'caption') caption = true;
      if (child.nodeType === 3) inner += escape(text.replace(/\s+/g, ' '));
      else if (terms && tag === 'tr' && child.nodeName === 'td') {
        // Stacked, a cell stands beside its column's heading; a merged one has none.
        const own = Array.from(child.attributes ?? []);
        const span = Number(own.find((a) => a.name === 'colspan')?.value ?? 1);
        const isText = own.some((a) => a.name === 'class' && a.value.split(/\s+/).includes('text'));
        const label = isText && span === 1 && headings.length > 1 ? headings[column] : undefined;
        if (isText) column += span;
        const cell = write(child);
        inner += label ? cell.replace('>', ` data-label="${escape(label)}"><span>`).replace(/<\/td>$/, '</span></td>') : cell;
      } else inner += write(child);
    }
    if (tag === 'col' || tag === 'br') return `<${tag}${attributes}>`;
    if (tag === 'th' || tag === 'td') inner = inner.trim();
    if (mono && tag === 'td') {
      const column = NUMBERS.find((c) => classes.includes(c));
      if (column) {
        if (!/^\d+(\.\d+)?$/.test(inner)) fail(`"${inner}" in a ${column} cell of a mono table is not a number`);
        inner = points.get(column)!(inner);
      }
    }
    if (mono && tag === 'th' && scope === 'row') {
      inner = `${hangingNumber(inner)}<span class="sr-only"> ${splitBand(inner).unit}</span>`;
    }
    if (tag === 'th' && scope === 'col') {
      const heading = (node as XmlNode & { textContent: string }).textContent.replace(/\s+/g, ' ').trim();
      if (classes.includes('text')) headings.push(heading);
      if (classes.includes('note') && !/^notes?$/i.test(heading)) noteHeading = heading;
    }
    // The heading is out of sight once notes move under their rows.
    if (tag === 'td' && classes.includes('note') && inner && noteHeading) attributes += ` data-label="${escape(noteHeading)}"`;
    return `<${tag}${attributes}>${inner}</${tag}>`;
  };

  const html = write(root);
  if (!caption) fail('a <caption> is required');
  return { html, rows };
}
