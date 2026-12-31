import { withBase } from '../lib/url';
import { useEffect, useState } from 'preact/hooks';
import { newSession } from '../lib/session';
import { STORAGE_KEY, browserStorage, openSession, saveSession, type StorageLike } from '../lib/storage';
import type { PoolData, PoolId, PoolSession } from '../lib/types';

export interface Loaded {
  data: PoolData;
  storage: StorageLike | null;
}

/** Fetches a pool and holds its saved session, shared by the study and list pages. */
export function usePoolSession(poolId: PoolId) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<PoolSession | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  /** bumps when the session is re-read because something else changed it */
  const [syncs, setSyncs] = useState(0);

  useEffect(() => {
    fetch(withBase(`/data/${poolId}.json`))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<PoolData>;
      })
      .then((data) => {
        const storage = browserStorage();
        const opened = openSession(storage, poolId, data.questions);
        setUnsaved(storage === null || !!opened?.unsaved);
        setSession(opened?.session ?? newSession(data.questions));
        setLoaded({ data, storage });
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [poolId]);

  // Another tab, or the Back button restoring this page from cache, must not
  // leave us holding (and later saving) out-of-date progress.
  useEffect(() => {
    if (!loaded) return;
    const reread = () => {
      const opened = openSession(loaded.storage, poolId, loaded.data.questions);
      if (!opened) return;
      if (opened.unsaved) setUnsaved(true);
      setSession(opened.session);
      setSyncs((n) => n + 1);
    };
    const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && reread();
    const onShow = (e: PageTransitionEvent) => e.persisted && reread();
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [loaded]);

  const save = (next: PoolSession) => {
    if (!loaded) return;
    setSession(next);
    setUnsaved(!saveSession(loaded.storage, poolId, next));
  };

  return { loaded, error, session, setSession, save, unsaved, setUnsaved, syncs };
}
