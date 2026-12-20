'use client';

import { useState } from 'react';
import { ChevronDown, Languages } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ListContextMenu } from '../lists/PersonalListControls';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { collectionKeys } from '../../utils/sunnah-collections';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import { renderingQuery, type HadithPairs, type QuranRenderings, type RenderingQuery } from '../../../shared/renderings';
import type { SunnahCollectionId } from '../../../shared/types/sunnah';

const FIRST = 8;
type Found<T> = T | null | 'busy' | 'failed';

const Marked = ({ text, from, to }: { text: string; from: number; to: number }) => to > from
  ? <>{text.slice(0, from)}<mark className="rounded bg-accent/20 text-main">{text.slice(from, to)}</mark>{text.slice(to)}</> : <>{text}</>;

/** How translators rendered a word, read only when it is opened (KEY-533). */
export function TranslatedExamples({ word, onLeave }: { word: string; onLeave: () => void }) {
  const { t, lang } = useThemeLanguage();
  const query = renderingQuery(word);
  const [state, setState] = useState<{ word: string; quran: Found<QuranRenderings>; hadith: Found<HadithPairs> } | null>(null);
  if (!query) return null;
  const load = (asked: RenderingQuery) => {
    if (state?.word === asked.text) return;
    setState({ word: asked.text, quran: 'busy', hadith: 'busy' });
    const put = (part: Partial<{ quran: Found<QuranRenderings>; hadith: Found<HadithPairs> }>) => setState(current => current?.word === asked.text ? { ...current, ...part } : current);
    void window.electronAPI.quran.renderings(asked).then(result => put({ quran: result.ok ? result.data : 'failed' }), () => put({ quran: 'failed' }));
    void window.electronAPI.sunnah.pairs(asked).then(result => put({ hadith: result.ok ? result.data : 'failed' }), () => put({ hadith: 'failed' }));
  };
  const shown = state?.word === query.text ? state : null;
  const number = (value: number) => formatLocalizedNumber(value, lang);
  return <details key={query.text} data-translated-examples className="rounded-2xl border border-subtle bg-canvas/40 p-3" onToggle={event => { if (event.currentTarget.open) load(query); }}>
    <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold text-muted"><Languages className="size-4" aria-hidden="true" />{t(query.language === 'ar' ? 'renderingTitle' : 'renderingTitleEn')}</summary>
    <div className="space-y-4 pt-3" data-translated-ready={(shown && shown.quran !== 'busy' && shown.hadith !== 'busy') || undefined}>
      <p className="text-xs leading-relaxed text-muted">{t('renderingHint')}</p>
      <section className="space-y-2" data-rendering-quran>
        <h4 className="text-xs font-bold text-main">{t('navQuran')}{shown && shown.quran && typeof shown.quran === 'object' && <span className="ms-2 font-normal text-muted">{t('phraseTimes', { value: number(shown.quran.total) })}</span>}</h4>
        {!shown || shown.quran === 'busy' ? <FeedbackSkeleton /> : shown.quran === null ? <p className="text-xs text-muted">{t('phraseNoTranslation')}</p> : shown.quran === 'failed' ? <p role="alert" className="text-xs text-danger">{t('phraseFailed')}</p>
          : shown.quran.total === 0 ? <p className="text-xs text-muted">{t('renderingNone')}</p> : <Quran key={query.text} result={shown.quran} language={query.language} onLeave={onLeave} />}
      </section>
      <section className="space-y-2" data-rendering-hadith>
        <h4 className="text-xs font-bold text-main">{t('navSunnah')}{shown && shown.hadith && typeof shown.hadith === 'object' && shown.hadith.total > 0 && <span className="ms-2 font-normal text-muted">{t('renderingShort', { value: number(shown.hadith.pairs.length) })}</span>}</h4>
        {!shown || shown.hadith === 'busy' ? <FeedbackSkeleton /> : shown.hadith === null ? <p className="text-xs text-muted">{t('sourcesUnavailable')}</p> : shown.hadith === 'failed' ? <p role="alert" className="text-xs text-danger">{t('phraseFailed')}</p>
          : shown.hadith.pairs.length === 0 ? <p className="text-xs text-muted">{t('renderingNone')}</p> : <ul className="space-y-1.5">{shown.hadith.pairs.map(pair => {
            const place = `${collectionKeys[pair.collection as SunnahCollectionId] ? t(collectionKeys[pair.collection as SunnahCollectionId]) : pair.collection} ${pair.number}`;
            return <li key={pair.target}><Pair kind="hadith" target={pair.target} place={place} onLeave={onLeave} text={<Marked text={pair.text} from={pair.from} to={pair.to} />} plain={pair.text}
              translations={[{ text: <Marked text={pair.translation} from={pair.tFrom} to={pair.tTo} /> }]} /></li>;
          })}</ul>}
      </section>
    </div>
  </details>;
}

function Quran({ result, language, onLeave }: { result: QuranRenderings; language: 'ar' | 'en'; onLeave: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  return <>
    <ul className="space-y-1">{(all ? result.groups : result.groups.slice(0, FIRST)).map(group => <li key={group.key}>
      <button type="button" data-rendering={group.key} data-rendering-count={group.count} aria-expanded={open === group.key} onClick={() => setOpen(open === group.key ? null : group.key)} className="flex w-full items-center gap-2 rounded-lg border border-subtle px-3 py-1 text-start text-sm leading-loose hover:border-accent">
        <bdi className="min-w-0 flex-1 break-words">{group.label || t(language === 'ar' ? 'renderingNoMeaning' : 'renderingOther')}</bdi><span className="text-xs tabular-nums text-muted">{number(group.count)}</span><ChevronDown aria-hidden="true" className={'size-4 shrink-0 text-muted ' + (open === group.key ? 'rotate-180' : '')} />
      </button>
      {open === group.key && <ul className="my-1 space-y-1.5 ps-2">{group.examples.map(example => <li key={example.target}><Pair kind="ayah" target={example.target} place={`${(lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[example.surah - 1]} ${number(example.ayah)}`} onLeave={onLeave} text={<Marked {...example} />} plain={example.text} translations={example.translations} /></li>)}</ul>}
    </li>)}</ul>
    {result.groups.length > FIRST && <button type="button" data-rendering-more className="text-xs text-accent hover:underline" onClick={() => setAll(value => !value)}>{t(all ? 'phraseLess' : 'phraseMore')}</button>}
    {result.more && all && <p className="text-xs text-muted">{t('phraseCut')}</p>}
  </>;
}

function Pair({ kind, target, place, text, plain, translations, onLeave }: { kind: 'ayah' | 'hadith'; target: string; place: string; text: React.ReactNode; plain: string; translations: { title?: string; text: React.ReactNode }[]; onLeave: () => void }) {
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  return <ListContextMenu item={{ kind, itemRef: target, label: `${place} — ${plain}`.slice(0, 280) }} extraItems={linkMenuItems(target, { onBeforeOpen: onLeave })}>
    <button type="button" data-rendering-example={target} {...linkHandlers(target, { onBeforeOpen: onLeave })} className="grid w-full gap-x-4 gap-y-1 rounded-lg border border-subtle bg-surface p-2.5 text-start hover:bg-canvas sm:grid-cols-2">
      <span dir="rtl" lang="ar" className="text-base leading-loose">{text}</span>
      <span dir="ltr" lang="en" className="space-y-1 text-sm leading-relaxed">{translations.map((item, i) => <span key={i} className="block">{item.text}{item.title && <bdi className="block text-[11px] text-muted">{item.title}</bdi>}</span>)}</span>
      <bdi className="text-xs text-muted sm:col-span-2">{place}</bdi>
    </button>
  </ListContextMenu>;
}
