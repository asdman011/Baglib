'use client';

import React, { useEffect, useState } from 'react';
import type { QuranTopic } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { quranHtmlText } from './QuranRichText';

const FIRST = 4, STEP = 40;
type Place = { surah: number; ayah: number };

/** QRN-06: the subjects of an ayah. Each place shows the beginning of the ayah, four at first. */
export function QuranTopicPlaces({ topics, script, current, surahName, onNavigateAyah, t, lang }: {
  topics: QuranTopic[]; script: string; current: Place; surahName?: (surah: number) => string;
  onNavigateAyah?: (place: Place) => void; t: (key: TranslationKey, params?: Record<string, string | number>) => string; lang: string;
}) {
  const [chosen, setChosen] = useState(topics[0]?.topicId);
  const [shown, setShown] = useState(FIRST);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const topic = topics.find(value => value.topicId === chosen) ?? topics[0];
  const places = topic?.ayahs.filter(place => place.surah !== current.surah || place.ayah !== current.ayah) ?? [];
  const wanted = places.slice(0, shown).map(place => `${place.surah}:${place.ayah}`).join(',');
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.quran;
    if (!wanted || !api) return;
    void Promise.all(wanted.split(',').map(async key => {
      const [surah, ayah] = key.split(':').map(Number);
      const passage = await api.read({ script, surah, from: ayah }).catch(() => null);
      const words = passage?.ok ? passage.data.ayahs.find(value => value.number === ayah)?.words.filter(value => !value.marker) : undefined;
      return [key, words?.map(value => value.text).join(' ') ?? ''] as const;
    })).then(found => { if (alive) setTexts(old => ({ ...old, ...Object.fromEntries(found) })); });
    return () => { alive = false; };
  }, [wanted, script]);
  if (!topic) return null;
  const name = (value: QuranTopic) => lang === 'ar' ? value.arabicName || value.name : value.name;
  const number = (value: number) => value.toLocaleString(lang);
  const left = places.length - shown;
  return <div data-quran-topic-places>
    <div className="flex flex-wrap gap-1.5 py-1">{topics.map(value => <button key={value.topicId} type="button" data-quran-topic={value.topicId} aria-pressed={value === topic}
      onClick={() => { setChosen(value.topicId); setShown(FIRST); }}
      className={`min-h-8 cursor-pointer rounded-full border px-3 text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-focus ${value === topic ? 'border-primary bg-surface-raised font-semibold text-primary-text' : 'border-subtle text-main hover:bg-surface-raised'}`}>
      <bdi>{name(value)}</bdi>{value.ayahs.length > 1 && <> · {number(value.ayahs.length)}</>}</button>)}</div>
    {topic.description && <p dir="auto" className="py-1 text-xs text-muted">{quranHtmlText(topic.description)}</p>}
    {places.length === 0 && <p className="py-2 text-xs text-muted">{t('quranTopicOnlyHere')}</p>}
    {places.slice(0, shown).map(place => { const key = `${place.surah}:${place.ayah}`; return <button key={key} type="button" data-quran-topic-place={key} disabled={!onNavigateAyah} onClick={() => onNavigateAyah?.(place)}
      className="block w-full cursor-pointer border-b border-subtle py-2 text-start hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus">
      <span className="block text-xs font-semibold text-citation"><bdi>{surahName?.(place.surah) ?? number(place.surah)}</bdi> {number(place.ayah)}</span>
      <span dir="rtl" lang="ar" className="line-clamp-1 min-h-[2.4rem] font-reading text-xl leading-[2.4rem] text-main">{texts[key] ?? ''}</span>
    </button>; })}
    {left > 0 && <button type="button" data-quran-topic-more onClick={() => setShown(value => value === FIRST && places.length <= STEP ? places.length : value + STEP)}
      className="mt-2 min-h-9 cursor-pointer rounded-lg text-xs font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">
      {places.length <= STEP ? t('quranTopicShowAll', { count: number(places.length) }) : t('quranTopicShowMore', { count: number(left) })}</button>}
  </div>;
}
