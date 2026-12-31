import { describe, expect, it } from 'vitest';
import { withBase } from '../src/lib/url';

describe('withBase', () => {
  it('leaves paths alone at the root', () => {
    expect(withBase('/', '/')).toBe('/');
    expect(withBase('/rules/97.307/#p-f-1', '/')).toBe('/rules/97.307/#p-f-1');
  });

  it('prefixes a project base, with or without its trailing slash', () => {
    for (const base of ['/ham-study', '/ham-study/']) {
      expect(withBase('/', base)).toBe('/ham-study/');
      expect(withBase('/extra/?q=E1A01', base)).toBe('/ham-study/extra/?q=E1A01');
      expect(withBase('/figures/extra/e5-1.png', base)).toBe('/ham-study/figures/extra/e5-1.png');
    }
  });

  it('never touches what is not a root path', () => {
    for (const path of ['https://ecfr.gov/', '//example.org/x', '?q=E1A01', '#top', 'data:,x'])
      expect(withBase(path, '/ham-study/')).toBe(path);
  });
});
