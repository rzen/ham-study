import { useId, useRef } from 'preact/hooks';
import { fullRows } from '../lib/referenceLayout';
import { markRow, plainCell, stacksWhenNarrow } from '../lib/tableMarkup';
import { withBase } from '../lib/url';
import type { Inline, MathHtml } from '../lib/richtext';
import { parseRichText } from '../lib/richtext';
import type { CardData, PoolData, ServedBlock, ServedPhoto } from '../lib/types';
import { RichText, render } from './RichText';

export interface ShownCard { card: CardData; row?: string | undefined }

/** The cards a question shows, in attachment order. */
export const cardsFor = (data: PoolData, questionId: string): ShownCard[] =>
  (data.attachments[questionId] ?? []).map((ref) => ({ card: data.cards[ref.card]!, row: ref.row }));

const inline = (source: string, math?: MathHtml) =>
  parseRichText(source, math !== undefined).flatMap((p: Inline[], i) => (i ? [' ', ...render(p, math)] : render(p, math)));

function CardFigure({ block }: { block: Extract<ServedBlock, { type: 'figure' }> }) {
  // The same card can be on the page twice; each copy needs its own ids.
  const copy = useId().replace(/[^\w-]/g, '');
  const own = `fig-${block.name}-${copy}-`;
  const svg = block.svg
    .replaceAll(`id="fig-${block.name}-`, `id="${own}`)
    .replaceAll(`url(#fig-${block.name}-`, `url(#${own}`);
  return (
    <figure class="card-figure">
      {svg ? (
        // Markup from src/lib/figure.ts, which lets nothing but drawing through.
        <div role="img" aria-label={block.alt} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p>{block.alt}</p>
      )}
      {block.caption && <figcaption>{inline(block.caption)}</figcaption>}
    </figure>
  );
}

/** A link to the image that, once the page is live, enlarges it in place as pool figures do. */
function Photo({ photo, hit }: { photo: ServedPhoto; hit: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const credit = `${photo.author} · ${photo.license}`;
  const external = { target: '_blank', rel: 'noopener noreferrer' };
  return (
    <figure class={hit ? 'card-photo hit' : 'card-photo'}>
      <a
        class="card-photo-box"
        href={photo.src}
        {...external}
        aria-label={`Enlarge photo: ${photo.label}`}
        onClick={(e) => {
          if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          dialog.current?.showModal();
        }}
      >
        <img src={photo.src} alt={photo.label} width={photo.width} height={photo.height} loading="lazy" decoding="async" />
      </a>
      <figcaption>
        <span class="card-photo-label">
          {photo.label}
          {hit && <span class="sr-only"> (this question)</span>}
        </span>
        <a class="card-photo-credit" href={photo.source} title={credit} {...external}>{credit}</a>
      </figcaption>
      <dialog ref={dialog} class="figure-dialog" aria-label={photo.label} onClick={() => dialog.current?.close()}>
        <img src={photo.src} alt={photo.label} width={photo.width} height={photo.height} loading="lazy" />
        <p class="mt-2">{photo.label}</p>
        <a class="card-photo-credit" href={photo.source} {...external}>{credit}</a>
        <button type="button" class="btn mt-3 w-full">Close</button>
      </dialog>
    </figure>
  );
}

/** A card's content; `row` marks the table row the current question is about. */
export function CardBody({ card, row }: ShownCard) {
  return (
    <>
      {card.blocks.map((block, i) => {
        switch (block.type) {
          case 'table': {
            const stack = stacksWhenNarrow(block.columns, block.rows);
            // Stacked, the rows are no longer display: table-row, which can cost them their roles.
            const role = (name: 'table' | 'rowgroup' | 'row' | 'rowheader' | 'cell' | 'columnheader') => (stack ? { role: name } : {});
            return (
              <div key={i} class="card-scroll" tabIndex={0} role="group" aria-label={`${card.title} table`}>
                <table class={`card-table cols-${block.columns.length}${stack ? ' stack' : ''}`} {...role('table')}>
                  <thead {...role('rowgroup')}>
                    <tr {...role('row')}>{block.columns.map((c) => <th key={c} scope="col" {...role('columnheader')}>{inline(c)}</th>)}</tr>
                  </thead>
                  <tbody {...role('rowgroup')}>
                    {block.rows.map((r, n) => {
                      const hit = row !== undefined && r.key === row;
                      return (
                        <tr key={r.key ?? n} class={hit ? 'hit' : undefined} {...role('row')}>
                          {r.cells.map((cell, c) =>
                            c === 0 ? (
                              <th key={c} scope="row" {...role('rowheader')}>
                                {inline(cell)}
                                {hit && <span class="sr-only"> (this question)</span>}
                              </th>
                            ) : (
                              <td key={c} {...(stack ? { 'data-label': plainCell(block.columns[c]!) } : {})} {...role('cell')}>
                                {stack ? <span>{inline(cell)}</span> : inline(cell)}
                              </td>
                            ),
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          }
          case 'html':
            return block.html ? (
              // Markup from src/lib/cardTable.ts, which lets nothing but a table through.
              <div key={i} class="card-html" dangerouslySetInnerHTML={{ __html: markRow(block.html, row) }} />
            ) : (
              <p key={i} class="card-text">This table is not available.</p>
            );
          case 'formulas':
            return (
              <dl key={i} class="card-formulas">
                {block.items.map((f) => (
                  <div key={f.expr}>
                    {f.html ? (
                      // Markup from src/lib/math.ts, made at build time.
                      <dt class="math-display" dangerouslySetInnerHTML={{ __html: f.html }} />
                    ) : (
                      <dt><code>{f.expr}</code></dt>
                    )}
                    <dd>{inline(f.label, f.math)}</dd>
                  </div>
                ))}
              </dl>
            );
          case 'list':
            return (
              <dl key={i} class="card-list">
                {block.items.map((item) => (
                  <div key={item.term}>
                    <dt>{inline(item.term)}</dt>
                    <dd>{inline(item.text)}</dd>
                  </div>
                ))}
              </dl>
            );
          case 'text':
            return <div key={i} class="card-text"><RichText source={block.text} /></div>;
          case 'figure':
            return <CardFigure key={i} block={block} />;
          case 'photos':
            return (
              <div key={i} class="card-photos">
                <div class="card-photo-grid">
                  {block.items.map((p) => (
                    <Photo key={p.image} photo={p} hit={row !== undefined && p.row === row} />
                  ))}
                </div>
                {block.caption && <p class="card-photos-caption">{inline(block.caption)}</p>}
              </div>
            );
        }
      })}
      {card.sources.length > 0 && (
        <p class="card-sources">
          Sources:
          {card.sources.map((s) => (
            <a
              key={s.label}
              class="link"
              href={s.href}
              {...(s.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              {s.label}
            </a>
          ))}
        </p>
      )}
    </>
  );
}

/** `below`: on its own at full width, rather than inside the explanation pane. */
export function ReferenceSection({ cards, below = false }: { cards: ShownCard[]; below?: boolean }) {
  if (!cards.length) return null;
  const Heading = below ? 'h2' : 'h3';
  const Title = below ? 'h3' : 'h4';
  const full = fullRows(cards.map((c) => c.card));
  return (
    <section class={below ? 'reference below' : 'reference'} aria-label="Reference">
      <Heading class="callsign">Reference</Heading>
      {cards.map(({ card, row }, i) => (
        <article key={card.id} class={below && full[i] ? 'ref-card full' : 'ref-card'}>
          <Title class="ref-title">
            <a href={withBase(`/reference/${card.id}/`)}>{card.title}</a>
          </Title>
          <CardBody card={card} row={row} />
        </article>
      ))}
    </section>
  );
}
