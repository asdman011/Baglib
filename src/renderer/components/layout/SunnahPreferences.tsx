'use client';

import React, { useEffect, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { readSunnahReading, saveSunnahReading, SUNNAH_POSITION_KEY, type SunnahReading } from '../../libs/sunnah/reading-choices';
import { getSunnahIsnadScope, setSunnahIsnadScope, SUNNAH_ISNAD_STORAGE_KEY } from '../../utils/corpus-lookup';
import type { TranslationKey } from '../../translations';

type Choice = 'sunnahOpenWith' | 'sunnahEnglishBeside' | 'sunnah';
export const SUNNAH_CHOICES: readonly string[] = ['sunnahOpenWith', 'sunnahEnglishBeside', 'sunnah'] satisfies Choice[];

/** The choices of the hadith screen (SUN-11). The screen itself keeps the same ones, so a change on either side is seen on the other. */
export function SunnahPreference({ entryId, label }: { entryId: string; label: string }) {
  const { t } = useThemeLanguage();
  const [reading, setReading] = useState<SunnahReading>(readSunnahReading);
  const [chain, setChain] = useState(() => getSunnahIsnadScope() !== 'matn_only');
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === SUNNAH_POSITION_KEY) setReading(readSunnahReading());
      if (event.key === SUNNAH_ISNAD_STORAGE_KEY) setChain(getSunnahIsnadScope() !== 'matn_only');
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const save = (next: Partial<SunnahReading>) => { saveSunnahReading(next); setReading(readSunnahReading()); };

  if (entryId === 'sunnahEnglishBeside') return <button type="button" role="switch" aria-checked={reading.english} aria-label={label} data-settings-entry={entryId} onClick={() => save({ english: !reading.english })}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${reading.english ? 'border-primary bg-primary' : 'border-subtle bg-canvas'}`}>
    <span aria-hidden="true" className={`pointer-events-none inline-block size-4 rounded-full bg-white shadow-xs transition-transform ${reading.english ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'}`} />
  </button>;

  const options: { value: string; name: TranslationKey; on: boolean; choose: () => void }[] = entryId === 'sunnahOpenWith'
    ? [
        { value: 'single', name: 'settingSunnahOneHadith', on: reading.mode === 'single', choose: () => save({ mode: 'single' }) },
        { value: 'chapter', name: 'settingSunnahWholeBook', on: reading.mode === 'chapter', choose: () => save({ mode: 'chapter' }) },
      ]
    : [
        { value: 'all', name: 'settingSunnahChainAndText', on: chain, choose: () => { setSunnahIsnadScope('all'); setChain(true); } },
        { value: 'matn_only', name: 'settingSunnahTextOnly', on: !chain, choose: () => { setSunnahIsnadScope('matn_only'); setChain(false); } },
      ];
  return <div role="group" aria-label={label} data-settings-entry={entryId} className="inline-flex shrink-0 rounded-xl border border-subtle bg-canvas p-0.5">
    {options.map(option => <button key={option.value} type="button" data-sunnah-choice={option.value} aria-pressed={option.on} onClick={option.choose}
      className={`rounded-lg px-3 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-focus ${option.on ? 'bg-surface font-semibold text-main shadow-xs' : 'text-muted hover:text-main'}`}>{t(option.name)}</button>)}
  </div>;
}
