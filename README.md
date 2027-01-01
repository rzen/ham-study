# ham-study

A self-study web app for the US amateur radio license exams. It is a fully
static Astro site: no server, no accounts, all progress stays in the browser.

**Live site: <https://rzen.github.io/ham-study/>**

![Study mode: a question with the correct answer highlighted, its explanation with the quoted FCC rule, and the options rail](docs/screenshot.png)

## Quick start

To study, open the [live site](https://rzen.github.io/ham-study/); there is nothing to install or sign up for.

1. Pick a license: Technician, General or Extra.
2. Read in **Study** mode (answer and explanation shown), or switch to **Practice** in the rail to commit answers and keep score.
3. Mark questions **Know it** or **Need follow-up** as you go, then filter to the follow-ups for another pass.
4. Use **Save** in the rail to keep your progress in a file; **Restore** loads it on another browser or device.

To run it yourself (Node 22.23.4 or later):

```sh
git clone https://github.com/rzen/ham-study.git
cd ham-study
npm install
npm run dev     # then open the URL it prints
```

| License | Pool | Valid | Questions | Figures | Exam |
|---|---|---|---|---|---|
| Technician (Element 2) | 2026–2030 | July 1, 2026 – June 30, 2030 | 409 | 3 | 35 questions, 26 to pass |
| General (Element 3) | 2023–2027 | July 1, 2023 – June 30, 2027 | 423 | 1 | 35 questions, 26 to pass |
| Extra (Element 4) | 2024–2028 | July 1, 2024 – June 30, 2028 | 599 | 10 | 50 questions, 37 to pass |

Reference cards (117) are attached to questions in all three pools: 393 Technician, 400 General and 592 Extra questions show at least one.

## Key features

- **Study mode**: question and answers beside an explanation pane; the highlight on the correct answer fades in a second after the question opens, to draw the eye to it. The question's subelement and group are named above it, in practice mode too.
- **Practice mode**: choose, then commit; answers lock, are marked right or wrong, and the score is tracked on screen. The explanation appears after committing. Answer options are shown in a scrambled order that stays put for the run; "All these choices are correct" keeps its place.
- **Explanations** with memory aids, and the exact FCC rule paragraph quoted where a rule is the answer. Formulas in explanations and on reference cards are typeset (fractions, roots, superscripts) with KaTeX at build time; no maths script runs in the browser. Authoring rules are in [docs/explanation-math.md](docs/explanation-math.md), and `npm run check:math` compares converted formulas with their originals.
- **Local copy of FCC Part 97**, plus the sections of Parts 1 and 15 that the site cites, linked from questions and explanations, with a link to the official eCFR text.
- **Undo and history**: replacing, merging or resetting progress first saves a restore point in this browser, so it can be undone on the spot or later from **History** in the rail (up to 20 restore points, each can be restored or downloaded, with storage usage shown). Replace and Reset ask first, and Replace says exactly what would be lost. How progress is stored is described in [docs/storage.md](docs/storage.md).
- **Options always in view**: a right-hand rail (below the content on smaller screens) holds mode, progress, order, filter, scope, session tools and shortcuts.
- **Glossary** (`/glossary/`): every abbreviation used in the questions, with its meaning; searchable, filterable by topic and license class, and printable (also as PDFs). Each question lists the terms it uses under its explanation. Format and matching rules are in [docs/glossary.md](docs/glossary.md); `npm run glossary:candidates` lists abbreviations that have no definition yet.
- **Run timer and history**: time spent on the run (only while the page is in front and in use), total time since it started, and the average per question; the newest 200 runs of each pool are kept in Run history with their scope, mode, times and score, and travel with the session file.
- **Sample test**: one random question from each group, as on the real exam (35/35/50), with no feedback until you submit; scored against the FCC passing score, with a breakdown by subelement and a report of missed questions you can study or flag.
- **Known issues** (`/review/`): what on the site is uncertain or unverified, grouped by area, each with links to the places affected and a prefilled GitHub issue link. The list is `src/data/review.json`.
- **Progress chart**: a slim column per subelement showing how much you know and how much needs follow-up, in the study screen and on each license card on the home page, with when you started and how your last practice run went.
- **Reference cards** (`/reference/`): band plan, formulas, decibels and other background shown under an explanation, with the row the question is about highlighted. Some carry openly licensed photographs, credited under each one. Hidden in practice mode until you commit an answer. The list of cards can be searched by any word on a card and filtered by illustration (drawings, photos, or still wanted), and both are kept in the URL.
- **Reference cards** below the question and explanation at full width, or beside the question in the explanation pane: choose with **Reference** in the rail.
- **Wall charts** (`/charts/`): the US amateur band map with what each license class may use, a larger-type band map for each license with only its own frequencies, one chart per license of the frequencies its questions ask about, the Q signals, and CW codes with phonetics, each a one-page PDF.
- **Question list** (`/<pool>/questions/`): search, filter and sort every question, see your status and last practice result, expand a row for answers and explanation, flag it there, or open it in study. The view is kept in the URL.
- **Buttons stay put**: Back, Next and the two flag buttons sit above the question and stick to the top; the set flag shows as pressed (press it again to clear).
- **Changelog** (`/changelog/`), generated from [CHANGELOG.md](CHANGELOG.md).
- **Licensing basics** (`/licensing/`): a short primer on the three license classes, the steps from FRN to call sign, fees, renewal and how the question pools work, with each rule linked to the local Part 97 text.
- **Resources** (`/resources/`): a curated list of external links by topic (official sites, regulations, forums, tools, blogs, YouTube channels), kept in `src/data/resources.json` and checked by tests.
- **Contributing** (`/contribute/`): how to report a mistake, improve an explanation or card, suggest a resource or change the code; rendered from [CONTRIBUTING.md](CONTRIBUTING.md).
- **Footer** on every page: license, utility links (the list is `UTILITY_LINKS` in `src/lib/links.ts`; add an entry there to show another), a disclaimer, and an [acknowledgements](src/pages/acknowledgements.astro) page listing the sources.
- **Flags**: mark any question "Know it" or "Need follow-up" (K, F). Flagging stays on the question; pressing the set flag clears it. Next moves on.
- **Jump** within the current run: the position line is editable (a number, a question id such as `E1C09`, or a group id such as `E5B`), with a section picker beside it. J focuses it. Only the position moves.
- **Runs**: in order or shuffled, whole pool or chosen sections, with flag filters; reload resumes where you left off.
- **End-of-run summary** with one-tap restart or a follow-ups-only run.
- **Figures** from the pool shown with their questions, tap to enlarge.
- **Portable progress**: save your session to a JSON file and restore it later. Restoring says what will happen first, and where this browser and the file each have progress of their own, you can merge the two or replace yours.
- **Keyboard shortcuts**, light and dark themes (follows the system until you choose with the button in the footer of any page), two panes on wide screens and one column on phones.

## Session files

**Save** writes the progress for every license to a JSON file named for the local date and time, `ham-study-session-YYYY-MM-DD-HHMMSS.json`. **Restore** always shows what the file and this browser hold, and what will happen, before doing it:

| Situation | Choices |
|---|---|
| This browser has no progress | Restore |
| Both hold the same progress | Close |
| The file has all of this browser's progress and more | Restore (loads the file as is, including your place in the run) |
| This browser has all of the file's progress and more | Keep current, or Replace |
| Each has something the other lacks | Merge, or Replace |

Replace asks again before discarding anything, stating how many flags and practice runs would be lost. Replace, Merge and Reset each save a restore point first, so they can be undone right away or later from **History**. Session files written by earlier versions of the site still restore.

Progress means flags, practice history and start dates, not your place in a run or answers. Merging works per license:

- Flags: every flagged question from either side; where both flag it, the more recently set flag wins (this browser's on a tie). A flag you cleared after saving the file comes back.
- Practice history: both histories combined, one entry per run (the later one where both have it), newest 100 kept.
- Started date: the earlier of the two.
- The current run (mode, order, scope, filter, position and answers): this browser's. A license you have not used here takes the file's.

## Run, build, test

Requires Node 22.23.4 or later (developed on Node 24).

```sh
npm install
npm run dev           # local dev server
npm run build         # static site in dist/
npm run preview       # serve the build
npm test              # unit tests
npm run check:links   # build under /ham-study/ and verify every internal link
npm run import:pool   # regenerate pool data and figures
npm run import:rules  # regenerate the Part 97 data
npm run cards:figure -- <name>   # check and preview a card figure
npm run cards:photo -- <name> "File:…"   # fetch a card photo from Wikimedia Commons
npm run cards:overflow   # check that no card runs off a phone screen (needs Chrome)
npm run charts:pdf    # print the wall charts to public/charts/ (needs Chrome)
```

## Layout

| Path | Contents |
|---|---|
| `data/source/russolsen/` | Vendored question source (Apache-2.0), verbatim |
| `data/source/syllabus/` | Subelement and group titles from the NCVEC syllabus |
| `data/source/ecfr/` | Vendored 47 CFR XML: Part 97, and the cited sections of Parts 1 and 15 (public domain) |
| `scripts/` | Importers; source-specific pool adapters in `scripts/sources/` |
| `src/data/pools/`, `src/data/rules/` | Generated, committed data. Do not edit by hand |
| `src/data/explanations/<pool>/` | Explanations, one file per question group |
| `public/figures/<pool>/` | Figure images, copied by the importer |
| `src/lib/` | Framework-free logic (unit tested) |
| `src/components/` | The Preact study app |
| `src/pages/` | Home, `/<pool>/`, `/rules/`, and the `/data/<pool>.json` endpoint |

## Deploying

The site is published at <https://rzen.github.io/ham-study/> by GitHub Actions ([deploy.yml](.github/workflows/deploy.yml)): every push to `main`, or a manual run, tests, builds, checks the links and deploys to GitHub Pages. Once per repository, set **Settings → Pages → Source** to **GitHub Actions**.

The address is derived from the repository's Pages settings, not configured here. The workflow passes what GitHub reports to the build as two environment variables:

| Variable | Meaning | When unset |
|---|---|---|
| `SITE_URL` | Origin the site is served from | none |
| `BASE_PATH` | Path under that origin, such as `/ham-study` | `/` |

Local `npm run dev` and `npm run build` set neither, so they serve at `/`.

**Custom domain or rename:** change it in the Pages settings (of this repository, or of the user site whose domain it inherits), then run the workflow again. No code changes.

**Internal links** go through `withBase()` in [src/lib/url.ts](src/lib/url.ts). Paths stored in data stay root-relative (`/figures/...`); the base is added when pages and `/data/*.json` are built. A link that skips this fails `npm run check:links`, and with it the deployment.

## Pool data

Each question in `src/data/pools/<pool>.json` has `id`, `group`, `question`,
four `answers` and `correct` (0–3), plus optionally `figure` and `refs`, an
array of rule citations such as `["97.221(c)(1)", "97.115(c)"]`. The source
adapter normalizes them (shorthand such as `97.305(a), (c)`, `97.301(a-e)` or
`97.5a` is expanded), and the import fails on one it cannot parse. Authorities
outside the CFR that the pools cite (FCC Record, PRB orders, ITU Radio
Regulations) are kept as plain text in `otherRefs`. A cited paragraph that does
not exist links to its section.

## Adding explanations

Create `src/data/explanations/<pool>/<GROUP>.json`, for example `extra/E1B.json` or `technician/T1A.json`:

```json
{
  "E1B01": {
    "why": "First paragraph.\n\nSecond paragraph with **bold** and `code`.",
    "tip": "Optional memory aid",
    "refs": ["97.307(f)(1)"]
  }
}
```

- `why` is plain text: blank lines separate paragraphs; only `**bold**` and `` `code` `` are formatted, and HTML shows as literal text.
- `refs` (optional) lists the provisions that justify the answer. Each cited paragraph is quoted in the explanation pane. Every cited section must be in the local rules, whichever part it is in, or the build and the tests fail; to add one, see `data/source/ecfr/README.md`.

`npm test` also checks that each id exists and is in the right file. Questions
without an explanation say so in the app.

## Updating data

- **Titles**: edit `data/source/syllabus/<pool>-<edition>.json`, then `npm run import:pool`.
- **Part 97**: add the newer eCFR XML under `data/source/ecfr/`, change `SOURCE` and `AS_OF` in `scripts/import-rules.mjs`, then `npm run import:rules`.
- **A new pool or edition**: put the source files and license in `data/source/russolsen/<pool>-<edition>/` (named `<pool>-<edition>.json`, figures beside it), add `data/source/syllabus/<pool>-<edition>.json`, then add or change the pool's row in `REGISTRY` in `scripts/import-pool.mjs` (pool id, title, edition, valid through, question id prefix) and run `npm run import:pool`. A source in another format also needs an adapter in `scripts/sources/`. Update the expected counts in `tests/import.test.ts`. Pages and the data endpoint pick the pool up.

Saved progress is keyed by pool and question id. A new edition reuses ids, so
decide what happens to old progress before replacing a pool.

## Adding a reference card

Cards are shared between license pools and live in `src/data/cards/<id>.json`; the file name is the id. `data/cards/catalog.json` lists the planned cards and the questions each belongs to (its outlines are sketches, not checked facts).

1. Write the card: `id`, `title`, `summary`, `blocks` and `sources`. Block types are `table` (`columns`, `rows` of `{ key?, cells }`), `formulas` (`items` of `{ expr, label }`), `list` (`items` of `{ term, text }`), `text`, `figure` (`name`, `alt`, optional `caption`; see Card figures below), `photos` and `html` (`name`; see Card tables below). Text takes the same `**bold**` and `` `code` `` subset as explanations; HTML in it shows as literal text. A source is `{ label, cite }` for Part 97 or `{ label, url }`.
2. If the card is not in the catalog, add it there with its `questions`, then run `npm run cards:attach`. This rewrites `src/data/cards/attach/<pool>.json`.
3. To highlight a table row for a question, edit its entry in the attach file from `"card-id"` to `{ "card": "card-id", "row": "<row key>" }`. Re-running the script keeps these.
4. `npm test` checks the files, question ids, row keys and rule citations.

A card that should have an illustration it does not have yet says so in an optional `wanted` list: `"wanted": [{ "kind": "photo", "what": "SO-239 socket" }]`. `kind` is `photo` or `drawing`; `what` is a short noun phrase with no trailing period. The reference list can be filtered to these cards, and readers see a quiet note on the list and the card's page. Remove the entry when the illustration is added.

Attachments to cards that are not written yet are ignored. The band table is also checked against `src/data/rules/part97.json`, so a rules update that moves a band edge fails the tests.

## Adding a photo to a card

`npm run cards:photo -- --search "<terms>"` finds openly licensed photographs on Wikimedia Commons; `npm run cards:photo -- <name> "File:…"` copies one into `src/data/cards/photos/` with its credit. Add a `photos` block naming it to the card. Read [docs/card-photos.md](docs/card-photos.md) first: it covers the licences allowed and what makes a usable picture.

## Card tables

A table that needs more than rows of cells (merged cells, groups, a divider) is written by hand as `src/data/cards/tables/<name>.html` and shown with `{ "type": "html", "name": "<name>" }`. Tags, attributes and classes are limited to a short allowlist, and anything else fails the build. Rows are highlighted by their `data-row` key. Read [docs/card-tables.md](docs/card-tables.md) before writing one; `us-amateur-bands` and `volunteer-exam-system` are examples.

Plain `table` blocks need no care for phones: two columns wrap, and wordy tables of three or more columns stack each row with its column headings. After changing card styles or adding a wide table, run `npm run cards:overflow`. It builds the site, opens every card in headless Chrome at 390, 500 and 820 px, and fails with a list if anything is wider than its card. It is not part of `npm test`, because it needs Chrome.

## Card figures

A card can carry drawings: hand-written SVG files in `src/data/cards/figures/`, inlined into the page so they follow the light and dark themes. A strict allowlist is applied at build time, and `npm run cards:figure -- <name>` checks one and renders it to PNG in both themes. Read [docs/card-figures.md](docs/card-figures.md) before drawing one.

## Wall charts

Nine US Letter pages at `/charts/`, meant to be printed: the full band map, a band map for each license class, the frequencies on each exam, the Q signals, and CW codes with phonetics. The PDFs are in `public/charts/` and **are committed**, because the deploy workflow has no Chrome.

| What | Where |
|---|---|
| Data | `src/data/charts/bands.json` (all four band maps) and `<pool>.json`; the last two charts read the cards `q-signals-full` and `cw-codes-and-phonetics` through `src/lib/codeCharts.ts` |
| Pages | `src/pages/charts/`, `src/components/charts/`, the list in `src/lib/chartList.ts` |
| Print styles | `src/styles/charts.css`, separate from the site's |

After changing any of these, or the rules, pools or cards behind them, run `npm run charts:pdf` and commit the PDFs. It builds the site, prints each chart with the local Chrome (set `CHROME` if it is not found), reports the height each has to spare (keep about 10 pt, for printers that leave less room), and fails if something does not fit or a page count is wrong. To try out a band map that runs over, add it to `MAY_SPILL` in `src/lib/chartList.ts`: that is then reported but not an error.

`npm test` works out the band maps again from Part 97. For the exam charts it checks that every number appears in the questions cited; whether a fact matches the keyed answer is for you to read. `npm run charts:candidates -- <pool>` lists every question that mentions a frequency or a band, the starting point for a new pool edition.

## Licensing

The site's own code and original content (explanations, reference cards) are under the ISC License, in [LICENSE](LICENSE). Third-party data keeps its own terms. The photographs on reference cards are not covered by the ISC License and remain under their own licenses, listed per photo in `src/data/cards/photos/credits.json` and on the site's acknowledgements page.

### Third-party data

| What | Where | Terms |
|---|---|---|
| Question pool data and figure images, from [russolsen/ham_radio_question_pool](https://github.com/russolsen/ham_radio_question_pool); originally NCVEC's | `data/source/russolsen/`, `src/data/pools/`, `public/figures/` | Apache-2.0 (`LICENSE.txt` in each vendored directory). The NCVEC pools are released for public use |
| Syllabus headings, transcribed from the NCVEC pool documents | `data/source/syllabus/` | NCVEC |
| 47 CFR Part 97 and cited sections of Parts 1 and 15, from eCFR | `data/source/ecfr/`, `src/data/rules/` | US government work, public domain |

[NOTICE](NOTICE) records the same.

