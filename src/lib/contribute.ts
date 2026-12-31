// /contribute/ is CONTRIBUTING.md rendered by Astro. GitHub reads the same file,
// so it holds links that work there; here they are turned into the site's.
import { withBase } from './url';

export const REPO_URL = 'https://github.com/rzen/ham-study';
/** How CONTRIBUTING.md writes a link to a page of this site. */
export const LIVE_URL = 'https://rzen.github.io/ham-study/';

/**
 * Where a link in CONTRIBUTING.md goes from the site page: a live site address
 * becomes a base-aware internal link, a path in the repository its GitHub page.
 */
export function resolveLink(href: string, base?: string): { href: string; external: boolean } {
  if (href.startsWith('#')) return { href, external: false };
  if (href.startsWith(LIVE_URL)) return { href: withBase(`/${href.slice(LIVE_URL.length)}`, base), external: false };
  if (/^(https?|mailto):/.test(href)) return { href, external: true };
  const root = `${REPO_URL}/blob/main/`;
  const url = new URL(href, root).href;
  if (href.startsWith('/') || !url.startsWith(root)) throw new Error(`CONTRIBUTING.md: cannot resolve the link "${href}"`);
  return { href: url.endsWith('/') ? url.replace('/blob/', '/tree/') : url, external: true };
}

/** The rendered Markdown with its links resolved and styled like the rest of the site. */
export function siteLinks(html: string, base?: string): string {
  return html.replace(/<a href="([^"]*)"/g, (_, target: string) => {
    const { href, external } = resolveLink(target, base);
    return `<a class="link" href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}`;
  });
}
