'use client';

import React from 'react';
import { BookOpen, Rows3 } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { BarViews } from '../ui/ScreenBar';
import type { QuranReadingMode } from './quran-reading-mode';

/** The two ways to read: the pages of the Mushaf, or the ayahs one by one with a book under them. */
export function QuranReadingModes({ mode, onChange, t }: { mode: QuranReadingMode; onChange: (mode: QuranReadingMode) => void; t: (key: TranslationKey) => string }) {
  return <BarViews value={mode} onChange={onChange} label={t('quranReadingMode')} attribute="data-quran-mode" data-quran-reading-modes options={[
    { value: 'arabic', label: t('quranModeArabic'), icon: <BookOpen className="size-4" /> },
    { value: 'verse', label: t('quranModeVerse'), icon: <Rows3 className="size-4" /> },
  ]} />;
}
