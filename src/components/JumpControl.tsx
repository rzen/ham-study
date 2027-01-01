import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { jumpMessage, resolveJump, runGroups } from '../lib/jump';
import type { PoolSession, Question, Subelement } from '../lib/types';

export interface JumpProps {
  session: PoolSession;
  questions: Question[];
  subelements: Subelement[];
  /** `focusQuestion`: whether the reader is done with this control */
  onJump: (index: number, focusQuestion: boolean) => void;
}

/** "Question [31] of 599" plus a section picker: the position line, made editable. */
export function JumpControl({ session, questions, subelements, onJump }: JumpProps) {
  const { queue, index } = session;
  const total = queue.length;
  const atEnd = index >= total;
  const position = atEnd ? '' : String(index + 1);
  const [draft, setDraft] = useState(position);
  const [error, setError] = useState('');
  const pointer = useRef(false);
  const groups = useMemo(() => runGroups(queue, questions), [queue, questions]);
  const titles = useMemo(() => new Map(subelements.flatMap((s) => s.groups).map((g) => [g.id, g.title])), [subelements]);
  const current = atEnd ? '' : (questions.find((q) => q.id === queue[index])?.group ?? '');

  const restore = () => {
    setDraft(position);
    setError('');
  };
  useEffect(restore, [position, queue]);

  // A submitted sample test is locked: nowhere to go.
  if (session.exam?.submittedAt) return <p class="jump">Sample test complete</p>;
  if (!total) return <p class="jump">Run of 0 complete</p>;

  const submit = (input: HTMLInputElement) => {
    const result = resolveJump(draft, queue, questions);
    if ('error' in result) {
      // Selected, so that typing again replaces it.
      input.select();
      return setError(jumpMessage(result, total));
    }
    restore();
    onJump(result.index, true);
  };

  const label = session.order === 'shuffled' && !session.exam ? 'Section, goes to the first in this run' : 'Section';

  return (
    <div class="jump">
      {atEnd && <span class="w-full">{session.exam ? 'Reviewing your answers' : `Run of ${total} complete`}</span>}
      <label class="jump-position">
        Question{' '}
        <input
          data-jump
          type="text"
          value={draft}
          placeholder="–"
          style={{ width: `${Math.max(String(total).length, draft.length) + 1}ch` }}
          aria-label={`Question number or id, of ${total}`}
          title="Type a number, question id or group id, then Enter"
          aria-invalid={error ? 'true' : undefined}
          autocomplete="off"
          autocapitalize="characters"
          spellcheck={false}
          enterkeyhint="go"
          onFocus={(e) => {
            const input = e.currentTarget;
            // After the click that focused it has placed its caret.
            setTimeout(() => input.select());
          }}
          onInput={(e) => {
            setDraft(e.currentTarget.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit(e.currentTarget);
            else if (e.key === 'Escape') {
              restore();
              const input = e.currentTarget;
              setTimeout(() => input.select());
            } else return;
            e.preventDefault();
          }}
          onBlur={restore}
        />{' '}
        of {total}
      </label>
      <select
        class="jump-section"
        aria-label={label}
        title={titles.get(current) || label}
        value={current}
        onPointerDown={() => (pointer.current = true)}
        onKeyDown={() => (pointer.current = false)}
        onChange={(e) => {
          const group = groups.find((g) => g.id === e.currentTarget.value);
          if (group) onJump(group.first, pointer.current);
        }}
      >
        {atEnd && <option value="">Section</option>}
        {groups.map((g) => (
          <option key={g.id} value={g.id} title={titles.get(g.id)}>
            {g.id} ({g.count})
          </option>
        ))}
      </select>
      <span class="jump-error" aria-live="polite">{error}</span>
    </div>
  );
}
