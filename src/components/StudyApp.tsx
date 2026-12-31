import { useEffect, useRef, useState } from 'preact/hooks';
import { keyToAction, type FocusKind } from '../lib/keys';
import { editionLine } from '../lib/pool';
import { buildQueue } from '../lib/run';
import * as S from '../lib/session';
import { elementStats, runStats } from '../lib/stats';
import { loadStore, writeStore } from '../lib/storage';
import type { AnswerRecord, Flag, PoolId, PoolSession, RunSettings, Store } from '../lib/types';
import { ExplanationPane } from './ExplanationPane';
import { cardsFor } from './ReferenceCards';
import { Icon } from './Icons';
import { ModeSwitch, ProgressChart, ShortcutList } from './options';
import { QuestionCard } from './QuestionCard';
import { Rail } from './Rail';
import { RunSettingsPanel } from './RunSettingsPanel';
import { SessionTools, type SessionProps } from './SessionTools';
import { StudyHistory } from './StudyHistory';
import { Summary } from './Summary';
import { usePoolSession } from './usePoolSession';

/** Layout choice comes from the URL only; it is not part of the session. */
const layoutFromUrl = (): 'rail' | 'bar' =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('ui') === 'bar' ? 'bar' : 'rail';

function focusKind(target: EventTarget | null): FocusKind {
  if (!(target instanceof HTMLElement)) return 'none';
  // No shortcuts at all while a control in the options rail has focus.
  if (target.closest('[data-options]')) return 'field';
  if (target.matches('input[data-answer]')) return 'answer';
  if (target.matches('input, select, textarea, [contenteditable]')) return 'field';
  if (target.matches('button, a, summary')) return 'button';
  return 'none';
}

export default function StudyApp({ poolId }: { poolId: PoolId }) {
  const { loaded, error, session, setSession, save, unsaved, setUnsaved } = usePoolSession(poolId);
  /** a question shown outside the run, from ?q= */
  const [peek, setPeek] = useState<string | null>(null);
  /** practice answer committed while peeking */
  const [peekCommitted, setPeekCommitted] = useState<AnswerRecord | undefined>(undefined);
  const [selection, setSelection] = useState<{ id: string; choice: number } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** marks where the button row sits before it sticks */
  const navAnchor = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const [layout] = useState(layoutFromUrl);

  // "?q=E1C09": go there if the run has it, otherwise show it without disturbing the run.
  useEffect(() => {
    if (!loaded || !session) return;
    const url = new URL(location.href);
    const id = url.searchParams.get('q')?.toUpperCase();
    if (!id) return;
    url.searchParams.delete('q');
    history.replaceState(null, '', url.pathname + url.search);
    if (!loaded.data.questions.some((q) => q.id === id)) return;
    moved.current = true;
    if (session.queue.includes(id)) save(S.jumpTo(session, id));
    else {
      setPeek(id);
      setPeekCommitted(undefined);
      setSelection(null);
    }
  }, [loaded]);

  const position = session ? `${peek ?? ''}/${session.index}/${session.queue[session.index] ?? 'end'}` : '';
  // After moving, focus the new question. The buttons must not move under the
  // pointer, so only scroll if the question's start is hidden, and then no
  // further than the point where the button row sticks.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const anchor = navAnchor.current;
    if (anchor && anchor.getBoundingClientRect().top < 0) anchor.scrollIntoView();
    heading.current?.focus({ preventScroll: true });
  }, [position]);

  const data = loaded?.data;
  const question = data && session ? data.questions.find((q) => q.id === S.currentId(session)) : undefined;
  const committed = question && session ? S.runAnswer(session, question.id) : undefined;
  const peeked = data && peek ? data.questions.find((q) => q.id === peek) : undefined;
  const shown = peeked ?? question;
  const selected = selection && selection.id === shown?.id ? selection.choice : null;

  const update = (next: PoolSession, navigates = false) => {
    if (!loaded || next === session) return;
    if (navigates) {
      setPeek(null);
      moved.current = true;
      setSelection(null);
    }
    save(next);
  };

  const commit = () => {
    if (!session || !shown || selected === null) return;
    if (!peeked) return update(S.commitAnswer(session, shown, selected, data!.questions));
    const next = S.peekAnswer(session, peeked, selected);
    setPeekCommitted(next.answers[peeked.id]);
    update(next);
  };

  const returnToRun = () => {
    moved.current = true;
    setPeek(null);
    setSelection(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!session || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const action = keyToAction(e.key, focusKind(e.target));
      if (!action) return;
      const answered = peeked ? peekCommitted : committed;
      if (action.type === 'select') {
        if (!shown || session.mode !== 'practice' || answered) return;
        setSelection({ id: shown.id, choice: action.choice });
        // Keep native radio focus in step with the shortcut.
        document.querySelector<HTMLInputElement>(`input[data-answer][value="${action.choice}"]`)?.focus();
      } else if (action.type === 'commit') {
        if (session.mode !== 'practice' || answered || selected === null) return;
        commit();
      } else if (peek) {
        // Looking outside the run: flag it, or go back. The run does not move.
        if (action.type === 'got' || action.type === 'followup') update(S.setFlag(session, peek, action.type));
        else returnToRun();
      } else if (action.type === 'back') {
        update(S.goBack(session), true);
      } else {
        update(S.mark(session, action.type), true);
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <p class="panel mt-4 text-bad" role="alert">Could not load the question pool ({error}). Reload to try again.</p>;
  if (!data || !session || !loaded) return <p class="mt-4 text-muted">Loading questions…</p>;

  const stats = runStats(session);
  const progress = elementStats(data.subelements, data.questions, session);
  const start = (settings: RunSettings) => update(S.startRun(session, data.questions, settings), true);
  const followupSettings: RunSettings = { order: session.order, scope: session.scope, filter: 'followup' };
  const followups = buildQueue(data.questions, { ...followupSettings, order: 'sequential' }, session.flags).length;
  const atEnd = session.index >= session.queue.length;
  const element = shown?.group.slice(0, 2);
  const groupOf = (id: string) => data.subelements.flatMap((s) => s.groups).find((g) => g.id === id);
  const group = question && groupOf(question.group);

  const currentStore = (): Store => {
    const store = loadStore(loaded.storage);
    store.pools[poolId] = session;
    return store;
  };

  const sessionProps: SessionProps = {
    getStore: currentStore,
    onLoad: (store) => {
      const incoming = store.pools[poolId];
      const next = incoming ? S.reconcile(incoming, data.questions) : S.newSession(data.questions);
      if (incoming) store.pools[poolId] = next;
      setUnsaved(!writeStore(loaded.storage, store));
      setPeek(null);
      moved.current = true;
      setSelection(null);
      setSession(next);
    },
    onReset: () => update({ ...S.newSession(data.questions), mode: session.mode }, true),
  };
  const changeMode = (mode: PoolSession['mode']) => update(S.setMode(session, mode));

  const flagged = shown && (peeked || !atEnd) ? session.flags[shown.id]?.flag : undefined;
  const pressFlag = (flag: Flag) => {
    if (!shown) return;
    if (flagged === flag) update(S.clearFlag(session, shown.id));
    else if (peeked) update(S.setFlag(session, shown.id, flag));
    else update(S.mark(session, flag), true);
  };
  const noQuestion = !peeked && (atEnd || !question);
  const actions = (
    <>
      <div ref={navAnchor} />
      <div class="nav-row">
        <nav class="actions" aria-label="Question actions">
          <button
            type="button"
            class="btn"
            disabled={!peeked && session.index === 0}
            onClick={() => (peeked ? returnToRun() : update(S.goBack(session), true))}
          >
            <Icon name="back" /> Back
          </button>
          <button
            type="button"
            class="btn"
            disabled={noQuestion}
            onClick={() => (peeked ? returnToRun() : update(S.mark(session, 'skip'), true))}
          >
            Next <Icon name="next" />
          </button>
          <button
            type="button"
            class="btn toggle followup"
            aria-pressed={flagged === 'followup'}
            disabled={noQuestion}
            onClick={() => pressFlag('followup')}
          >
            <Icon name="flag" /> Need follow-up
          </button>
          <button
            type="button"
            class="btn toggle got"
            aria-pressed={flagged === 'got'}
            disabled={noQuestion}
            onClick={() => pressFlag('got')}
          >
            <Icon name="check" /> Know it
          </button>
        </nav>
      </div>
    </>
  );

  const content = (
    <>
      <div class="run-status">
        <div class="run-line">
          <span>{atEnd ? `Run of ${stats.total} complete` : `Question ${stats.position} of ${stats.total}`}</span>
          {session.mode === 'practice' && (
            <span>
              Answered {stats.answered} · Correct {stats.correct} · {stats.percent === null ? '—' : `${stats.percent}%`}
            </span>
          )}
        </div>
        <progress class="meter" max={Math.max(stats.total, 1)} value={Math.min(session.index, stats.total)} aria-label="Position in run" />
      </div>
      {actions}
      {peeked ? (
        <>
          <div class="peek-banner" role="status">
            <span><strong>{peeked.id}</strong> is not part of your current run.</span>
            <button type="button" class="btn primary" onClick={returnToRun}>Return to run</button>
          </div>
          <div class="study-layout">
            <QuestionCard
              question={peeked}
              mode={session.mode}
              committed={session.mode === 'practice' ? peekCommitted : undefined}
              selected={selected}
              headingRef={heading}
              onSelect={(choice) => setSelection({ id: peeked.id, choice })}
              onCommit={commit}
            />
            <ExplanationPane
              question={peeked}
              group={groupOf(peeked.group)}
              entry={data.explanations[peeked.id]}
              revealed={session.mode === 'study' || peekCommitted !== undefined}
              refLinks={(peeked.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
              cards={cardsFor(data, peeked.id)}
            />
          </div>
        </>
      ) : question && !atEnd ? (
        <div class="study-layout">
          <QuestionCard
            question={question}
            mode={session.mode}
            committed={session.mode === 'practice' ? committed : undefined}
            selected={selected}
            headingRef={heading}
            onSelect={(choice) => setSelection({ id: question.id, choice })}
            onCommit={commit}
          />
          <ExplanationPane
            question={question}
            group={group}
            entry={data.explanations[question.id]}
            revealed={session.mode === 'study' || committed !== undefined}
            refLinks={(question.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
            cards={cardsFor(data, question.id)}
          />
        </div>
      ) : (
        <Summary
          stats={stats}
          practice={session.practice.find((r) => r.runId === session.runId)}
          followups={followups}
          headingRef={heading}
          onRestart={() => start(session)}
          onFollowups={() => start(followupSettings)}
          onShowAll={() => start({ order: session.order, scope: null, filter: 'all' })}
          onBack={() => update(S.goBack(session), true)}
        />
      )}

    </>
  );

  return (
    <div>
      <p class="mt-1 text-sm text-muted">{editionLine(data)}</p>
      {unsaved && (
        <p class="panel mt-3 text-sm text-bad" role="alert">
          This browser is not letting the app save. Progress will be lost when you close the page; use Save session to keep it.
        </p>
      )}

      {layout === 'rail' ? (
        <div class="rail-layout">
          <div class="rail-main">{content}</div>
          <Rail
            session={session}
            stats={stats}
            progress={progress}
            element={element}
            subelements={data.subelements}
            questions={data.questions}
            onMode={changeMode}
            onStart={start}
            {...sessionProps}
          />
        </div>
      ) : (
        <>
          <div class="toolbar">
            <ModeSwitch mode={session.mode} onChange={changeMode} />
            <RunSettingsPanel
              current={session}
              run={session.queue}
              subelements={data.subelements}
              questions={data.questions}
              onStart={start}
            />
            <SessionTools {...sessionProps} />
          </div>
          <div class="bar-progress">
            <ProgressChart {...progress} current={element} />
            <StudyHistory session={session} liveRun={session.mode === 'practice' ? session.runId : undefined} />
          </div>
          {content}
          <details class="mt-4 text-sm text-muted">
            <summary>Keyboard shortcuts</summary>
            <ShortcutList />
          </details>
        </>
      )}

    </div>
  );
}
