import type { RefObject } from 'preact';
import type { AnswerRecord, Mode, Question } from '../lib/types';
import { FigureView } from './FigureView';
import { Icon } from './Icons';

interface Props {
  question: Question;
  mode: Mode;
  /** just the figure and answers, for places that already show id and question */
  headless?: boolean;
  /** committed answer in this run (practice) */
  committed?: AnswerRecord | undefined;
  /** the pool's option indexes by displayed position (practice); pool order if unset */
  order?: readonly number[] | undefined;
  /** the pool's index, not the displayed position */
  selected?: number | null;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onSelect?: (choice: number) => void;
  onCommit?: () => void;
}

const LETTERS = 'ABCD';

export function QuestionCard(p: Props) {
  const { question: q, mode, committed } = p;
  const reveal = mode === 'study' || committed !== undefined;
  const yours = mode === 'practice' ? committed?.choice : undefined;
  const order = (mode === 'practice' && p.order) || q.answers.map((_, i) => i);

  const stateOf = (i: number) =>
    reveal && i === q.correct ? 'correct' : yours === i ? 'wrong' : !reveal && p.selected === i ? 'selected' : '';

  /** `i` is the pool's option index; the letter goes by where it is shown */
  const row = (i: number, position: number) => {
    const state = stateOf(i);
    return (
      <>
        <span class="letter" aria-hidden="true">{LETTERS[position]}</span>
        <span class="flex-1">
          <span class="sr-only">{LETTERS[position]}. </span>
          {q.answers[i]}
          {(state === 'correct' || state === 'wrong') && (
            <span class="verdict">
              <Icon name={state === 'correct' ? 'check' : 'cross'} />
              {state === 'wrong' ? 'Your answer: incorrect' : yours === i ? 'Your answer: correct' : 'Correct answer'}
            </span>
          )}
        </span>
      </>
    );
  };

  return (
    <article class="card">
      {!p.headless && (
        <>
          <span class="qid">{q.id}</span>
          <h2 class="question" tabIndex={-1} ref={p.headingRef}>{q.question}</h2>
        </>
      )}
      {q.figure && <FigureView key={q.id} figure={q.figure} />}

      {mode === 'study' ? (
        <ol class="mt-5 space-y-2.5">
          {order.map((i, position) => <li key={i} class={`answer ${stateOf(i)}`}>{row(i, position)}</li>)}
        </ol>
      ) : (
        <fieldset class="mt-5 space-y-2.5">
          <legend class="sr-only">Choose an answer for {q.id}</legend>
          {order.map((i, position) => (
            <label key={`${q.id}-${i}`} class={`answer ${stateOf(i)} ${committed ? '' : 'choosable'}`}>
              <input
                type="radio"
                class="sr-only"
                name={`answer-${q.id}`}
                value={position}
                data-answer
                checked={(committed ? committed.choice : p.selected) === i}
                disabled={committed !== undefined}
                onChange={() => p.onSelect?.(i)}
              />
              {row(i, position)}
            </label>
          ))}
        </fieldset>
      )}

      {mode === 'practice' && !committed && (
        <button type="button" class="btn primary mt-4 w-full" disabled={p.selected === null} onClick={p.onCommit}>
          Commit answer
        </button>
      )}
      <p role="status" aria-live="polite" class={`feedback ${committed ? (committed.correct ? 'good' : 'bad') : ''}`}>
        {mode === 'practice' && committed && (
          <>
            <Icon name={committed.correct ? 'check' : 'cross'} />
            {committed.correct ? 'Correct.' : `Incorrect. The answer is ${LETTERS[order.indexOf(q.correct)]}.`}
          </>
        )}
      </p>
    </article>
  );
}
