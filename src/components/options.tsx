// The option controls of the rail.
import { useEffect, useId, useState } from 'preact/hooks';
import { label } from '../lib/pool';
import type { ReferenceLayout } from '../lib/referenceLayout';
import { sameSettings, toggleScope } from '../lib/run';
import type { ElementTally, Tally } from '../lib/stats';
import type { Filter, Mode, Order, Question, RunSettings, Subelement } from '../lib/types';

const ORDERS: [Order, string][] = [['sequential', 'In order'], ['shuffled', 'Shuffled']];
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['exclude-got', 'Hide “Know it”'],
  ['followup', 'Only “Need follow-up”'],
];

/**
 * Settings being edited, kept apart from the live run until "Start new run".
 * `run` identifies the live run; a new one (start, load, reset) drops edits.
 */
export function useRunDraft(current: RunSettings, run: unknown) {
  const [draft, setDraft] = useState<RunSettings>(current);
  const revert = () => setDraft({ order: current.order, filter: current.filter, scope: current.scope });
  useEffect(revert, [run]);
  return { draft, setDraft, revert, dirty: !sameSettings(draft, current) };
}

const MODES: [Mode, string][] = [['study', 'Study'], ['practice', 'Practice'], ['exam', 'Sample test']];

export function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div class="segmented modes" role="group" aria-label="Mode">
      {MODES.map(([m, text]) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => onChange(m)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Reference cards in the explanation pane, or at full width under both panes. */
export function ReferenceLayoutSwitch({ layout, onChange }: { layout: ReferenceLayout; onChange: (layout: ReferenceLayout) => void }) {
  return (
    <div class="segmented" role="group" aria-label="Reference cards">
      {(['beside', 'below'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={layout === l} onClick={() => onChange(l)}>
          {l === 'beside' ? 'Beside' : 'Below'}
        </button>
      ))}
    </div>
  );
}

function Radios<T extends string>(p: { legend: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset class="option-group">
      <legend class="callsign">{p.legend}</legend>
      <div class="option-list">
        {p.options.map(([v, text]) => (
          <label key={v} class="check">
            <input type="radio" name={name} checked={p.value === v} onChange={() => p.onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface FieldProps {
  draft: RunSettings;
  onChange: (next: RunSettings) => void;
}

export const OrderField = ({ draft, onChange }: FieldProps) => (
  <Radios legend="Order" options={ORDERS} value={draft.order} onChange={(order) => onChange({ ...draft, order })} />
);

export const FilterField = ({ draft, onChange }: FieldProps) => (
  <Radios legend="Filter" options={FILTERS} value={draft.filter} onChange={(filter) => onChange({ ...draft, filter })} />
);

/** Whole pool, or any mix of subelements and (one level down) their groups. */
export function ScopeField({ draft, onChange, subelements, questions }: FieldProps & {
  subelements: Subelement[];
  questions: Question[];
}) {
  const [open, setOpen] = useState<string[]>([]);
  const picked = new Set(draft.scope ?? []);
  const counts = new Map<string, number>();
  for (const q of questions) {
    for (const key of [q.group, q.group.slice(0, 2)]) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const set = (groups: string[], on: boolean) => onChange({ ...draft, scope: toggleScope(draft.scope, groups, on) });
  const count = (id: string) => (
    <span class="count">
      {counts.get(id) ?? 0}
      <span class="sr-only"> questions</span>
    </span>
  );

  return (
    <fieldset class="option-group">
      <legend class="callsign">Scope</legend>
      <label class="check">
        <input
          type="checkbox"
          checked={draft.scope === null}
          onChange={(e) => {
            // Unticking "Whole pool" alone would select nothing, so it stays ticked.
            if (draft.scope === null) e.currentTarget.checked = true;
            else onChange({ ...draft, scope: null });
          }}
        />
        <span>Whole pool</span>
        <span class="count">{questions.length}</span>
      </label>
      <ul>
        {subelements.map((sub) => {
          const ids = sub.groups.map((g) => g.id);
          const n = ids.filter((id) => picked.has(id)).length;
          const expanded = open.includes(sub.id);
          return (
            <li key={sub.id}>
              <div class="scope-row">
                <label class="check">
                  <input
                    type="checkbox"
                    checked={n === ids.length}
                    ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length; }}
                    onChange={(e) => set(ids, e.currentTarget.checked)}
                  />
                  <span>
                    <span class="scope-id">{sub.id}</span> {sub.title}
                  </span>
                  {count(sub.id)}
                </label>
                <button
                  type="button"
                  class="expander"
                  aria-expanded={expanded}
                  aria-label={`${sub.id} groups`}
                  onClick={() => setOpen(expanded ? open.filter((id) => id !== sub.id) : [...open, sub.id])}
                >
                  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </div>
              {expanded && (
                <ul class="scope-groups">
                  {sub.groups.map((g) => (
                    <li key={g.id}>
                      <label class="check">
                        <input type="checkbox" checked={picked.has(g.id)} onChange={(e) => set([g.id], e.currentTarget.checked)} />
                        <span>{label(g)}</span>
                        {count(g.id)}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

const SHORTCUTS: [string[], string][] = [
  [['1–4', 'A–D'], 'select'],
  [['Enter'], 'commit'],
  [['K'], 'know it'],
  [['F'], 'follow-up'],
  [['N', '→'], 'next'],
  [['←'], 'back'],
  [['J'], 'jump'],
];

/** In a sample test nothing is committed, and nothing flagged. */
const TEST_SHORTCUTS: typeof SHORTCUTS = [
  [['1–4', 'A–D'], 'answer'],
  [['N', '→', 'Enter'], 'next'],
  [['←'], 'back'],
  [['J'], 'jump'],
];

export const ShortcutList = ({ test = false }: { test?: boolean }) => (
  <dl class="shortcuts">
    {(test ? TEST_SHORTCUTS : SHORTCUTS).map(([keys, what]) => (
      <div key={what}>
        <dt>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dt>
        <dd>{what}</dd>
      </div>
    ))}
  </dl>
);

const SEGMENTS = [
  ['known', 'Know it'],
  ['followup', 'Follow-up'],
] as const;

const describe = (e: ElementTally) =>
  `${e.id}${e.title ? ` ${e.title}` : ''} — ${e.known} know it, ${e.followup} follow-up, of ${e.total}`;

/** One column per subelement, each 100% of its own questions, plus totals as the legend. */
export function ProgressChart({ elements, overall, current }: {
  elements: ElementTally[];
  overall: Tally;
  /** subelement of the question on screen */
  current: string | undefined;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const shown = elements.find((e) => e.id === (hovered ?? focused));
  return (
    <div class="chart">
      <div class="chart-plot" onMouseLeave={() => setHovered(null)}>
        <ul class="chart-cols" aria-label="Progress by subelement">
          {elements.map((e) => (
            <li key={e.id} class={e.id === current ? 'current' : ''} onMouseEnter={() => setHovered(e.id)}>
              <span
                class="chart-col"
                role="img"
                tabIndex={0}
                aria-label={describe(e)}
                aria-current={e.id === current ? 'true' : undefined}
                onFocus={() => setFocused(e.id)}
                onBlur={() => setFocused(null)}
              >
                {SEGMENTS.map(([key]) => e[key] > 0 && <i key={key} class={`seg ${key}`} style={{ flexGrow: e[key] }} />)}
                {e.unflagged > 0 && <i class="rest" style={{ flexGrow: e.unflagged }} />}
              </span>
              <span class="chart-label" aria-hidden="true">{e.id}</span>
            </li>
          ))}
        </ul>
        {shown && <p class="chart-tip" aria-hidden="true">{describe(shown)}</p>}
      </div>
      <p class="chart-legend">
        {SEGMENTS.map(([key, text]) => (
          <span key={key}>
            <i class={`swatch ${key}`} aria-hidden="true" />
            {text} {overall[key]}
          </span>
        ))}
        <span>of {overall.total}</span>
      </p>
    </div>
  );
}
