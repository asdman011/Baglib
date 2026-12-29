'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Headphones, ListVideo, LoaderCircle, Plus, Video } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { formatAddonDisabledToast } from '../../../shared/addons';
import { GOOGLE_PRIVACY_URL, PLAYLIST_LIMIT, YOUTUBE_TERMS_URL, type OnlineAddress, type OnlineFound, type OnlineProgress } from '../../../shared/online-lectures';
import type { TranslationKey } from '../../translations';
import { Found, FAULT_WORDS, faultOf, type Fault } from '../lectures/OnlineLecturesDialog';
import { AddButton, Fact, Hint } from './add-ui';
import type { AddRequest } from './open';
import type { AddWork } from './useAddWork';
import { counted, numberWord } from './words';

/** A pasted address of YouTube: the playlist or the video, whole or only some of its videos. */
export function PlaylistView({ address, work, where, onClose }: { address: OnlineAddress; work: AddWork; where: Pick<AddRequest, 'context' | 'onAdded'>; onClose: () => void }) {
  const { t, lang } = useThemeLanguage();
  const api = window.electronAPI.lectures.online;
  const [single, setSingle] = useState(!!address.videoId);
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<{ key: string; about: OnlineFound } | null>(null);
  const [fault, setFault] = useState<{ key: string; words: string; again: boolean } | null>(null);
  const [videos, setVideos] = useState<{ key: string; ids: string[] } | null>(null);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [adding, setAdding] = useState<OnlineProgress | true | null>(null);
  const playlist = address.playlistId && !(single && address.videoId) ? address.playlistId : null;
  const key = useDebouncedValue(playlist ? `playlist:${playlist}` : `video:${address.videoId}`, 200) + `:${attempt}`;
  const wrongWith = (error: unknown) => {
    const off = formatAddonDisabledToast(error, (name, params) => t(name as TranslationKey, params)), what = faultOf(error);
    setFault({ key, words: off ?? t(FAULT_WORDS[what]), again: !off && what === 'unreachable' });
  };
  const told = useRef(wrongWith);
  useEffect(() => { told.current = wrongWith; });
  useEffect(() => {
    let alive = true;
    const [kind, id] = key.split(':');
    api.find(kind === 'playlist' ? { playlistId: id, videoId: null } : { playlistId: null, videoId: id }).then(about => { if (alive) setFound({ key, about }); }, error => { if (alive) told.current(error); });
    return () => { alive = false; };
  }, [api, key]);
  useEffect(() => api.onProgress(progress => setAdding(now => now ? progress : now)), [api]);

  const about = found?.key === key ? found.about : null, wrong = fault?.key === key ? fault : null, ids = videos?.key === key ? videos.ids : null;
  const list = about?.kind === 'playlist', take = chosen && ids ? ids.filter(id => chosen.has(id)) : ids;
  const ready = !!about && !wrong && (!list || !!take?.length);
  const add = async () => {
    if (!about || !ready || adding) return;
    setAdding(true);
    try {
      const added = await api.add(list ? { playlistId: about.id, videoIds: take! } : { videoId: about.id });
      onClose();
      await work.savedPlaylist(added, about.title, where);
    } catch (error) { wrongWith(error); setAdding(null); }
  };

  const choosing = Boolean(chosen && ids);
  return <div className={`flex min-h-0 flex-1 flex-col gap-4 ${choosing ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain'}`}>
    {!about && !wrong && <p role="status" data-add-looking className="flex items-center gap-2.5 py-3 text-text-muted"><LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('lectureOnlineLooking')}</p>}
    {about && <div data-add-playlist className={`flex shrink-0 flex-col gap-4 rounded-2xl border border-border bg-surface-raised sm:flex-row sm:items-center ${choosing ? 'p-3.5' : 'p-4.5'}`}>
      <div className={`w-full shrink-0 ${choosing ? 'sm:w-[220px]' : 'sm:w-[356px]'}`}><Found key={key} found={about} onFault={(what: Fault) => setFault({ key, words: t(FAULT_WORDS[what]), again: what !== 'gone' && what !== 'blocked' })} onVideos={list => { setVideos({ key, ids: list }); setFault(null); }} /></div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-start">
        <b data-online-title className="line-clamp-3 break-words font-display text-[21px] leading-snug text-start"><bdi>{about.title}</bdi></b>
        {about.channel && <Hint className="text-start"><bdi>{about.channel}</bdi></Hint>}
        <div className="flex flex-wrap gap-2">
          {list ? <Fact icon={ids ? <ListVideo aria-hidden="true" /> : <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}>{ids ? <span data-online-count={ids.length}>{t('addPlaylistCount', { what: counted(t, lang, 'Videos', ids.length) })}</span> : t('lectureOnlineLooking')}</Fact> : <Fact icon={<Video aria-hidden="true" />}>{t('addOneVideo')}</Fact>}
          <Fact icon={<Headphones aria-hidden="true" />}>{t('addInLectures')}</Fact>
        </div>
        {about.known && <Hint className="text-start">{t(list ? 'lectureOnlineKnownPlaylist' : 'lectureOnlineKnownVideo')}</Hint>}
        {!list && address.playlistId && <button type="button" data-online-whole onClick={() => setSingle(false)} className="w-fit cursor-pointer text-start text-sm font-bold text-primary-text underline underline-offset-2">{t('addWholePlaylist')}</button>}
      </div>
    </div>}
    {!choosing && ids?.length === PLAYLIST_LIMIT && <Hint className="shrink-0">{t('lectureOnlineLimit', { count: numberWord(lang, PLAYLIST_LIMIT) })}</Hint>}
    {wrong && <div role="alert" data-add-fault className="flex shrink-0 flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4.5 py-3.5"><span className="min-w-0 flex-1 leading-relaxed">{wrong.words}</span>
      {wrong.again && <AddButton kind="plain" onClick={() => setAttempt(count => count + 1)}>{t('addTryAgain')}</AddButton>}</div>}
    {choosing && ids && chosen && <Videos ids={ids} chosen={chosen} onChosen={setChosen} />}
    {about && !wrong && <div data-online-footer className={`flex shrink-0 flex-wrap items-center gap-3 ${choosing ? 'border-t border-border pt-3' : ''}`}>
      <AddButton big={!choosing} data-online-add disabled={!ready || !!adding} onClick={() => void add()} icon={adding ? <LoaderCircle className="size-4.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Plus className="size-4.5" aria-hidden="true" />}>
        {adding && adding !== true ? t('addingProgress', { done: numberWord(lang, adding.done), total: numberWord(lang, adding.total) }) : !list ? t('addVideo') : chosen ? t('addChosenVideos', { what: counted(t, lang, 'Videos', take?.length ?? 0) }) : t('addPlaylist')}</AddButton>
      {list && ids && !chosen && <AddButton big kind="plain" data-online-choose disabled={!!adding} onClick={() => setChosen(new Set(ids))}>{t('addChooseVideos')}</AddButton>}
      {choosing && ids?.length === PLAYLIST_LIMIT && <Hint>{t('addPlaylistLimitShort', { count: numberWord(lang, PLAYLIST_LIMIT) })}</Hint>}
    </div>}
    {about && !choosing && <p className="shrink-0 text-[13px] leading-relaxed text-text-muted">{t('lectureOnlinePlainly')}{' '}
      <button type="button" onClick={() => void window.electronAPI.openExternal(YOUTUBE_TERMS_URL)} className="cursor-pointer underline underline-offset-2 hover:text-text">{t('lectureOnlineTerms')}</button>{' · '}
      <button type="button" onClick={() => void window.electronAPI.openExternal(GOOGLE_PRIVACY_URL)} className="cursor-pointer underline underline-offset-2 hover:text-text">{t('lectureOnlinePrivacy')}</button></p>}
  </div>;
}

/** The videos of the playlist to tick. Their names are asked for a few at a time, as they come into view. */
function Videos({ ids, chosen, onChosen }: { ids: string[]; chosen: Set<string>; onChosen: (chosen: Set<string>) => void }) {
  const { t, lang } = useThemeLanguage();
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>()), box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const queue: string[] = [];
    let alive = true, busy = 0;
    const next = () => {
      while (alive && busy < 3 && queue.length) {
        const id = queue.shift()!;
        busy++;
        window.electronAPI.lectures.online.find({ videoId: id, playlistId: null }).then(about => { if (alive) setNames(now => ({ ...now, [id]: about.title })); }, () => { asked.current.delete(id); }).finally(() => { busy--; next(); });
      }
    };
    const known = asked.current;
    const watch = new IntersectionObserver(entries => { for (const entry of entries) { const id = (entry.target as HTMLElement).dataset.video!; if (entry.isIntersecting && !known.has(id)) { known.add(id); queue.push(id); } } next(); }, { root: box.current, rootMargin: '80px' });
    for (const row of box.current?.children ?? []) watch.observe(row);
    return () => { alive = false; watch.disconnect(); for (const id of queue) known.delete(id); };
  }, [ids]);
  const all = chosen.size === ids.length;
  return <div className="flex min-h-0 flex-1 flex-col gap-2">
    <div className="flex shrink-0 items-center justify-between gap-2">
      <span className="text-sm font-bold text-text">{counted(t, lang, 'Videos', ids.length)}</span>
      <button type="button" data-online-all onClick={() => onChosen(new Set(all ? [] : ids))} className="w-fit cursor-pointer py-1 text-sm font-bold text-primary-text underline underline-offset-2">{t(all ? 'addNoVideos' : 'addAllVideos')}</button>
    </div>
    <ul ref={box} data-online-videos className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface-raised">
      {ids.map((id, index) => <li key={id} data-video={id} className="border-b border-border last:border-0"><label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-text/4">
        <input type="checkbox" checked={chosen.has(id)} onChange={() => { const next = new Set(chosen); if (!next.delete(id)) next.add(id); onChosen(next); }} className="size-5 shrink-0 accent-[var(--color-primary)]" />
        <span className="w-8 shrink-0 text-center text-sm tabular-nums text-text-muted">{numberWord(lang, index + 1)}</span>
        <span className={`min-w-0 flex-1 truncate text-start ${names[id] ? '' : 'text-text-muted'}`}><bdi>{names[id] ?? t('addVideoNumber', { number: numberWord(lang, index + 1) })}</bdi></span>
      </label></li>)}
    </ul>
  </div>;
}
