// The one place that knows where the site is served from. GitHub Pages puts a
// project site under "/<repo>/", so no page may link to a bare root path.

/**
 * Prefix a root-relative path ("/rules/") with the base path. Anything else
 * (external URL, "?query", "#anchor", "data:") is returned unchanged.
 */
export function withBase(path: string, base: string = import.meta.env.BASE_URL): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  return base.replace(/\/+$/, '') + path;
}
