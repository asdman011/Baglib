'use client';
import { useEffect, useState } from 'react';
import type { TranslationKey } from '../translations';

type Profile = 'hafs' | 'warsh';
/** With one recitation installed it is just "Hafs"; its numbering is named only where there is another to tell it from. */
export function useQuranProfiles(): { several: boolean; nameOf: (profile: Profile) => TranslationKey } {
  const [several, setSeveral] = useState(false);
  useEffect(() => {
    let alive = true;
    const api = typeof window === 'undefined' ? undefined : window.electronAPI?.quran;
    const load = () => { void api?.readerCatalog?.().then(result => { if (alive && result.ok) setSeveral(new Set(result.data.sources.filter(source => source.kind === 'script').map(source => source.profile)).size > 1); }).catch(() => {}); };
    load();
    const stop = api?.onChanged?.(load);
    return () => { alive = false; stop?.(); };
  }, []);
  return { several, nameOf: profile => several ? profile === 'warsh' ? 'quranProfileWarsh' : 'quranProfileHafs' : profile === 'warsh' ? 'quranWarsh' : 'quranHafs' };
}
