// Verify that a built site stays inside its base path and links only to files
// that exist.
//
//   npm run check:links            build under /ham-study/ into a temp dir, then check
//   npm run check:links -- dist    check an existing build made with BASE_PATH
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const given = process.argv[2];
const basePath = process.env.BASE_PATH ?? (given ? '' : '/ham-study');
const base = basePath.replace(/\/+$/, '') + '/';
const dir = given ? resolve(given) : mkdtempSync(join(tmpdir(), 'ham-links-'));

if (!given) {
  execFileSync(process.execPath, [join(root, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', dir], {
    cwd: root,
    env: { ...process.env, BASE_PATH: basePath },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

const files = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((f) => statSync(join(dir, f)).isFile());
const unescape = (s) =>
  s.replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#38;/g, '&').replace(/&amp;/g, '&');

const problems = [];
const counts = { html: 0, data: 0, css: 0, checked: 0, external: 0, local: 0 };

const ids = new Map();
function idsIn(file) {
  if (!ids.has(file)) {
    const html = readFileSync(file, 'utf8');
    ids.set(file, new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => unescape(m[1]))));
  }
  return ids.get(file);
}

/** `from` is the URL path of the page that holds the link, for relative links. */
function check(url, from, where) {
  if (/^(https?:|mailto:|data:)/.test(url) || url.startsWith('//')) return void counts.external++;
  // "?ui=bar" and "#top" stay on the current page
  if (url.startsWith('?') || url.startsWith('#')) return void counts.local++;
  counts.checked++;
  const bad = (why) => problems.push(`${where}: ${url} (${why})`);
  if (!url.startsWith('/')) return bad('relative link');
  const { pathname, hash } = new URL(url, `http://x${from}`);
  if (!pathname.startsWith(base)) return bad(`outside ${base}`);
  let target = join(dir, decodeURIComponent(pathname.slice(base.length)));
  if (pathname.endsWith('/')) target = join(target, 'index.html');
  else if (existsSync(target) && statSync(target).isDirectory()) return bad('directory without a trailing slash');
  if (!existsSync(target)) return bad('no such file');
  if (hash && target.endsWith('.html') && !idsIn(target).has(decodeURIComponent(hash.slice(1))))
    bad('no such anchor');
}

/** Every "href" and "src" in a JSON value, however deep. */
function walk(value, visit) {
  if (Array.isArray(value)) value.forEach((v) => walk(v, visit));
  else if (value && typeof value === 'object')
    for (const [key, v] of Object.entries(value)) {
      if ((key === 'href' || key === 'src') && typeof v === 'string') visit(v);
      else walk(v, visit);
    }
}

for (const file of files) {
  const path = join(dir, file);
  const where = relative(dir, path);
  const from = base + where.replace(/index\.html$/, '');
  if (file.endsWith('.html')) {
    counts.html++;
    const html = readFileSync(path, 'utf8').replace(/<script\b([^>]*)>[\s\S]*?<\/script>/g, '<script$1></script>');
    for (const [, url] of html.matchAll(/\s(?:href|src|component-url|renderer-url|before-hydration-url)="([^"]*)"/g))
      check(unescape(url), from, where);
    // island props carry links and images that only appear once the island renders
    for (const [, props] of html.matchAll(/\sprops="([^"]*)"/g))
      for (const [, url] of unescape(props).matchAll(/"(?:href|src|source|licenseUrl)":\[0,"([^"]*)"\]/g)) check(url, from, where);
  } else if (/^data[/\\].*\.json$/.test(file)) {
    counts.data++;
    walk(JSON.parse(readFileSync(path, 'utf8')), (url) => check(url, from, where));
  } else if (file.endsWith('.css')) {
    counts.css++;
    for (const [, url] of readFileSync(path, 'utf8').matchAll(/url\(\s*["']?([^"')]+)/g)) check(url, from, where);
  }
}

if (!given) rmSync(dir, { recursive: true, force: true });

const unique = [...new Set(problems)];
console.log(
  `base ${base}: ${counts.html} pages, ${counts.data} data files, ${counts.css} stylesheets; ` +
    `${counts.checked} internal links checked, ${counts.local} same-page, ${counts.external} external; ` +
    `${problems.length} problems`,
);
if (!counts.html || !counts.data) unique.push('nothing to check: is this a built site?');
if (unique.length) {
  console.error(unique.slice(0, 40).join('\n'));
  process.exit(1);
}
