// Working with the sanitized markup from cardTable.ts. Kept apart from it so
// that the browser does not load the parser.

/** Marks every row whose key is `row`, and says so to screen readers in its row header. */
export function markRow(html: string, row: string | undefined): string {
  if (row === undefined) return html;
  return html
    .split(`<tr data-row="${row}"`)
    .map((part, i) => {
      if (!i) return part;
      const end = part.indexOf('</tr>');
      const header = part.indexOf('scope="row"');
      const close = header < 0 || header > end ? -1 : part.indexOf('</th>', header);
      return close < 0 ? part : `${part.slice(0, close)}<span class="sr-only"> (this question)</span>${part.slice(close)}`;
    })
    .join(`<tr data-hit data-row="${row}"`);
}

/** What the table says, without its tags. */
export const tableText = (html: string): string =>
  html
    .replace(/<\/?(?:span|strong|em|abbr|sub|sup)\b[^>]*>/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
