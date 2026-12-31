import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { LIVE_URL, REPO_URL, resolveLink, siteLinks } from '../src/lib/contribute';
import { UTILITY_LINKS } from '../src/lib/links';

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const source = readFileSync(file('CONTRIBUTING.md'), 'utf8');
const prose = source.replace(/^```[\s\S]*?^```/gm, '');
const links = [...prose.matchAll(/\]\(([^)\s]+)\)|<(https?:[^>\s]+)>/g)].map((m) => (m[1] ?? m[2])!);

describe('CONTRIBUTING.md', () => {
  it('has only links that the site page can resolve', () => {
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) expect(resolveLink(link, '/base/').href, link).toMatch(/^(https:|\/base\/|#)/);
  });

  it('links to files that are in the repository', () => {
    for (const link of links.filter((l) => !/^(https?:|#)/.test(l))) expect(existsSync(file(link.split('#')[0]!)), link).toBe(true);
  });

  it('names paths that exist', () => {
    const paths = [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!).filter((t) => /^[\w.-]+\/\S*$/.test(t));
    expect(paths.length).toBeGreaterThan(5);
    // With a <placeholder> in it, only the folder before the first one can be checked.
    for (const path of paths) expect(existsSync(file(path.split('<')[0]!)), path).toBe(true);
  });

  it('names npm scripts that exist', () => {
    const scripts = [...source.matchAll(/npm (?:run ([\w:-]+)|(test))/g)].map((m) => (m[1] ?? m[2])!);
    expect(scripts.length).toBeGreaterThan(5);
    for (const script of scripts) expect(Object.keys(pkg.scripts), script).toContain(script);
  });

  it('is linked from the footer', () => {
    expect(UTILITY_LINKS.map((l) => l.href)).toContain('/contribute/');
  });
});

describe('links on /contribute/', () => {
  it('sends repository paths to GitHub', () => {
    expect(resolveLink('docs/card-photos.md')).toEqual({ href: `${REPO_URL}/blob/main/docs/card-photos.md`, external: true });
    expect(resolveLink('README.md#layout').href).toBe(`${REPO_URL}/blob/main/README.md#layout`);
    expect(resolveLink('docs/').href).toBe(`${REPO_URL}/tree/main/docs/`);
  });

  it('keeps site pages on the site, under the base', () => {
    expect(resolveLink(`${LIVE_URL}resources/`, '/x/')).toEqual({ href: '/x/resources/', external: false });
    expect(resolveLink(LIVE_URL, '/').href).toBe('/');
  });

  it('refuses a link it cannot place', () => {
    expect(() => resolveLink('/rules/')).toThrow(/cannot resolve/);
    expect(() => resolveLink('../other')).toThrow(/cannot resolve/);
  });

  it('opens other sites in a new tab', () => {
    expect(siteLinks(`<a href="LICENSE">L</a> <a href="${LIVE_URL}">H</a>`, '/')).toBe(
      `<a class="link" href="${REPO_URL}/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">L</a> <a class="link" href="/">H</a>`,
    );
  });
});
