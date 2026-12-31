# Card photos

A card can show photographs from [Wikimedia Commons](https://commons.wikimedia.org/), copied into the repository with their credits.

```json
{
  "type": "photos",
  "items": [{ "image": "bnc-plug", "label": "BNC plug", "row": "bnc" }],
  "caption": "Optional, one line."
}
```

- `items`: 1 to 6. They show 2 across in the card pane and up to 4 on the card's own page.
- `image`: a name in `src/data/cards/photos/credits.json`, lower-case words joined by hyphens.
- `label`: what the photo shows. It is also the image's alternative text and is searchable.
- `row` (optional): the key of a table row on the same card. When a question highlights that row, the photo is marked too.
- `caption` takes `**bold**` and `` `code` ``.

A photo gets a fixed 4:3 box with a light backing in both themes, and the whole picture is shown, not cropped. Its credit, `Author · License`, links to the Commons page. Tapping the picture enlarges it; without the script it opens the image file.

## Adding a photo

```sh
npm run cards:photo -- --search "SMA connector"                 # candidates; "x" = would be refused
npm run cards:photo -- sma-plug "File:SMA Stecker.jpg"          # download and record the credit
npm run cards:photo -- sma-plug "<Commons page URL>" --width 500
# open the downloaded file and look at it, add the block to the card, then
npm test
```

The tool saves a scaled copy, 960 px wide unless `--width` says otherwise (a smaller original is saved as it is), and writes the entry in `credits.json`. It accepts JPEG, PNG and WebP, and refuses SVG, TIFF, GIF, files over 400 KB and licences outside the list below. Commons serves standard widths (such as 250, 330, 500, 960), so ask for one of those. Its search is often "too busy" or rate-limited; wait a minute and retry, or browse the Commons category and give the tool the file title.

To replace a photo, run the tool again with the same name. To remove one, delete its file, its `credits.json` entry and its items on cards; `npm test` fails on leftovers.

If you cannot find a usable picture, record it under the card's `wanted` list (see "Adding a reference card" in the README), and remove the entry when the photo is added.

## Licences

Allowed: **public domain, CC0, CC BY, CC BY-SA** (any version). Not allowed: anything with NC or ND, GFDL only, fair use, or unknown. An author is required; "Unknown" is accepted only for public domain and CC0 files where Commons has none. The rule is in [src/lib/photos.ts](../src/lib/photos.ts) and `tests/photos.test.ts` enforces it.

The photos are **not** covered by the site's ISC License. They keep their own licences, and the [acknowledgements page](../src/pages/acknowledgements.astro) lists each one from `credits.json`. If you edit a picture (crop, retouch), say so in its `changes` field; an edited CC BY-SA photo stays under CC BY-SA.

## Choosing one

- It clearly shows the thing the label names. Commons titles are often wrong about plug and socket, or show an adapter: **look at the downloaded file** before committing it, and word the label to match what you see.
- Plain background preferred; one subject.
- No people's faces.
- No brand-promotional shots.
