import type { RefObject } from 'preact';
import { useState } from 'preact/hooks';
import { percent, type ExamItem, type ExamResult as Result } from '../lib/exam';
import { clock, scoreText } from '../lib/history';
import { averageText, formatDuration, runTimes } from '../lib/runTimer';
import { LETTERS, optionOrder } from '../lib/scramble';
import type { PoolData, PoolSession } from '../lib/types';
import { ExplanationPane } from './ExplanationPane';
import { Icon } from './Icons';
import { QuestionCard } from './QuestionCard';
import { cardsFor } from './ReferenceCards';
import { RunHistory } from './RunHistory';
import { termsFor } from './TermsUsed';

interface Props {
  data: PoolData;
  session: PoolSession;
  result: Result;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** what came of flagging the missed questions, and how to undo it */
  flagNote: { text: string; undo?: (() => void) | undefined } | null;
  onFlagMissed: () => void;
  onStudyMissed: (missed: string[]) => void;
  onAgain: () => void;
  onLeave: () => void;
}

const SHOW = [['missed', 'Missed only'], ['all', 'All']] as const;

/** One question of the report. Letters are those the test showed. */
function Item({ item, number, data, seed }: { item: ExamItem; number: number; data: PoolData; seed: number | undefined }) {
  const [open, setOpen] = useState(false);
  const { question: q, choice, right } = item;
  const order = optionOrder(q, seed);
  const option = (i: number) => <><span class="font-mono font-bold">{LETTERS[order.indexOf(i)]}.</span> {q.answers[i]}</>;
  const detail = `report-${q.id}`;
  return (
    <li class="report-item">
      <h4>
        <span class="report-id">{number}. <span class="qid">{q.id}</span></span>
        {q.question}
      </h4>
      <dl>
        <div class={right ? 'right' : 'wrong'}>
          <dt><Icon name={right ? 'check' : 'cross'} /> Your answer{right && ', correct'}</dt>
          <dd>{choice === undefined ? 'Not answered' : option(choice)}</dd>
        </div>
        {!right && (
          <div class="right">
            <dt><Icon name="check" /> Correct answer</dt>
            <dd>{option(q.correct)}</dd>
          </div>
        )}
      </dl>
      <button type="button" class="btn report-toggle" aria-expanded={open} aria-controls={open ? detail : undefined} onClick={() => setOpen(!open)}>
        {open ? 'Hide' : 'Show'} explanation<span class="sr-only"> of {q.id}</span>
      </button>
      {open && (
        <div id={detail} class="detail-grid">
          <QuestionCard question={q} mode="exam" order={order} selected={choice ?? null} judged headless />
          <ExplanationPane
            question={q}
            group={data.subelements.flatMap((s) => s.groups).find((g) => g.id === q.group)}
            entry={data.explanations[q.id]}
            revealed
            refLinks={(q.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
            cards={cardsFor(data, q.id)}
            terms={termsFor(data, q.id)}
          />
        </div>
      )}
    </li>
  );
}

/** A submitted sample test: the score, where it was lost, and every question with its answer. */
export function ExamResult(p: Props) {
  const { data, session, result: r } = p;
  const [show, setShow] = useState<'missed' | 'all'>('missed');
  const times = session.timer?.endedAt && runTimes(session.timer, 0, new Date());
  const missed = r.missed.length;
  const toFlag = r.missed.filter((id) => session.flags[id]?.flag !== 'followup').length;
  const items = r.items.map((item, i) => ({ item, number: i + 1 })).filter(({ item }) => show === 'all' || !item.right);
  const weak = r.subelements.some((s) => s.weak);
  const rate = percent(r.toPass, r.total);
  return (
    <section class="exam-result">
      <div class="panel mt-5">
        <p class="text-sm text-muted">{data.title} sample test · {clock(session.exam!.submittedAt!)}</p>
        <h2 class={`question exam-score ${r.passed ? 'passed' : 'failed'}`} tabIndex={-1} ref={p.headingRef}>
          <span class="exam-verdict"><Icon name={r.passed ? 'check' : 'cross'} />{r.passed ? 'PASS' : 'FAIL'}</span>{' '}
          <span>{scoreText(r.correct, r.total)}</span>
        </h2>
        <p class="mt-1">
          The passing score is {r.toPass} of {r.total}.{' '}
          {r.answered < r.total && `${r.total - r.answered} not answered, counted as wrong.`}
        </p>
        {times && (
          <p class="mt-1 text-sm text-muted tabular-nums">
            Run time {formatDuration(times.active)} ({formatDuration(times.elapsed)} since start)
            {times.average !== null && `, ${averageText(times)} per question`}
            <span class="no-print"> · <RunHistory log={session.runLog} onStudyMissed={(run) => p.onStudyMissed(run.missed ?? [])} /></span>
          </p>
        )}
        <div class="exam-actions">
          {missed > 0 && (
            <>
              <button type="button" class="btn primary" onClick={() => p.onStudyMissed(r.missed)}>
                Study the questions I missed ({missed})
              </button>
              <button type="button" class="btn followup" disabled={toFlag === 0} onClick={p.onFlagMissed}>
                <Icon name="flag" /> {toFlag ? 'Flag missed as Need follow-up' : 'Missed are flagged Need follow-up'}
              </button>
            </>
          )}
          <button type="button" class="btn" onClick={p.onAgain}>Take another sample test</button>
          <button type="button" class="btn" onClick={p.onLeave}>Back to study</button>
        </div>
        <div role="status" class="exam-note">
          {p.flagNote && (
            <>
              <span>{p.flagNote.text}</span>
              {p.flagNote.undo && <button type="button" class="btn" onClick={p.flagNote.undo}>Undo</button>}
            </>
          )}
        </div>
      </div>

      <section class="panel mt-4">
        <h3 class="callsign">By subelement</h3>
        {weak && <p class="mt-1 text-sm text-muted">Marked “weak”: below the {rate}% it takes to pass.</p>}
        <ul class="exam-breakdown">
          {r.subelements.map((s) => (
            <li key={s.id} class={s.weak ? 'weak' : ''}>
              <span class="breakdown-name"><span class="scope-id">{s.id}</span> {s.title}</span>
              <span class="breakdown-score">{s.weak && <strong>weak</strong>} {s.correct} of {s.total}</span>
              <span class="breakdown-bar" aria-hidden="true"><i style={{ width: `${(s.correct / s.total) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      </section>

      <section class="mt-5">
        <div class="report-head">
          <h3 class="text-lg font-semibold">Questions</h3>
          <div class="segmented card-show no-print" role="group" aria-label="Questions shown">
            {SHOW.map(([value, text]) => (
              <button key={value} type="button" aria-pressed={show === value} onClick={() => setShow(value)}>
                {text} <span class="count">{value === 'all' ? r.total : missed}</span>
              </button>
            ))}
          </div>
          <p class="print-only">{show === 'all' ? `All ${r.total}` : `The ${missed} missed`}</p>
        </div>
        {items.length ? (
          <ol class="report">
            {items.map(({ item, number }) => <Item key={item.question.id} item={item} number={number} data={data} seed={session.seed} />)}
          </ol>
        ) : (
          <p class="mt-3 text-muted">You missed none.</p>
        )}
      </section>
    </section>
  );
}
