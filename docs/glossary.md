# Glossary

Definitions of the abbreviations and names used in the questions. They are written once, in `src/data/glossary/`, and shown in two places:

- under the explanation of every question that uses them, as **Terms used** (in practice mode only after the answer is committed);
- on `/glossary/`, which can be searched, filtered by topic and license class, and printed.

Which questions use a term, and so which license classes it belongs to, is worked out when the site is built. Nobody keeps it by hand.

## An entry

There is one file per topic. An entry goes in the file of its **first** tag.

```json
{
  "id": "fsk",
  "term": "FSK",
  "expansion": "Frequency-shift keying",
  "definition": "Sending data by switching the carrier between two or more frequencies. RTTY uses two; FT8 uses eight.",
  "tags": ["digital-modes", "modulation"],
  "see": ["afsk", "psk"],
  "card": "direct-vs-audio-fsk"
}
```

| Field | |
|---|---|
| `id` | Lower-case letters, digits and hyphens. It is the address, `/glossary/#fsk`, so do not change it later |
| `term` | As the questions write it |
| `expansion` | What the letters stand for. Leave it out for a name that stands for nothing |
| `definition` | One or two plain sentences, 40 to 320 characters, ending with a period: what it is, and why it matters on the air. No markup or formulas. If a term has two meanings in ham radio, give both |
| `tags` | One or more topics, the main one first |
| `aliases` | Optional. Other names, shown nowhere but found by the page's search. They are not looked for in questions |
| `match` | Optional. Changes to the matching rules, see below |
| `see` | Optional. Ids of related entries |
| `card` | Optional. Id of the reference card that says more |
| `unused` | Only for an entry that no question uses: why it is kept. Without it the tests fail |

Say something the expansion does not. "AGC: automatic gain control, a control that adjusts gain automatically" is no help; what it does to the signal you hear is.

On paper, in the PDFs or with the page's Print button, an entry is only its term, expansion and definition: no topics, cards or related entries. The full list marks each with T, G and E for the exams that use it. Every page has the site's address, the date and its page number at the foot.

## Topics

They are defined, with the names shown, in `src/lib/glossaryTags.ts`: `digital-modes`, `modulation`, `radios`, `antennas`, `propagation`, `components`, `measurement`, `operating`, `rules`, `safety`, `space`, `computing`. Any other tag fails the build.

## How terms are found

The question, its four answers, the explanation and the memory aid are searched, in that order, and the terms are listed in the order they first appear. Rule quotes and reference cards are not searched.

1. **Whole words only.** `FSK` is not found in `AFSK`, nor `PSK` in `PSK31`.
2. **Capitals matter.** `IF` does not match "if", nor `AM` "am".
3. **Plurals and possessives match:** `LEDs`, `VFO's`, `VFOs'`.
4. **Hyphens and slashes separate words:** `SSB/CW` has both, `FM-only` has `FM`.
5. **A hyphen or dot with a digit after it does not:** `PL` is not found in `PL-259`.
6. **The longest term wins.** In `WSJT-X` an entry `WSJT` is not also found, and in `AX.25` no `X.25`.
7. **A number may touch a unit**, a term that starts with a small letter: `3dB`.
8. **Bold and backticks are ignored.** An abbreviation in backticks counts.
9. **Of a formula, only words in `\text{…}` count,** since those are what the reader sees as words. `$f_\text{IF}$` has `IF`; `$LC$` and `\frac` have nothing.

### Changing the rules for one entry

All go in `match`:

| Field | |
|---|---|
| `forms` | More spellings to look for: `["VSWR"]` for `SWR`. Two entries may not share one |
| `caseInsensitive` | `true` for a word such as `balun`, which also starts sentences |
| `notWhenFollowedBy`, `notWhenPrecededBy` | Words, in any case. The term does not count right before or after one of them, with only a space or hyphen between |
| `exclude` | Question ids where the letters mean something else |

When a match is refused by one of the last three, a shorter term may still match at that place.

## Adding a term

1. `npm run glossary:candidates -- --todo` lists the abbreviations without an entry, most used first. `data/glossary/candidates.json` has the same with examples, and notes on the ambiguous ones.
2. Look at the examples: the term must mean what you think it means in all of them. In E1C03, `UTC` is the Utilities Technology Council.
3. Write the entry. If you are not certain what the letters stand for, look it up; do not guess.
4. Run `npm test`. It checks the format, and that every entry is used.
5. Run `npm run glossary:candidates` again, which marks the term as done, and `npm run charts:pdf -- --only glossary` (needs Chrome), which prints the PDFs. The tests fail while the number of terms in a PDF is out of date. A change of wording alone is not noticed, so run it then too.

## A false positive

A question shows a term it does not use. If the same words always mislead, use `notWhenFollowedBy` or `notWhenPrecededBy`. If it is a few questions, list them in `exclude`: in E7G07, `RF` is a resistor in the figure, so the `RF` entry excludes that question. The tests fail on an exclusion that is no longer needed.

## The candidates script

`npm run glossary:candidates` reads all three pools and sorts every abbreviation into: in scope; units (kHz, mW: the cards cover them; dB, dBm, dBi and dBd are in scope); noise (figure labels, part numbers, sample call signs, roman numerals); ordinary words in capitals; and ambiguous, each with a note on how to handle it. The in-scope ones are written to `data/glossary/candidates.json`. `-- --all` prints every token with its class.

The sorting is by lists at the top of `scripts/glossary-candidates.mjs`. A token that none of them knows counts as in scope, so that a new pool cannot bring one in unnoticed; add it to a list if it is noise.
