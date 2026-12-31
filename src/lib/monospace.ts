// Lines up numbers set in a fixed-width font by padding them with no-break
// spaces: CSS cannot align on a decimal point.
const SPACE = '\u00a0';

/**
 * Pads the numbers of one group of a column to the same width, with the decimal
 * point in the same place.
 *
 * `shifted` numbers are a deliberate exception, made for 60 m (5.3515): the one
 * band with a fourth decimal would push every other row of HF aside. They do
 * not count towards the width, and end where the others end, so their point is
 * one place to the left of the others.
 */
export function pointColumn(values: readonly string[], shifted: readonly string[] = []): (value: string) => string {
  const parts = values.filter((v) => !shifted.includes(v)).map((v) => v.split('.'));
  const whole = Math.max(0, ...parts.map(([w]) => w!.length));
  const fraction = Math.max(0, ...parts.map(([, f]) => (f === undefined ? 0 : f.length + 1)));
  return (value) => {
    if (shifted.includes(value)) return value.padStart(whole + fraction, SPACE);
    const [w, f] = value.split('.');
    return w!.padStart(whole, SPACE) + (f === undefined ? '' : `.${f}`).padEnd(fraction, SPACE);
  };
}

export interface GroupedRange { group: string; low: string; high: string; shifted?: boolean }

/**
 * A column of ranges. The points line up within a group (a part of the
 * spectrum), not across groups; the low numbers
 * of every group end, and the high ones start, in one place down the column.
 */
export function rangeColumn(ranges: readonly GroupedRange[]): (range: GroupedRange) => { low: string; high: string } {
  const points = new Map([...new Set(ranges.map((r) => r.group))].map((group) => {
    const own = ranges.filter((r) => r.group === group);
    const side = (key: 'low' | 'high') => pointColumn(own.map((r) => r[key]), own.filter((r) => r.shifted).map((r) => r[key]));
    return [group, { low: side('low'), high: side('high') }] as const;
  }));
  const widest = Math.max(0, ...ranges.map((r) => points.get(r.group)!.low(r.low).length));
  return ({ group, low, high }) => {
    const point = points.get(group)!;
    return { low: point.low(low).padStart(widest, SPACE), high: point.high(high) };
  };
}

/** "70 cm" -> 70 and cm. Tables show the number; a line across them says where the unit changes. */
export function splitBand(name: string): { number: string; unit: string } {
  const [, number, unit] = /^([\d.]+) ([cm]?m)$/.exec(name) ?? [];
  if (!number) throw new Error(`"${name}" is not a band`);
  return { number, unit: unit! };
}

/** How many characters before the common edge the whole part of a decimal band number ends. */
export const DECIMAL_INSET = 2;

/**
 * The number of a band, as HTML for a right-aligned cell in a fixed-width font.
 * Every whole number ends on one edge down the column, under the end of "Band".
 * A number with decimals is the exception: its whole part ends DECIMAL_INSET
 * characters before the edge, so 1.25 hangs out one character past it and 1.2
 * ends on it. The overflow checks of the charts and cards know the class of what
 * hangs out, and see that it stays clear of the next cell.
 */
export function hangingNumber(name: string): string {
  const { number } = splitBand(name);
  const [whole, fraction] = number.split('.');
  const past = fraction === undefined ? 0 : fraction.length + 1 - DECIMAL_INSET;
  return past > 0 ? `${whole}<span class="hang" style="margin-right:-${past}ch">.${fraction}</span>` : number;
}
