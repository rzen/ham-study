// Check that converting formulas to LaTeX changed their presentation only:
// reads the changed explanations and card formulas back into plain text and
// compares them with the committed version, or the one given.
//
//   npm run check:math              against HEAD
//   npm run check:math -- <commit>  against another commit
//
// Digits, letters, units, operators and prose must come out the same, in the
// same order. Brackets and spaces are not compared, because a fraction bar or
// a root sign stands in for brackets: review those by eye.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const against = process.argv[2] ?? 'HEAD';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 });

const SYMBOLS = {
  times: '×', cdot: '·', div: '/', approx: '≈', pm: '±', le: '≤', ge: '≥', ne: '≠', to: '→', rightarrow: '→', circ: '°', infty: '∞', propto: '∝', lvert: '|', rvert: '|', sqrt: '√',
  pi: 'π', Omega: 'Ω', omega: 'ω', mu: 'µ', lambda: 'λ', theta: 'θ', phi: 'φ', Delta: 'Δ', Gamma: 'Γ', rho: 'ρ', epsilon: 'ε', varepsilon: 'ε', beta: 'β', alpha: 'α', eta: 'η', tau: 'τ', angle: '∠',
  log: 'log', ln: 'ln', sin: 'sin', cos: 'cos', tan: 'tan', arctan: 'arctan', left: '', right: '', text: '', mathrm: '', operatorname: '', quad: '', qquad: '',
};
/** Characters of the plain notation that LaTeX builds from ordinary ones. */
const PLAIN = { '½': '1/2', '¼': '1/4', '⅔': '2/3', ᴺ: 'N', ₛ: 's', ₚ: 'p' };
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉';

/** LaTeX or the older plain notation as bare characters; unknown commands stay visible as a difference. */
function flatten(source, latex) {
  let s = source.normalize('NFC').replaceAll('μ', 'µ');
  if (latex) {
    s = s.replaceAll('{,}', ',').replace(/\\[,;:! ]/g, '').replace(/\\([%$#&_{}])/g, '$1');
    // \frac{a}{b} -> a / b, innermost first
    for (let before = ''; before !== s; ) {
      before = s;
      s = s.replace(/\\[dt]?frac\{((?:[^{}]|\{[^{}]*\})*)\}\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g, '$1 / $2');
    }
    s = s.replace(/\\([a-zA-Z]+)/g, (all, name) => SYMBOLS[name] ?? all);
  }
  return s
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUPERSCRIPTS.indexOf(c))
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUBSCRIPTS.indexOf(c))
    .replace(/[½¼⅔ᴺₛₚ]/g, (c) => PLAIN[c])
    .replace(/[⁻−]/g, '-')
    .replaceAll('÷', '/')
    .replace(/[\s`$^_(){}[\]]/g, '');
}

let compared = 0;
let failed = 0;
function compare(where, before, after, latex) {
  if (before === after) return;
  compared++;
  const [a, b] = [flatten(before, false), flatten(after, latex)];
  // a file converted earlier has LaTeX on both sides
  if (a === b || flatten(before, true) === b) return;
  failed++;
  let i = 0;
  while (a[i] === b[i]) i++;
  console.error(`${where}: "…${a.slice(Math.max(0, i - 15), i + 25)}" became "…${b.slice(Math.max(0, i - 15), i + 25)}"`);
}

const files = git('diff', '--name-only', '--relative', against, '--', 'src/data/explanations', 'src/data/cards/*.json').split('\n').filter(Boolean);
for (const file of files) {
  const old = JSON.parse(git('show', `${against}:./${file}`));
  const now = JSON.parse(readFileSync(join(root, file), 'utf8'));
  if (file.startsWith('src/data/cards/')) {
    const items = (card) => (card.blocks ?? []).flatMap((b) => (b.type === 'formulas' ? b.items : []));
    items(old).forEach(({ expr, label }, i) => {
      compare(`${file} "${expr}"`, expr, items(now)[i]?.expr ?? '', false);
      compare(`${file} "${expr}" label`, label, items(now)[i]?.label ?? '', true);
    });
    continue;
  }
  for (const id of new Set([...Object.keys(old), ...Object.keys(now)]))
    for (const field of ['why', 'tip']) compare(`${id} ${field}`, old[id]?.[field] ?? '', now[id]?.[field] ?? '', true);
}

// On a card the plain form stays next to the LaTeX: compare the two whether committed or not.
const cards = join(root, 'src/data/cards');
for (const file of readdirSync(cards).filter((f) => f.endsWith('.json')))
  for (const block of JSON.parse(readFileSync(join(cards, file), 'utf8')).blocks)
    if (block.type === 'formulas') for (const { expr, tex } of block.items) if (tex) compare(`${file} "${expr}"`, expr, tex, true);

console.log(`${compared} converted texts compared, ${failed} changed in more than presentation`);
process.exit(failed ? 1 : 0);
