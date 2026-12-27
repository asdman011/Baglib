'use client';
/**
 * KEY-835: a playlist or a video of YouTube becomes lectures. Which videos a playlist has is known from YouTube's own player, which stands here with it;
 * their names and pictures are then kept, and the videos stay on YouTube.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { YouTubePlayer } from '../../libs/youtube-player';
import { usePausedWhenHidden, YouTubeFrame } from './OnlineLectureFilm';
import { GOOGLE_PRIVACY_URL, PLAYLIST_LIMIT, readOnlineAddress, YOUTUBE_TERMS_URL, type OnlineAdded, type OnlineAddress, type OnlineFound, type OnlineProgress } from '../../../shared/online-lectures';
import type { LectureSeries } from '../../../shared/lecture-series';

export type Fault = 'gone' | 'blocked' | 'unreachable' | 'empty';
export const faultOf = (error: unknown): Fault => { const said = String(error); return said.includes('online-gone') || said.includes('invalid-request') ? 'gone' : said.includes('online-blocked') ? 'blocked' : 'unreachable'; };
export const FAULT_WORDS = { gone: 'lectureOnlineNotFound', blocked: 'lectureOnlineBlockedAdd', unreachable: 'lectureOnlineUnreachable', empty: 'lectureOnlineEmpty' } as const;
const EMPTY_AFTER_MS = 8000;

/** What was found, in YouTube's player; for a playlist it says which videos are in it. */
export function Found({ found, onVideos, onFault }: { found: OnlineFound; onVideos: (ids: string[]) => void; onFault: (what: Fault) => void }) {
  const [player] = useState(() => new YouTubePlayer(found.kind === 'video' ? found.id : null));
  const box = useRef<HTMLDivElement>(null);
  usePausedWhenHidden(player, box);
  const told = useRef({ onVideos, onFault });
  useEffect(() => { told.current = { onVideos, onFault }; });
  useEffect(() => {
    if (found.kind === 'video') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const videos = () => { if (player.playlist.length) { clearTimeout(timer); told.current.onVideos(player.playlist); } };
    // Counted from when the player is there, so that a slow connection is not taken for an empty playlist.
    const there = () => { timer = setTimeout(() => { if (!player.playlist.length) told.current.onFault('empty'); }, EMPTY_AFTER_MS); };
    const failed = () => { if (!player.playlist.length) told.current.onFault(player.fault === 'silent' ? 'unreachable' : 'empty'); };
    player.addEventListener('playlist', videos); player.addEventListener('loadedmetadata', there); player.addEventListener('error', failed);
    return () => { clearTimeout(timer); player.removeEventListener('playlist', videos); player.removeEventListener('loadedmetadata', there); player.removeEventListener('error', failed); };
  }, [player, found.kind]);
  return <div ref={box} data-online-preview className="relative aspect-video min-h-[200px] w-full overflow-hidden rounded-xl bg-[#18262c]"><YouTubeFrame player={player} what={found.kind === 'video' ? found.id : `videoseries?list=${found.id}`} title={found.title} /></div>;
}

export function OnlineLecturesDialog({ series, onAdded, onClose }: {
  /** The series whose playlist is looked at again; without it something new is added. */ series?: LectureSeries;
  onAdded: (added: OnlineAdded) => Promise<void>; onClose: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const api = window.electronAPI.lectures.online;
  const [text, setText] = useState('');
  const [single, setSingle] = useState(false);
  const [found, setFound] = useState<{ key: string; about: OnlineFound } | null>(null);
  const [fault, setFault] = useState<{ key: string; what: Fault } | null>(null);
  const [videos, setVideos] = useState<{ key: string; ids: string[] } | null>(null);
  const [progress, setProgress] = useState<OnlineProgress | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<OnlineAdded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en');

  const address: OnlineAddress | null = series?.playlist ? { playlistId: series.playlist.playlistId, videoId: null } : readOnlineAddress(text);
  const both = !!address?.playlistId && !!address.videoId;
  const playlistId = address?.playlistId && !(both && single) ? address.playlistId : null, videoId = playlistId ? null : address?.videoId ?? null;
  const asked = useDebouncedValue(playlistId ? `playlist:${playlistId}` : videoId ? `video:${videoId}` : '', 300), key = asked && `${asked}:${attempt}`;
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const [kind, id] = key.split(':');
    void api.find(kind === 'playlist' ? { playlistId: id, videoId: null } : { playlistId: null, videoId: id }).then(about => { if (alive) setFound({ key, about }); }, error => { if (alive) setFault({ key, what: faultOf(error) }); });
    return () => { alive = false; };
  }, [api, key]);
  useEffect(() => api.onProgress(setProgress), [api]);

  const about = found?.key === key ? found.about : null, wrong = fault?.key === key ? fault.what : null, ids = videos?.key === key ? videos.ids : null;
  const ready = !!about && (about.kind === 'video' || !!ids);
  const add = async (list = ids) => {
    if (!about || adding || about.kind === 'playlist' && !list) return;
    setAdding(true); setProgress(null);
    try {
      const result = series ? await api.refresh(series.id, list!) : await api.add(about.kind === 'playlist' ? { playlistId: about.id, videoIds: list! } : { videoId: about.id });
      await onAdded(result);
      // With nothing to say, it is there already for all to see.
      if (series || result.left) setAdded(result); else onClose();
    } catch (error) { setFault({ key, what: faultOf(error) }); }
    finally { setAdding(false); }
  };

  const waiting = !!key && !wrong && !ready;
  const line = 'flex items-center gap-2 text-text-muted';
  return <Modal open onClose={onClose} size="lg" initialFocus={input} title={t(series ? 'lectureOnlineRefresh' : 'lectureOnlineAdd')} description={series?.name}>
    <form data-online-lectures className="space-y-4" onSubmit={event => { event.preventDefault(); if (ready && !added) void add(); }}>
      {!series && <input ref={input} data-online-address dir="ltr" type="text" inputMode="url" maxLength={2000} autoComplete="off" spellCheck={false} value={text} disabled={adding} onChange={event => { setText(event.target.value); setAdded(null); }} aria-label={t('lectureOnlineAddress')} placeholder={t('lectureOnlineAddress')}
        className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-base text-text placeholder:text-start focus-visible:outline-2 focus-visible:outline-focus" />}
      {!series && !!text.trim() && !address && <p role="alert" data-online-fault="address" className="leading-relaxed text-text-muted">{t('lectureOnlineNotAddress')}</p>}
      {both && <label className="flex w-fit cursor-pointer items-center gap-2"><input type="checkbox" data-online-single checked={single} disabled={adding} onChange={event => setSingle(event.target.checked)} className="size-4 accent-[var(--color-primary)]" />{t('lectureOnlineOnlyVideo')}</label>}
      {waiting && !about && <p role="status" className={line}><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('lectureOnlineLooking')}</p>}
      {wrong && <div role="alert" data-online-fault={wrong} className="flex flex-wrap items-center gap-3 leading-relaxed text-danger"><span className="min-w-0 flex-1">{t(FAULT_WORDS[wrong])}</span>
        {(wrong === 'unreachable' || wrong === 'empty') && <button type="button" onClick={() => setAttempt(count => count + 1)} className="h-9 cursor-pointer rounded-lg border border-border px-3 text-text hover:bg-text/6">{t('statisticsRetry')}</button>}</div>}
      {about && !wrong && <>
        <Found key={key} found={about} onFault={what => setFault({ key, what })} onVideos={list => { setVideos({ key, ids: list }); if (series) void add(list); }} />
        {waiting && series && <p role="status" className={line}><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('lectureOnlineLooking')}</p>}
        {!series && <div className="min-w-0"><p data-online-title dir="auto" className="break-words text-lg font-medium leading-snug">{about.title}</p>
          <p className="text-text-muted"><bdi>{about.channel}</bdi>{ids && <> · <span data-online-count={ids.length}>{t('lectureOnlineVideos', { count: number(ids.length) })}</span></>}{waiting && <> · <span role="status">{t('lectureOnlineLooking')}</span></>}</p></div>}
        {ids?.length === PLAYLIST_LIMIT && <p data-online-limit className="leading-relaxed text-text-muted">{t('lectureOnlineLimit', { count: number(PLAYLIST_LIMIT) })}</p>}
        {about.known && !series && !added && <p data-online-known className="leading-relaxed text-text-muted">{t(about.kind === 'playlist' ? 'lectureOnlineKnownPlaylist' : 'lectureOnlineKnownVideo')}</p>}
      </>}
      {adding && progress && progress.total > 0 && <div data-online-progress={progress.done} role="status"><p className="mb-1.5 text-text-muted">{t('lectureOnlineAdding', { done: number(progress.done), total: number(progress.total) })}</p>
        <span className="block h-1.5 overflow-hidden rounded-full bg-text/15"><span className="block h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${progress.done / progress.total * 100}%` }} /></span></div>}
      {added && <p role="status" data-online-added={added.lectureIds.length} data-online-left={added.left} className="flex items-start gap-2 leading-relaxed"><Check className="mt-1 size-4 shrink-0 text-success" aria-hidden="true" /><span>{added.lectureIds.length ? t('lectureDropAdded', { count: number(added.lectureIds.length) }) : t('lectureOnlineNothingNew')}{added.left > 0 && <> {t('lectureOnlineLeft', { count: number(added.left) })}</>}</span></p>}
      {!series && <p className="text-[14.5px] leading-relaxed text-text-muted">{t('lectureOnlinePlainly')}{' '}
        <button type="button" onClick={() => void window.electronAPI.openExternal(YOUTUBE_TERMS_URL)} className="cursor-pointer underline underline-offset-2 hover:text-text">{t('lectureOnlineTerms')}</button>{' · '}
        <button type="button" onClick={() => void window.electronAPI.openExternal(GOOGLE_PRIVACY_URL)} className="cursor-pointer underline underline-offset-2 hover:text-text">{t('lectureOnlinePrivacy')}</button></p>}
      <div className="flex justify-end gap-2">
        {added || series ? <button type="button" data-online-done onClick={onClose} className="h-10 cursor-pointer rounded-[10px] bg-primary px-5 font-medium text-primary-contrast">{t('tourDone')}</button>
          : <button type="submit" data-online-add disabled={!ready || adding || !!wrong} className="h-10 cursor-pointer rounded-[10px] bg-primary px-5 font-medium text-primary-contrast disabled:cursor-default disabled:opacity-50">{t(about?.known && about.kind === 'playlist' ? 'lectureOnlineAddNew' : 'libraryAdd')}</button>}
      </div>
    </form>
  </Modal>;
}
