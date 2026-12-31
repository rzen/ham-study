// List every question that mentions a frequency or a band, as the starting point
// for the exam charts in src/data/charts/<pool>.json.
//
//   npm run charts:candidates -- <technician|general|extra> [--all]
//
// Q = question, A = keyed answer, D = another answer, E = explanation. Mentions
// only in D or E are left out unless --all is given. Read each question before
// adding a row: many mention a frequency only to set the scene.
import { readFileSync, readdirSync } from 'node:fs';

const MENTION =
  /\d[\d.,]*\s*(?:-|–|to|and|through)?\s*[\d.,]*\s*(?:[kMG]?Hz\b|kilohertz|megahertz|gigahertz)|\b\d[\d.]*(?:\s*-\s*|\s+)(?:meters?|centimeters?|cm|m)\b|\b(?:LF|MF|HF|VHF|UHF|SHF|EHF|microwave)\b/gi;

const args = process.argv.slice(2);
const pool = args.find((a) => !a.startsWith('--'));
if (!pool) {
  console.error('usage: npm run charts:candidates -- <technician|general|extra> [--all]');
  process.exit(2);
}
const at = (path) => new URL(`../src/data/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const explanations = Object.assign({}, ...readdirSync(at(`explanations/${pool}/`)).map((f) => read(`explanations/${pool}/${f}`)));
const mentions = (text) => [...new Set((text ?? '').match(MENTION) ?? [])];

let listed = 0;
let total = 0;
for (const q of read(`pools/${pool}.json`).questions) {
  const where = {
    Q: mentions(q.question),
    A: mentions(q.answers[q.correct]),
    D: mentions(q.answers.filter((_, i) => i !== q.correct).join(' | ')),
    E: mentions([explanations[q.id]?.why, explanations[q.id]?.tip].join('\n')),
  };
  if (!Object.values(where).some((m) => m.length)) continue;
  total++;
  if (!args.includes('--all') && !where.Q.length && !where.A.length) continue;
  listed++;
  console.log(`${q.id} ${q.question}\n  = ${q.answers[q.correct]}`);
  for (const [key, found] of Object.entries(where)) if (found.length) console.log(`  ${key}: ${found.join('; ')}`);
}
console.error(`${pool}: ${listed} listed, ${total} with any mention`);
