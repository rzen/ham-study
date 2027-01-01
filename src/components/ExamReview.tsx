import type { RefObject } from 'preact';
import { LETTERS, optionOrder } from '../lib/scramble';
import type { ExamRun, PoolSession, Question } from '../lib/types';

interface Props {
  session: PoolSession & { exam: ExamRun };
  questions: Question[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onJump: (index: number) => void;
  onSubmit: () => void;
}

/** After the last question of a sample test: all of them at a glance, and the way to hand it in. */
export function ExamReview({ session, questions, headingRef, onJump, onSubmit }: Props) {
  const { queue, exam, seed } = session;
  const open = queue.filter((id) => exam.choices[id] === undefined);
  return (
    <section class="panel mt-5">
      <h2 class="question !mt-0" tabIndex={-1} ref={headingRef}>Review your answers</h2>
      <p class="mt-2">
        Answered {queue.length - open.length} of {queue.length}.{' '}
        {open.length > 0
          ? `${open.length === 1 ? 'The question' : `The ${open.length} questions`} without an answer will count as wrong.`
          : 'You can still change any answer.'}
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" class="btn primary" onClick={onSubmit}>Submit test</button>
        {open.length > 0 && (
          <button type="button" class="btn" onClick={() => onJump(queue.indexOf(open[0]!))}>Go to first unanswered</button>
        )}
      </div>
      <ol class="review-grid" aria-label="Questions in this test">
        {queue.map((id, i) => {
          const choice = exam.choices[id];
          const q = questions.find((x) => x.id === id);
          return (
            <li key={id}>
              <button type="button" class={choice === undefined ? 'open' : ''} onClick={() => onJump(i)}>
                <span><span class="sr-only">Question </span>{i + 1} <span class="qid">{id}</span></span>
                <span class="review-state">
                  {choice === undefined || !q ? 'Not answered' : `Answered ${LETTERS[optionOrder(q, seed).indexOf(choice)]}`}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
