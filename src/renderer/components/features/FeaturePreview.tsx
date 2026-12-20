'use client';

import React, { useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { FeatureId } from '../../../shared/features';
import previews from '../../data/feature-previews.json';

const heading = 'text-sm font-bold text-muted';

function QuranPreview() {
  const { t, lang } = useThemeLanguage();
  const [open, setOpen] = useState(1);
  const { ayahs, info, kathir, themes, topics, similar } = previews.quran;
  return <div className="space-y-4">
    {ayahs.map(ayah => <article key={ayah.number} className="space-y-2 border-t border-subtle pt-3">
      <p dir="rtl" lang="ar" className="font-reading text-2xl leading-[2.4]">{ayah.text}</p>
      <p dir="ltr" lang="en" className="text-sm leading-relaxed">{ayah.translation}</p>
      <p dir="ltr" lang="en" className="text-xs italic leading-relaxed text-muted">{ayah.transliteration}</p>
      <button type="button" className="text-xs font-semibold text-primary-text hover:underline" aria-expanded={open === ayah.number} onClick={() => setOpen(open === ayah.number ? 0 : ayah.number)}>{t(open === ayah.number ? 'coursesShowLess' : 'featurePreviewWords')}</button>
      {open === ayah.number && <>
        <ul dir="rtl" className="flex flex-wrap gap-2">{ayah.words.map((word, index) => <li key={index} className="min-w-20 rounded-xl border border-subtle p-2 text-center"><span lang="ar" className="block font-reading text-lg leading-loose">{word.text}</span><span dir="ltr" className="block text-xs">{word.meaning}</span><span dir="ltr" className="block text-xs italic text-muted">{word.sound}</span>{word.root && <span className="block text-xs text-muted"><bdi>{word.root}</bdi></span>}</li>)}</ul>
        <p dir="rtl" lang="ar" className="text-sm leading-loose">{ayah.tafsir} <span className="text-xs text-muted">— المختصر في تفسير القرآن الكريم</span></p>
      </>}
    </article>)}
    <h4 className={heading}>{t('quranCatTafsir')}</h4>
    <p dir="rtl" lang="ar" className="whitespace-pre-line text-sm leading-loose">{kathir}… <span className="text-xs text-muted">— تفسير ابن كثير</span></p>
    <h4 className={heading}>{t('quranSurahIntro')}</h4>
    <p dir="rtl" lang="ar" className="whitespace-pre-line text-sm leading-loose">{info}…</p>
    <h4 className={heading}>{t('featurePreviewTopics')}</h4>
    <p className="flex flex-wrap gap-2 text-xs">{[...themes, ...topics.map(topic => lang === 'ar' ? topic.ar || topic.en : topic.en)].map((text, index) => <bdi key={index} className="rounded-full border border-subtle px-2 py-0.5">{text}</bdi>)}</p>
    <h4 className={heading}>{t('featurePreviewSimilar')}</h4>
    <p dir="ltr" className="flex flex-wrap gap-2 text-xs rtl:justify-end">{similar.map(reference => <bdi key={reference} className="rounded-full border border-subtle px-2 py-0.5">{reference}</bdi>)}</p>
  </div>;
}

function SunnahPreview() {
  const { t, lang } = useThemeLanguage();
  const { chapter, hadiths } = previews.sunnah;
  return <div className="space-y-4">
    <h4 className="font-semibold">{t('featurePreviewBukhari', { chapter: chapter[lang === 'ar' ? 'ar' : 'en'] })}</h4>
    {hadiths.map(hadith => <article key={hadith.number} className="space-y-2 border-t border-subtle pt-3">
      <p dir="rtl" lang="ar" className="font-reading text-lg leading-loose"><bdi className="me-2 text-sm text-muted">{hadith.number}</bdi><span className="text-muted">{hadith.isnad} </span>{hadith.matn}</p>
      {hadith.english && <p dir="ltr" lang="en" className="text-sm leading-relaxed">{hadith.english}</p>}
      {hadith.commentary && <p dir="rtl" lang="ar" className="text-sm leading-loose text-muted">{hadith.commentary} <span className="text-xs">— {hadith.commentaryBook}</span></p>}
    </article>)}
  </div>;
}

function PoetryPreview() {
  const { t } = useThemeLanguage();
  const [all, setAll] = useState(false);
  const { title, poet, era, meter, verses } = previews.poetry;
  const lines = Array.from({ length: Math.ceil(verses.length / 2) }, (_, index) => [verses[index * 2], verses[index * 2 + 1] ?? '']);
  return <div dir="rtl" lang="ar" className="space-y-3">
    <h4 className="font-semibold leading-loose">{title}</h4>
    <p className="text-xs text-muted">{[poet, era, meter].filter(Boolean).join(' · ')}</p>
    <ol className="space-y-1">{lines.slice(0, all ? undefined : 12).map((line, index) => <li key={index} className="grid gap-x-6 font-reading text-lg leading-loose sm:grid-cols-2"><span>{line[0]}</span><span>{line[1]}</span></li>)}</ol>
    <button type="button" data-preview-all className="text-xs font-semibold text-primary-text hover:underline" aria-expanded={all} onClick={() => setAll(value => !value)}>{t(all ? 'coursesShowLess' : 'featurePreviewPoem')}</button>
  </div>;
}

/** KEY-470: a small real sample of a data part, from the same sources as the full one. */
export function FeaturePreview({ id }: { id: FeatureId }) {
  const { t } = useThemeLanguage();
  return <div className="space-y-3 border-t border-subtle pt-4" data-feature-preview={id}>
    <h3 className="text-sm font-semibold">{t('featurePreviewTitle')}</h3>
    {id === 'quran' ? <QuranPreview /> : id === 'sunnah' ? <SunnahPreview /> : id === 'poetry' ? <PoetryPreview /> : null}
  </div>;
}
