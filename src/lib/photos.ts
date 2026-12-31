// The rules for photographs on cards, shared by the build, the tests and
// scripts/card-photo.mjs. Keep this free of imports: node runs it directly.

/** One entry of src/data/cards/photos/credits.json */
export interface PhotoCredit {
  file: string;
  /** the Commons page title, "File:…" */
  title: string;
  author: string;
  license: string;
  /** required for the CC licences; Commons gives none for most public domain files */
  licenseUrl?: string;
  source: string;
  changes: string;
  width: number;
  height: number;
}

export const MAX_PHOTO_BYTES = 400 * 1024;

/** Public domain, CC0, CC BY and CC BY-SA (any version, ported or not). Nothing else. */
export const allowedLicense = (license: string): boolean =>
  /^(Public domain|CC0( 1\.0)?|CC BY(-SA)? [1-4]\.\d( [a-z]{2,})?)$/.test(license);

export const needsNoAuthor = (license: string): boolean => /^(Public domain|CC0)/.test(license);

/** Throws, naming the photo, unless the value is a usable credit. */
export function validateCredit(value: unknown, name: string): PhotoCredit {
  const fail = (what: string): never => {
    throw new Error(`photos/credits.json, "${name}": ${what}`);
  };
  if (typeof value !== 'object' || value === null) fail('must be an object');
  const c = value as Record<string, unknown>;
  for (const field of ['file', 'title', 'author', 'license', 'source', 'changes'])
    if (typeof c[field] !== 'string' || !(c[field] as string).trim()) fail(`${field} must be a string`);
  for (const field of ['width', 'height'])
    if (!Number.isInteger(c[field]) || (c[field] as number) <= 0) fail(`${field} must be a positive integer`);
  const credit = value as PhotoCredit;
  if (![`${name}.jpg`, `${name}.png`, `${name}.webp`].includes(credit.file)) fail(`file must be ${name}.jpg, .png or .webp`);
  if (!allowedLicense(credit.license)) fail(`license "${credit.license}" is not allowed`);
  if (!credit.source.startsWith('https://commons.wikimedia.org/wiki/File:')) fail('source must be a Commons File page');
  if (credit.licenseUrl !== undefined && !credit.licenseUrl.startsWith('https://')) fail('licenseUrl must be https');
  if (credit.license.startsWith('CC') && !credit.licenseUrl?.startsWith('https://creativecommons.org/'))
    fail('a Creative Commons licence needs its licenseUrl');
  return credit;
}
