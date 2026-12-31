// Converts the vendored eCFR XML for 47 CFR Part 97 into structured JSON.
// Only text and structure are copied out; no source markup reaches the app.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AS_OF = '2026-12-28';
const SOURCE = `data/source/ecfr/part97-${AS_OF}.xml`;
const OUTPUT = 'src/data/rules/part97.json';

const elements = (node) => Array.from(node.childNodes).filter((n) => n.nodeType === 1);
const child = (node, tag) => elements(node).find((n) => n.tagName === tag);
const squash = (s) => s.replace(/\s+/g, ' ');
const plain = (node) => squash(runsOf(node).map((r) => (typeof r === 'string' ? r : r.i)).join('')).trim();

/** Text runs of a paragraph: strings, or { i } for italics. */
function runsOf(node) {
  const runs = [];
  const walk = (n, italic) => {
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === 3) runs.push(italic ? { i: c.data } : c.data);
      else if (c.nodeType === 1) {
        if (c.tagName.toLowerCase() === 'br') runs.push(' ');
        else walk(c, italic || c.tagName === 'I' || c.tagName === 'E');
      }
    }
  };
  walk(node, false);
  return runs;
}

/** Merge neighbours, collapse whitespace and trim the ends. */
function tidy(runs) {
  const out = [];
  for (const r of runs) {
    const italic = typeof r !== 'string';
    const text = squash(italic ? r.i : r);
    const last = out.at(-1);
    if (!text) continue;
    if (last !== undefined && (typeof last !== 'string') === italic)
      out[out.length - 1] = italic ? { i: squash(last.i + text) } : squash(last + text);
    else out.push(italic ? { i: text } : text);
  }
  const trimEnd = (index, fn) => {
    const r = out.at(index);
    if (r === undefined) return;
    out[index < 0 ? out.length + index : index] = typeof r === 'string' ? fn(r) : { i: fn(r.i) };
  };
  trimEnd(0, (s) => s.trimStart());
  trimEnd(-1, (s) => s.trimEnd());
  return out;
}

// CFR designators nest (a) > (1) > (i) > (A) > (1) > (i).
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];

function readings(token) {
  const out = [];
  if (/^\d+$/.test(token)) out.push([2, Number(token)], [5, Number(token)]);
  if (/^[a-z]$/.test(token)) out.push([1, token.charCodeAt(0) - 96]);
  if (ROMAN.includes(token)) out.push([3, ROMAN.indexOf(token) + 1], [6, ROMAN.indexOf(token) + 1]);
  if (/^[A-Z]$/.test(token)) out.push([4, token.charCodeAt(0) - 64]);
  return out;
}

/**
 * Place one designator given the current stack of { token, ordinal } per level.
 * `next` (the following designator) settles the letter "(i)" vs roman "(i)" case.
 */
export function nest(stack, token, next) {
  const fits = readings(token).flatMap(([level, ordinal]) => {
    const sibling = stack[level - 1];
    // Siblings may skip a few numbers (removed paragraphs).
    if (sibling && ordinal > sibling.ordinal && ordinal - sibling.ordinal <= 3) return [{ level, ordinal }];
    if (!sibling && level === stack.length + 1 && ordinal === 1) return [{ level, ordinal }];
    return [];
  });
  if (!fits.length) return null;
  let pick = fits.sort((a, b) => b.level - a.level)[0];
  if (token === 'i' && fits.length > 1) {
    const roman = fits.find((f) => f.level !== 1);
    pick = next === 'ii' ? roman : fits.find((f) => f.level === 1);
  }
  return [...stack.slice(0, pick.level - 1), { token, ordinal: pick.ordinal }];
}

const designators = (text) => /^\s*((?:\([A-Za-z0-9]{1,5}\)\s*)+)/.exec(text)?.[1].match(/[A-Za-z0-9]+/g) ?? [];

function tableBlock(table) {
  const rows = (section) =>
    elements(section).filter((n) => n.tagName === 'TR').map((tr) =>
      elements(tr).map((cell) => ({
        text: plain(cell),
        ...(cell.tagName === 'TH' ? { header: true } : {}),
        ...(Number(cell.getAttribute('colspan')) > 1 ? { colspan: Number(cell.getAttribute('colspan')) } : {}),
        ...(Number(cell.getAttribute('rowspan')) > 1 ? { rowspan: Number(cell.getAttribute('rowspan')) } : {}),
      })),
    );
  const head = child(table, 'THEAD');
  const body = child(table, 'TBODY') ?? table;
  return { type: 'table', head: head ? rows(head) : [], body: rows(body) };
}

function blocksOf(section) {
  const nodes = elements(section).filter((n) => n.tagName !== 'HEAD');
  const firstTokens = nodes.map((n) => (n.tagName === 'P' ? designators(n.textContent) : []));
  let stack = [];
  const anchors = new Set();
  return nodes.flatMap((node, i) => {
    switch (node.tagName) {
      case 'P': {
        const tokens = firstTokens[i];
        const runs = tidy(runsOf(node));
        if (!tokens.length) return [{ type: 'p', level: stack.length, runs }];
        const nextToken = firstTokens.slice(i + 1).find((t) => t.length)?.[0];
        tokens.forEach((token, k) => {
          const placed = nest(stack, token, tokens[k + 1] ?? nextToken);
          if (!placed) throw new Error(`${section.getAttribute('N')}: cannot place (${token}) in "${plain(node).slice(0, 60)}"`);
          stack = placed;
        });
        const path = stack.map((s) => `(${s.token})`).join('');
        const anchor = `p-${stack.map((s) => s.token).join('-')}`;
        if (anchors.has(anchor)) throw new Error(`${section.getAttribute('N')}: duplicate anchor ${anchor}`);
        anchors.add(anchor);
        return [{ type: 'p', level: stack.length, path, anchor, runs }];
      }
      case 'DIV':
        return Array.from(node.getElementsByTagName('TABLE')).map(tableBlock);
      case 'TABLE':
        return [tableBlock(node)];
      case 'CITA':
        return [{ type: 'cite', text: plain(node) }];
      case 'NOTE':
      case 'EDNOTE':
      case 'XREF': {
        const title = child(node, 'HED');
        const paragraphs = elements(node).filter((n) => n !== title).map(plain);
        return [{ type: 'note', title: title ? plain(title) : '', paragraphs: paragraphs.length ? paragraphs : [plain(node)] }];
      }
      default:
        throw new Error(`${section.getAttribute('N')}: unhandled element <${node.tagName}>`);
    }
  });
}

export function buildRules(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const part = doc.documentElement;
  if (part.tagName !== 'DIV5' || part.getAttribute('N') !== '97') throw new Error('expected the Part 97 <DIV5>');
  const heading = (n) => plain(child(n, 'HEAD'));
  const subparts = [];
  const sections = [];
  for (const node of elements(part)) {
    if (node.tagName === 'DIV6') {
      const id = node.getAttribute('N');
      subparts.push({ id, title: heading(node).replace(/^Subpart [A-Z]\s*[—-]\s*/, '') });
      for (const s of elements(node).filter((n) => n.tagName === 'DIV8')) {
        const sectionId = s.getAttribute('N');
        if (!/^97\.\d+$/.test(sectionId)) continue; // reserved ranges
        sections.push({
          id: sectionId,
          title: heading(s).replace(/^§\s*[\d.]+\s*/, '').replace(/\.$/, ''),
          subpart: id,
          blocks: blocksOf(s),
        });
      }
    } else if (node.tagName === 'DIV9') {
      sections.push({ id: 'appendix-1', title: heading(node), subpart: '', blocks: blocksOf(node) });
    }
  }
  return { part: '97', asOf: AS_OF, subparts, sections };
}

export const serializeRules = (rules) => JSON.stringify(rules, null, 1) + '\n';
export const loadRules = (root = ROOT) => buildRules(readFileSync(join(root, SOURCE), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rules = loadRules();
  mkdirSync(join(ROOT, dirname(OUTPUT)), { recursive: true });
  writeFileSync(join(ROOT, OUTPUT), serializeRules(rules));
  console.log(`Part 97: ${rules.sections.length} sections, as of ${rules.asOf}`);
}
