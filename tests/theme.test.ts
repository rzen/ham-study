import { describe, expect, it } from 'vitest';
import { effectiveTheme } from '../src/lib/theme';

describe('effectiveTheme', () => {
  it('follows the system until there is a choice', () => {
    expect(effectiveTheme(undefined, true)).toBe('dark');
    expect(effectiveTheme(undefined, false)).toBe('light');
    expect(effectiveTheme('nonsense', true)).toBe('dark');
  });

  it('keeps the choice whatever the system says', () => {
    expect(effectiveTheme('light', true)).toBe('light');
    expect(effectiveTheme('dark', false)).toBe('dark');
  });
});
