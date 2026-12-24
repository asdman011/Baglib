'use client';

import React from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import type { BookItem } from '../../types/library';
import { isTeachingBook } from '../../../shared/first-book';
import { FIRST_BOOK_CHAPTERS, nextChapter } from '../../../shared/onboarding';
import { CHAPTER_NAMES, firstStepOf } from './tour-model';
import { saveOnboarding, startTour, useOnboarding } from './tour-store';
import { FirstBookCover } from './FirstBookCover';

/** The first steps of a new user, ticked by what they really did. Null when they are finished, hidden, or were never offered. */
export function useFirstSteps(books: readonly BookItem[]) {
  const tours = useOnboarding()?.tours;
  if (tours?.firstSteps !== 'shown') return null;
  const chapters = { ...tours.chapters, ...(books.some(book => book.filePath && !isTeachingBook(book.id)) ? { own: true as const } : {}) };
  const next = nextChapter({ chapters });
  return next ? { chapters, next, done: FIRST_BOOK_CHAPTERS.filter(chapter => chapters[chapter]).length } : null;
}
export type FirstSteps = NonNullable<ReturnType<typeof useFirstSteps>>;

/** `slim` is one line above the day's cards, for someone who already has books of their own. */
export function FirstStepsCard({ steps, slim = false, className = '' }: { steps: FirstSteps; slim?: boolean; className?: string }) {
  const { t, dir, lang } = useThemeLanguage();
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');
  const go = (chapter = steps.next) => startTour('firstBook', steps.done === 0 && chapter === 'mark' ? undefined : firstStepOf(chapter));
  const progress = t('firstStepsProgress', { done: number(steps.done), total: number(FIRST_BOOK_CHAPTERS.length) });
  const hide = <button type="button" data-first-steps-hide onClick={() => void saveOnboarding({ tours: { firstSteps: 'hidden' } })} aria-label={t('firstStepsHide')} title={t('firstStepsHide')}
    className="shrink-0 rounded-lg p-1.5 text-text-muted hover:bg-canvas hover:text-text focus-visible:outline-2 focus-visible:outline-focus"><X className="size-4" aria-hidden="true" /></button>;
  const button = <Button data-first-steps-go size={slim ? 'sm' : 'md'} onClick={() => go()}>{t(steps.done ? 'firstStepsGoOn' : 'firstStepsStart')}<ArrowRight className={`size-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} aria-hidden="true" /></Button>;
  if (slim) return <section dir={dir} data-first-steps="slim" aria-label={t('firstStepsTitle')} className={`flex flex-wrap items-center gap-3 rounded-2xl border border-subtle bg-surface px-4 py-2.5 ${className}`}>
    <p className="min-w-0 flex-1 text-sm text-text"><span className="font-semibold">{t('firstStepsTitle')}</span> <span className="text-text-muted">· {progress} · {t(CHAPTER_NAMES[steps.next])}</span></p>
    {button}{hide}
  </section>;
  return <section dir={dir} data-first-steps aria-label={t('firstStepsTitle')} className={`relative flex gap-6 rounded-2xl border border-subtle bg-surface p-5 text-start ${className}`}>
    <FirstBookCover className="hidden w-32 shrink-0 self-center @min-[38rem]:block" />
    <div className="min-w-0 flex-1 space-y-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold leading-relaxed text-text">{t('firstStepsTitle')}</h2>
          <p className="text-sm leading-relaxed text-text-muted">{t('firstStepsBody')}</p>
        </div>
        {hide}
      </div>
      <ol className="space-y-0.5">
        {FIRST_BOOK_CHAPTERS.map((chapter, index) => {
          const done = Boolean(steps.chapters[chapter]), current = chapter === steps.next;
          return <li key={chapter}><button type="button" data-first-step={chapter} data-done={done || undefined} onClick={() => go(chapter)}
            className={`-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1 text-start text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus ${done ? 'text-text-muted' : current ? 'font-semibold text-text' : 'text-text'}`}>
            <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border text-[11px] ${done ? 'border-primary bg-primary text-primary-contrast' : current ? 'border-primary text-primary-text' : 'border-border text-text-muted'}`}>{done ? <Check className="size-3" /> : number(index + 1)}</span>
            {t(CHAPTER_NAMES[chapter])}{done && <span className="sr-only">{t('firstStepDone')}</span>}
          </button></li>;
        })}
      </ol>
      {button}
    </div>
  </section>;
}
