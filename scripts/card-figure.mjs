// Check a card figure and show what it looks like.
//
//   npm run cards:figure -- <name> [<name>…] [--out <dir>]
//
// For each src/data/cards/figures/<name>.svg: applies the same allowlist as the
// build, renders it in headless Chrome (throwaway profile; no dev server
// needed) to <name>-light.png and <name>-dark.png, each at desktop and phone
// card width, and reports text that leaves the drawing or overlaps other text.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sanitizeFigure } from '../src/lib/figure.ts';

const WIDTHS = [440, 310]; // the card on a desktop and on a 390px phone
const at = (path) => new URL(`../${path}`, import.meta.url);
const args = process.argv.slice(2);
const flag = args.indexOf('--out');
const out = resolve(flag < 0 ? join(tmpdir(), 'ham-figures') : args.splice(flag, 2)[1]);
if (!args.length) {
  console.error('usage: npm run cards:figure -- <name> [<name>…] [--out <dir>]');
  process.exit(2);
}

const chromePath = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));

let failed = false;
const figures = [];
for (const name of args) {
  try {
    const svg = sanitizeFigure(readFileSync(at(`src/data/cards/figures/${name}.svg`), 'utf8'), name);
    figures.push({ name, svg });
    const users = readdirSync(at('src/data/cards')).filter(
      (f) => f.endsWith('.json') && readFileSync(at(`src/data/cards/${f}`), 'utf8').includes(`"${name}"`) &&
        JSON.parse(readFileSync(at(`src/data/cards/${f}`), 'utf8')).blocks.some((b) => b.type === 'figure' && b.name === name),
    );
    console.log(`${name}: valid; used by ${users.join(', ') || 'NO CARD (npm test will fail until one does)'}`);
  } catch (e) {
    console.error(e.message);
    failed = true;
  }
}
if (!figures.length) process.exit(1);
if (!chromePath) {
  console.error('Chrome not found; set CHROME to its path to render previews.');
  process.exit(1);
}

// The palette and the figure classes, from the site's own stylesheets.
const palette = /:root \{[^}]*--paper[^}]*\}/.exec(readFileSync(at('src/styles/global.css'), 'utf8'))?.[0];
if (!palette) throw new Error('could not find the palette in src/styles/global.css');
const css = readFileSync(at('src/styles/figures.css'), 'utf8');
const page = (svg, theme) => `<!doctype html><meta charset="utf-8"><style>${palette}
:root { color-scheme: ${theme}; --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
body { margin: 0; padding: 16px; background: var(--paper); color: var(--ink); display: flex; gap: 16px; align-items: flex-start; }
.box { border: 1px solid var(--line); border-radius: 10px; padding: 0 11px 11px; background: var(--surface); }
p { margin: 8px 0 0; font: 12px var(--font-sans); color: var(--muted); }
${css}</style>${WIDTHS.map((w) => `<div class="box" style="width:${w - 24}px"><p>card ${w}px</p><figure class="card-figure">${svg}</figure></div>`).join('')}`;

/** Runs in the page: what the eye would catch. */
const inspect = () => {
  const svg = document.querySelector('svg');
  const frame = svg.getBoundingClientRect();
  const texts = [...svg.querySelectorAll('text')]
    .filter((t) => !t.closest('defs'))
    .map((t) => ({ label: t.textContent.trim().slice(0, 30), box: t.getBoundingClientRect() }));
  // upright and level lines only: their box is the line itself
  const rules = [...svg.querySelectorAll('line')]
    .filter((l) => !l.closest('defs') && (l.x1.baseVal.value === l.x2.baseVal.value || l.y1.baseVal.value === l.y2.baseVal.value))
    .map((l) => l.getBoundingClientRect());
  const found = [];
  for (const [i, a] of texts.entries()) {
    const b = a.box;
    const inset = b.height / 5;
    if (rules.some((r) => r.right > b.left + 1 && r.left < b.right - 1 && r.bottom > b.top + inset && r.top < b.bottom - inset))
      found.push(`a line runs through text "${a.label}"`);
    if (b.left < frame.left - 1 || b.right > frame.right + 1 || b.top < frame.top - 1 || b.bottom > frame.bottom + 1)
      found.push(`text "${a.label}" leaves the viewBox`);
    for (const c of texts.slice(i + 1)) {
      // line boxes are taller than their letters; only a real intrusion counts
      const w = Math.min(b.right, c.box.right) - Math.max(b.left, c.box.left);
      const h = Math.min(b.bottom, c.box.bottom) - Math.max(b.top, c.box.top);
      if (w > 2 && h > 4) found.push(`text "${a.label}" overlaps "${c.label}"`);
    }
  }
  return found;
};

const profile = mkdtempSync(join(tmpdir(), 'ham-figure-chrome-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let socket;
try {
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
  socket.onmessage = (e) => {
    const message = JSON.parse(e.data);
    waiting.get(message.id)?.(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      waiting.set(++id, r);
      socket.send(JSON.stringify({ id, method, params }));
    });

  mkdirSync(out, { recursive: true });
  const width = WIDTHS.reduce((sum, w) => sum + w + 16, 16);
  for (const { name, svg } of figures) {
    for (const theme of ['light', 'dark']) {
      const html = join(profile, `${name}.html`);
      writeFileSync(html, page(svg, theme));
      await send('Emulation.setDeviceMetricsOverride', { width, height: 600, deviceScaleFactor: 2, mobile: false });
      await send('Page.navigate', { url: `file://${html}` });
      await sleep(500);
      const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
      const height = (await evaluate('Math.ceil(document.body.getBoundingClientRect().height)')) + 1;
      if (theme === 'light') for (const problem of await evaluate(`(${inspect})()`)) {
        console.error(`${name}: ${problem}`);
        failed = true;
      }
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      const file = join(out, `${name}-${theme}.png`);
      writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log(file);
    }
  }
} finally {
  socket?.close();
  const closed = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
