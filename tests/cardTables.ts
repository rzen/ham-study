// The hand-written card tables, read from disk as the build reads them.
import { readFileSync } from 'node:fs';
import { parseCardTable } from '../src/lib/cardTable';

export const tablesDir = new URL('../src/data/cards/tables/', import.meta.url);

export const readTable = (name: string) => parseCardTable(readFileSync(new URL(`${name}.html`, tablesDir), 'utf8'), name);
export const tableRows = (name: string) => readTable(name).rows;
