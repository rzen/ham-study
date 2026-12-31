// KaTeX's stylesheet with its fonts served from this site, woff2 only.
// Base.astro links it on the pages that can show formulas.
import type { APIRoute } from 'astro';
import css from 'katex/dist/katex.min.css?raw';

// Vite emits these as assets; their URLs already carry the base path.
const fonts = import.meta.glob<string>('/node_modules/katex/dist/fonts/*.woff2', { eager: true, query: '?url&no-inline', import: 'default' });

export const GET: APIRoute = () => {
  const body = css.replace(/src:url\(fonts\/([\w-]+)\.woff2\)[^}]*/g, (_, name: string) => {
    const url = fonts[`/node_modules/katex/dist/fonts/${name}.woff2`];
    if (!url) throw new Error(`KaTeX font ${name} was not found`);
    return `src:url(${url}) format("woff2")`;
  });
  if (/url\((?:fonts|"|')/.test(body)) throw new Error("KaTeX's stylesheet changed: a font is still at its original path");
  return new Response(body, { headers: { 'Content-Type': 'text/css' } });
};
