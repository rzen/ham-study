# Formulas in explanations and on cards

Formulas are written in LaTeX and typeset by [KaTeX](https://katex.org/docs/supported.html) when the site is built. The browser gets finished HTML, with MathML for screen readers, and never loads KaTeX itself.

```json
"why": "Resonant frequency depends only on L and C.\n\n$$f = \\frac{1}{2\\pi\\sqrt{LC}}$$\n\nHere $L = 50\\,\\text{µH}$."
```

- `$...$` is a formula inside a sentence. It stays on one line of the source, with no space just inside the dollar signs.
- `$$...$$` is a formula on its own line. It must be a paragraph of its own, with a blank line (`\n\n`) before and after.
- In JSON every LaTeX backslash is written twice: `\\frac`, `\\text`, `\\,`.
- Both work in `why` and `tip`, and inside `**bold**`.
- Backticks still make a code chip, for text to be taken literally.

## Rules

The examples below are shown as LaTeX. Double the backslashes in JSON.

| What | Before | After |
|---|---|---|
| Variables: italic, nothing to do | `` `Q = X / R` `` | `$Q = X / R$` |
| Names longer than one letter: upright | `` `BW = f / Q` `` | `$\text{BW} = f / Q$` |
| Subscripts that are labels: upright | `` `X_L`, `R_rad` `` | `$X_\text{L}$`, `$R_\text{rad}$` |
| Subscripts that are numbers | `` `f₀` `` | `$f_0$` |
| Units: thin space, upright | `` `3.56 MHz` `` | `$3.56\,\text{MHz}$` |
| Ohms | `` `30 Ω`, `5 kΩ` `` | `$30\,\Omega$`, `$5\,\text{k}\Omega$` |
| Micro: type `µ` inside `\text` | `` `50 µH` `` | `$50\,\text{µH}$` |
| Multiplication | `` `I × R` `` | `$I \times R$` |
| Powers | `` `10^-6` `` | `$10^{-6}$` |
| Thousands: braces, or a space follows the comma | `` `7,100,000 Hz` `` | `$7{,}100{,}000\,\text{Hz}$` |
| Percent: escaped | `` `63.2%` `` | `$63.2\%$` |
| Division on its own line | `` `90 V ÷ 3 A = 30 Ω` `` | `$$\frac{90\,\text{V}}{3\,\text{A}} = 30\,\Omega$$` |
| Division in a sentence: keep `/`, or `\div` for `÷` | `` `I = V / Z` `` | `$I = V / Z$` |
| Roots | `` `√(LC)` `` | `$\sqrt{LC}$` |
| Functions | `` `10 × log10(P2 / P1)` `` | `$10 \times \log_{10}(P_2 / P_1)$` |
| Words in a formula | `` `length (feet) = 468 / f (MHz)` `` | `$$\text{length (feet)} = \frac{468}{f\,\text{(MHz)}}$$` |

A whole worked example, E5A02. Before:

```text
`2π × 4.472 × 10^-8 = 2.810 × 10^-7 s`

`f = 1 / (2.810 × 10^-7 s) = 3.56 × 10^6 Hz = 3.56 MHz`
```

After:

```text
$$2\pi \times 4.472 \times 10^{-8} = 2.810 \times 10^{-7}\,\text{s}$$

$$f = \frac{1}{2.810 \times 10^{-7}\,\text{s}} = 3.56 \times 10^{6}\,\text{Hz} = 3.56\,\text{MHz}$$
```

## What to convert

Change the presentation only. Every number, unit, step and word stays as it is, even where a formula could be improved.

- Convert equations and expressions, including the few written in a sentence or `tip` without backticks (`Z ≈ R`).
- Convert a lone symbol in backticks (`` `Q` ``) when it is a quantity.
- Leave unit names and prefixes (`` `kHz` ``, `` `µF` ``), call signs, Q signals, frequencies to dial in, band edges, bit patterns and part names (`` `304A` ``) in backticks.
- Leave plain words and letters in prose ("the Q of the circuit", "22 Ω").
- Leave a formula alone if you are not sure how its plain form groups, and say so. `a / b × c` and `1/2πfC` are the ones to watch: a fraction bar states the grouping, the slash did not.

## Dollar signs as money

`$5`, `$1,000` and `from $5 to $10` need nothing. If a formula and an amount share a text, write the amount as `\$5` (`\\$5` in JSON).

## Cards

An item of a `formulas` block keeps `expr` and gets a `tex` beside it, without dollar signs. It is always shown as a display formula. `expr` stays because the card search looks through it. `label` may hold `$...$`.

```json
{ "expr": "X_C = 1 / (2πfC)", "tex": "X_\\text{C} = \\frac{1}{2\\pi f C}", "label": "falls with frequency" }
```

Other card text (tables, lists, `text` blocks, captions) does not take formulas; a dollar sign there is a dollar sign.

## Long formulas

A line can break after `=`, `≈` and `+`, but not after `×`, `÷` or the first `=`. What still does not fit scrolls sideways inside its own block. A long formula belongs on its own line, not in a sentence.

## Checking

1. `npm run check:math` reads the converted text back and compares it with the last commit: digits, letters, units, operators and prose must be the same in the same order. Pass a commit to compare with an older version. It does not compare brackets, so check by eye that every fraction and root covers what the brackets did.
2. `npm test` typesets every formula and names the question or card of any that is broken. The build fails on them too; the dev server shows the LaTeX source instead.

What is refused: unknown commands, a formula that is not closed, `$$` in the middle of a paragraph, symbols typed directly (`×`, `π`, `Ω`; only `µ` is allowed), `7,100` without braces, a word outside `\text{}`, and a single backslash in JSON where it turns into a control character.
