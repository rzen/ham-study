// The printable wall charts: /charts/. Their data is in src/data/charts/.
import bandsJson from '../data/charts/bands.json';
import type { PoolId } from './types';

export type Part = 'LF' | 'MF' | 'HF' | 'VHF' | 'UHF' | 'SHF' | 'EHF';
export type License = 'extra' | 'general' | 'technician';
export const LICENSE_NAMES: Record<License, string> = { technician: 'Technician', general: 'General', extra: 'Amateur Extra' };

/** What may be sent on a segment. CW is allowed in all of them but `dataonly`. */
export type Kind = 'cw' | 'data' | 'phone' | 'ssb' | 'noimage' | 'dataonly' | 'all';

export interface Segment { kind: Kind; low: string; high: string }

export interface Band {
  band: string;
  part: Part;
  unit: 'kHz' | 'MHz';
  low: string;
  high: string;
  use: Record<License, Segment[]>;
  /** 60 m: its extra decimal is left out of the alignment of its group, see pointColumn() */
  shifted?: boolean;
  /** 60 m: center frequencies of the channels outside the segment */
  channels?: string[];
  power: string;
  /** 60 m: the limit on the channels */
  channelPower?: string;
  /** a class with a lower limit than `power` */
  classPower?: Partial<Record<License, string>>;
  /** on every chart, but for 60 m only on the full map, which has the channels on the same line */
  note?: string;
  /** only on the charts of one class, which have more room; `for` when not every class needs it */
  classNotes?: { text: string; for?: License[] }[];
  /** 60 m: goes with the channels, on the charts of one class */
  channelNote?: string;
}

export interface BandChart {
  region: string;
  bands: Band[];
  higher: { unit: 'GHz'; above: string; bands: { band: string; low: string; high: string; power?: string }[] };
}

export const bandChart = bandsJson as BandChart;

/** The group whose frequencies a band lines up with: its part of the spectrum, but VHF and UHF go together. */
export const alignment = (part: Part): string => (part === 'UHF' ? 'VHF' : part);

/** "1.5 kW PEP" -> its parts, for lining up a column of them. */
export function powerParts(power: string): { number: string; unit: string; kind: string } {
  const [, number, unit, kind] = /^(\d{1,3}(?:\.\d{1,2})?) (k?W) (PEP|ERP|EIRP)$/.exec(power) ?? [];
  if (!number) throw new Error(`"${power}" is not a power limit`);
  return { number, unit: unit!, kind: kind! };
}

/** A line on the band map of one class. */
export interface ClassRow {
  band: string;
  part: Part;
  /** empty on the line of the 60 m channels */
  segments: Segment[];
  shifted?: boolean;
  channels?: string[];
  power: string;
  notes: string[];
}

/** What one class may use: its own segments and limits, without the bands it has no part of. */
export function classRows(license: License): ClassRow[] {
  return bandChart.bands.filter((b) => b.use[license].length).flatMap((b) => {
    const { band, part } = b;
    const notes = (b.classNotes ?? []).filter((n) => !n.for || n.for.includes(license)).map((n) => n.text);
    if (b.note && !b.channels) notes.push(b.note);
    const row: ClassRow = { band, part, segments: b.use[license], power: b.classPower?.[license] ?? b.power, notes };
    if (b.shifted) row.shifted = true;
    if (!b.channels) return [row];
    return [row, { band, part, segments: [], channels: b.channels, power: b.channelPower!, notes: b.channelNote ? [b.channelNote] : [] }];
  });
}

/** A tested fact about one place in the spectrum; neither range nor `freq` means the whole band. */
export interface ExamRow {
  /** a band ("20 m") or a part of the spectrum ("VHF") */
  band?: string;
  low?: string;
  high?: string;
  freq?: string;
  /** how a row with only `low` or only `high` reads */
  edge?: Edge;
  unit?: 'kHz' | 'MHz' | 'GHz';
  fact: string;
  questions: string[];
}
type Edge = 'above' | 'below' | 'upTo';

export interface ExamChart {
  pool: PoolId;
  /** in frequency order */
  rows: ExamRow[];
  /** facts the pool asks about several bands at once */
  across: { bands: string; fact: string; questions: string[] }[];
}

export const PARTS: { part: Part; name: string; range: string; from: number; to: number }[] = [
  { part: 'LF', name: 'low frequency', range: '30–300 kHz', from: 0.03, to: 0.3 },
  { part: 'MF', name: 'medium frequency', range: '300–3000 kHz', from: 0.3, to: 3 },
  { part: 'HF', name: 'high frequency', range: '3–30 MHz', from: 3, to: 30 },
  { part: 'VHF', name: 'very high frequency', range: '30–300 MHz', from: 30, to: 300 },
  { part: 'UHF', name: 'ultra high frequency', range: '300–3000 MHz', from: 300, to: 3000 },
  { part: 'SHF', name: 'super high frequency', range: '3–30 GHz', from: 3000, to: 30000 },
  { part: 'EHF', name: 'extremely high frequency', range: '30–300 GHz', from: 30000, to: 300000 },
];

const LENGTHS = [['km', 1000], ['m', 1], ['cm', 0.01], ['mm', 0.001]] as const;

/** The wavelengths of a part of the spectrum, long to short as its frequencies go low to high:
    "100–10 m". In the largest unit that makes both ends whole numbers. */
export function wavelengths({ from, to }: { from: number; to: number }): string {
  const [long, short] = [300 / from, 300 / to]; // meters, from MHz
  const [unit, size] = LENGTHS.find(([, m]) => short / m > 0.999)!;
  return `${Math.round(long / size)}–${Math.round(short / size)} ${unit}`;
}

const PER_MHZ = { kHz: 0.001, MHz: 1, GHz: 1000 };

/** The bands above UHF, by the part of the spectrum their frequencies are in. */
export const higherParts = () =>
  runs(bandChart.higher.bands, (b) => PARTS.find((p) => Number(b.low) * PER_MHZ.GHz >= p.from && Number(b.high) * PER_MHZ.GHz <= p.to)!)
    .map(({ key, items }) => ({ ...key, bands: items }));

/** Where a row sits in the spectrum, in MHz. "Below 30" sits just under 30. */
export function position(row: ExamRow): number {
  const own = row.low ?? row.freq ?? row.high;
  if (own !== undefined) return Number(own) * PER_MHZ[row.unit!] - (row.low ?? row.freq ? 0 : 1e-6);
  const band = bandChart.bands.find((b) => b.band === row.band);
  if (!band) throw new Error(`"${row.band}" is not a band`);
  return Number(band.low) * PER_MHZ[band.unit];
}

export function partOf(row: ExamRow): Part {
  const mhz = position(row);
  return PARTS.find((p) => mhz >= p.from && mhz < p.to)!.part;
}

const EDGE: Record<Edge, string> = { above: 'Above', below: 'Below', upTo: 'Up to' };

/** The frequency of a row that is not a low–high pair. The table is in kHz above 3000 kHz, MHz below; anything else says its unit. Undefined for the whole band. */
export function frequencyLabel(row: ExamRow): string | undefined {
  const value = row.freq ?? row.low ?? row.high;
  if (value === undefined) return undefined;
  const unit = row.unit === 'GHz' || row.edge ? ` ${row.unit}` : '';
  return `${row.edge ? `${EDGE[row.edge]} ` : ''}${value}${unit}`;
}

/** Split into runs of neighbours with the same key. */
export function runs<T, K>(items: readonly T[], key: (item: T) => K): { key: K; items: T[] }[] {
  const out: { key: K; items: T[] }[] = [];
  for (const item of items) {
    const k = key(item);
    const last = out.at(-1);
    if (last && last.key === k) last.items.push(item);
    else out.push({ key: k, items: [item] });
  }
  return out;
}
