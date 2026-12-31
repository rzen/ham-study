// Builds the normalized pool files the app consumes. Run: npm run import:pool
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRussOlsen } from './sources/russolsen.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// One row per shipped pool; everything else follows from it.
// [pool id, title, edition, valid from, valid through, question id prefix, latest errata name, errata date]
const REGISTRY = [
  ['technician', 'Technician', '2026-2030', '2026-07-01', '2030-06-30', 'T', 'errata', '2026-02-19'],
  ['general', 'General', '2023-2027', '2023-07-01', '2027-06-30', 'G', '6th errata', '2026-02-04'],
  ['extra', 'Extra', '2024-2028', '2024-07-01', '2028-06-30', 'E', '4th errata', '2026-02-04'],
];

export const POOLS = REGISTRY.map(([pool, title, edition, validFrom, validThrough, idPrefix, errata, errataDate]) => {
  const name = `${pool}-${edition}`;
  const sourceDir = `data/source/russolsen/${name}`;
  return {
    pool,
    title,
    idPrefix,
    edition,
    validFrom,
    validThrough,
    errata: { name: errata, date: errataDate },
    source: {
      name: `russolsen/ham_radio_question_pool (${name}), Apache-2.0`,
      url: 'https://github.com/russolsen/ham_radio_question_pool',
    },
    questionsFile: `${sourceDir}/${name}.json`,
    figuresDir: sourceDir,
    syllabusFile: `data/source/syllabus/${name}.json`,
    parse: parseRussOlsen,
  };
});

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const clean = (s) => s.replace(/\u00a0/g, ' ').trim();

/**
 * Validate neutral question records plus a syllabus and produce the output
 * contract. Throws with every problem found.
 */
export function buildPool(config, records, syllabus, figureFiles) {
  const errors = [];
  const seen = new Set();
  const idPattern = new RegExp(`^${config.idPrefix}\\d[A-Z]\\d\\d$`);
  const figures = new Set(figureFiles);

  const questions = records.map((r, i) => {
    const where = typeof r.id === 'string' && r.id ? r.id : `record ${i}`;
    if (typeof r.id !== 'string' || !idPattern.test(r.id)) errors.push(`${where}: malformed id`);
    if (seen.has(r.id)) errors.push(`${where}: duplicate id`);
    seen.add(r.id);
    if (!isText(r.question)) errors.push(`${where}: missing question text`);
    if (!Array.isArray(r.answers) || r.answers.length !== 4 || !r.answers.every(isText))
      errors.push(`${where}: needs exactly 4 non-empty answers`);
    if (!Number.isInteger(r.correct) || r.correct < 0 || r.correct > 3)
      errors.push(`${where}: correct out of range`);
    else if ('ABCD'[r.correct] !== r.correctLetter)
      errors.push(`${where}: correct=${r.correct} disagrees with letter ${r.correctLetter}`);

    let figure;
    if (r.figureFile) {
      const m = /^([a-z]\d*-\d+)\.(png|svg|jpg|webp)$/i.exec(r.figureFile);
      if (!m) errors.push(`${where}: unexpected figure name "${r.figureFile}"`);
      else if (!figures.has(r.figureFile)) errors.push(`${where}: figure file ${r.figureFile} is missing`);
      else figure = { id: m[1].toUpperCase(), src: `/figures/${config.pool}/${r.figureFile}` };
    }

    return {
      id: r.id,
      group: String(r.id).slice(0, 3),
      question: isText(r.question) ? clean(r.question) : '',
      answers: Array.isArray(r.answers) ? r.answers.map((a) => clean(String(a))) : [],
      correct: r.correct,
      ...(r.refs?.length ? { refs: r.refs } : {}),
      ...(r.otherRefs?.length ? { otherRefs: r.otherRefs } : {}),
      ...(figure ? { figure } : {}),
    };
  });

  const inQuestions = new Set(questions.map((q) => q.group));
  const inSyllabus = new Set();
  const subelements = (syllabus?.subelements ?? []).map((s) => ({
    id: s.id,
    title: String(s.title ?? '').trim(),
    examQuestions: Number(s.examQuestions ?? 0),
    groups: (s.groups ?? []).map((g) => {
      if (inSyllabus.has(g.id)) errors.push(`syllabus: duplicate group ${g.id}`);
      if (!String(g.id).startsWith(s.id)) errors.push(`syllabus: group ${g.id} filed under ${s.id}`);
      inSyllabus.add(g.id);
      return { id: g.id, title: String(g.title ?? '').trim() };
    }),
  }));
  for (const g of inQuestions) if (!inSyllabus.has(g)) errors.push(`syllabus: group ${g} is missing`);
  for (const g of inSyllabus) if (!inQuestions.has(g)) errors.push(`syllabus: group ${g} has no questions`);

  if (errors.length) throw new Error(`Import of "${config.pool}" failed:\n  ${errors.join('\n  ')}`);

  const { pool, title, edition, validFrom, validThrough, errata } = config;
  const source = { ...config.source, ...(syllabus.source ? { syllabusUrl: syllabus.source } : {}) };
  return { pool, title, edition, validFrom, validThrough, errata, source, subelements, questions };
}

export function serializePool(data) {
  return JSON.stringify(data, null, 2) + '\n';
}

export function loadPool(config, root = ROOT) {
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const figuresDir = join(root, config.figuresDir);
  const figureFiles = existsSync(figuresDir) ? readdirSync(figuresDir) : [];
  return buildPool(
    config,
    config.parse(read(config.questionsFile)),
    JSON.parse(read(config.syllabusFile)),
    figureFiles,
  );
}

function main() {
  for (const config of POOLS) {
    const data = loadPool(config);
    mkdirSync(join(ROOT, 'src/data/pools'), { recursive: true });
    writeFileSync(join(ROOT, `src/data/pools/${config.pool}.json`), serializePool(data));

    const outDir = join(ROOT, 'public/figures', config.pool);
    mkdirSync(outDir, { recursive: true });
    const used = new Set(data.questions.flatMap((q) => (q.figure ? [q.figure.src.split('/').pop()] : [])));
    for (const file of used) copyFileSync(join(ROOT, config.figuresDir, file), join(outDir, file));

    console.log(`${config.pool}: ${data.questions.length} questions, ${used.size} figures`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
