import { withBase } from '../lib/url';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  RESULTS, STATUSES, buildRows, defaultState, parseListState, queryRows, resultOf, serializeListState,
  type ListState, type Result, type Row, type SortKey,
} from '../lib/list';
import { setFlag } from '../lib/session';
import { statusOf, type Status } from '../lib/stats';
import type { PoolId } from '../lib/types';
import { ExplanationPane } from './ExplanationPane';
import { cardsFor } from './ReferenceCards';
import { FlagButtons } from './FlagButtons';
import { Icon } from './Icons';
import { QuestionCard } from './QuestionCard';
import { termsFor } from './TermsUsed';
import { usePoolSession } from './usePoolSession';

const STATUS_TEXT: Record<Status, string> = { known: 'Know it', followup: 'Need follow-up', unflagged: 'Unflagged' };
const RESULT_TEXT: Record<Result, string> = { right: 'Right', wrong: 'Wrong', none: 'Unanswered' };
const SEARCH_DELAY = 150;

/** Holds its own text so that typing does not re-render the table. */
function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const timer = useRef<number>(undefined);
  useEffect(() => {
    window.clearTimeout(timer.current);
    setText(value);
  }, [value]);
  return (
    <label class="search">
      <span class="callsign">Search</span>
      <input
        type="search"
        value={text}
        placeholder="Id, words, or rule such as 97.307"
        autocomplete="off"
        onInput={(e) => {
          const next = e.currentTarget.value;
          setText(next);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => onSearch(next), SEARCH_DELAY);
        }}
      />
    </label>
  );
}

function Chips<T extends string>(p: {
  legend: string;
  options: readonly (readonly [T, string, string?])[];
  selected: T[];
  onChange: (next: T[]) => void;
}) {
  return (
    <fieldset class="chips">
      <legend class="callsign">{p.legend}</legend>
      {p.options.map(([value, text, title]) => (
        <label key={value} class="chip" title={title}>
          <input
            type="checkbox"
            class="sr-only"
            checked={p.selected.includes(value)}
            onChange={(e) =>
              p.onChange(e.currentTarget.checked ? [...p.selected, value] : p.selected.filter((v) => v !== value))
            }
          />
          {text}
          {title && <span class="sr-only"> {title}</span>}
        </label>
      ))}
    </fieldset>
  );
}

const Unset = ({ text }: { text: string }) => (
  <>
    <span aria-hidden="true">—</span>
    <span class="sr-only">{text}</span>
  </>
);

export default function QuestionList({ poolId }: { poolId: PoolId }) {
  const { loaded, error, session, save, unsaved, syncs } = usePoolSession(poolId);
  const [state, setState] = useState<ListState>(() =>
    typeof location === 'undefined' ? defaultState() : parseListState(new URLSearchParams(location.search)),
  );
  const [open, setOpen] = useState<string[]>([]);

  useEffect(() => {
    const query = serializeListState(state);
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  }, [state]);

  const rows = useMemo(() => (loaded ? buildRows(loaded.data.questions, loaded.data.explanations, loaded.data.terms) : []), [loaded]);
  // Deliberately not recomputed when the user flags a row here, so that the row
  // being worked on does not jump or vanish under them.
  const shown = useMemo(() => (session ? queryRows(rows, state, session) : []), [rows, state, syncs, session !== null]);

  if (error) return <p class="panel mt-4 text-bad" role="alert">Could not load the question pool ({error}). Reload to try again.</p>;
  if (!loaded || !session) return <p class="mt-4 text-muted">Loading questions…</p>;
  const { data } = loaded;

  const groups = new Map(data.subelements.flatMap((s) => s.groups).map((g) => [g.id, g.title]));
  const change = (patch: Partial<ListState>) => setState({ ...state, ...patch });
  const filtering = serializeListState({ ...state, sort: 'id', dir: 'asc' }) !== '';
  const toggle = (id: string) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
  const studyHref = (id: string) => withBase(`/${poolId}/?q=${id}`);

  const sortHeader = (key: SortKey, text: string, className: string) => {
    const active = state.sort === key;
    return (
      <th scope="col" class={`${className} sortable`} aria-sort={active ? (state.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button type="button" onClick={() => change({ sort: key, dir: active && state.dir === 'asc' ? 'desc' : 'asc' })}>
          {text}
          <span aria-hidden="true">{active ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
        </button>
      </th>
    );
  };

  const rowsFor = (row: Row) => {
    const q = row.question;
    const status = statusOf(q.id, session);
    const result = resultOf(q.id, session);
    const expanded = open.includes(q.id);
    const panel = `detail-${q.id}`;
    return (
      <>
        <tr
          key={q.id}
          class={`qrow ${expanded ? 'open' : ''}`}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('a, button') && !window.getSelection()?.toString()) toggle(q.id);
          }}
        >
          <td class="c-id">
            <button type="button" class="qid" aria-expanded={expanded} aria-controls={expanded ? panel : undefined} onClick={() => toggle(q.id)}>
              {q.id}
            </button>
          </td>
          <td class="c-group" title={groups.get(q.group)}>{q.group}</td>
          <td class="c-text">{q.question}</td>
          <td class="c-marks">
            {q.figure && <span title="Has a figure"><Icon name="figure" /><span class="sr-only">Has a figure</span></span>}
            {row.explained && <span title="Has an explanation"><Icon name="note" /><span class="sr-only">Has an explanation</span></span>}
          </td>
          <td class={`c-status ${status}`}>
            {status === 'unflagged' ? (
              <Unset text="Unflagged" />
            ) : (
              <>
                <i class={`swatch ${status}`} aria-hidden="true" />
                {STATUS_TEXT[status]}
              </>
            )}
          </td>
          <td class={`c-result ${result}`}>
            {result === 'none' ? (
              <Unset text="Unanswered" />
            ) : (
              <>
                <Icon name={result === 'right' ? 'check' : 'cross'} /> {RESULT_TEXT[result]}
              </>
            )}
          </td>
          <td class="c-open">
            <a class="link" href={studyHref(q.id)} aria-label={`Open ${q.id} in study`}>Open</a>
          </td>
        </tr>
        {expanded && (
          <tr key={panel} class="detail">
            <td colSpan={7} id={panel}>
              <div class="detail-actions">
                <FlagButtons flag={session.flags[q.id]} onChange={(flag) => save(setFlag(session, q.id, flag))} />
                <a class="link" href={studyHref(q.id)}>Open in study</a>
                <span class="text-sm text-muted">{groups.get(q.group)}</span>
              </div>
              <div class="detail-grid">
                <QuestionCard question={q} mode="study" headless />
                <ExplanationPane
                  question={q}
                  group={{ id: q.group, title: groups.get(q.group) ?? '' }}
                  entry={data.explanations[q.id]}
                  revealed
                  refLinks={(q.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
                  cards={cardsFor(data, q.id)}
                  terms={termsFor(data, q.id)}
                />
              </div>
            </td>
          </tr>
        )}
      </>
    );
  };

  return (
    <div>
      {unsaved && <p class="panel mt-3 text-sm text-bad" role="alert">This browser is not letting the app save; flags will be lost.</p>}

      <div class="list-controls">
        <SearchBox value={state.q} onSearch={(q) => setState((s) => ({ ...s, q }))} />
        <Chips
          legend="Subelement"
          options={data.subelements.map((s) => [s.id, s.id, s.title] as const)}
          selected={state.elements}
          onChange={(elements) => change({ elements })}
        />
        <Chips
          legend="Status"
          options={STATUSES.map((s) => [s, STATUS_TEXT[s]] as const)}
          selected={state.statuses}
          onChange={(statuses) => change({ statuses })}
        />
        <Chips
          legend="Last practice"
          options={RESULTS.map((r) => [r, RESULT_TEXT[r]] as const)}
          selected={state.results}
          onChange={(results) => change({ results })}
        />
        <Chips
          legend="Only"
          options={[['figure', 'Has figure'], ['rule', 'Has rule citation'], ['noExplanation', 'Missing explanation']] as const}
          selected={(['figure', 'rule', 'noExplanation'] as const).filter((k) => state[k])}
          onChange={(on) =>
            change({ figure: on.includes('figure'), rule: on.includes('rule'), noExplanation: on.includes('noExplanation') })
          }
        />
        {state.term && (
          <p>
            Questions that use{' '}
            <a class="link" href={withBase(`/glossary/#${state.term}`)}>{data.glossary[state.term]?.term ?? state.term}</a>{' '}
            <button type="button" class="chip" onClick={() => change({ term: '' })}>Show all</button>
          </p>
        )}
        <div class="list-count">
          <p role="status">
            <strong>{shown.length}</strong> of {rows.length}
          </p>
          <button type="button" class="btn" disabled={!filtering} onClick={() => setState({ ...defaultState(), sort: state.sort, dir: state.dir })}>
            Clear filters
          </button>
        </div>
      </div>

      <table class="qtable">
        <caption class="sr-only">{data.title} questions. Activate a question id to show its answers and explanation.</caption>
        <thead>
          <tr>
            {sortHeader('id', 'ID', 'c-id')}
            {sortHeader('group', 'Group', 'c-group')}
            <th scope="col" class="c-text">Question</th>
            <th scope="col" class="c-marks"><span class="sr-only">Figure and explanation</span></th>
            {sortHeader('status', 'Status', 'c-status')}
            {sortHeader('result', 'Practice', 'c-result')}
            <th scope="col" class="c-open"><span class="sr-only">Open in study</span></th>
          </tr>
        </thead>
        <tbody>{shown.map(rowsFor)}</tbody>
      </table>
      {shown.length === 0 && <p class="mt-4 text-muted">No questions match. Try fewer words or clear the filters.</p>}
    </div>
  );
}
