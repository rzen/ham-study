// Writes src/data/cards/attach/<pool>.json from data/cards/catalog.json,
// keeping the "row" highlights already there.  npm run cards:attach
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { buildAttach } from '../src/lib/cards.ts';

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const catalog = read('data/cards/catalog.json');

for (const file of readdirSync(at('src/data/pools'))) {
  const ids = read(`src/data/pools/${file}`).questions.map((q) => q.id);
  const target = `src/data/cards/attach/${file}`;
  const attach = buildAttach(catalog, ids, existsSync(at(target)) ? read(target) : {});
  // a pool the catalog says nothing about gets no file
  if (!Object.keys(attach).length && !existsSync(at(target))) continue;
  // one question per line, so hand edits and diffs stay readable
  const lines = Object.entries(attach).map(([id, entries]) => `  ${JSON.stringify(id)}: ${JSON.stringify(entries)}`);
  writeFileSync(at(target), `{\n${lines.join(',\n')}\n}\n`);
  console.log(`${target}: ${lines.length} questions`);
}
