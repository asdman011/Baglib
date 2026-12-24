'use client';

import { useCallback, useEffect, useState } from 'react';
import type { KhatmahMutation, KhatmahState } from '../../shared/types/khatmah';
import { localDate } from '../../shared/khatmah';
import type { TranslationKey } from '../translations';
import { quranErrorKeys } from '../utils/quran-errors';
import { useAddonEnabled } from '../components/features/useAddons';

/** Sent when something outside this hook changed a plan, such as finishing the wird on Home. */
export const KHATMAH_CHANGED_EVENT = 'baglib:khatmah-changed';
const EMPTY_KHATMAH_STATE: KhatmahState = { plans: [], notificationsSupported: false };

export function useKhatmah() {
  const quranEnabled = useAddonEnabled('quran');
  const [state, setState] = useState<KhatmahState>(EMPTY_KHATMAH_STATE);
  const [today, setToday] = useState(() => localDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!quranEnabled) return;
    let alive = true;
    const load = async () => {
      try {
        const result = await window.electronAPI?.quran?.khatmahList();
        if (!alive) return;
        if (!result) { setError('quranDesktopRequired'); return; }
        if (result.ok) { setState(result.data); setError(null); } else setError(quranErrorKeys[result.error]);
      } catch { if (alive) setError('quranStorageError'); }
      finally { if (alive) setLoading(false); }
    };
    void load();
    const unsubscribe = window.electronAPI?.quran?.onChanged(() => { void load(); });
    const changed = () => { void load(); };
    window.addEventListener(KHATMAH_CHANGED_EVENT, changed);
    const timer = setInterval(() => setToday(localDate()), 30_000);
    return () => { alive = false; window.removeEventListener(KHATMAH_CHANGED_EVENT, changed); clearInterval(timer); unsubscribe?.(); };
  }, [quranEnabled]);
  const mutate = useCallback(async (query: KhatmahMutation) => {
    setBusy(true); setError(null);
    try {
      const result = await window.electronAPI.quran.khatmahMutate(query);
      if (result.ok) { setState(result.data); return true; }
      setError(quranErrorKeys[result.error]);
    } catch { setError('quranStorageError'); }
    finally { setBusy(false); }
    return false;
  }, []);
  return {
    ...(quranEnabled ? state : EMPTY_KHATMAH_STATE),
    today,
    busy,
    error: quranEnabled ? error : null,
    loading: quranEnabled ? loading : false,
    mutate,
  };
}
