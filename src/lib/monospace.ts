// Lines up numbers set in a fixed-width font by padding them with no-break
// spaces: CSS cannot align on a decimal point.
const SPACE = '\u00a0';

/** Pads any number of the column to the same width, with the decimal point in the same place. */
export function pointColumn(values: readonly string[]): (value: string) => string {
  const parts = values.map((v) => v.split('.'));
  const whole = Math.max(0, ...parts.map(([w]) => w!.length));
  const fraction = Math.max(0, ...parts.map(([, f]) => (f === undefined ? 0 : f.length + 1)));
  return (value) => {
    const [w, f] = value.split('.');
    return w!.padStart(whole, SPACE) + (f === undefined ? '' : `.${f}`).padEnd(fraction, SPACE);
  };
}

/** "20 m" and "70 cm": right-aligned, the numbers end and the units start in the same place. */
export const bandName = (name: string): string => name.replace(/ (c?m)$/, (_, unit: string) => SPACE + unit.padEnd(2, SPACE));
