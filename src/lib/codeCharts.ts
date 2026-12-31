// Reads the Q-signal and CW-code reference cards for their wall charts, so the
// charts hold no text of their own. Throws when a card no longer has the shape
// a chart is laid out for.
import type { CardBlock } from './cards';

export interface Signal {
  code: string;
  common: boolean;
  /** absent for a signal that is never a question */
  ask?: string;
  say: string;
  /** everyday, informal use */
  everyday?: string;
  /** "T", "G E" … */
  exam: string;
}

const decode = (html: string) =>
  html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();

/** The signals in the markup parseCardTable gives for tables/q-signals-full.html. */
export function readSignals(html: string): Signal[] {
  return [...html.matchAll(/<tr data-row="([^"]+)"([^>]*)>(.*?)<\/tr>/gs)].map(([, key, attributes, row]) => {
    const cell = (name: string) => {
      const found = new RegExp(`<t[hd][^>]*class="${name}"[^>]*>(.*?)</t[hd]>`, 's').exec(row!);
      if (!found) throw new Error(`Q signal ${key}: no "${name}" cell`);
      return found[1]!;
    };
    const plain = (html: string) => {
      if (html.includes('<')) throw new Error(`Q signal ${key}: the chart cannot show "${html}"`);
      return decode(html);
    };
    const [say = '', everyday, ...more] = cell('say').split('<br>');
    if (more.length) throw new Error(`Q signal ${key}: more than one line of everyday use`);
    const ask = plain(cell('ask'));
    return {
      code: plain(cell('name')),
      common: /class="common"/.test(attributes!),
      ...(ask === '—' ? {} : { ask }),
      say: plain(say),
      ...(everyday === undefined ? {} : { everyday: plain(everyday.replace(/^<em>(.*)<\/em>$/, '$1')) }),
      exam: plain(cell('exam')),
    };
  });
}

/** The table's own caption, which explains its marks. */
export const readCaption = (html: string) => decode(/<caption[^>]*>(.*?)<\/caption>/s.exec(html)![1]!);

type Table = Extract<CardBlock, { type: 'table' }>;

/** The four panels of the CW card. Every block of the card is used; only the pointer to the other card is left out. */
export function readCodes(blocks: readonly CardBlock[]) {
  const shape = 'text table text table text table table text text table';
  if (blocks.map((b) => b.type).join(' ') !== shape) throw new Error('cw-codes-and-phonetics: the blocks changed; update src/lib/codeCharts.ts');
  const text = (i: number) => (blocks[i] as { text: string }).text;
  const rows = (i: number, columns: number) => {
    const table = blocks[i] as Table;
    if (table.columns.length !== columns) throw new Error(`cw-codes-and-phonetics: table ${i} should have ${columns} columns`);
    return table.rows.map((r) => r.cells.map((c) => c.replace(/\*\*/g, '')));
  };
  const strengths = rows(5, 3);
  const tones = rows(6, 2);
  if (strengths.map((r) => r[0]).join() !== tones.map((r) => r[0]).join()) throw new Error('cw-codes-and-phonetics: the RST tables have different numbers');
  const letters = rows(9, 6);
  return {
    prosigns: { intro: text(0).replace(/ For Q signals see .*$/, ''), rows: rows(1, 3).map(([sent, meaning, exam]) => ({ sent: sent!, meaning: meaning!, exam: exam! })) },
    abbreviations: {
      intro: text(2),
      // "Distant stations · G E": the exam marks follow the meaning
      rows: rows(3, 2).map(([sent, meaning]) => {
        const [, words, exam = ''] = /^(.*?)(?: · ([TGE](?: [TGE])*))?$/.exec(meaning!)!;
        return { sent: sent!, meaning: words!, exam };
      }),
    },
    rst: {
      intro: text(4),
      columns: [...(blocks[5] as Table).columns, (blocks[6] as Table).columns[1]!],
      rows: strengths.map((r, i) => [...r, tones[i]![1]!]),
      note: text(7),
    },
    phonetics: {
      intro: text(8),
      rows: [0, 2, 4].flatMap((c) => letters.map((r) => ({ letter: r[c]!, word: r[c + 1]! }))).filter((r) => r.letter),
    },
  };
}
