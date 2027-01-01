import { useEffect, useRef } from 'preact/hooks';
import { activeMs, addActive, newActivity, noteInput, restartActivity, setForeground } from '../lib/runTimer';
import type { PoolSession } from '../lib/types';

export interface RunClock {
  /** active ms not yet in the session */
  unsaved: () => number;
  /** the session with that time in it; call `clear` once it is saved */
  fold: (s: PoolSession) => PoolSession;
  clear: () => void;
}

const INPUTS = ['keydown', 'pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'scroll'] as const;

/**
 * Counts the active time of the session's run, in memory and without rendering.
 * `onLeave` is called when the page stops being in front with time still to save.
 */
export function useRunTimer(session: PoolSession | null, onLeave: () => void): RunClock {
  const activity = useRef(newActivity());
  const timer = session?.timer;
  const running = useRef(false);
  running.current = !!timer && timer.endedAt === undefined;
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const clock = useRef<RunClock>(null);
  clock.current ??= {
    unsaved: () => activeMs(activity.current, performance.now()),
    fold: (s) => addActive(s, clock.current!.unsaved()),
    clear: () => void (activity.current = restartActivity(activity.current, performance.now())),
  };

  const sync = (front = !document.hidden && document.hasFocus()) => {
    activity.current = setForeground(activity.current, front && running.current, performance.now());
  };

  // Another run, or the same one ending or resuming. Time not yet saved was the old run's.
  const run = timer && `${session.runId} ${timer.startedAt}`;
  useEffect(() => {
    clock.current!.clear();
    sync();
  }, [run, running.current]);

  useEffect(() => {
    const away = () => {
      sync(false);
      if (clock.current!.unsaved() > 0) leave.current();
    };
    const back = () => sync();
    const onVisibility = () => (document.hidden ? away() : back());
    const onInput = () => {
      if (activity.current.from === null) sync();
      activity.current = noteInput(activity.current, performance.now());
    };
    const options = { capture: true, passive: true };
    window.addEventListener('focus', back);
    window.addEventListener('blur', away);
    window.addEventListener('pageshow', back);
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('freeze', away);
    for (const type of INPUTS) window.addEventListener(type, onInput, options);
    return () => {
      window.removeEventListener('focus', back);
      window.removeEventListener('blur', away);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('pagehide', away);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('freeze', away);
      for (const type of INPUTS) window.removeEventListener(type, onInput, options);
    };
  }, []);

  return clock.current;
}
