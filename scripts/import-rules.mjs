// Converts the vendored eCFR XML for 47 CFR Part 97, and for the single sections
// of other parts that this site cites, into structured JSON.
// Only text and structure are copied out; no source markup reaches the app.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AS_OF = '2026-12-28';
const SOURCE = `data/source/ecfr/part97-${AS_OF}.xml`;
const OUTPUT = 'src/data/rules/part97.json';

/**
 * Parts of which only the cited sections are kept, one XML file per section:
 * data/source/ecfr/section-<id>-<asOf>.xml. To cite another section, add its
 * file and list it here, in CFR order.
 */
export const PARTIAL = [
  {
    part: '1',
    title: 'Practice and Procedure',
    asOf: '2026-12-30',
    subparts: [
      { id: 'F', title: 'Wireless Radio Services Applications and Proceedings', sections: ['1.931', '1.949'] },
      { id: 'I', title: 'Procedures Implementing the National Environmental Policy Act of 1969', sections: ['1.1307', '1.1310'] },
    ],
  },
  {
    part: '15',
    title: 'Radio Frequency Devices',
    asOf: '2026-12-30',
    subparts: [{ id: 'A', title: 'General', sections: ['15.5'] }],
  },
];

// eCFR has these formulas only as pictures (no text), so they are typed out here
// from the printed graphics. "_x" is a subscript and "^x" a superscript; braces
// group more than one character. An unknown picture stops the import.
const GRAPHICS = {
  'ER01AP20.004': [
    'P_{th} (mW) = ERP_{20 cm} (d/20 cm)^x,   d ≤ 20 cm',
    'P_{th} (mW) = ERP_{20 cm},   20 cm < d ≤ 40 cm',
    'Where',
    'x = −log_{10}(60 / (ERP_{20 cm} √f)) and f is in GHz;',
    'and',
    'ERP_{20 cm} (mW) = 2040f,   0.3 GHz ≤ f < 1.5 GHz',
    'ERP_{20 cm} (mW) = 3060,   1.5 GHz ≤ f ≤ 6 GHz',
    'd = the separation distance (cm);',
  ],
  'ER01AP20.005': [
    'Σ_{i=1 to a} (P_i / P_{th,i}) + Σ_{j=1 to b} (ERP_j / ERP_{th,j}) + Σ_{k=1 to c} (Evaluated_k / Exposure Limit_k) ≤ 1',
  ],
};

const elements = (node) => Array.from(node.childNodes).filter((n) => n.nodeType === 1);
const child = (node, tag) => elements(node).find((n) => n.tagName === tag);
const squash = (s) => s.replace(/\s+/g, ' ');
const SUPERSCRIPT = { 1: '¹', 2: '²', 3: '³' };
const plain = (node) => squash(runsOf(node).map((r) => (typeof r === 'string' ? r : r.i)).join('')).trim();

/** Text runs of a paragraph: strings, { i } for italics, or { i, sub: true } for subscripts (always italic in print). */
function runsOf(node) {
  const runs = [];
  const walk = (n, italic) => {
    for (const c of Array.from(n.childNodes)) {
      if (c.nodeType === 3) runs.push(italic ? { i: c.data } : c.data);
      else if (c.nodeType === 1) {
        if (c.tagName.toLowerCase() === 'br') runs.push(' ');
        else if (c.tagName === 'sup') {
          const digit = SUPERSCRIPT[c.textContent.trim()];
          if (!digit) throw new Error(`unhandled superscript "${c.textContent}"`);
          runs.push(digit);
        } else if (c.tagName === 'E' && c.getAttribute('T') === '54') runs.push({ i: c.textContent, sub: true });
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
    if (italic && r.sub) out.push({ i: text, sub: true });
    else if (last !== undefined && (typeof last !== 'string') === italic && !last.sub)
      out[out.length - 1] = italic ? { i: squash(last.i + text) } : squash(last + text);
    else out.push(italic ? { i: text } : text);
  }
  const trimEnd = (index, fn) => {
    const r = out.at(index);
    if (r === undefined) return;
    out[index < 0 ? out.length + index : index] = typeof r === 'string' ? fn(r) : { ...r, i: fn(r.i) };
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

/** The designators a paragraph opens with, also past an italic heading: "(b)(1) <I>Requirements.</I> (i) With respect". */
function openingDesignators(p) {
  const tokens = designators(p.textContent);
  const [lead, heading, rest] = Array.from(p.childNodes);
  const headed = tokens.length && lead?.nodeType === 3 && !lead.data.replace(/\([A-Za-z0-9]{1,5}\)/g, '').trim()
    && heading?.tagName === 'I' && /\.\s*$/.test(heading.textContent) && rest?.nodeType === 3;
  return headed ? [...tokens, ...designators(rest.data)] : tokens;
}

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
  const caption = child(table, 'CAPTION');
  const foot = child(table, 'TFOOT');
  return {
    type: 'table',
    ...(caption ? { caption: plain(caption) } : {}),
    head: head ? rows(head) : [],
    body: rows(body),
    ...(foot ? { foot: rows(foot).flat().map((c) => c.text) } : {}),
  };
}

/** "P_{th} = x^2" as text runs. */
const formulaRuns = (line) =>
  line.split(/([_^](?:\{[^}]*\}|.))/).filter(Boolean).map((part) =>
    /^[_^]./.test(part) ? { i: part.slice(1).replace(/^\{|\}$/g, ''), [part[0] === '_' ? 'sub' : 'sup']: true } : part,
  );

function formulaBlock(img) {
  const graphic = /([^/]+)\.gif$/i.exec(img.getAttribute('src') ?? '')?.[1].toUpperCase();
  const lines = GRAPHICS[graphic];
  if (!lines) throw new Error(`no text for the formula picture ${img.getAttribute('src')}: add it to GRAPHICS`);
  return { type: 'formula', graphic, lines: lines.map(formulaRuns) };
}

function blocksOf(section) {
  const nodes = elements(section).filter((n) => n.tagName !== 'HEAD');
  const firstTokens = nodes.map((n) => (n.tagName === 'P' ? openingDesignators(n) : []));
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
      case 'img':
        return [formulaBlock(node)];
      case 'EXTRACT': // the "Where:" list under a formula
        return elements(node).map((n) => {
          if (!/^FP(-\d)?$/.test(n.tagName)) throw new Error(`${section.getAttribute('N')}: unhandled element <${n.tagName}> in <EXTRACT>`);
          return { type: 'p', level: stack.length + 1, runs: tidy(runsOf(n)) };
        });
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

const heading = (n) => plain(child(n, 'HEAD'));
const sectionOf = (node, subpart) => ({
  id: node.getAttribute('N'),
  title: heading(node).replace(/^§\s*[\d.]+\s*/, '').replace(/\.$/, ''),
  subpart,
  blocks: blocksOf(node),
});

export function buildRules(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const part = doc.documentElement;
  if (part.tagName !== 'DIV5' || part.getAttribute('N') !== '97') throw new Error('expected the Part 97 <DIV5>');
  const subparts = [];
  const sections = [];
  for (const node of elements(part)) {
    if (node.tagName === 'DIV6') {
      const id = node.getAttribute('N');
      subparts.push({ id, title: heading(node).replace(/^Subpart [A-Z]\s*[—-]\s*/, '') });
      for (const s of elements(node).filter((n) => n.tagName === 'DIV8')) {
        const sectionId = s.getAttribute('N');
        if (!/^97\.\d+$/.test(sectionId)) continue; // reserved ranges
        sections.push(sectionOf(s, id));
      }
    } else if (node.tagName === 'DIV9') {
      sections.push({ id: 'appendix-1', title: heading(node), subpart: '', blocks: blocksOf(node) });
    }
  }
  return { part: '97', asOf: AS_OF, subparts, sections };
}

/** The kept sections of a part, from one eCFR section file each. `read` takes a section id. */
export function buildPartial({ part, title, asOf, subparts }, read) {
  const section = (id, subpart) => {
    const node = new DOMParser().parseFromString(read(id), 'text/xml').documentElement;
    if (node.tagName !== 'DIV8' || node.getAttribute('N') !== id) throw new Error(`expected the § ${id} <DIV8>`);
    return sectionOf(node, subpart);
  };
  return {
    part,
    title,
    partial: 'only the sections cited by this site',
    asOf,
    subparts: subparts.map((s) => ({ id: s.id, title: s.title })),
    sections: subparts.flatMap((s) => s.sections.map((id) => section(id, s.id))),
  };
}

export const loadPartial = (config, root = ROOT) =>
  buildPartial(config, (id) => readFileSync(join(root, `data/source/ecfr/section-${id}-${config.asOf}.xml`), 'utf8'));

export const serializeRules = (rules) => JSON.stringify(rules, null, 1) + '\n';
export const loadRules = (root = ROOT) => buildRules(readFileSync(join(root, SOURCE), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rules = loadRules();
  mkdirSync(join(ROOT, dirname(OUTPUT)), { recursive: true });
  writeFileSync(join(ROOT, OUTPUT), serializeRules(rules));
  console.log(`Part 97: ${rules.sections.length} sections, as of ${rules.asOf}`);
  for (const config of PARTIAL) {
    const partial = loadPartial(config);
    writeFileSync(join(ROOT, `src/data/rules/part${config.part}.json`), serializeRules(partial));
    console.log(`Part ${config.part} (selected): ${partial.sections.map((s) => s.id).join(', ')}, as of ${partial.asOf}`);
  }
}
