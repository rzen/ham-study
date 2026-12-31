# Card figures

A figure is one hand-written SVG file, `src/data/cards/figures/<name>.svg`, shown by a block in a reference card:

```json
{ "type": "figure", "name": "<name>", "alt": "What the drawing says, with its numbers.", "caption": "Optional, one line." }
```

`name` is lower-case words joined by hyphens, usually the card id. `alt` is required and must carry the information: someone who cannot see the drawing should learn the same facts. `alt` is plain text; `caption` takes `**bold**` and `` `code` ``. Put the figure where it belongs in `blocks`, usually first.

## Workflow

```sh
# 1. draw src/data/cards/figures/<name>.svg
# 2. add the figure block to src/data/cards/<card>.json
npm run cards:figure -- <name>              # check + render
npm run cards:figure -- <name> --out <dir>  # choose where the PNGs go
# 3. open BOTH printed PNGs and look; fix; repeat
npm test
```

The command needs Chrome (set `CHROME` if it is not in the usual place), not the dev server. It writes `<name>-light.png` and `<name>-dark.png`, each showing the figure at desktop (440px) and phone (310px) card width, and it fails on text that leaves the viewBox, overlaps other text, or has an upright or level `<line>` through it. It cannot see paths, polylines or shape edges crossing a label, or a shape drawn in the background colour: **you have to look**.

If a card should have a drawing you cannot make yet, record it under its `wanted` list (see "Adding a reference card" in the README), and remove the entry when the drawing is added.

## Rules

- **Facts**: every number and claim matches the card's table and the keyed answers of the attached questions (`src/data/cards/attach/`, `src/data/pools/`). Draw only what you can check.
- **Canvas**: `viewBox="0 0 400 H"`, always 400 wide, H at most 340. No `width` or `height` on `<svg>`. Keep 8 units clear all round.
- **Coordinates**: plain numbers. No `scale()`; only `translate()` and `rotate()`.
- **Text**: `t` 15 units (default), `t-sm` 13 (the smallest there is), `t-lg` 18. At phone width 13 units is about 9px, so prefer `t` when there is room, and keep labels short. Monospace (`mono`) is about 7.8 units a character at `t-sm`.
- **Labels** go on or beside the thing, not in a legend. Sentences go in the card or the caption, not the drawing.
- **Lines**: 1.5 units by default, `thin` (1) for secondary lines, `thick` (3) for the one line that matters.
- **Meaning never by colour alone**: add a label, a dash pattern or a shape.
- One idea per figure. If it needs a paragraph to read, simplify it.

## Classes

The only way to colour anything. **Nothing is painted until a class says so**: a shape with no `s-*` or `f-*` is invisible. Text is page ink by default.

| Colour | Stroke | Fill | Soft fill | Use for |
|---|---|---|---|---|
| fg | `s-fg` | `f-fg` | | main lines, the subject |
| muted | `s-muted` | `f-muted` | | axes, secondary lines and labels |
| faint | `s-faint` | `f-faint` | | grid lines; background regions, tracks |
| accent | `s-accent` | `f-accent` | `f-accent-soft` | the thing being pointed at |
| good | `s-good` | `f-good` | `f-good-soft` | allowed, correct, pass |
| warn (red) | `s-warn` | `f-warn` | `f-warn-soft` | over the limit, wrong, hazard |

| Other | Classes |
|---|---|
| Blank | `f-surface` (the card's background, to mask a line behind a label), `f-none`, `s-none` |
| Line | `thin`, `thick`, `dash`, `dot` |
| Text | `t`, `t-sm`, `t-lg`, `b` (bold), `mono` |

Labels go on soft fills, `f-faint` or the background, never on `f-fg`, `f-muted`, `f-accent`, `f-good` or `f-warn`: ink on those is unreadable in one theme or both. A class on a `<g>` reaches its shapes; give text its colour (`f-muted`, `f-warn`, …) on the `<text>` or `<tspan>` itself.

## Allowed markup

Elements: `svg g path line polyline polygon rect circle ellipse text tspan defs marker clipPath title desc`. Attributes: geometry, `id`, `class`, `transform`, `text-anchor`, `dominant-baseline`, the marker settings, and `marker-start|mid|end` / `clip-path` as `url(#id)` within the same file. Anything else fails the check, including `fill`, `stroke`, `style`, `font-size`, `opacity`, `href`, `<style>`, `<use>` and `<image>`. Comments are fine (and are removed). Write `&lt;` and `&amp;`; other named entities such as `&nbsp;` are not XML, so type the character. Ids only need to be unique within your file; the build prefixes them.

## Skeleton

```svg
<svg viewBox="0 0 400 200">
  <defs>
    <!-- One marker per arrow colour: a marker does not inherit the line's colour. -->
    <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="9" markerHeight="9"
            markerUnits="userSpaceOnUse" orient="auto-start-reverse">
      <path class="f-fg" d="M0 0L8 4L0 8z"/>
    </marker>
  </defs>

  <!-- axis -->
  <line class="s-muted" x1="24" y1="168" x2="384" y2="168" marker-end="url(#arrow)"/>
  <text class="t-sm f-muted" x="384" y="188" text-anchor="end">frequency</text>

  <!-- the thing, and its label -->
  <rect class="f-accent-soft s-accent" x="120" y="80" width="120" height="88"/>
  <text class="b" x="180" y="68" text-anchor="middle">signal</text>

  <!-- a limit, told apart by its dashes as well as its colour -->
  <line class="s-warn dash" x1="280" y1="40" x2="280" y2="168"/>
  <text class="t-sm f-warn" x="288" y="52">limit</text>
</svg>
```

The finished example is [sideband-at-band-edge.svg](../src/data/cards/figures/sideband-at-band-edge.svg).

## Where figures show

Under explanations (in practice mode only after committing), in expanded rows of the question list, and on `/reference/<card>/`. A broken figure fails `npm test` and the build; the dev server shows its alt text instead and logs why. Adding a new `.svg` while the dev server runs may need a reload of the page.
