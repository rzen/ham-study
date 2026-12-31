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

  const stateOf = (i: number) =>
    reveal && i === q.correct ? 'correct' : yours === i ? 'wrong' : !reveal && p.selected === i ? 'selected' : '';

  const row = (text: string, i: number) => {
    const state = stateOf(i);
    return (
      <>
        <span class="letter" aria-hidden="true">{LETTERS[i]}</span>
        <span class="flex-1">
          <span class="sr-only">{LETTERS[i]}. </span>
          {text}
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
          {q.answers.map((a, i) => <li key={i} class={`answer ${stateOf(i)}`}>{row(a, i)}</li>)}
        </ol>
      ) : (
        <fieldset class="mt-5 space-y-2.5">
          <legend class="sr-only">Choose an answer for {q.id}</legend>
          {q.answers.map((a, i) => (
            <label key={`${q.id}-${i}`} class={`answer ${stateOf(i)} ${committed ? '' : 'choosable'}`}>
              <input
                type="radio"
                class="sr-only"
                name={`answer-${q.id}`}
                value={i}
                data-answer
                checked={(committed ? committed.choice : p.selected) === i}
                disabled={committed !== undefined}
                onChange={() => p.onSelect?.(i)}
              />
              {row(a, i)}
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
            {committed.correct ? 'Correct.' : `Incorrect. The answer is ${LETTERS[q.correct]}.`}
          </>
        )}
      </p>
    </article>
  );
}
