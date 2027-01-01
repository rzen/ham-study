// List the abbreviations in every question, answer and explanation, as the
// worklist for the glossary.
//
//   npm run glossary:candidates             rewrite data/glossary/candidates.json and print the totals
//   npm run glossary:candidates -- --all    also print every token found, with its class
//   npm run glossary:candidates -- --todo   also print the in-scope ones that have no entry yet
//
// The lists below sort what is found. A token that none of them knows counts as
// in scope: after a pool update, look through --todo and add what is noise.
// Counts are of questions, not of occurrences.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { questionTexts } from '../src/lib/glossary.ts';

const POOLS = ['technician', 'general', 'extra'];
const at = (path) => new URL(`../${path}`, import.meta.url);
const json = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const jsonFiles = (dir) => readdirSync(at(dir)).filter((f) => f.endsWith('.json')).map((f) => json(`${dir}/${f}`));
const words = (s) => new Set(s.trim().split(/\s+/));

/** Compounds that are one term; any other is split at its hyphens, dots and slashes. */
const COMPOUNDS = words('WSJT-X D-STAR G-TOR SSB-SC Wi-Fi AX.25 X.25 DVB-T Ω/V HF/MF NP0/C0G I/Q PL-259 SO-239 RG-58 RG-213 RJ-45 DB-25 PRB-1 EIS-97 TO-220 RS-213 RS-232 W5YI-VEC N-P-N P-N-P');
const SAME = { 'U.S': 'US', PL259: 'PL-259', PacTOR: 'PACTOR', KHz: 'kHz', KHZ: 'kHz', mHz: 'kHz', mHZ: 'kHz', 'I-Q': 'I/Q', 'N-P-N': 'NPN', 'P-N-P': 'PNP', wpm: 'WPM', GaAs: 'GaAs' };
/** Abbreviations written in lower case, which only a list can find. */
const LOWER = words('balun codec modem op-amp');

/** (b) Out of scope: the metric-prefixes and electrical-quantities cards cover these. */
const UNITS = words('kHz MHz GHz mW kW pW mV mA mH nH µH pF nF µF µV µA mAh Ah kV kΩ MΩ µW Ω/V');
/** (c) Call signs, made-up part numbers, part and figure labels, formula symbols and the like. */
const NOISE = words(`N2XYZ K1ABC KF1XXX KA1X W1XX KL7CC W3 W5YI-VEC II III IV XC XL XX UN DA PE iN ELI ICE PIE EBC AB L/R R/L AA DNA EIS-97
  304A FN31 DXer WIDE3 WIDEn RPT SC L-C EP RS-213 DXers DXpedition DXpeditions FT8converter reQuest WSPRnet`);
/** (d) Words in capitals. Gate names (AND, OR, NOT) are not abbreviations either; NAND, NOR and XOR are. */
const WORDS = words('NOT ALL EXCEPT AND OR TUNE LOAD COUPLING MONITOR LISTEN WIDE ON OFF TO');
/** (e) Needs care: whether it is in scope, and how to match or word it. */
const AMBIGUOUS = {
  IF: [true, 'Matched only in capitals, so "if" is safe.'],
  AM: [true, 'Matched only in capitals. No question has a time such as "8 AM"; if one comes, exclude it.'],
  PM: [true, 'Phase modulation everywhere; no times of day.'],
  RF: [true, 'In E7G02, E7G07 and E7G09–E7G11 it is the feedback resistor of figure E7-3; those are excluded.'],
  US: [false, 'The country. Every reader knows it.'],
  TV: [false, 'Every reader knows it.'],
  CQ: [true, 'Always the call. Safe.'],
  DX: [true, 'Distance, or a distant station. "DXpedition" and "DXers" are words of their own and do not match.'],
  ID: [false, 'Plain English for identification, or a radio ID number.'],
  IC: [true, 'Integrated circuit everywhere, not "in charge". Safe.'],
  PIN: [true, 'The diode, p-type/intrinsic/n-type; a "pin" of a chip is lower case.'],
  PN: [true, 'The p-n junction, not pseudo-noise.'],
  LO: [true, 'Local oscillator. Safe in capitals.'],
  VE: [true, 'Volunteer examiner, not the Canadian call sign prefix.'],
  PL: [true, 'One use, "PL tone" (T2B02). PL-259 does not match it, nor any other part number.'],
  AG: [true, 'Added to a call sign by new Generals. Not silver or "antigravity".'],
  AR: [true, 'Prosign, only in G2C08. Word it as "end of message".'],
  SK: [true, 'Prosign, only in G2C08.'],
  KN: [true, 'Prosign.'],
  BK: [true, 'Prosign.'],
  DE: [true, 'CW for "from" (G1B07). Only in capitals.'],
  UTC: [true, 'In E1C03 and E1C07 it is the Utilities Technology Council, NOT Coordinated Universal Time. Give both.'],
  SS: [true, 'Spread spectrum in the rules\' table (E1F01).'],
  SAR: [true, 'Specific absorption rate (E0A08); elsewhere search and rescue. The entry gives both.'],
  DF: [true, 'Direction finding.'],
  ALE: [true, 'Automatic link establishment. Only in capitals.'],
  PSK: [true, 'Also the first part of PSK31 and QPSK, which are entries of their own: longer words never match a shorter term.'],
  NEC: [true, 'Two meanings: the National Electrical Code, and the Numerical Electromagnetics Code for modelling antennas (E2C02, E9B09). Give both.'],
  RC: [true, 'Resistor-capacitor, as in RC circuit; not remote control.'],
  LC: [true, 'Inductor-capacitor. Inside a formula it is L times C, and does not match.'],
  RLC: [true, 'Resistor-inductor-capacitor.'],
  MF: [true, 'Medium frequency. The unit mF is different in case.'],
  HF: [true, 'High frequency. Safe in capitals.'],
  SOL: [true, 'Short, open, load: calibrating a network analyzer (E4B05).'],
  CLOVER: [true, 'A digital mode (G1C07), in capitals though it is a name, not an abbreviation.'],
  F1: [false, 'An ionospheric layer, but also a tone or signal frequency (G8B13). Better left to the ionosphere card.'],
  F2: [false, 'See F1.'],
  F3: [false, 'See F1.'],
  S9: [false, 'A signal strength reading. An entry for "S-units" would need forms S1 to S9.'],
  S8: [false, 'See S9.'],
  S1: [false, 'See S9.'],
  'U/V': [false, 'Satellite mode letters (uplink/downlink band). The satellite card has them all.'],
  '73': [false, 'Best regards (G1B07), but a number everywhere else: would need "exclude" for each.'],
  MFSK16: [true, 'MFSK, 16 tones. Make it and MFSK32 forms of one MFSK entry, or separate entries.'],
  WPM: [true, 'Also written "wpm": use forms, or caseInsensitive.'],
  balun: [true, 'Lower case. Use caseInsensitive for the start of a sentence.'],
  codec: [true, 'Also written CODEC: use caseInsensitive.'],
  modem: [true, 'Lower case. Use caseInsensitive.'],
  'op-amp': [true, 'Use caseInsensitive, and "operational amplifier" as the expansion, which is not matched.'],
};
const CLASSES = { inScope: '(a) in scope', units: '(b) units', noise: '(c) noise', words: '(d) ordinary words', ambiguous: '(e) ambiguous' };

/** "S11", "R1", "C3", "G5", "T-2", "E7-3", "3F1": component numbers, figure labels, indices. S-parameters are left in. */
const LABEL = /^(?:[A-Z]\d{1,2}|[TGE]\d?-\d|\dF\d)$/;
const isUnit = (t) => UNITS.has(t);

function classify(token) {
  if (AMBIGUOUS[token]) return 'ambiguous';
  if (isUnit(token)) return 'units';
  if (WORDS.has(token)) return 'words';
  if (NOISE.has(token) || (LABEL.test(token) && !/^(?:S[12][12]|Q65)$/.test(token))) return 'noise';
  return 'inScope';
}

/** Two capitals, a capital with a digit, or a capital after a small letter ("dBm"). */
const isAbbreviation = (t) => /\p{Lu}.*\p{Lu}|\p{Lu}.*\d|\d.*\p{Lu}|^\p{Ll}+\p{Lu}/u.test(t) || LOWER.has(t.toLowerCase()) || UNITS.has(t);

/** The abbreviations in one word of a text, plurals and possessives undone. */
function candidatesIn(word) {
  if (SAME[word]) return [SAME[word]];
  const bare = word.replace(/(?:'s|s'|(?<=[\p{Lu}\d])s)$/u, '');
  if (SAME[bare]) return [SAME[bare]];
  if (COMPOUNDS.has(bare) || LABEL.test(bare)) return [bare];
  if (LOWER.has(bare.toLowerCase())) return [bare.toLowerCase()];
  const parts = bare.split(/[-./]/);
  if (parts.length > 1) return parts.flatMap(candidatesIn);
  // "3dB", "120V": the number is not part of it
  const unit = bare.replace(/^\d+(?=(?:dB|V|A|W)$)/, '');
  // Three letters or so; a longer word with one odd capital is a name such as EchoLink, which counts.
  return unit.length > 1 && isAbbreviation(unit) ? [unit] : [];
}

const entries = jsonFiles('src/data/glossary').flat();
const entryOf = new Map(entries.flatMap((e) => [e.term, ...(e.match?.forms ?? [])].map((form) => [form, e.id])));
const found = new Map();
for (const pool of POOLS) {
  const explanations = Object.assign({}, ...jsonFiles(`src/data/explanations/${pool}`));
  for (const q of json(`src/data/pools/${pool}.json`).questions) {
    const seen = new Set();
    const e = explanations[q.id];
    for (const text of questionTexts(q, e))
      for (const m of text.replace(/[‘’]/g, "'").matchAll(/Ω\/V|[\p{L}\p{N}]+(?:[-./'][\p{L}\p{N}]+)*/gu))
        for (const token of candidatesIn(m[0])) {
          if (seen.has(token)) continue;
          seen.add(token);
          const t = found.get(token) ?? { term: token, questions: 0, pools: {}, examples: [] };
          found.set(token, t);
          t.questions++;
          t.pools[pool] = (t.pools[pool] ?? 0) + 1;
          if (t.examples.length < 3) {
            const from = Math.max(0, m.index - 40);
            t.examples.push({ id: q.id, text: text.slice(from, m.index + m[0].length + 40).replace(/\s+/g, ' ').trim() });
          }
        }
  }
}

const rows = [...found.values()]
  .map((t) => {
    const kind = classify(t.term);
    const [inScope, note] = AMBIGUOUS[t.term] ?? [kind === 'inScope'];
    const entry = entryOf.get(t.term);
    return { kind, inScope, row: { ...t, ...(note ? { note } : {}), ...(entry ? { entry } : {}) } };
  })
  .sort((a, b) => b.row.questions - a.row.questions || (a.row.term < b.row.term ? -1 : 1));
const worklist = rows.filter((r) => r.inScope).map((r) => r.row);
const todo = worklist.filter((r) => !r.entry);

mkdirSync(at('data/glossary/'), { recursive: true });
writeFileSync(
  at('data/glossary/candidates.json'),
  `${JSON.stringify({ about: 'Made by npm run glossary:candidates; do not edit. Counts are of questions. "entry" is set once the glossary has the term.', terms: worklist }, null, 1)}\n`,
);

const line = ({ term, questions, pools, entry }) =>
  `${term.padEnd(12)} ${String(questions).padStart(4)}  ${POOLS.map((p) => `${p[0].toUpperCase()}${pools[p] ?? 0}`).join(' ').padEnd(13)}${entry ? ` entry: ${entry}` : ''}`;
if (process.argv.includes('--all'))
  for (const [kind, title] of Object.entries(CLASSES)) {
    console.log(`\n${title}`);
    for (const r of rows.filter((x) => x.kind === kind)) console.log(`  ${line(r.row)}${r.row.note ? `  [${r.inScope ? 'in' : 'out'}] ${r.row.note}` : ''}`);
  }
if (process.argv.includes('--todo')) for (const r of todo) console.log(line(r));
for (const [kind, title] of Object.entries(CLASSES)) {
  const of = rows.filter((r) => r.kind === kind);
  console.log(`${title}: ${of.length}${kind === 'ambiguous' ? `, ${of.filter((r) => r.inScope).length} in scope` : ''}`);
}
console.log(`data/glossary/candidates.json: ${worklist.length} in scope, ${todo.length} without an entry`);
