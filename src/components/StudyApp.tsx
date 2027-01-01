import { useEffect, useRef, useState } from 'preact/hooks';
import * as E from '../lib/exam';
import { keyToAction, type FocusKind } from '../lib/keys';
import { editionLine, placeOf } from '../lib/pool';
import { REFERENCE_LAYOUT_KEY, effectiveReferenceLayout, type ReferenceLayout } from '../lib/referenceLayout';
import { buildQueue } from '../lib/run';
import { optionOrder } from '../lib/scramble';
import * as S from '../lib/session';
import { logRuns } from '../lib/runLog';
import { ensureTimer } from '../lib/runTimer';
import { elementStats, runStats } from '../lib/stats';
import { loadStore, writeStore } from '../lib/storage';
import type { AnswerRecord, Flag, Mode, PoolId, PoolSession, RunSettings, Store } from '../lib/types';
import { AskDialog, type Question as Ask } from './AskDialog';
import { ExamResult } from './ExamResult';
import { ExamReview } from './ExamReview';
import { ExplanationPane } from './ExplanationPane';
import { ReferenceSection, cardsFor } from './ReferenceCards';
import { Icon } from './Icons';
import { JumpControl, type JumpProps } from './JumpControl';
import { QuestionCard } from './QuestionCard';
import { Rail } from './Rail';
import { ASSURANCE, type Ask as AskAction, type SessionProps } from './SessionTools';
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
  /** a question before something is done to the run */
  const [ask, setAsk] = useState<Ask | null>(null);
  /** an id from ?q= that the sample test under way does not have */
  const [outside, setOutside] = useState<string | null>(null);
  const [flagNote, setFlagNote] = useState<{ text: string; undo?: () => void } | null>(null);
  /** asks for an action with a restore point, which the session buttons look after */
  const askAction = useRef<((ask: AskAction) => void) | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** marks where the button row sits before it sticks */
  const navAnchor = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  /** Save a change to the run, and with it the active time so far. A run that it ends goes in the run history. */
  const saveRun = (change: (s: PoolSession) => PoolSession): PoolSession | undefined => {
    if (!session || !loaded) return undefined;
    const current = clock.fold(session);
    const changed = change(current);
    if (changed === current) return undefined;
    const next = logRuns(current, changed, loaded.data.questions);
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
    // Nothing outside a test under way is shown, as that would come with its answer.
    if (E.takingTest(session) && !session.queue.includes(id)) return setOutside(id);
    moved.current = true;
    if (session.queue.includes(id) && !session.exam?.submittedAt) saveRun((s) => S.jumpTo(s, id));
    else {
      setPeek(id);
      setPeekCommitted(undefined);
      setSelection(null);
    }
  }, [loaded]);

  const taking = !!session && E.takingTest(session);
  const result = loaded && session ? E.examResult(session, loaded.data) : null;

  // The page's links to the questions and their answers wait until the test is over.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-testing', taking);
  }, [taking]);

  // What was said about one test does not go for the next.
  useEffect(() => setFlagNote(null), [session?.timer?.startedAt]);

  const position = session
    ? `${peek ?? ''}/${session.index}/${session.queue[session.index] ?? 'end'}/${session.exam ? `test ${result ? 'over' : 'open'}` : ''}`
    : '';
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
  /** a question opened from a test's result is there to be studied */
  const mode: Mode = peeked && session?.mode === 'exam' ? 'study' : (session?.mode ?? 'study');
  const selected = taking
    ? ((question && session.exam?.choices[question.id]) ?? null)
    : selection && selection.id === shown?.id ? selection.choice : null;
  const order = shown && session ? optionOrder(shown, mode === 'study' ? undefined : session.seed) : undefined;

  const studying = mode === 'study';
  const reveal = useReveal(studying ? (shown?.id ?? null) : null);
  const delayed = studying ? reveal : undefined;

  const update = (change: (s: PoolSession) => PoolSession, navigates = false) => {
    const next = saveRun(change);
    if (next && navigates) {
      setPeek(null);
      setOutside(null);
      moved.current = true;
      setSelection(null);
    }
    return next;
  };

  /** In practice this is only marked until it is committed; in a test it is the answer, until changed. */
  const select = (choice: number) => {
    if (!shown) return;
    if (taking) update((s) => E.choose(s, shown, choice));
    else setSelection({ id: shown.id, choice });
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
    if (session && shown && !taking) save(S.toggleFlag(session, shown.id, flag));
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
    setOutside(null);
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
      const focus = focusKind(e.target);
      // In a test, moving between the radios would change the answer: left and right go to
      // another question, as they do elsewhere. Up and down still choose.
      const across = taking && focus === 'answer' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
      const action = keyToAction(e.key, across ? 'none' : focus);
      if (!action) return;
      // The review and the result go on by their buttons only.
      if (session.exam && !peeked && !question && action.type !== 'back' && action.type !== 'jump') return;
      const answered = peeked ? peekCommitted : committed;
      if (action.type === 'select') {
        if (!shown || studying || answered) return;
        // The key names a displayed position; the selection is the pool's option.
        const choice = order?.[action.choice];
        if (choice === undefined) return;
        select(choice);
        // Keep native radio focus in step with the shortcut.
        document.querySelector<HTMLInputElement>(`input[data-answer][value="${action.choice}"]`)?.focus();
      } else if (action.type === 'commit' && taking) {
        update(S.advance, true);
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
  const answeredInTest = Object.keys(session.exam?.choices ?? {}).length;

  /** Ask first if that ends a run; one at its end has nothing to lose. */
  const replaceRun = (title: string, body: string, yes: string, onYes: () => void) => {
    if (session.index >= session.queue.length && !taking) return onYes();
    const ends = taking
      ? `Your sample test (${answeredInTest} of ${session.queue.length} answered) ends without a score.`
      : `Your current run (question ${session.index + 1} of ${session.queue.length}) ends. Flags and answers are kept.`;
    setAsk({ title, yes, no: taking ? 'Keep going' : 'Cancel', danger: taking, body: <>{body && <p>{body}</p>}<p>{ends}</p></>, onYes });
  };

  const beginTest = () => update((s) => E.startExam(s, data, data.exam.toPass), true);
  const askForTest = () => {
    const { questions, toPass } = data.exam;
    setAsk({
      title: 'Start a sample test?',
      yes: 'Start test',
      no: 'Cancel',
      body: (
        <>
          <p>
            {questions} questions, drawn as for the real exam: one at random from each group of the pool. {toPass} right
            answers pass. You see which were right when you submit the test, and there is no time limit.
          </p>
          {session.index < session.queue.length && (
            <p>Your current run (question {session.index + 1} of {session.queue.length}) ends. Flags and answers are kept.</p>
          )}
        </>
      ),
      onYes: beginTest,
    });
  };

  /** A new run with the run settings there were before the test. */
  const leaveTest = (to: 'study' | 'practice') => {
    const leave = () => update((s) => S.startRun({ ...s, mode: to }, data.questions, s), true);
    if (taking) replaceRun('Abandon this sample test?', '', 'Abandon test', leave);
    else leave();
  };

  const studyMissed = (missed: readonly string[]) =>
    replaceRun(
      `Study the ${missed.length} missed ${missed.length === 1 ? 'question' : 'questions'}?`,
      '',
      'Study them',
      () => update((s) => E.studyMissed(s, missed, data.questions), true),
    );

  const submitTest = () => {
    const submit = () => update((s) => E.submitExam(s, data.questions), true);
    const open = session.queue.length - answeredInTest;
    if (!open) return submit();
    setAsk({
      title: `Submit with ${open} ${open === 1 ? 'question' : 'questions'} not answered?`,
      body: <p>{open === 1 ? 'It counts' : 'They count'} as wrong. After submitting, no answer can be changed.</p>,
      yes: 'Submit test',
      no: 'Go back',
      onYes: submit,
    });
  };

  const flagMissed = (missed: readonly string[]) => {
    const count = (flag: Flag | undefined) => missed.filter((id) => session.flags[id]?.flag === flag).length;
    const [none, got, already] = [count(undefined), count('got'), count('followup')];
    const n = none + got;
    const parts = [
      ...(none ? [`${none} ${none === 1 ? 'has' : 'have'} no flag now.`] : []),
      ...(got ? [`${got} ${got === 1 ? 'is flagged Know it and becomes' : 'are flagged Know it and become'} Need follow-up.`] : []),
      ...(already ? [`${already} ${already === 1 ? 'is' : 'are'} flagged Need follow-up already.`] : []),
    ];
    askAction.current?.({
      title: `Flag ${n} missed ${n === 1 ? 'question' : 'questions'} as Need follow-up?`,
      body: <><p>{parts.join(' ')}</p>{ASSURANCE}</>,
      action: {
        reason: 'flag',
        verb: 'Flag as Need follow-up',
        done: '',
        next: (store) => {
          const mine = store.pools[poolId];
          return mine ? { ...store, pools: { ...store.pools, [poolId]: E.flagFollowup(mine, missed) } } : store;
        },
        onDone: (undo, kept) =>
          setFlagNote({
            text: `${n} ${n === 1 ? 'question' : 'questions'} flagged Need follow-up.${kept ? '' : ' Undo it before leaving this page, or not at all.'}`,
            undo,
          }),
        onUndone: () => setFlagNote({ text: 'The flags are back as they were.' }),
      },
    });
  };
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
    askRef: askAction,
    onReset: () => {
      setPeek(null);
      setSelection(null);
      save(ensureTimer({ ...S.newSession(data.questions), mode: session.mode === 'practice' ? 'practice' : 'study' }));
      clock.clear();
    },
  };
  const changeMode = (to: Mode) => {
    if (to === session.mode) return;
    if (to === 'exam') askForTest();
    else if (session.exam) leaveTest(to);
    else update((s) => S.setMode(s, to));
  };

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
  const inResult = result !== null && !peeked;
  const noQuestion = !peeked && (atEnd || !question);
  const jumpProps: JumpProps = { session, questions: data.questions, subelements: data.subelements, onJump: jump };
  const actions = (
    <>
      <div ref={navAnchor} />
      <div class="nav-row" hidden={inResult}>
        <div class="nav-fit">
          <nav class={taking ? 'actions in-test' : 'actions'} aria-label="Question actions">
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
            {taking ? (
              <button type="button" class="btn" disabled={noQuestion} onClick={() => update(E.toReview, true)}>
                Review and submit
              </button>
            ) : (
              <>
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
              </>
            )}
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
          {taking && <span>Answered {answeredInTest} of {stats.total}</span>}
        </div>
        {!inResult && (
          <progress
            class="meter"
            max={Math.max(stats.total, 1)}
            value={taking ? answeredInTest : Math.min(session.index, stats.total)}
            aria-label={taking ? 'Questions answered' : 'Position in run'}
          />
        )}
      </div>
      {actions}
      {taking && outside && (
        <p class="peek-banner" role="status">
          {outside} is not in this sample test. Finish or leave the test to open it.
        </p>
      )}
      {peeked ? (
        <>
          <div class="peek-banner" role="status">
            <span><strong>{peeked.id}</strong> is {session.exam ? 'shown outside your sample test' : 'not part of your current run'}.</span>
            <button type="button" class="btn primary" onClick={returnToRun}>{session.exam ? 'Return to the result' : 'Return to run'}</button>
          </div>
          <div class="study-layout">
            <div class="study-panes">
              <QuestionCard
                question={peeked}
                place={place}
                mode={mode}
                committed={mode === 'practice' ? peekCommitted : undefined}
                order={order}
                delayed={delayed}
                selected={selected}
                headingRef={heading}
                onSelect={select}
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
      ) : result ? (
        <ExamResult
          key={session.timer?.startedAt}
          data={data}
          session={session}
          result={result}
          headingRef={heading}
          flagNote={flagNote}
          onFlagMissed={() => flagMissed(result.missed)}
          onStudyMissed={studyMissed}
          onAgain={beginTest}
          onLeave={() => leaveTest('study')}
        />
      ) : taking && session.exam && question ? (
        // Nothing but the question: no syllabus heading, explanation, terms or cards.
        <div class="study-layout in-test">
          <QuestionCard question={question} mode="exam" order={order} selected={selected} headingRef={heading} onSelect={select} />
        </div>
      ) : taking && session.exam ? (
        <ExamReview
          session={{ ...session, exam: session.exam }}
          questions={data.questions}
          headingRef={heading}
          onJump={(index) => jump(index, true)}
          onSubmit={submitTest}
        />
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
              onSelect={select}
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
          runLog={session.runLog}
          followups={followups}
          headingRef={heading}
          onStudyMissed={(run) => studyMissed(run.missed ?? [])}
          onRestart={() => update((s) => S.restartRun(s, data.questions), true)}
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
          onStudyMissed={(run) => studyMissed(run.missed ?? [])}
          onJump={jump}
          {...sessionProps}
        />
      </div>
      {ask && <AskDialog question={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}
