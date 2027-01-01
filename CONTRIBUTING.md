# Contributing to Ham Study

The explanations and reference cards on [Ham Study](https://rzen.github.io/ham-study/) are study aids. They have not been reviewed by a licensed examiner or subject expert and may contain errors.

That makes a correction from a licensed ham the most useful thing you can contribute. Not sure where to start? **[Known issues](https://rzen.github.io/ham-study/review/)** lists what we already know is uncertain. Checking one item and telling us is a real help.

## Report a mistake

No coding needed. [Open a GitHub issue](https://github.com/rzen/ham-study/issues/new) (you need a GitHub account) and include:

- **Where:** the question id (such as `T5B03`), or the card's name or address (such as <https://rzen.github.io/ham-study/reference/us-amateur-bands/>).
- **What is wrong.**
- **What it should say.**
- **A source:** an FCC rule section, an ARRL or handbook page, or NCVEC errata.

The text of the questions and answers comes from the [NCVEC](https://www.ncvec.org/) question pools and is not edited here, so errors in a pool itself go to NCVEC. Do report it here if this site shows a question differently from the official pool. Explanations, reference cards and the way the site behaves are all fixed here.

## Improve an explanation

Explanations are in `src/data/explanations/<pool>/<GROUP>.json`, one file per question group. The pool is `technician`, `general` or `extra`, and the group is the first three characters of the question id: `T5B03` is in `src/data/explanations/technician/T5B.json`. Each entry is keyed by question id:

```json
{
  "E1B01": {
    "why": "First paragraph.\n\nSecond paragraph with **bold** and `code`.",
    "tip": "Optional memory aid",
    "refs": ["97.307(f)(1)"]
  }
}
```

- `why` is the explanation. Blank lines separate paragraphs. Apart from formulas, only bold and code formatting work, and HTML shows as literal text.
- `tip` is an optional memory aid. Keep it short.
- `refs` lists the rules that justify the answer. When a rule is the answer, cite it: each cited paragraph is quoted beside the explanation. The site has all of Part 97 and selected sections of Parts 1 and 15; a citation outside them fails the tests and the build.
- Write formulas as described in [the formula guide](docs/explanation-math.md). If you are only converting plain text to formulas, `npm run check:math` confirms that nothing else changed.

## Reference cards, drawings, photos and tables

Cards are in `src/data/cards/`, one JSON file each, and are shared by the three pools. A new card should list its sources. Start with [Adding a reference card](README.md#adding-a-reference-card), then the guide for what you are adding:

- **Drawings:** [card figures](docs/card-figures.md). Check one with `npm run cards:figure -- <name>` (needs Chrome).
- **Photos:** [card photos](docs/card-photos.md). Photos come from Wikimedia Commons, added with `npm run cards:photo`. Allowed licenses are public domain, CC0, CC BY and CC BY-SA (any version). Not allowed: anything with NC or ND, GFDL only, fair use, or unknown. An author is required; "Unknown" is accepted only for public domain and CC0 files where Commons has none.
- **Tables** that need more than rows of cells: [card tables](docs/card-tables.md).

You can also just suggest a picture or a drawing in an issue.

## Update the known issues

The [Known issues](https://rzen.github.io/ham-study/review/) page is made from `src/data/review.json`. Add an item when you find something that may be wrong but cannot settle it: say what is uncertain and why, and link the places it affects. The tests check the fields and that every link leads somewhere. Remove the item, in the same pull request as any fix, once it has been checked against a source. If readers will notice the fix, mention it in `CHANGELOG.md`.

## Suggest a resource

The [Resources page](https://rzen.github.io/ham-study/resources/) lists other sites worth knowing. Suggest one in an issue, or add it to `src/data/resources.json` in a pull request. A resource should be:

- alive and maintained,
- substantive, with something a learner or a new ham can use,
- linked without affiliate or tracking parameters.

Its note is one sentence of at most 140 characters.

## Change the code

You need Node 22.23.4 or later (the deployment uses Node 24). Fork the repository, then in your clone:

```sh
npm ci
npm run dev   # open the URL it prints
```

The project layout is described in [the README](README.md#layout).

Before you open a pull request against `main`, run:

```sh
npm test
npm run check:links
npx -y -p typescript tsc --noEmit
```

These run the unit tests (including content checks), build the site under `/ham-study/` and check every internal link, and check the types. The deployment runs the tests, the build and the link check too. Depending on what you changed, also run:

- Card styles or a wide table: `npm run cards:overflow` (needs Chrome).
- A card drawing: `npm run cards:figure -- <name>`, and look at the light and dark images it makes.
- Anything behind the wall charts (chart data or pages, rules, pools, or the cards they read): `npm run charts:pdf` (needs Chrome), and commit the PDFs.

Keep pull requests small and about one thing. Do not add runtime dependencies or tracking. The site stays static, with no server and no accounts. Do not edit the generated files in `src/data/pools/` or `src/data/rules/` by hand.

## Licensing

By contributing you agree that your contribution is under the project's [ISC License](LICENSE). Photographs keep their own licenses and need an entry in `src/data/cards/photos/credits.json`, which `npm run cards:photo` writes for you. Do not submit copyrighted text, such as passages copied from a study guide: write it in your own words.

## Conduct

Be civil and assume good faith. The maintainer may decline changes.
