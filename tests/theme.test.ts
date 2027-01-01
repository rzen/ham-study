import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_KEY, chooseTheme, effectiveTheme } from '../src/lib/theme';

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

describe('chooseTheme', () => {
  afterEach(() => vi.unstubAllGlobals());

  const page = () => {
    const root = { dataset: {} as Record<string, string> };
    vi.stubGlobal('document', { documentElement: root });
    return root;
  };

  it('puts the choice on the page and keeps it', () => {
    const root = page();
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    chooseTheme('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(setItem).toHaveBeenCalledWith(THEME_KEY, 'dark');
  });

  it('still changes the page when storage refuses', () => {
    const root = page();
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('refused');
      },
    });
    chooseTheme('light');
    expect(root.dataset.theme).toBe('light');
  });
});
