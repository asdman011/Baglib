'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ListContextMenu } from '../lists/PersonalListControls';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { poemListRef } from '../../../shared/personal-lists';
import { renderingQuery } from '../../../shared/renderings';
import { groupRhymes, rhymePattern, type Rhymes, type WordInPoetry } from '../../../shared/word-history';
import type { QuranRootWordsResult } from '../../../shared/types/quran';

type Found<T> = T | null | 'busy' | 'failed';
interface State { word: string; poetry: Found<WordInPoetry>; rhymes: Found<Rhymes>; family: Found<QuranRootWordsResult> }
const SHOWN = 24;

/** An Arabic word's family in the Quran, its poems through the ages, and its rhymes; read only when it is opened (KEY-534). */
export function WordHistory({ word, onWord, onLeave }: { word: string; onWord: (word: string) => void; onLeave: () => void }) {
  const { t, lang } = useThemeLanguage();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const query = renderingQuery(word);
  const [state, setState] = useState<State | null>(null);
  if (query?.language !== 'ar') return null;
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const load = () => {
    if (state?.word === query.text) return;
    const pattern = rhymePattern(query.text);
    setState({ word: query.text, poetry: 'busy', rhymes: pattern ? 'busy' : null, family: 'busy' });
    const put = (part: Partial<State>) => setState(current => current?.word === query.text ? { ...current, ...part } : current);
    void window.electronAPI.poetry.word(query.text).then(result => put({ poetry: result.ok ? result.data : 'failed' }), () => put({ poetry: 'failed' }));
    if (pattern) void window.electronAPI.dictionaryFeatures.suggest(pattern).then(result => put({ rhymes: result.ok ? groupRhymes(query.text, result.data) : 'failed' }), () => put({ rhymes: 'failed' }));
    void window.electronAPI.quran.wordFamily(query.text).then(result => put({ family: result.ok ? result.data : null }), () => put({ family: null }));
  };
  const shown = state?.word === query.text ? state : null;
  const poetry = shown?.poetry, rhymes = shown?.rhymes, family = shown?.family;
  const most = poetry && typeof poetry === 'object' ? Math.max(1, ...poetry.eras.map(item => item.poems)) : 1;
  const words = (items: string[], kind: string) => <div className="flex flex-wrap gap-1.5">{items.slice(0, SHOWN).map(item => <button key={item} type="button" data-rhyme={kind} dir="rtl" lang="ar" onClick={() => onWord(item)} className="rounded-lg border border-subtle bg-surface px-2 py-0.5 text-sm leading-loose hover:bg-canvas">{item}</button>)}</div>;
  return <details key={query.text} data-word-history className="rounded-2xl border border-subtle bg-canvas/40 p-3" onToggle={event => { if (event.currentTarget.open) load(); }}>
    <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold text-muted"><History className="size-4" aria-hidden="true" />{t('wordHistoryTitle')}</summary>
    <div className="space-y-4 pt-3" data-word-history-ready={(shown && ![poetry, rhymes, family].includes('busy')) || undefined}>
      {family === 'busy' && <FeedbackSkeleton />}
      {family && typeof family === 'object' && family.words.length > 0 && <section data-word-family className="space-y-2">
        <h4 className="text-xs font-bold text-main">{t('wordHistoryFamily', { root: family.root })} <span className="ms-2 font-normal text-muted">{t('phraseTimes', { value: number(family.total) })}</span></h4>
        <ul className="flex flex-wrap gap-1.5">{family.words.map(item => <li key={item.word}><button type="button" onClick={() => onWord(item.word)} className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-surface px-2 py-0.5 text-sm leading-loose hover:bg-canvas"><bdi dir="rtl" lang="ar">{item.word}</bdi>{item.meaning && <bdi dir="ltr" className="text-xs text-muted">{item.meaning}</bdi>}<bdi className="text-xs tabular-nums text-muted">{number(item.count)}</bdi></button></li>)}</ul>
      </section>}
      <section data-word-poetry className="space-y-2">
        <h4 className="text-xs font-bold text-main">{t('wordHistoryPoetry')}</h4>
        {!shown || poetry === 'busy' ? <FeedbackSkeleton /> : poetry === null ? <p className="text-xs text-muted">{t('sourcesUnavailable')}</p> : poetry === 'failed' || !poetry ? <p role="alert" className="text-xs text-danger">{t('phraseFailed')}</p>
          : !poetry.eras.length && !poetry.undated ? <p className="text-xs text-muted">{t('wordHistoryNone')}</p> : <>
            <ul className="space-y-1">{poetry.eras.map(item => <li key={item.era} data-word-era={item.era} className="grid grid-cols-[minmax(6rem,9rem)_1fr_auto] items-center gap-2 text-xs"><bdi>{item.era}</bdi><span aria-hidden="true" className="h-2 rounded-full bg-canvas"><span className="block h-full rounded-full bg-accent/60" style={{ width: `${Math.max(1, 100 * item.poems / most)}%` }} /></span><span className="tabular-nums text-muted">{number(item.poems)}</span></li>)}</ul>
            {poetry.undated > 0 && <p className="text-xs text-muted">{t('wordHistoryUndated', { value: number(poetry.undated) })}</p>}
            {poetry.earliest && <div className="space-y-1.5"><p className="text-xs leading-relaxed text-muted">{t('wordHistoryEarliest', { era: poetry.earliest.era })}</p>
              <ul className="space-y-1.5">{poetry.earliest.verses.map(verse => <li key={verse.target}><ListContextMenu item={{ kind: 'poem', itemRef: poemListRef(Number(verse.target.split(':')[2])), label: [verse.title, verse.poet].filter(Boolean).join(' — ') }} extraItems={linkMenuItems(verse.target, { onBeforeOpen: onLeave })}>
                <button type="button" data-word-verse={verse.target} {...linkHandlers(verse.target, { onBeforeOpen: onLeave })} className="block w-full rounded-lg border border-subtle bg-surface p-2.5 text-start hover:bg-canvas"><span dir="rtl" lang="ar" className="block text-base leading-loose">{verse.text.slice(0, verse.from)}<mark className="rounded bg-accent/20 text-main">{verse.text.slice(verse.from, verse.to)}</mark>{verse.text.slice(verse.to)}</span><bdi className="text-xs text-muted">{[verse.poet, verse.title].filter(Boolean).join(' — ')}</bdi></button>
              </ListContextMenu></li>)}</ul></div>}
          </>}
      </section>
      {rhymes !== null && <section data-word-rhymes className="space-y-2">
        <h4 className="text-xs font-bold text-main">{t('wordHistoryRhymes')}</h4>
        {!shown || rhymes === 'busy' ? <FeedbackSkeleton /> : rhymes === 'failed' || !rhymes ? <p role="alert" className="text-xs text-danger">{t('phraseFailed')}</p> : !rhymes.same.length && !rhymes.other.length ? <p className="text-xs text-muted">{t('wordHistoryNoRhymes')}</p> : <>
          {rhymes.same.length > 0 && <><p className="text-xs text-muted">{t('wordHistorySame')}</p>{words(rhymes.same, 'same')}</>}
          {rhymes.other.length > 0 && <><p className="text-xs text-muted">{t('wordHistoryOther')}</p>{words(rhymes.other, 'other')}</>}
        </>}
      </section>}
    </div>
  </details>;
}
