'use client';

import React from 'react';
import { BookOpen, Languages, Rows3 } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import type { QuranReadingMode } from './quran-reading-mode';

const options = [['verse', 'quranModeVerse', Rows3], ['arabic', 'quranModeArabic', BookOpen], ['translation', 'quranModeTranslation', Languages]] as const;

/** KEY-487: quran.com's "Verse by verse | Reading (Arabic / Translation)" switch. */
export function QuranReadingModes({ mode, onChange, t }: { mode: QuranReadingMode; onChange: (mode: QuranReadingMode) => void; t: (key: TranslationKey) => string }) {
  return <div role="radiogroup" aria-label={t('quranReadingMode')} data-quran-reading-modes className="inline-flex shrink-0 rounded-full border border-subtle bg-canvas p-0.5">
    {options.map(([value, label, Icon], index) => <button key={value} type="button" role="radio" aria-checked={mode === value} data-quran-mode={value} tabIndex={mode === value ? 0 : -1} title={t(label)} aria-label={t(label)}
      onClick={() => onChange(value)}
      onKeyDown={event => {
        if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl';
        const delta = (event.key === 'ArrowRight') === rtl ? -1 : 1;
        const next = (index + delta + options.length) % options.length;
        onChange(options[next][0]);
        (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
      }}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs leading-relaxed text-muted aria-checked:bg-surface aria-checked:text-primary-text aria-checked:shadow-sm focus-visible:outline-2 focus-visible:outline-primary"><Icon className="size-4 shrink-0" aria-hidden="true" /><span className="max-lg:hidden">{t(label)}</span></button>)}
  </div>;
}
