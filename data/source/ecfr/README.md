# 47 CFR: Part 97, and single sections of Parts 1 and 15 (vendored)

Verbatim copies from eCFR; run `npm run import:rules` to regenerate
`src/data/rules/`. License: public domain (work of the US Government).

## Part 97, Amateur Radio Service

- Origin: <https://www.ecfr.gov/api/versioner/v1/full/2026-12-28/title-47.xml?part=97>
  (the API needs `curl --compressed`)
- Current as of: 2026-12-28
- Output: `src/data/rules/part97.json`

To update, add the newer XML here and change `SOURCE` and `AS_OF` in
`scripts/import-rules.mjs`.

## Sections of other parts

Only the sections this site cites, whole, one file each.

- Origin: `https://www.ecfr.gov/api/versioner/v1/full/2026-12-30/title-47.xml?part=1&section=1.1310`,
  and the same for § 1.931, § 1.949, § 1.1307 and § 15.5
- Current as of: 2026-12-30
- Output: `src/data/rules/part1.json`, `src/data/rules/part15.json`

To update, pick a date (`https://www.ecfr.gov/api/versioner/v1/titles.json` has
the latest one for title 47) and fetch every section for it:

```sh
DATE=2026-12-30
for s in 1.931 1.949 1.1307 1.1310 15.5; do
  curl --compressed -fsS -o "data/source/ecfr/section-$s-$DATE.xml" \
    "https://www.ecfr.gov/api/versioner/v1/full/$DATE/title-47.xml?part=${s%%.*}&section=$s"
done
```

Then change `asOf` in `PARTIAL` in `scripts/import-rules.mjs`, delete the older
files and run `npm run import:rules`. To add a section, fetch its file and list
it in `PARTIAL`.

eCFR has the two formulas of § 1.1307(b)(3) only as pictures. Their text is
typed out in `GRAPHICS` in the importer, from
<https://img.federalregister.gov/ER01AP20.004/ER01AP20.004_original_size.png> and
<https://img.federalregister.gov/ER01AP20.005/ER01AP20.005_original_size.png>.
A picture that is not listed there stops the import.
