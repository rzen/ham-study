# Card tables

Most tables on reference cards are `table` blocks: columns and rows of text in the card's JSON. Use an `html` block when the layout itself carries meaning, such as bands grouped under a part of the spectrum or a low and high column merged where one statement covers both.

```json
{ "type": "html", "name": "<name>" }
```

This shows `src/data/cards/tables/<name>.html`. `name` is lower-case words joined by hyphens, usually the card id. The file holds one `<table>`, which is checked and rewritten by [src/lib/cardTable.ts](../src/lib/cardTable.ts) when the site is built.

## Allowed markup

| Where | What |
|---|---|
| Structure | `table caption colgroup col thead tbody tfoot tr th td` |
| Inside `caption`, `th`, `td` | text, `span strong em abbr sub sup br` |
| Any element | `class`, with the classes below |
| `th`, `td` | `colspan`, `rowspan` (1 to 99) |
| `th` | `scope`, required: `col`, `colgroup`, `row` or `rowgroup` |
| `tr` | `data-row` |
| `abbr` | `title` |

Anything else fails: links, images, scripts, `style`, `id`, event attributes. Also required: a `<caption>`, and every `tr` inside a `thead`, `tbody` or `tfoot`. The file is parsed as XML, so close every tag (`<br/>`, `<col/>`), write `&lt;` and `&amp;`, and type other characters directly instead of `&nbsp;` or `&ndash;`. Comments are removed.

## Classes

They are the only way to style a table, are defined under "Card tables" in [global.css](../src/styles/global.css), and get their colours from the theme.

| Class | On | Meaning |
|---|---|---|
| `spine` | `th` | group label at the left, with `scope="rowgroup"` and a `rowspan` over its group; an `abbr` and a `span` for the detail (in a `mono` table a second `span` goes under the first, or beside it when narrow) |
| `name` | `th` | what the row is about, right-aligned |
| `lo`, `hi` | `th`, `td` | first range; the dash between them is drawn for you |
| `seg-lo`, `seg-hi` | `th`, `td` | second range |
| `range`, `seg` | `th`, `td` | one cell across the first or second pair, with `colspan="2"`: a heading, or a statement such as "Entire band" |
| `note` | `th`, `td` | last column, half the width; leave the cell empty if there is nothing to say |
| `hang-1`, `hang-d1` | number cells | the number has one more digit, or a point and a digit, than the rest of its column; it hangs out so the decimal points line up |
| `mono` | `table` | a table of bands: names and the numbers in `lo`, `hi`, `seg-lo` and `seg-hi` in a fixed-width font. Names are written with their unit (`70 cm`), which is only read out and searched: put a `divider` where the unit changes. Whole band numbers end on one edge; the whole part of one with decimals (`1.25`) ends two characters before it. The other numbers are padded so that the decimal points line up within each `tbody`, stand under the end of their headings and have no dash. Row headers may hold only a band and number cells only a number; `hang-…` has no effect |
| `with-above` | `tbody` of a `mono` table | lines up its decimal points with the group before it (a `divider` does not count), as UHF does with VHF |
| `compact` | `tbody` of a `mono` table | short numbers: moved closer to the band and to each other, out of line with the headings |
| `shift-1` | number cells of a `mono` table | an exception, for 60 m: the number has one decimal more than its group, is left out of the padding, and ends where the others end, so its point is one place to the left |
| `cont` | `tr` | second line of the row above, for a band in two pieces |
| `divider` | `tbody` | a line across the table with its label: one `td` over all columns, holding a `span` with the key part in `strong` |
| `terms` | `table` | named rules or terms in groups: `spine` (a plain label), a left-aligned `name`, then one to three `text` columns. See [Grouped terms](#grouped-terms) |
| `text` | `th`, `td` | left-aligned text that takes the room left over. In a table of ranges it stands in for `seg` and `note`: after `lo` and `hi` it stays on the row when narrow, so a table with one range needs no `seg` columns |
| `quiet` | `caption` | shown only to screen readers, for when the card's title already says it |
| `codes` | `table` | a list of signals and their meanings: `name`, `ask`, `say`, `exam` columns. Narrow, the two meanings stack beside the signal |
| `ask`, `say` | `th`, `td` | the meaning as a question and as a statement; `em` for an informal use |
| `exam` | `th`, `td` | T, G, E: which pools ask about the row |
| `common` | `tr` | marks a row in common use with a dot; say what it means in the caption |

A new class goes into `TABLE_CLASSES` in `cardTable.ts`, the stylesheet and this page; `npm test` checks all three agree.

## Row keys

`<tr data-row="20m">` gives a row its key, made of letters, digits, `.`, `_` and `-`. The attach files name it to highlight that row for a question, so do not rename keys in use. Lines that belong to one row (`cont`) repeat its key and must follow it directly. Keys are unique across all blocks of a card. The highlight leaves out the `spine` cell, which belongs to the whole group.

The text of the table is searchable on the reference card list.

## Narrow widths

The layout follows the width of the card, not the window. Under 46rem (the explanation pane and phones) each `spine` becomes a heading over its group and each `note` moves under its row, with the column's heading in front unless that is just "Notes". A `text` cell stays on its row. This relies on every cell having its column's class.

## Grouped terms

Use `terms` instead of several plain two-column tables in a row: the columns line up, and each group keeps its label.

```html
<table class="terms">
  <caption class="quiet">Repeater terms.</caption>
  <thead>
    <tr>
      <th class="spine" scope="col">Topic</th>
      <th class="name" scope="col">Term</th>
      <th class="text" scope="col">What it means</th>
    </tr>
  </thead>
  <tbody>
    <tr data-row="ctcss">
      <th class="spine" scope="rowgroup" rowspan="2">Access tones</th>
      <th class="name" scope="row">CTCSS</th>
      <td class="text">Sub-audible tone that opens the squelch</td>
    </tr>
    <tr data-row="dtmf">
      <th class="name" scope="row">DTMF</th>
      <td class="text">Two audio tones at once</td>
    </tr>
  </tbody>
</table>
```

- One `tbody` per group. The `spine` column is optional.
- Give a `text` cell `colspan="2"` (or `3`) where one statement covers several columns, and say what it covers in the group's label.
- Under 46rem the group label becomes a heading over its rows. Under 28rem each row stacks, name over text; with two or three `text` columns each cell stands beside its column's heading, which the build copies from the `thead`.
- `lf-mf-2200-630` is the example with two text columns, `volunteer-exam-system` with one.

## Skeleton

A table of ranges:

```html
<table>
  <caption>Frequencies in megahertz.</caption>
  <thead>
    <tr>
      <th class="spine" scope="col" rowspan="2">Part of spectrum</th>
      <th class="name" scope="col" rowspan="2">Band</th>
      <th class="range" scope="colgroup" colspan="2">Range</th>
      <th class="seg" scope="colgroup" colspan="2">Phone</th>
      <th class="note" scope="col" rowspan="2">Notes</th>
    </tr>
    <tr>
      <th class="lo" scope="col">Low</th><th class="hi" scope="col">High</th>
      <th class="seg-lo" scope="col">Low</th><th class="seg-hi" scope="col">High</th>
    </tr>
  </thead>
  <tbody>
    <tr data-row="20m">
      <th class="spine" scope="rowgroup" rowspan="2"><abbr title="high frequency">HF</abbr> <span>3–30 MHz</span></th>
      <th class="name" scope="row">20 m</th>
      <td class="lo">14.000</td><td class="hi">14.350</td>
      <td class="seg-lo">14.150</td><td class="seg-hi">14.350</td>
      <td class="note"></td>
    </tr>
    <tr data-row="30m">
      <th class="name" scope="row">30 m</th>
      <td class="lo">10.100</td><td class="hi">10.150</td>
      <td class="seg" colspan="2">None</td>
      <td class="note">200 W PEP maximum.</td>
    </tr>
  </tbody>
</table>
```

## Checking

1. `npm run cards:overflow` (needs Chrome) opens every card at three widths and lists anything wider than its card.
2. `npm test` checks the markup, that each file is used and each block has its file, and that highlighted rows exist. It also compares the band table with Part 97.
3. Look at the card's own page, a question that highlights a row, and both at phone width, in both themes. While developing, a table that breaks a rule shows "This table is not available" and the reason is in the dev server's log; `npm run build` stops on it.
