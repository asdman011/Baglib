'use client';

import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { ListContextMenu } from '../lists/PersonalListControls';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { collectionKeys } from '../../utils/sunnah-collections';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { localizeDigits } from '../dashboard/planner-helpers';
import { poemListRef, type PersonalListItemKind } from '../../../shared/personal-lists';
import { asksFor, parsePhrase, type PhraseExample, type PhraseGroup, type PhraseQuery, type PhraseResult } from '../../../shared/phrase-search';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import type { TranslationKey } from '../../translations';
import type { SunnahCollectionId } from '../../../shared/types/sunnah';

const DELAY_MS = 500;
const FIRST = 12;
type Source = 'quran' | 'sunnah' | 'poetry';
/** Null: not installed. 'failed': it could not be read. */
type Found = PhraseResult | null | 'failed' | 'busy';
const SOURCES: { id: Source; title: TranslationKey; kind: PersonalListItemKind }[] = [{ id: 'quran', title: 'navQuran', kind: 'ayah' }, { id: 'sunnah', title: 'navSunnah', kind: 'hadith' }, { id: 'poetry', title: 'navBayan', kind: 'poem' }];

async function ask(source: Source, query: PhraseQuery): Promise<Found> {
  try {
    const result = await window.electronAPI[source].phrase(query);
    return result.ok ? result.data : 'failed';
  } catch { return 'failed'; }
}

/** What stands in a place of a phrase, and how often (KEY-531). */
export function PhraseSearch({ query, onQuery, onLeave }: { query: string; onQuery: (query: string) => void; onLeave: () => void }) {
  const { t, lang, setViewMode } = useWorkspace();
  const text = query.trim();
  const slots = parsePhrase(text);
  const usable = slots !== null;
  const language: 'ar' | 'en' = /\p{Script=Arabic}/u.test(text) ? 'ar' : 'en';
  const [state, setState] = useState<{ text: string; found: Record<Source, Found> } | null>(null);
  useEffect(() => {
    if (!usable) return;
    let alive = true;
    const timer = setTimeout(() => {
      setState({ text, found: { quran: 'busy', sunnah: 'busy', poetry: 'busy' } });
      for (const { id } of SOURCES) void ask(id, { text, language }).then(value => { if (alive) setState(current => current?.text === text ? { text, found: { ...current.found, [id]: value } } : current); });
    }, DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [text, language, usable]);
  const samples = lang === 'ar' ? ['إن الله ?', 'الحمد ... العالمين', 'الصبر [ضياء نور مفتاح]', 'يا أيها ?'] : ['the Lord of ?', 'fear ... Allah', '[patience prayer] is'];
  return <div className="space-y-5" data-phrase-search>
    <div className="space-y-2 rounded-xl border border-subtle bg-canvas/40 p-3 text-xs leading-relaxed text-muted">
      <p>{t('phraseHint')}</p>
      <ul className="space-y-0.5">{([['?', 'phraseOne'], ['...', 'phraseAny'], ['[ ]', 'phraseEither']] as const).map(([sign, key]) => <li key={sign}><bdi className="inline-block min-w-10 font-mono font-bold text-main">{sign}</bdi> {t(key)}</li>)}</ul>
      <div className="flex flex-wrap gap-1.5">{samples.map(sample => <button key={sample} type="button" data-phrase-sample dir="auto" onClick={() => onQuery(sample)} className="rounded-full border border-subtle px-2.5 py-0.5 text-main hover:bg-canvas">{sample}</button>)}</div>
    </div>
    {text && !usable && <p role="status" data-phrase-invalid className="text-sm text-muted">{t('phraseInvalid')}</p>}
    {usable && SOURCES.map(({ id, title, kind }) => {
      const found = state?.text === text ? state.found[id] : 'busy';
      return <section key={id} data-phrase-source={id} data-phrase-ready={found !== 'busy' || undefined} className="space-y-2">
        <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-bold text-main">{t(title)}
          {found && typeof found === 'object' && <span data-phrase-total className="text-xs font-normal text-muted">{t('phraseTimes', { value: formatLocalizedNumber(found.total, lang) })}</span>}
        </h3>
        {found === 'busy' ? <FeedbackSkeleton /> : found === null ? <p className="text-xs text-muted">{t(id === 'quran' && language === 'en' ? 'phraseNoTranslation' : 'sourcesUnavailable')} <button type="button" className="underline" onClick={() => { onLeave(); setViewMode('settings'); }}>{t('navSettings')}</button></p>
          : found === 'failed' ? <p role="alert" className="text-xs text-danger">{t('phraseFailed')}</p>
          : found.total === 0 ? <p className="text-xs text-muted">{t(found.partial ? 'phrasePartial' : 'phraseNone')}</p>
          : <Groups key={text} source={id} kind={kind} result={found} question={asksFor(slots!)} onLeave={onLeave} />}
      </section>;
    })}
  </div>;
}

function placeName(source: Source, place: string, lang: 'ar' | 'en', t: (key: TranslationKey) => string): string {
  if (source === 'quran') return (lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[Number(place) - 1] ?? place;
  if (source === 'sunnah') return collectionKeys[place as SunnahCollectionId] ? t(collectionKeys[place as SunnahCollectionId]) : place;
  return place || t('groupNone');
}

function Groups({ source, kind, result, question, onLeave }: { source: Source; kind: PersonalListItemKind; result: PhraseResult; question: boolean; onLeave: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const most = result.groups[0]?.count ?? 1;
  const groups = all ? result.groups : result.groups.slice(0, FIRST);
  return <>
    {result.partial && <p role="status" className="text-xs text-muted">{t('phrasePartial')}</p>}
    {question ? <ul className="space-y-1">{groups.map(group => <li key={group.key}>
      <button type="button" data-phrase-group={group.key} data-phrase-count={group.count} aria-expanded={open === group.key} onClick={() => setOpen(open === group.key ? null : group.key)} className="relative flex w-full items-center gap-2 overflow-hidden rounded-lg border border-subtle px-3 py-1.5 text-start text-sm leading-loose hover:border-accent">
        <span aria-hidden="true" className="absolute inset-y-0 start-0 bg-accent/10" style={{ width: `${Math.max(1, 100 * group.count / most)}%` }} />
        <bdi className="relative min-w-0 flex-1 break-words">{group.label || t('phraseNothing')}</bdi>
        <span className="relative shrink-0 text-xs tabular-nums text-muted">{number(group.count)}</span>
        <ChevronDown aria-hidden="true" className={'relative size-4 shrink-0 text-muted ' + (open === group.key ? 'rotate-180' : '')} />
      </button>
      {open === group.key && <Examples source={source} kind={kind} group={group} onLeave={onLeave} />}
    </li>)}</ul> : result.groups[0] && <Examples source={source} kind={kind} group={result.groups[0]} onLeave={onLeave} />}
    {question && result.groups.length > FIRST && <button type="button" data-phrase-more className="text-xs text-accent hover:underline" onClick={() => setAll(value => !value)}>{t(all ? 'phraseLess' : 'phraseMore')}</button>}
    {result.more && all && <p className="text-xs text-muted">{t('phraseCut')}</p>}
    {result.places.length > 1 && <details className="text-xs text-muted" data-phrase-places><summary className="cursor-pointer">{t(source === 'quran' ? 'phraseSurahs' : source === 'sunnah' ? 'phraseBooks' : 'phraseEras')}</summary>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{result.places.map(place => <li key={place.name}><bdi>{placeName(source, place.name, lang, t)}</bdi> <span className="tabular-nums">{number(place.count)}</span></li>)}</ul>
    </details>}
  </>;
}

function Examples({ source, kind, group, onLeave }: { source: Source; kind: PersonalListItemKind; group: PhraseGroup; onLeave: () => void }) {
  const { t, lang } = useThemeLanguage();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const where = (example: PhraseExample) => source === 'quran'
    ? `${placeName(source, example.place, lang, t)} ${localizeDigits(example.target.split(':').at(-1) ?? '', lang)}`.trim()
    : source === 'sunnah'
      ? `${placeName(source, example.place, lang, t)} ${localizeDigits(example.note ?? '', lang)}`.trim()
      : example.note ?? '';
  return <ul className="my-1 space-y-1 ps-2">{group.examples.map(example => <li key={example.target + example.from}>
    <ListContextMenu item={{ kind, itemRef: source === 'poetry' ? poemListRef(Number(example.target.split(':')[2])) : example.target, label: `${where(example)} — ${example.text}` }} extraItems={linkMenuItems(example.target, { onBeforeOpen: onLeave })}>
      <button type="button" data-phrase-example={example.target} {...linkHandlers(example.target, { onBeforeOpen: onLeave })} className="block w-full rounded-lg border border-subtle bg-canvas/40 p-2.5 text-start text-sm leading-loose hover:bg-canvas">
        <span dir="auto" className="block">{example.text.slice(0, example.from)}<mark className="rounded bg-accent/20 text-main">{example.text.slice(example.from, example.to)}</mark>{example.text.slice(example.to)}</span>
        <bdi className="block text-xs text-muted">{where(example)}</bdi>
      </button>
    </ListContextMenu>
  </li>)}</ul>;
}
