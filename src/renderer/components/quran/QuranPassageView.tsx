'use client';

import React, { useState } from 'react';
import { BookOpen, Copy, CopyCheck, GripVertical, Layers, Pause, Play } from 'lucide-react';
import type { QuranAyahTheme, QuranCommentary, QuranPassage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { createQuranAyahPayload, writeSourceDrag } from '../../../shared/manuscript-transfer';
import { quranCopyText } from '../../utils/quran-reference-label';
import { formatPassageWithAnnotations } from '../../utils/share-with-annotations';
import { quranActions } from '../actions/quran-actions';
import { ContextMenu } from '../ui/ContextMenu';
import { QuranRichText } from './QuranRichText';
import { QuranTranslationText } from './QuranTranslationText';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export function QuranPassageView({
  passage,
  t,
  lang,
  onCommentary,
  onCopy,
  onViewInMushaf,
  commentary,
  selected,
  showWords,
  showMeanings = showWords,
  activeAudio,
  onPlayAyah,
  themes,
  onOpenTopics,
  onOpenSimilar,
  onInspectAyah,
}: {
  passage: QuranPassage;
  t: Translate;
  lang: 'ar' | 'en';
  onCommentary?: (ayah: number) => void;
  onCopy: (text: string) => void;
  onViewInMushaf?: (ayah: number) => void;
  commentary: QuranCommentary | null;
  selected: number | null;
  showWords: boolean;
  showMeanings?: boolean;
  activeAudio?: { surah: number; ayah: number; isPlaying: boolean; activeWordIndex: number | null } | null;
  onPlayAyah?: (ayah: number) => void;
  themes?: QuranAyahTheme[];
  onOpenTopics?: (ayah: number) => void;
  onOpenSimilar?: (ayah: number) => void;
  onInspectAyah?: (ayah: number) => void;
}) {
  const [hoveredWord, setHoveredWord] = useState<{ ayah: number; position: number } | null>(null);
  return <div className="space-y-4">
    {passage.basmala && <p dir="rtl" lang="ar" className="font-reading text-2xl leading-[2.5] text-center py-3">{passage.basmala}</p>}
    {passage.ayahs.map(ayah => {
      const isAyahPlaying = activeAudio?.surah === passage.surah && activeAudio?.ayah === ayah.number && activeAudio?.isPlaying;
      const themeStartingHere = themes?.find(t => t.ayahFrom === ayah.number);
      return <React.Fragment key={ayah.number}>
        {themeStartingHere && (
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-500/20 text-xs font-medium my-2">
            <span className="font-bold">{t('quranTheme')}:</span>
            <span className="flex-1">{themeStartingHere.theme}</span>
            <span className="text-[11px] opacity-75 shrink-0">
              ({themeStartingHere.ayahFrom}–{themeStartingHere.ayahTo})
            </span>
          </div>
        )}
        <ContextMenu as="article" items={quranActions({ reference: { surah: passage.surah, ayah: ayah.number }, script: '', profile: passage.profile, language: lang, text: ayah.words.filter(word => !word.marker).map(word => word.text).join(' '), t,
          tafsir: onCommentary ? () => onCommentary(ayah.number) : undefined,
          translation: ayah.translation ? () => document.querySelector<HTMLElement>('[data-quran-translation="'+ayah.number+'"]')?.scrollIntoView({block:'nearest'}) : undefined,
          play: onPlayAyah ? () => onPlayAyah(ayah.number) : undefined,
        })}
          className={`min-w-0 rounded-2xl border bg-surface p-4 sm:p-6 transition-all ${
            isAyahPlaying || hoveredWord?.ayah === ayah.number
              ? 'border-emerald-500/80 bg-emerald-500/5 ring-1 ring-emerald-500/30 shadow-sm'
              : 'border-subtle has-[[data-quran-word]:hover]:bg-emerald-500/5 has-[[data-quran-word]:hover]:shadow-[0_0_18px_rgb(16_185_129_/_0.15)] has-[[data-quran-word]:focus-visible]:bg-emerald-500/5'
          }`}
          aria-label={`${passage.surah}:${ayah.number}`}
        >
          <div dir="rtl" lang="ar" className="font-reading text-[1.65rem] sm:text-3xl text-start leading-[2.5] break-words">
            {ayah.words.map(word => {
              const isWordActive = isAyahPlaying && activeAudio?.activeWordIndex === word.position;
              return <React.Fragment key={word.position}><span data-quran-word onPointerEnter={() => setHoveredWord({ ayah: ayah.number, position: word.position })} onPointerLeave={() => setHoveredWord(null)} onFocus={() => setHoveredWord({ ayah: ayah.number, position: word.position })} onBlur={() => setHoveredWord(null)} role={word.marker ? undefined : 'button'} tabIndex={word.marker ? undefined : 0} aria-label={word.marker ? undefined : `${t('quranAyahInspector')} ${passage.surah}:${ayah.number}`} onClick={() => onInspectAyah?.(ayah.number)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onInspectAyah?.(ayah.number); } }} className={`${hoveredWord?.ayah === ayah.number && hoveredWord.position === word.position ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' : ''} cursor-pointer rounded-md hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10 focus-visible:text-emerald-600 focus-visible:outline-emerald-500 ${showWords && !word.marker ? 'inline-flex flex-col items-center align-top mx-1 max-w-full' : ''} ${isWordActive ? 'text-amber-600 dark:text-amber-400 font-bold bg-amber-500/20 rounded-md px-1 transition-all' : ''}`}>
                <span>{word.text}</span>
                {showWords && !word.marker && <>{showMeanings && <span dir="ltr" lang="en" className="font-sans text-xs leading-relaxed text-muted text-center max-w-40 break-words">{word.meaning || t('quranWordUnavailable')}</span>}{word.transliteration && <span dir="ltr" lang="en" className="font-sans text-xs leading-relaxed text-pale-sky-600 dark:text-pale-sky-300">{word.transliteration}</span>}</>}
              </span>{' '}</React.Fragment>;
            })}
          </div>
          {ayah.translation && <div data-quran-translation={ayah.number} dir="ltr" lang="en" className="mt-5 border-t border-subtle pt-4 text-base leading-loose text-start">
            <QuranTranslationText translation={ayah.translation} t={t} />
          </div>}
          <div className="flex flex-wrap justify-between items-center gap-3 mt-4 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <button
                type="button"
                draggable
                data-source-drag-handle="ayah"
                onDragStart={event => {
                  const surahEntry = passage.surahs.find(item => item.number === passage.surah);
                  const surahName = lang === 'ar' ? (surahEntry?.arabic || surahEntry?.name) : (surahEntry?.name || surahEntry?.arabic);
                  writeSourceDrag(event.dataTransfer, createQuranAyahPayload({
                    profile: passage.profile === 'warsh' ? 'warsh' : 'hafs',
                    surah: passage.surah,
                    ayah: ayah.number,
                    surahName,
                    text: ayah.words.filter(word => !word.marker).map(word => word.text).join(' '),
                  }));
                }}
                title={t('dragToManuscript')}
                aria-label={t('dragToManuscript')}
                className="inline-flex items-center justify-center rounded-md p-1 text-muted hover:text-main hover:bg-pale-sky-500/10 cursor-grab active:cursor-grabbing"
              >
                <GripVertical className="size-4" aria-hidden="true" />
              </button>
              <span dir="ltr">{new Intl.NumberFormat(lang).format(passage.surah)}:{new Intl.NumberFormat(lang).format(ayah.number)}</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {onPlayAyah && <button type="button" onClick={() => onPlayAyah(ayah.number)} title={isAyahPlaying ? t('quranAudioPause') : t('quranAudioPlay')} aria-label={isAyahPlaying ? t('quranAudioPause') : t('quranAudioPlay')} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors ${isAyahPlaying ? 'bg-primary text-primary-contrast border-primary' : 'border-subtle hover:bg-pale-sky-500/10'}`}>{isAyahPlaying ? <Pause className="size-4" /> : <Play className="size-4" />}{t(isAyahPlaying ? 'quranAudioPause' : 'quranAudioPlay')}</button>}
              <button type="button" onClick={() => {
                const plain = quranCopyText(ayah.words.map(word => word.text).join(' ') + (ayah.translation ? `\n\n${ayah.translation.text}` : ''), { surah: passage.surah, ayah: ayah.number }, lang);
                const target = `quran:${passage.profile}:${passage.surah}:${ayah.number}`;
                void formatPassageWithAnnotations(plain, { target }, lang, t).then(onCopy);
              }} className="rounded-lg border border-subtle p-2" title={t('quranCopyAyah')} aria-label={t('quranCopyAyah')}><Copy className="size-4" /></button>
              {onViewInMushaf && <button type="button" onClick={() => onViewInMushaf(ayah.number)} title={t('quranViewInMushaf')} aria-label={t('quranViewInMushaf')} className="inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-xs"><BookOpen className="size-4" />{t('quranViewInMushaf')}</button>}
              {onOpenTopics && <button type="button" onClick={() => onOpenTopics(ayah.number)} title={t('quranTopics')} aria-label={t('quranTopics')} className="inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-xs hover:bg-pale-sky-500/10 transition-colors"><Layers className="size-4 text-emerald-600 dark:text-emerald-400" />{t('quranTopics')}</button>}
              {onOpenSimilar && <button type="button" onClick={() => onOpenSimilar(ayah.number)} title={t('quranSimilarAyahs')} aria-label={t('quranSimilarAyahs')} className="inline-flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-2 text-xs hover:bg-pale-sky-500/10 transition-colors"><CopyCheck className="size-4 text-emerald-600 dark:text-emerald-400" />{t('quranSimilarAyahs')}</button>}
              {onCommentary && <button type="button" onClick={() => onCommentary(ayah.number)} aria-expanded={selected === ayah.number} className="inline-flex items-center gap-2 rounded-lg border border-subtle px-3 py-2"><BookOpen className="size-4" />{t('quranCatTafsir')}</button>}
            </div>
          </div>
          {selected === ayah.number && <aside className="mt-4 border-t border-subtle pt-4" aria-label={t('quranCatTafsir')}>
            {commentary ? <><p dir="ltr" className="text-sm text-muted mb-3">{commentary.from} – {commentary.to}</p><div dir="rtl" lang="ar" className="font-reading text-xl leading-[2.2] break-words space-y-3"><QuranRichText nodes={commentary.nodes} /></div></> : <p role="status">{t('quranLoading')}</p>}
          </aside>}
        </ContextMenu>
      </React.Fragment>;
    })}
  </div>;
}
