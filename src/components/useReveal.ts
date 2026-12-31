import { useEffect, useState } from 'preact/hooks';
import { startReveal, type RevealPhase } from '../lib/reveal';

/**
 * The reveal of the question named by `key`, starting over whenever the key
 * changes and only then. Null when nothing is to be delayed.
 */
export function useReveal(key: string | null): RevealPhase {
  const [at, setAt] = useState<{ key: string; phase: RevealPhase } | null>(null);
  useEffect(() => {
    if (key === null) return;
    const cancel = startReveal((phase) => setAt({ key, phase }));
    return () => {
      cancel();
      // or coming straight back to this question would show it for a moment
      setAt(null);
    };
  }, [key]);
  return at && at.key === key ? at.phase : 'waiting';
}
