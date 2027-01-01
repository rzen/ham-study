import { withBase } from '../lib/url';
import type { GlossaryTerm, PoolData } from '../lib/types';

/** The glossary entries a question uses, in order of first appearance. */
export const termsFor = (data: PoolData, questionId: string): GlossaryTerm[] =>
  (data.terms[questionId] ?? []).map((id) => ({ id, ...data.glossary[id]! }));

/** What the abbreviations in the question and its explanation mean. */
export function TermsUsed({ terms }: { terms: GlossaryTerm[] }) {
  if (!terms.length) return null;
  return (
    <section class="terms-used" aria-label="Terms used">
      <h3 class="callsign">Terms used</h3>
      <dl>
        {terms.map(({ id, term, expansion, definition }) => (
          <div key={id}>
            <dt>
              <a href={withBase(`/glossary/#${id}`)}>{term}</a>
            </dt>{' '}
            <dd>
              {expansion && <span class="expansion">{expansion}: </span>}
              {definition}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
