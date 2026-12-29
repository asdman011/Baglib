'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, FileText, Headphones, LoaderCircle, Newspaper, RefreshCw, ScrollText, Settings2, WifiOff } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { BookCoverThumbnail } from '../library/BookCoverThumbnail';
import { readAddText } from '../../../shared/add-material';
import { ONLINE_KINDS, ONLINE_PLACES, ONLINE_PLACES_OFF_SETTING, ONLINE_SITES, type OnlineHit, type OnlineKind, type OnlinePlaceId } from '../../../shared/online-search';
import type { TranslationKey } from '../../translations';
import { AddBox } from './AddMaterialWindow';
import { AddButton, AddIconButton, AddWindow, Fact, Hint } from './add-ui';
import type { AddRequest } from './open';
import type { AddWork } from './useAddWork';
import { openSite, siteAddress } from './site';
import { webFaultKey } from './words';

const KIND_WORD: Record<OnlineKind, TranslationKey> = { books: 'addKindBooks', articles: 'addKindArticles', hadith: 'addKindHadith', tafsir: 'addKindTafsir', lectures: 'addKindLectures' };
const KIND_ICON = { books: BookOpen, articles: Newspaper, hadith: ScrollText, tafsir: ScrollText, lectures: Headphones };
const placeWord = (id: OnlinePlaceId) => `addPlace_${id.replace('-', '_')}` as TranslationKey;
type Answer = { hits: OnlineHit[] } | 'waiting' | 'silent';
/** The last search stays while BagLib is open, so that coming back from a site finds it as it was. */
let last: { words: string; kind: OnlineKind | null; answers: Partial<Record<OnlinePlaceId, Answer>>; done: Record<string, true> } | null = null;
export const hasLastSearch = () => !!last;

export function OnlineSearchView({ request, work, words, onLink, onBack, onClose }: { request: AddRequest; work: AddWork; words: string; onLink: (link: string) => void; onBack: () => void; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const [start] = useState(() => { const typed = words.trim(); return last && (!typed || typed === last.words) ? last : null; });
  const [text, setText] = useState(words.trim() || start?.words || '');
  const [asked, setAsked] = useState(start?.words ?? '');
  const [kind, setKind] = useState<OnlineKind | null>(start?.kind ?? null);
  const [answers, setAnswers] = useState<Partial<Record<OnlinePlaceId, Answer>>>(start?.answers ?? {});
  const [busy, setBusy] = useState<Record<string, true>>({});
  const [done, setDone] = useState<Record<string, true>>(start?.done ?? {});
  const [faults, setFaults] = useState<Record<string, TranslationKey>>({});
  const [off, setOff] = useState<OnlinePlaceId[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLInputElement>(null), turn = useRef(0);
  useEffect(() => { if (asked) last = { words: asked, kind, answers, done }; }, [asked, kind, answers, done]);
  useEffect(() => { void window.electronAPI.settings.get(ONLINE_PLACES_OFF_SETTING).then((saved: unknown) => setOff(Array.isArray(saved) ? saved.filter((id): id is OnlinePlaceId => ONLINE_PLACES.some(place => place.id === id)) : []), () => setOff([])); }, []);

  const ask = useCallback((places: readonly OnlinePlaceId[], about: string) => {
    const mine = turn.current;
    setAnswers(now => ({ ...now, ...Object.fromEntries(places.map(id => [id, 'waiting'])) }));
    for (const id of places) window.electronAPI.onlineSearch.ask(id, about).then(hits => { if (turn.current === mine) setAnswers(now => ({ ...now, [id]: { hits } })); }, () => { if (turn.current === mine) setAnswers(now => ({ ...now, [id]: 'silent' })); });
  }, []);
  const search = useCallback((typed: string, only: OnlineKind | null) => {
    const about = typed.trim();
    if (!about || !off) return;
    if (['link', 'youtube'].includes(readAddText(about).kind)) { onLink(about); return; }
    turn.current++;
    setAsked(about); setAnswers({}); setFaults({});
    ask(ONLINE_PLACES.filter(place => !off.includes(place.id) && (!only || place.kind === only)).map(place => place.id), about);
  }, [ask, off, onLink]);
  // Words that were typed in the first window are searched for at once.
  const began = useRef(!!start);
  useEffect(() => { if (!began.current && off) { began.current = true; if (words.trim()) search(words, null); } }, [off, search, words]);
  useEffect(() => () => { turn.current++; }, []);

  const pick = (next: OnlineKind | null) => {
    setKind(next);
    // A kind that was not asked for yet is asked for now.
    if (asked && off) { const missing = ONLINE_PLACES.filter(place => !off.includes(place.id) && (!next || place.kind === next) && !answers[place.id]).map(place => place.id); if (missing.length) ask(missing, asked); }
  };
  const take = async (hit: OnlineHit) => {
    if (hit.act === 'open') { onClose(); openSite({ url: hit.page, request, from: 'online' }); return; }
    if (busy[hit.id]) return;
    setBusy(now => ({ ...now, [hit.id]: true })); setFaults(({ [hit.id]: _, ...rest }) => rest);
    try {
      const saved = await window.electronAPI.onlineSearch.add(hit.id);
      setDone(now => ({ ...now, [hit.id]: true }));
      await work.saved(saved, { context: request.context, onAdded: added => { request.onAdded?.(added); if (!added.workIds.length) setDone(({ [hit.id]: _, ...rest }) => rest); } });
    } catch (error) { setFaults(now => ({ ...now, [hit.id]: webFaultKey(error) })); }
    finally { setBusy(({ [hit.id]: _, ...rest }) => rest); }
  };
  const turnPlace = (id: OnlinePlaceId) => {
    const next = off!.includes(id) ? off!.filter(item => item !== id) : [...off!, id];
    setOff(next);
    void window.electronAPI.settings.set(ONLINE_PLACES_OFF_SETTING, next);
    if (asked && !next.includes(id) && (!kind || ONLINE_PLACES.find(place => place.id === id)!.kind === kind)) ask([id], asked);
    else setAnswers(({ [id]: _, ...rest }) => rest);
  };

  const shown = ONLINE_PLACES.filter(place => (!kind || place.kind === kind) && answers[place.id] && !off?.includes(place.id));
  const waiting = shown.some(place => answers[place.id] === 'waiting'), silent = shown.filter(place => answers[place.id] === 'silent');
  const groups = ONLINE_KINDS.map(group => ({ group, hits: shown.filter(place => place.kind === group).flatMap(place => { const answer = answers[place.id]; return typeof answer === 'object' ? answer.hits : []; }) })).filter(({ hits }) => hits.length);
  const row = (hit: OnlineHit, group: OnlineKind) => {
    const Icon = group === 'articles' ? FileText : KIND_ICON[group], added = done[hit.id] || !!hit.known;
    return <li key={hit.id} data-online-hit={hit.id} className="flex flex-col gap-2 rounded-[14px] border border-border bg-surface-raised px-3.5 py-2.5"><div className="flex items-center gap-3.5">
      {group === 'books' && hit.picture ? <BookCoverThumbnail url={hit.picture} title="" className="h-14 w-10 shrink-0 rounded-md" /> : <span className="grid h-14 w-11 shrink-0 place-items-center rounded-lg bg-primary-subtle"><Icon className="size-[22px] text-primary-text" aria-hidden="true" /></span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><b className="line-clamp-2 break-words text-start font-reading text-[19px] leading-normal"><bdi>{hit.title}</bdi></b>
        {hit.author && <span className="line-clamp-1 text-start text-sm text-text-muted"><bdi>{hit.author}</bdi></span>}
        {(hit.excerpt || group === 'hadith' || group === 'articles') && <span dir="auto" className="line-clamp-2 text-sm leading-normal text-text-muted">{group === 'hadith' ? t('addWithExplanation') : group === 'articles' ? t('addJournalFree') : hit.excerpt}</span>}</span>
      <span className="hidden sm:block"><Fact>{t(placeWord(hit.place))}</Fact></span>
      {added ? <span data-online-added className="inline-flex min-w-23 shrink-0 items-center justify-center gap-1.5 font-bold text-primary-text"><Check className="size-4.5" aria-hidden="true" />{t('addHitDone')}</span>
        : <AddButton kind="plain" className="min-w-23 px-3.5" data-online-take={hit.act} disabled={!!busy[hit.id]} onClick={() => void take(hit)} aria-label={`${t(hit.act === 'open' ? 'addOpen' : hit.act === 'save' ? 'addHitSave' : 'addHitAdd')}: ${hit.title}`}>{busy[hit.id] ? <><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('addHitBusy')}</> : t(hit.act === 'open' ? 'addOpen' : hit.act === 'save' ? 'addHitSave' : 'addHitAdd')}</AddButton>}
    </div>{faults[hit.id] && <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm leading-relaxed">{t(faults[hit.id])}<button type="button" onClick={() => { onClose(); openSite({ url: hit.page, request, from: 'online' }); }} className="cursor-pointer font-bold text-primary-text underline underline-offset-2">{t('addOpenPage')}</button></p>}</li>;
  };

  return <AddWindow title={t('addSearchOnline')} width={860} context={request.context} initialFocus={box} onBack={onBack} onClose={onClose} data-add-view="online"
    head={<AddIconButton data-online-places label={t('addPlacesChoose')} aria-expanded={choosing} onClick={() => setChoosing(open => !open)}><Settings2 className="size-[22px]" aria-hidden="true" /></AddIconButton>}>
    {choosing && off && <fieldset data-online-place-list className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-raised px-4.5 py-3.5"><legend className="sr-only">{t('addPlacesChoose')}</legend>
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">{ONLINE_PLACES.map(place => <label key={place.id} className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" data-online-place={place.id} checked={!off.includes(place.id)} onChange={() => turnPlace(place.id)} className="size-5 accent-[var(--color-primary)]" /><span>{t(placeWord(place.id))}</span><span className="text-sm text-text-muted">{t(KIND_WORD[place.kind])}</span></label>)}</div>
      {off.length === ONLINE_PLACES.length && <Hint>{t('addPlacesNone')}</Hint>}</fieldset>}
    <AddBox data-online-words inputRef={box} value={text} onChange={setText} onEnter={() => search(text, kind)} after={<AddButton data-online-go disabled={!text.trim() || !off} onClick={() => search(text, kind)}>{t('addSearch')}</AddButton>} />
    <div role="group" className="flex flex-wrap gap-2">{([null, 'books', 'articles', 'hadith', 'tafsir', 'lectures'] as const).map(item => <button key={item ?? 'all'} type="button" data-online-kind={item ?? 'all'} aria-pressed={kind === item} onClick={() => pick(item)}
      className={`min-h-11 cursor-pointer rounded-xl border px-4 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${kind === item ? 'border-primary bg-primary font-bold text-primary-contrast' : 'border-border bg-surface-raised font-medium hover:border-border-hover'}`}>{t(item ? KIND_WORD[item] : 'addKindAll')}</button>)}</div>
    {!asked && <Hint>{t('addSearchHint')}</Hint>}
    {groups.map(({ group, hits }) => { const Icon = KIND_ICON[group]; return <section key={group} data-online-group={group} className="flex flex-col gap-2"><h3 className="flex items-center gap-2 font-bold"><Icon className="size-[18px] text-primary-text" aria-hidden="true" />{t(KIND_WORD[group])}</h3><ul className="flex flex-col gap-2">{hits.map(hit => row(hit, group))}</ul></section>; })}
    {waiting && <p role="status" className="flex items-center gap-2.5 text-text-muted"><LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('addSearching')}</p>}
    {asked && !waiting && !groups.length && shown.length > silent.length && <p role="status" data-online-none className="text-text-muted">{t('addNoHits')}</p>}
    <div className="flex flex-col gap-2.5 border-t border-border pt-4"><h3 className="text-[15px] font-bold">{t('addSitesToo')}</h3>
      <div className="flex flex-wrap gap-2">{ONLINE_SITES.map(site => <button key={site.id} type="button" data-online-site={site.id} onClick={() => { onClose(); openSite({ url: siteAddress(site, text), request, from: 'online' }); }} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3.5 text-[15px] hover:border-border-hover focus-visible:outline-2 focus-visible:outline-focus">{t(`addSite_${site.id}` as TranslationKey)}<ArrowUpRight className="size-4 text-primary-text rtl:-scale-x-100" aria-hidden="true" /></button>)}</div>
      {/* ADD-02: several silent places are one message with one button. */}
      {silent.length > 1 && !waiting && <div role="status" data-online-silent-all className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4.5 py-3.5">
        <WifiOff className="size-5 shrink-0 text-text-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 leading-relaxed">{t(silent.length === shown.length ? 'addPlacesSilentAll' : 'addPlacesSilentOther')}{shown.some(place => place.id === 'shamela' && typeof answers.shamela === 'object') && <span className="block text-sm text-text-muted">{t('addShamelaOfflineHint')}</span>}</span>
        <AddButton kind="plain" data-online-again icon={<RefreshCw className="size-4.5" aria-hidden="true" />} onClick={() => ask(silent.map(place => place.id), asked)}>{t('addTryAgain')}</AddButton>
      </div>}
      {silent.length === 1 && silent.map(place => <Hint key={place.id}><span data-online-silent={place.id}>{t('addPlaceSilent', { place: t(placeWord(place.id)) })}</span>{' '}<button type="button" onClick={() => ask([place.id], asked)} className="min-h-8 cursor-pointer font-bold text-primary-text underline underline-offset-2">{t('addTryAgain')}</button></Hint>)}
    </div>
  </AddWindow>;
}
