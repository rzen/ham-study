// Check that no reference card is wider than its box on a phone, in the
// explanation pane, or just above the width where tables change shape.
//
//   npm run cards:overflow                  build the site, then check every card
//   npm run cards:overflow -- --dist <dir>  check an existing build (set BASE_PATH if it was built with one)
//
// Needs Chrome (set CHROME if it is not in the usual place), so it is not part
// of npm test. Prints what sticks out and fails if anything does.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const WIDTHS = [390, 500, 820];
const root = fileURLToPath(new URL('..', import.meta.url));
const flag = process.argv.indexOf('--dist');
const base = flag < 0 ? '' : (process.env.BASE_PATH ?? '').replace(/\/+$/, '');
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

const work = mkdtempSync(join(tmpdir(), 'ham-overflow-'));
const dist = flag < 0 ? join(work, 'dist') : resolve(process.argv[flag + 1]);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = join(dist, path.slice(base.length), path.endsWith('/') ? 'index.html' : '');
  if (!path.startsWith(`${base}/`) || !file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile())
    return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});

/** Runs in the page: what is wider than its container or leaves the card. */
const inspect = () => {
  const card = document.querySelector('.ref-card');
  if (!card) return ['there is no card on the page'];
  if (!getComputedStyle(card).borderTopWidth.startsWith('1')) return ['the stylesheet did not load'];
  const found = [];
  const say = (el, what) => found.push(`<${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}" ${what}`);
  const hidden = [];
  /** Decimals that hang out of their cell on purpose, see hangingNumber(): are they within 3px of the next cell's text?. */
  const crowds = (hang) => {
    const next = document.createRange();
    next.selectNodeContents(hang.parentElement.nextElementSibling);
    return hang.getBoundingClientRect().right + 3 > next.getBoundingClientRect().left;
  };
  const style = getComputedStyle(card);
  const right = card.getBoundingClientRect().right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page scrolls sideways');
  for (const el of [card, ...card.querySelectorAll('*')]) {
    // svg contents are checked by cards:figure; the rest of these are not visible
    if (el.closest('svg svg, svg *, dialog, .sr-only')) continue;
    if (hidden.some((h) => h.contains(el))) continue;
    if (getComputedStyle(el).clipPath !== 'none') {
      hidden.push(el); // headings kept for screen readers only
      continue;
    }
    const over = el.getBoundingClientRect().right - right;
    if (el !== card && over > 1) say(el, `runs ${Math.round(over)}px past the card`);
    else if (el.querySelector(':scope > .hang')) {
      if (crowds(el.querySelector('.hang'))) say(el, 'runs into the next cell');
    } else if (el.closest('.katex')) {
      continue; // boxes inside a formula overlap on purpose; the test above still covers them
    } else if (el.clientWidth && el.scrollWidth > el.clientWidth + (el.querySelector('.katex') ? 3 : 1)) say(el, `is ${el.scrollWidth}px wide in ${el.clientWidth}px`);
  }
  return found;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let chrome;
let socket;
try {
  if (flag < 0) {
    const env = { ...process.env };
    delete env.BASE_PATH;
    execFileSync(process.execPath, [join(root, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', dist], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const cards = readdirSync(join(dist, 'reference'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  if (!cards.length) throw new Error(`no reference cards in ${dist}`);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}${base}`;

  const profile = join(work, 'chrome');
  chrome = spawn(chromePath, ['--headless=new', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
    const { ok, reject } = waiting.get(message.id) ?? {};
    waiting.delete(message.id);
    if (message.error) reject?.(new Error(message.error.message));
    else ok?.(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((ok, reject) => {
      waiting.set(++id, { ok, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send('Page.enable');

  for (const card of cards) {
    const load = new Promise((r) => (loaded = r));
    await send('Page.navigate', { url: `${origin}/reference/${card}/` });
    await load;
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${inspect})()`, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      if (result.value.length) failed++;
      for (const problem of result.value.slice(0, 4)) console.error(`${card} at ${width}px: ${problem}`);
      if (result.value.length > 4) console.error(`${card} at ${width}px: … and ${result.value.length - 4} more`);
    }
  }
  console.log(`${cards.length} cards at ${WIDTHS.join(', ')}px: ${failed} with something cut off`);
} finally {
  socket?.close();
  server.close();
  if (chrome) {
    const closed = new Promise((r) => chrome.once('exit', r));
    chrome.kill();
    await closed;
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
