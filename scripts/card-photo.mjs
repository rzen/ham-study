// Fetch an openly licensed photograph from Wikimedia Commons for a card.
//
//   npm run cards:photo -- <name> "<File:… title or Commons URL>" [--width 960]
//   npm run cards:photo -- --search "<terms>"
//
// Saves the scaled copy as src/data/cards/photos/<name>.<ext> and records its
// credit in photos/credits.json. Licence rules: src/lib/photos.ts and
// docs/card-photos.md. Only Commons and its upload host are contacted.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { MAX_PHOTO_BYTES, allowedLicense, needsNoAuthor, validateCredit } from '../src/lib/photos.ts';

const API = 'https://commons.wikimedia.org/w/api.php';
const HOSTS = ['commons.wikimedia.org', 'upload.wikimedia.org'];
// Says what is asking, and nothing about who.
const HEADERS = { 'User-Agent': 'ham-study-card-photo/1.0 (static study site build tool)' };
// SVG, TIFF and GIF are refused: a card photo is a photograph.
const TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) },
  'image/webp': { ext: 'webp', magic: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
};

const usage = () => {
  throw new Error('usage: npm run cards:photo -- <name> "<File:… or Commons URL>" [--width 960]\n       npm run cards:photo -- --search "<terms>"');
};

async function get(url) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !HOSTS.includes(hostname)) throw new Error(`refusing to fetch from ${hostname}`);
  const response = await fetch(url, { headers: HEADERS, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    const wait = response.headers.get('retry-after');
    throw new Error(`${hostname} answered ${response.status}${wait ? `; try again in ${wait} s` : ''}`);
  }
  return response;
}

/** The API reports a busy search server in the body, with status 200. */
async function query(params) {
  const url = `${API}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
  for (let attempt = 1; ; attempt++) {
    const data = await (await get(url)).json();
    if (!data.error) return data;
    if (attempt === 3) throw new Error(`Commons: ${data.error.info}`);
    await new Promise((done) => setTimeout(done, attempt * 3000));
  }
}

/** extmetadata values are HTML; keep the words. */
function text(value) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(value ?? '')
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
      if (e[0] !== '#') return entities[e.toLowerCase()] ?? all;
      return String.fromCodePoint(Number(e[1].toLowerCase() === 'x' ? `0${e.slice(1)}` : e.slice(1)));
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** "CC-BY-SA-3.0" and "CC0 1.0 Universal" as the names the rules know. */
const licenseName = (raw) =>
  text(raw)
    .replace(/^CC[- ]BY[- ]SA[- ]/i, 'CC BY-SA ')
    .replace(/^CC[- ]BY[- ](?=\d)/i, 'CC BY ')
    .replace(/^CC[- ]?(0|zero).*$/i, 'CC0')
    .replace(/^(public domain|PD)$/i, 'Public domain');

async function search(terms) {
  const data = await query({
    generator: 'search', gsrnamespace: '6', gsrsearch: terms, gsrlimit: '10',
    prop: 'imageinfo', iiprop: 'extmetadata|size|mime',
  });
  const pages = (data.query?.pages ?? []).sort((a, b) => a.index - b.index);
  if (!pages.length) return console.log('nothing found');
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const license = licenseName(info.extmetadata?.LicenseShortName?.value) || 'unknown';
    const usable = allowedLicense(license) && TYPES[info.mime] ? ' ' : 'x';
    console.log(`${usable} ${page.title}\n    ${info.width}x${info.height}  ${license}  ${info.mime}`);
  }
  console.log('\n"x" marks a file the tool would refuse (licence or type).');
}

function titleFrom(given) {
  let title = given;
  if (/^https?:/.test(given)) {
    const url = new URL(given);
    if (url.hostname !== 'commons.wikimedia.org' || !url.pathname.startsWith('/wiki/File:'))
      throw new Error('give a commons.wikimedia.org/wiki/File:… page, or a File: title');
    title = decodeURIComponent(url.pathname.slice('/wiki/'.length));
  }
  return `File:${title.replace(/^File:/i, '').replace(/_/g, ' ')}`;
}

/** Pixel size read from the file itself. */
function dimensions(b, mime) {
  if (mime === 'image/png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (mime === 'image/webp') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('could not read the size of the downloaded image');
}

async function fetchPhoto(name, given, width) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error('name must be lower-case words joined by hyphens');
  const data = await query({
    titles: titleFrom(given), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(width),
  });
  const page = data.query?.pages?.[0];
  const info = page?.imageinfo?.[0];
  if (!info) throw new Error(`Commons has no file "${titleFrom(given)}"`);
  const type = TYPES[info.mime];
  if (!type) throw new Error(`${info.mime} is not accepted; choose a JPEG, PNG or WebP file`);

  const meta = Object.fromEntries(Object.entries(info.extmetadata ?? {}).map(([k, v]) => [k, v.value]));
  const license = licenseName(meta.LicenseShortName);
  if (!allowedLicense(license))
    throw new Error(`licence "${license || 'unknown'}" is not allowed (only Public domain, CC0, CC BY, CC BY-SA)`);
  // Commons wraps an uploader it had to infer in a long sentence.
  let author = text(meta.Attribution) || text(meta.Artist);
  author = /^No machine-readable author provided\. (.+?) assumed\b/.exec(author)?.[1] ?? author;
  if (!author) {
    if (!needsNoAuthor(license)) throw new Error('Commons names no author, which this licence requires');
    author = 'Unknown';
  }
  if (author.length > 120) throw new Error(`the author text is too long to be a credit line; check the Commons page: ${author}`);
  let licenseUrl = text(meta.LicenseUrl).replace(/^http:/, 'https:').replace(/^\/\//, 'https://');
  if (!licenseUrl && license === 'CC0') licenseUrl = 'https://creativecommons.org/publicdomain/zero/1.0/';

  // The API points thumbnails at thumb.wikimedia.org; upload serves the same paths.
  const download = new URL(info.thumburl ?? info.url);
  if (download.hostname === 'thumb.wikimedia.org') download.hostname = 'upload.wikimedia.org';
  download.search = ''; // tracking parameters
  const response = await get(download);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!type.magic(bytes)) throw new Error(`the download is not really ${info.mime}`);
  if (bytes.length > MAX_PHOTO_BYTES)
    throw new Error(`${Math.round(bytes.length / 1024)} KB is over ${MAX_PHOTO_BYTES / 1024} KB; use a smaller --width`);
  const size = dimensions(bytes, info.mime);

  const at = (file) => new URL(`../src/data/cards/photos/${file}`, import.meta.url);
  const manifest = at('credits.json');
  const credits = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
  const credit = validateCredit({
    file: `${name}.${type.ext}`,
    title: page.title,
    author,
    license,
    ...(licenseUrl ? { licenseUrl } : {}),
    source: info.descriptionurl,
    changes: size.width < info.width ? `Scaled to ${size.width} px wide` : 'None',
    ...size,
  }, name);

  if (credits[name] && credits[name].file !== credit.file) rmSync(at(credits[name].file), { force: true });
  writeFileSync(at(credit.file), bytes);
  credits[name] = credit;
  const sorted = Object.fromEntries(Object.keys(credits).sort().map((k) => [k, credits[k]]));
  writeFileSync(manifest, `${JSON.stringify(sorted, null, 2)}\n`);

  console.log(`saved src/data/cards/photos/${credit.file} (${size.width}x${size.height}, ${Math.round(bytes.length / 1024)} KB)`);
  console.log(JSON.stringify(credit, null, 2));
  if (meta.Restrictions) console.log(`note, Commons lists restrictions: ${text(meta.Restrictions)}`);
  console.log('Now open the image and check that it shows what the label will say.');
}

try {
  const args = process.argv.slice(2);
  if (args[0] === '--search') {
    if (!args[1]) usage();
    await search(args.slice(1).join(' '));
  } else {
    const flag = args.indexOf('--width');
    const width = flag < 0 ? 960 : Number(args.splice(flag, 2)[1]);
    if (args.length !== 2 || !Number.isInteger(width) || width < 100 || width > 1920) usage();
    await fetchPhoto(args[0], args[1], width);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
