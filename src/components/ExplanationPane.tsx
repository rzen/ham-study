import { label } from '../lib/pool';
import type { RevealPhase } from '../lib/reveal';
import type { Explanation, Group, Question, RuleLink, RuleQuote } from '../lib/types';
import { ReferenceSection, type ShownCard } from './ReferenceCards';
import { RichText } from './RichText';

interface Props {
  question: Question;
  /** named in the footer; unset where the question's header already names it */
  group?: Group | undefined;
  entry: Explanation | undefined;
  /** false in practice mode until the answer is committed, and in study mode while delayed */
  revealed: boolean;
  /** study only: how far the delayed reveal has got */
  delayed?: RevealPhase | undefined;
  refLinks: RuleLink[];
  cards: ShownCard[];
}

function Regulation({ rule }: { rule: RuleQuote }) {
  return (
    <section class="regulation">
      <h3 class="callsign">Regulation</h3>
      <p class="mt-1 font-semibold">
        § {rule.cite}
        {rule.title && <span class="font-normal text-muted"> · {rule.title}</span>}
      </p>
      {rule.text && <blockquote>{rule.text}</blockquote>}
      <p class="flex flex-wrap gap-x-4 text-sm">
        {rule.href && <a class="link" href={rule.href}>Open § {rule.cite.split('(')[0]}</a>}
        <a class="link" href={rule.officialUrl} target="_blank" rel="noopener noreferrer">eCFR (official)</a>
      </p>
    </section>
  );
}

export function ExplanationPane({ question: q, group, entry, revealed, delayed, refLinks, cards }: Props) {
  return (
    <aside class="pane panel" aria-label="Explanation">
      <h2 class="callsign">Explanation</h2>
      {!revealed ? (
        delayed !== 'waiting' && <p class="mt-3 text-muted">Commit an answer to see the explanation.</p>
      ) : (
        // keyed so the pane scrolls back to the top on a new question
        <div key={q.id} class={delayed === 'entering' ? 'explanation reveal-in' : 'explanation'}>
          {entry ? (
            <>
              <RichText source={entry.why} />
              {entry.tip && (
                <div class="tip">
                  <strong>Memory aid</strong>
                  <RichText source={entry.tip} />
                </div>
              )}
            </>
          ) : (
            <p class="text-muted italic">No explanation written yet.</p>
          )}
          {entry?.rules?.map((rule) => <Regulation key={rule.cite} rule={rule} />)}
          <ReferenceSection cards={cards} />
          {(group || refLinks.length > 0 || q.otherRefs) && (
            <p class="mt-5 border-t border-line pt-3 text-sm text-muted">
              {group && <span class="mb-1 block">{label(group)}</span>}
              {refLinks.length > 0 && (
                <span class="block font-mono text-xs">
                  FCC rule:{' '}
                  {refLinks.map((r, i) => {
                    const href = r.href ?? r.officialUrl;
                    return (
                      <span key={r.cite}>
                        {i > 0 && ', '}
                        <a class="link" href={href}>§ {r.cite}</a>
                      </span>
                    );
                  })}
                </span>
              )}
              {q.otherRefs && <span class={`block font-mono text-xs ${refLinks.length > 0 ? 'mt-1' : ''}`}>Also cited: {q.otherRefs.join(', ')}</span>}
            </p>
          )}
        </div>
      )}
    </aside>
  );
}
