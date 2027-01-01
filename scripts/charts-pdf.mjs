// Print the wall charts and the glossary to PDF.
//
//   npm run charts:pdf                  build the site, then print every chart
//   npm run charts:pdf -- --dist <dir>  print from an existing build (made without BASE_PATH)
//   npm run charts:pdf -- --only glossary   only the glossary's PDFs (or --only charts)
//
// Writes public/charts/*.pdf, which are committed: the deploy workflow has no
// Chrome. Fails, and leaves the old files alone, if anything does not fit its
// sheet or a PDF does not have the expected number of pages (but see MAY_SPILL
// in src/lib/chartList.ts).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHARTS, GLOSSARY_PDFS, MAY_SPILL } from '../src/lib/chartList.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const flag = process.argv.indexOf('--dist');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
if (!['', 'charts', 'glossary'].includes(only)) {
  console.error('--only takes "charts" or "glossary"');
  process.exit(2);
}
const chromePath = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!chromePath) {
  console.error('Chrome not found; set CHROME to its path.');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'ham-charts-'));
let dist = flag < 0 ? join(work, 'dist') : resolve(process.argv[flag + 1]);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = join(dist, path.endsWith('/') ? `${path}index.html` : path);
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});

/** Runs in the page: what is cut off or runs into its neighbour. */
const inspect = () => {
  const found = [];
  /** Decimals that hang out of their cell on purpose, see hangingNumber(): are they within 3px of the next cell's text? */
  const crowds = (hang) => {
    const next = document.createRange();
    next.selectNodeContents(hang.parentElement.nextElementSibling);
    return hang.getBoundingClientRect().right + 3 > next.getBoundingClientRect().left;
  };
  if (!document.querySelector('.sheet')) found.push('there is no sheet on the page');
  if ([...document.styleSheets].length === 0) found.push('the stylesheet did not load');
  for (const sheet of document.querySelectorAll('.sheet')) {
    const name = sheet.querySelector('h1').textContent;
    if (sheet.scrollHeight > sheet.clientHeight || sheet.scrollWidth > sheet.clientWidth)
      found.push(`${name}: the content is ${sheet.scrollWidth}×${sheet.scrollHeight}px, the sheet ${sheet.clientWidth}×${sheet.clientHeight}px`);
    const { top, right, bottom, left } = sheet.getBoundingClientRect();
    const padding = getComputedStyle(sheet);
    const into = (box) =>
      box.bottom > bottom - parseFloat(padding.paddingBottom) + 1 || box.top < top + parseFloat(padding.paddingTop) - 1 ||
      box.right > right - parseFloat(padding.paddingRight) + 1 || box.left < left + parseFloat(padding.paddingLeft) - 1;
    for (const part of sheet.querySelectorAll('*'))
      if (into(part.getBoundingClientRect())) found.push(`${name}: "${part.textContent.trim().slice(0, 40)}" runs into the margin`);
    for (const cell of sheet.querySelectorAll('th, td, h1, .sheet-header p')) {
      const hang = cell.querySelector(':scope > .hang');
      if (hang) {
        if (crowds(hang)) found.push(`${name}: "${cell.textContent.trim()}" runs into the next cell`);
      } else if (cell.scrollWidth > cell.clientWidth + 1) found.push(`${name}: "${cell.textContent.trim()}" is wider than its cell`);
    }
  }
  return found;
};

/** Runs in the page: sheets that have grown past a Letter page. */
const tooTall = () =>
  [...document.querySelectorAll('.sheet')].flatMap((sheet) => {
    const over = sheet.getBoundingClientRect().height - (sheet.classList.contains('landscape') ? 8.5 : 11) * 96;
    return over > 0.5 ? [`${sheet.querySelector('h1').textContent} is ${(over * 0.75).toFixed(1)}pt too tall`] : [];
  });

/** Runs in the page: how much taller the fullest sheet could be and still fit its page, in points. */
const spare = () =>
  Math.min(...[...document.querySelectorAll('.sheet')].map((sheet) => {
    const footer = sheet.querySelector('.sheet-footer');
    const above = footer.getBoundingClientRect().top - footer.previousElementSibling.getBoundingClientRect().bottom;
    const below = (sheet.classList.contains('landscape') ? 8.5 : 11) * 96 - sheet.getBoundingClientRect().height;
    return (above + below) * 0.75;
  }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const spills = [];
const done = [];
let chrome;
let socket;
try {
  if (flag < 0) {
    const env = { ...process.env };
    delete env.BASE_PATH;
    execFileSync(process.execPath, [join(root, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', dist], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const profile = join(work, 'chrome');
  chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(100);
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  if (!target) throw new Error('Chrome did not start');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (socket.onopen = r));
  const waiting = new Map();
  let id = 0;
  let loaded = () => {};
  socket.onmessage = (e) => {
    const message = JSON.parse(e.data);
    if (message.method === 'Page.loadEventFired') loaded();
    const { resolve: ok, reject } = waiting.get(message.id) ?? {};
    waiting.delete(message.id);
    if (message.error) reject?.(new Error(message.error.message));
    else ok?.(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((ok, reject) => {
      waiting.set(++id, { resolve: ok, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send('Page.enable');
  await send('Emulation.setEmulatedMedia', { media: 'print' });

  for (const { slug, pdf, pages } of only === 'glossary' ? [] : CHARTS) {
    const load = new Promise((r) => (loaded = r));
    await send('Page.navigate', { url: `${origin}/charts/${slug}/` });
    await load;
    const check = await send('Runtime.evaluate', { expression: `document.fonts.ready.then(${inspect})`, awaitPromise: true, returnByValue: true });
    if (check.exceptionDetails) throw new Error(check.exceptionDetails.exception?.description ?? 'the page check failed');
    problems.push(...check.result.value.map((p) => `${pdf}: ${p}`));
    const { data } = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, generateTaggedPDF: true });
    const file = Buffer.from(data, 'base64');
    const count = file.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
    if (count !== pages) (MAY_SPILL.has(slug) && count > pages ? spills : problems).push(`${pdf}: ${count} pages, expected ${pages}`);
    const { result: over } = await send('Runtime.evaluate', { expression: `(${tooTall})()`, returnByValue: true });
    if (over.value.length) (MAY_SPILL.has(slug) ? spills : problems).push(...over.value.map((o) => `${pdf}: ${o}`));
    const { result: room } = await send('Runtime.evaluate', { expression: `(${spare})()`, returnByValue: true });
    console.log(`${pdf}: ${count} ${count === 1 ? 'page' : 'pages'}, ${(file.length / 1024).toFixed(0)} KB, ${room.value.toFixed(1)}pt to spare`);
    done.push([pdf, file]);
  }

  for (const { query, pdf } of only === 'charts' ? [] : GLOSSARY_PDFS) {
    const load = new Promise((r) => (loaded = r));
    await send('Page.navigate', { url: `${origin}/glossary/${query}` });
    await load;
    // The title goes into the file, where a test compares it with the glossary.
    const expression = `document.fonts.ready.then(() => (document.title = document.querySelector('#g-heading').textContent))`;
    const { result: heading } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (!heading.value || (query !== '' && !heading.value.includes(' class '))) problems.push(`${pdf}: the glossary page did not filter`);
    const { data } = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, generateTaggedPDF: true });
    const file = Buffer.from(data, 'base64');
    const count = file.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
    console.log(`${pdf}: ${heading.value}, ${count} ${count === 1 ? 'page' : 'pages'}, ${(file.length / 1024).toFixed(0)} KB`);
    done.push([pdf, file]);
  }
} finally {
  socket?.close();
  server.close();
  if (chrome && chrome.exitCode === null) {
    const closed = new Promise((r) => chrome.once('exit', r));
    chrome.kill();
    await closed;
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}

const out = problems.length ? join(tmpdir(), 'ham-charts-failed') : join(root, 'public/charts');
mkdirSync(out, { recursive: true });
for (const [pdf, file] of done) writeFileSync(join(out, pdf), file);
if (problems.length) {
  console.error(`${[...new Set(problems)].join('\n')}\npublic/charts/ is unchanged; the failed PDFs are in ${out}`);
  process.exit(1);
}
if (spills.length) console.warn(`\n*** DOES NOT FIT ITS PAGE (allowed, see MAY_SPILL) ***\n${spills.join('\n')}\n`);
console.log('Written to public/charts/');
