import { useEffect, useRef, useState } from 'preact/hooks';
import { keyToAction, type FocusKind } from '../lib/keys';
import { editionLine, placeOf } from '../lib/pool';
import { REFERENCE_LAYOUT_KEY, effectiveReferenceLayout, type ReferenceLayout } from '../lib/referenceLayout';
import { buildQueue } from '../lib/run';
import { optionOrder } from '../lib/scramble';
import * as S from '../lib/session';
import { ensureTimer } from '../lib/runTimer';
import { elementStats, runStats } from '../lib/stats';
import { loadStore, writeStore } from '../lib/storage';
import type { AnswerRecord, Flag, PoolId, PoolSession, RunSettings, Store } from '../lib/types';
import { ExplanationPane } from './ExplanationPane';
import { ReferenceSection, cardsFor } from './ReferenceCards';
import { Icon } from './Icons';
import { JumpControl, type JumpProps } from './JumpControl';
import { QuestionCard } from './QuestionCard';
import { Rail } from './Rail';
import type { SessionProps } from './SessionTools';
import { Summary } from './Summary';
import { termsFor } from './TermsUsed';
import { usePoolSession } from './usePoolSession';
import { useReveal } from './useReveal';
import { useRunTimer } from './useRunTimer';

function focusKind(target: EventTarget | null): FocusKind {
  if (!(target instanceof HTMLElement)) return 'none';
  // No shortcuts at all while a control in the options rail has focus.
  if (target.closest('[data-options]')) return 'field';
  if (target.matches('input[data-answer]')) return 'answer';
  if (target.matches('input, select, textarea, [contenteditable]')) return 'field';
  if (target.matches('button, a, summary')) return 'button';
  return 'none';
}

function storedReferenceLayout(): ReferenceLayout {
  try {
    return effectiveReferenceLayout(localStorage.getItem(REFERENCE_LAYOUT_KEY));
  } catch {
    return effectiveReferenceLayout(null);
  }
}

export default function StudyApp({ poolId }: { poolId: PoolId }) {
  const { loaded, error, session, setSession, save, unsaved, setUnsaved } = usePoolSession(poolId);
  /** a question shown outside the run, from ?q= */
  const [peek, setPeek] = useState<string | null>(null);
  /** practice answer committed while peeking */
  const [peekCommitted, setPeekCommitted] = useState<AnswerRecord | undefined>(undefined);
  const [selection, setSelection] = useState<{ id: string; choice: number } | null>(null);
  const [referenceLayout, setReferenceLayout] = useState<ReferenceLayout>(storedReferenceLayout);
  const heading = useRef<HTMLHeadingElement>(null);
  /** marks where the button row sits before it sticks */
  const navAnchor = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  /** Save a change to the run, and with it the active time so far. */
  const saveRun = (change: (s: PoolSession) => PoolSession): PoolSession | undefined => {
    if (!session) return undefined;
    const current = clock.fold(session);
    const next = change(current);
    if (next === current) return undefined;
    save(next);
    clock.clear();
    return next;
  };
  const clock = useRunTimer(session, () => {
    if (!session) return;
    save(clock.fold(session));
    clock.clear();
  });
  // However the session got here: a first visit, or saved before runs were timed.
  useEffect(() => {
    setSession((s) => s && ensureTimer(s));
  }, [session]);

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
    if (session.queue.includes(id)) saveRun((s) => S.jumpTo(s, id));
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
  const order = shown && session ? optionOrder(shown, session.mode === 'practice' ? session.seed : undefined) : undefined;

  const studying = session?.mode === 'study';
  const reveal = useReveal(studying ? (shown?.id ?? null) : null);
  const delayed = studying ? reveal : undefined;

  const update = (change: (s: PoolSession) => PoolSession, navigates = false) => {
    const next = saveRun(change);
    if (next && navigates) {
      setPeek(null);
      moved.current = true;
      setSelection(null);
    }
    return next;
  };

  const commit = () => {
    if (!session || !shown || selected === null) return;
    if (!peeked) return void update((s) => S.commitAnswer(s, shown, selected, data!.questions));
    const next = update((s) => S.peekAnswer(s, peeked, selected));
    setPeekCommitted(next?.answers[peeked.id]);
  };

  /**
   * Flag the question on screen. It stays there: Next is what moves on. The run is
   * not written for a flag, so its active time waits.
   */
  const pressFlag = (flag: Flag) => {
    if (session && shown) save(S.toggleFlag(session, shown.id, flag));
  };

  /** Move the run's index; nothing else about the run changes. */
  const jump = (index: number, focusQuestion: boolean) => {
    const id = session?.queue[index];
    if (!session || id === undefined) return;
    if (!peek && index === session.index) {
      if (focusQuestion) heading.current?.focus({ preventScroll: true });
      return;
    }
    setPeek(null);
    setSelection(null);
    moved.current = focusQuestion;
    saveRun((s) => S.jumpTo(s, id));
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
        // The key names a displayed position; the selection is the pool's option.
        const choice = order?.[action.choice];
        if (choice === undefined) return;
        setSelection({ id: shown.id, choice });
        // Keep native radio focus in step with the shortcut.
        document.querySelector<HTMLInputElement>(`input[data-answer][value="${action.choice}"]`)?.focus();
      } else if (action.type === 'commit') {
        if (session.mode !== 'practice' || answered || selected === null) return;
        commit();
      } else if (action.type === 'got' || action.type === 'followup') {
        pressFlag(action.type);
      } else if (action.type === 'jump') {
        // The one above the question, unless the wide layout hides it.
        [...document.querySelectorAll<HTMLInputElement>('input[data-jump]')].find((i) => i.offsetParent)?.focus();
      } else if (peek) {
        // Looking outside the run: Next and Back both return to it.
        returnToRun();
      } else if (action.type === 'back') {
        update(S.goBack, true);
      } else {
        update(S.advance, true);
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
  const start = (settings: RunSettings) => update((s) => S.startRun(s, data.questions, settings), true);
  const followupSettings: RunSettings = { order: session.order, scope: session.scope, filter: 'followup' };
  const followups = buildQueue(data.questions, { ...followupSettings, order: 'sequential' }, session.flags).length;
  const atEnd = session.index >= session.queue.length;
  const element = shown?.group.slice(0, 2);
  const place = shown && placeOf(data.subelements, shown.group);

  const currentStore = (): Store => {
    const store = loadStore(loaded.storage);
    store.pools[poolId] = clock.fold(session);
    return store;
  };

  const sessionProps: SessionProps = {
    poolId,
    storage: loaded.storage,
    getStore: currentStore,
    tidy: (store) => {
      const incoming = store.pools[poolId];
      return incoming ? { ...store, pools: { ...store.pools, [poolId]: S.reconcile(incoming, data.questions) } } : store;
    },
    onLoad: (store) => {
      const incoming = store.pools[poolId];
      const next = incoming ? S.ensureSeed(S.reconcile(incoming, data.questions)) : S.newSession(data.questions);
      if (incoming) store.pools[poolId] = next;
      setUnsaved(!writeStore(loaded.storage, store));
      setPeek(null);
      setSelection(null);
      setSession(next);
      // Either in what was loaded, which was made from `getStore`, or replaced by it.
      clock.clear();
    },
    // Neither moves focus to the question: the Undo button is back in the rail.
    onReset: () => {
      setPeek(null);
      setSelection(null);
      save(ensureTimer({ ...S.newSession(data.questions), mode: session.mode }));
      clock.clear();
    },
  };
  const changeMode = (mode: PoolSession['mode']) => update((s) => S.setMode(s, mode));

  const changeReferenceLayout = (layout: ReferenceLayout) => {
    setReferenceLayout(layout);
    try {
      localStorage.setItem(REFERENCE_LAYOUT_KEY, layout);
    } catch {
      // Storage refused: the choice lasts as long as this page.
    }
  };

  const flagged = shown && (peeked || !atEnd) ? session.flags[shown.id]?.flag : undefined;
  /** in practice mode nothing is explained until the answer is committed */
  const revealed = studying || (peeked ? peekCommitted : committed) !== undefined;
  const shownCards = shown ? cardsFor(data, shown.id) : [];
  const paneCards = referenceLayout === 'beside' ? shownCards : [];
  const cardsBelow = shown && referenceLayout === 'below' && revealed && <ReferenceSection key={shown.id} cards={shownCards} below />;
  const noQuestion = !peeked && (atEnd || !question);
  const jumpProps: JumpProps = { session, questions: data.questions, subelements: data.subelements, onJump: jump };
  const actions = (
    <>
      <div ref={navAnchor} />
      <div class="nav-row">
        <div class="nav-fit">
          <nav class="actions" aria-label="Question actions">
            <button
              type="button"
              class="btn"
              disabled={!peeked && session.index === 0}
              onClick={() => (peeked ? returnToRun() : update(S.goBack, true))}
            >
              <Icon name="back" /> Back
            </button>
            <button
              type="button"
              class="btn"
              disabled={noQuestion}
              onClick={() => (peeked ? returnToRun() : update(S.advance, true))}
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
      </div>
    </>
  );

  const content = (
    <>
      <div class="run-status">
        <div class="run-line">
          <JumpControl {...jumpProps} />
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
            <div class="study-panes">
              <QuestionCard
                question={peeked}
                place={place}
                mode={session.mode}
                committed={session.mode === 'practice' ? peekCommitted : undefined}
                order={order}
                delayed={delayed}
                selected={selected}
                headingRef={heading}
                onSelect={(choice) => setSelection({ id: peeked.id, choice })}
                onCommit={commit}
              />
              <ExplanationPane
                question={peeked}
                entry={data.explanations[peeked.id]}
                revealed={revealed}
                refLinks={(peeked.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
                cards={paneCards}
                terms={termsFor(data, peeked.id)}
              />
            </div>
            {cardsBelow}
          </div>
        </>
      ) : question && !atEnd ? (
        <div class="study-layout">
          <div class="study-panes">
            <QuestionCard
              question={question}
              place={place}
              mode={session.mode}
              committed={session.mode === 'practice' ? committed : undefined}
              order={order}
              delayed={delayed}
              selected={selected}
              headingRef={heading}
              onSelect={(choice) => setSelection({ id: question.id, choice })}
              onCommit={commit}
            />
            <ExplanationPane
              question={question}
              entry={data.explanations[question.id]}
              revealed={revealed}
              refLinks={(question.refs ?? []).flatMap((cite) => data.refLinks[cite] ?? [])}
              cards={paneCards}
              terms={termsFor(data, question.id)}
            />
          </div>
          {cardsBelow}
        </div>
      ) : (
        <Summary
          stats={stats}
          practice={session.practice.find((r) => r.runId === session.runId)}
          timer={session.timer}
          followups={followups}
          headingRef={heading}
          onRestart={() => start(session)}
          onFollowups={() => start(followupSettings)}
          onShowAll={() => start({ order: session.order, scope: null, filter: 'all' })}
          onBack={() => update(S.goBack, true)}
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

      <div class="rail-layout">
        <div class="rail-main">{content}</div>
        <Rail
          session={session}
          clock={clock}
          stats={stats}
          progress={progress}
          element={element}
          subelements={data.subelements}
          questions={data.questions}
          onMode={changeMode}
          referenceLayout={referenceLayout}
          onReferenceLayout={changeReferenceLayout}
          onStart={start}
          onJump={jump}
          {...sessionProps}
        />
      </div>
    </div>
  );
}
