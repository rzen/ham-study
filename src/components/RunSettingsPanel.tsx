import { useRef } from 'preact/hooks';
import type { Question, RunSettings, Subelement } from '../lib/types';
import { FILTERS, FilterField, ORDERS, OrderField, ScopeField, useRunDraft } from './options';

interface Props {
  current: RunSettings;
  run: unknown;
  subelements: Subelement[];
  questions: Question[];
  onStart: (settings: RunSettings) => void;
}

const describeRun = (s: RunSettings) =>
  [
    ORDERS.find(([v]) => v === s.order)![1],
    s.scope === null ? 'whole pool' : `${s.scope.length} group${s.scope.length === 1 ? '' : 's'}`,
    FILTERS.find(([v]) => v === s.filter)![1],
  ].join(' · ');

/** The "bar" layout's collapsible run setup. */
export function RunSettingsPanel({ current, run, subelements, questions, onStart }: Props) {
  const { draft, setDraft } = useRunDraft(current, run);
  const details = useRef<HTMLDetailsElement>(null);

  return (
    <details class="drawer" ref={details} name="settings">
      <summary>
        <span class="font-semibold">Run setup</span>
        <span class="ml-2 text-sm text-muted">{describeRun(current)}</span>
      </summary>
      <div class="drawer-body panel space-y-4">
        <OrderField draft={draft} onChange={setDraft} />
        <FilterField draft={draft} onChange={setDraft} />
        <ScopeField draft={draft} onChange={setDraft} subelements={subelements} questions={questions} />
        <button
          type="button"
          class="btn primary"
          onClick={() => {
            if (details.current) details.current.open = false;
            onStart(draft);
          }}
        >
          Start new run
        </button>
        <p class="text-sm text-muted">Starting a run restarts at question 1. Flags and past answers are kept.</p>
      </div>
    </details>
  );
}
