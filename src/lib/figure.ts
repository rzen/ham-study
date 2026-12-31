// Hand-authored card figures: a strict allowlist, applied when the site is
// built. The output is re-written from the parsed tree, so nothing that is not
// named here can reach a page. Imported by node scripts too: no local imports.
import { DOMParser } from '@xmldom/xmldom';

export const FIGURE_WIDTH = 400;
export const FIGURE_MAX_HEIGHT = 340;

const INKS = ['fg', 'muted', 'faint', 'accent', 'good', 'warn'];
/** The only way a figure gets colour, weight or type: see src/styles/figures.css. */
export const CLASSES: ReadonlySet<string> = new Set([
  ...INKS.map((c) => `s-${c}`),
  ...INKS.map((c) => `f-${c}`),
  'f-accent-soft', 'f-good-soft', 'f-warn-soft', 'f-surface', 'f-none', 's-none',
  'thin', 'thick', 'dash', 'dot',
  't', 't-sm', 't-lg', 'b', 'mono',
]);

const SHAPE = ['id', 'class', 'transform'];
const MARKERS = ['marker-start', 'marker-mid', 'marker-end'];
const PAINTED = [...SHAPE, 'clip-path', ...MARKERS];
const TEXT = [...SHAPE, 'x', 'y', 'dx', 'dy', 'text-anchor', 'dominant-baseline'];
const ELEMENTS: Record<string, string[]> = {
  svg: ['viewBox', 'class'],
  g: PAINTED,
  path: [...PAINTED, 'd'],
  line: [...PAINTED, 'x1', 'y1', 'x2', 'y2'],
  polyline: [...PAINTED, 'points'],
  polygon: [...PAINTED, 'points'],
  rect: [...PAINTED, 'x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: [...PAINTED, 'cx', 'cy', 'r'],
  ellipse: [...PAINTED, 'cx', 'cy', 'rx', 'ry'],
  text: [...TEXT, 'clip-path'],
  tspan: TEXT,
  defs: ['id'],
  marker: ['id', 'viewBox', 'refX', 'refY', 'markerWidth', 'markerHeight', 'markerUnits', 'orient'],
  clipPath: ['id', 'clipPathUnits'],
  title: [],
  desc: [],
};
const HOLDS_TEXT = new Set(['text', 'tspan', 'title', 'desc']);

const NUMBERS = /^[-+0-9.eE\s,]+$/;
const VALUES: Record<string, RegExp> = {
  d: /^[MmLlHhVvCcSsQqTtAaZz0-9.eE\s,+-]+$/,
  points: NUMBERS,
  viewBox: NUMBERS,
  // no scale(): it would shrink text below the smallest size
  transform: /^(\s*(translate|rotate)\([-0-9.\s,]+\))+\s*$/,
  'text-anchor': /^(start|middle|end)$/,
  'dominant-baseline': /^(auto|middle|central|hanging)$/,
  markerUnits: /^(userSpaceOnUse|strokeWidth)$/,
  clipPathUnits: /^(userSpaceOnUse|objectBoundingBox)$/,
  orient: /^(auto|auto-start-reverse|-?[0-9.]+)$/,
  id: /^[A-Za-z][\w-]*$/,
};
for (const name of ['x', 'y', 'dx', 'dy', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'refX', 'refY', 'markerWidth', 'markerHeight'])
  VALUES[name] = /^-?[0-9]*\.?[0-9]+$/;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface XmlNode {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  childNodes: ArrayLike<XmlNode>;
  attributes?: ArrayLike<{ name: string; value: string }>;
}

/**
 * The sanitized markup of figure `name`, its ids prefixed "fig-<name>-" so that
 * two figures on a page cannot collide. Throws on anything not allowed.
 */
export function sanitizeFigure(source: string, name: string): string {
  const fail = (what: string): never => {
    throw new Error(`figure ${name}: ${what}`);
  };
  if (!/^[a-z0-9-]+$/.test(name)) fail('the name must be lower-case words joined by hyphens');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[|<\?/i.test(source)) fail('no DOCTYPE, entity, CDATA or <?…?> declarations');

  let root: XmlNode | null;
  try {
    const parser = new DOMParser({
      onError: (_level: string, message: string) => {
        throw new Error(message);
      },
    });
    root = parser.parseFromString(source, 'image/svg+xml').documentElement as unknown as XmlNode | null;
  } catch (e) {
    return fail(`not well-formed XML: ${(e as Error).message.split('\n')[0]}`);
  }
  if (!root || root.nodeName !== 'svg') return fail('the root element must be <svg>');

  const prefix = `fig-${name}-`;
  const ids = new Set<string>();
  const references: string[] = [];

  const write = (node: XmlNode, isRoot: boolean): string => {
    const tag = node.nodeName;
    const allowed = Object.hasOwn(ELEMENTS, tag) && (tag !== 'svg' || isRoot) ? ELEMENTS[tag]! : fail(`<${tag}> is not allowed`);
    let attributes = isRoot ? ' xmlns="http://www.w3.org/2000/svg"' : '';
    for (const { name: key, value } of Array.from(node.attributes ?? [])) {
      if (isRoot && key === 'xmlns') {
        if (value !== 'http://www.w3.org/2000/svg') fail('wrong xmlns');
        continue;
      }
      if (!allowed.includes(key)) fail(`attribute "${key}" is not allowed on <${tag}>`);
      let out = value;
      if (key === 'class') {
        for (const c of value.split(/\s+/).filter(Boolean)) if (!CLASSES.has(c)) fail(`unknown class "${c}"`);
      } else if (key === 'clip-path' || MARKERS.includes(key)) {
        const target = /^url\(#([A-Za-z][\w-]*)\)$/.exec(value)?.[1] ?? fail(`${key} must be url(#id) of this figure`);
        references.push(target);
        out = `url(#${prefix}${target})`;
      } else {
        if (!VALUES[key]!.test(value)) fail(`${key}="${value}" is not allowed on <${tag}>`);
        if (key === 'id') {
          if (ids.has(value)) fail(`id "${value}" is used twice`);
          ids.add(value);
          out = prefix + value;
        }
      }
      attributes += ` ${key}="${escape(out)}"`;
    }
    let inner = '';
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 1) inner += write(child, false);
      else if (child.nodeType === 3) {
        const text = child.nodeValue ?? '';
        if (HOLDS_TEXT.has(tag)) inner += escape(text.replace(/\s+/g, ' '));
        else if (text.trim()) fail(`stray text in <${tag}>: "${text.trim().slice(0, 30)}"`);
      } else if (child.nodeType !== 8) fail(`unexpected content in <${tag}>`);
    }
    return `<${tag}${attributes}>${inner}</${tag}>`;
  };

  const markup = write(root, true);
  for (const id of references) if (!ids.has(id)) fail(`url(#${id}) points at nothing`);

  const box = /viewBox="([^"]*)"/.exec(markup.slice(0, markup.indexOf('>')))?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (!box || box.length !== 4) return fail('the <svg> needs a viewBox');
  const [x, y, width, height] = box as [number, number, number, number];
  if (x !== 0 || y !== 0 || width !== FIGURE_WIDTH || !(height > 0 && height <= FIGURE_MAX_HEIGHT))
    fail(`viewBox must be "0 0 ${FIGURE_WIDTH} H" with H at most ${FIGURE_MAX_HEIGHT}`);
  return markup;
}
