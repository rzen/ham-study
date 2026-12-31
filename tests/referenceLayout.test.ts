import { describe, expect, it } from 'vitest';
import { effectiveReferenceLayout, fullRows } from '../src/lib/referenceLayout';
import type { ServedBlock } from '../src/lib/types';

describe('reference layout', () => {
  it('is below unless beside was chosen', () => {
    expect(effectiveReferenceLayout('beside')).toBe('beside');
    for (const other of ['below', 'nonsense', null]) expect(effectiveReferenceLayout(other)).toBe('below');
  });

  it('gives wide cards a full row and pairs neighbouring narrow ones', () => {
    const wide: { blocks: ServedBlock[] } = { blocks: [{ type: 'html', name: 'x', html: '' }] };
    const narrow: { blocks: ServedBlock[] } = { blocks: [{ type: 'text', text: 'x' }] };
    expect(fullRows([])).toEqual([]);
    expect(fullRows([narrow])).toEqual([true]);
    expect(fullRows([narrow, narrow])).toEqual([false, false]);
    expect(fullRows([narrow, narrow, narrow])).toEqual([false, false, true]);
    expect(fullRows([narrow, wide, narrow])).toEqual([true, true, true]);
    expect(fullRows([wide, narrow, narrow])).toEqual([true, false, false]);
  });
});
