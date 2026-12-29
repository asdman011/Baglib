'use client';
/**
 * KEY-835: the picture of a lecture that plays from YouTube. In the place of BagLib's player stands YouTube's own, whole and with nothing over it, as
 * its rules ask; the notes stand on a line under it. It plays only while it can be seen.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CloudOff, ExternalLink, RotateCw, VideoOff } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { matchesKeyCode } from '../actions/shortcuts';
import { usePlayerKeys, type PlayerKeyEvent } from './use-player-keys';
import type { YouTubeFault, YouTubePlayer } from '../../libs/youtube-player';
import type { Lecture } from '../../../shared/lectures';
import { videoAddress, YOUTUBE_PLAYER_ORIGIN } from '../../../shared/online-lectures';
import { STUDY_PAUSE_EVENT } from '../../../shared/study-rhythm';
import { LectureTimeline, type LecturePin, type LectureSpan } from './LectureTimeline';

const button = 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-white/35 px-4 font-medium hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';
/** Its own page's address goes with it when it has one, as YouTube asks; the installed app's name goes with the request itself. */
const from = () => /^https?:/iu.test(window.location.origin) ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
export const youTubeFrameAddress = (what: string, lang: string) => `${YOUTUBE_PLAYER_ORIGIN}/embed/${what}${what.includes('?') ? '&' : '?'}enablejsapi=1&rel=0&playsinline=1&hl=${lang}${from()}`;

/** YouTube's player in its frame, spoken to by `player` for as long as it stands. */
export function YouTubeFrame({ player, what, title }: { player: YouTubePlayer; /** `<video>` or `videoseries?list=<playlist>` */ what: string; title: string }) {
  const { lang } = useThemeLanguage();
  const frame = useRef<HTMLIFrameElement>(null);
  // The language is the one it was opened in: changing it would load the video again.
  const [address] = useState(() => youTubeFrameAddress(what, lang));
  useEffect(() => frame.current ? player.attach(frame.current) : undefined, [player]);
  return <iframe ref={frame} data-youtube-player src={address} title={title} referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" className="absolute inset-0 size-full border-0" />;
}

/** Whether a video from YouTube can be seen now; it is paused as soon as it cannot. */
export function usePausedWhenHidden(player: YouTubePlayer, element: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const stop = () => { if (!player.paused) player.pause(); };
    const watch = new IntersectionObserver(entries => { if (!entries.at(-1)!.isIntersecting) stop(); });
    if (element.current) watch.observe(element.current);
    const hidden = () => { if (document.visibilityState === 'hidden') stop(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener(STUDY_PAUSE_EVENT, stop);
    return () => { watch.disconnect(); document.removeEventListener('visibilitychange', hidden); window.removeEventListener(STUDY_PAUSE_EVENT, stop); };
  }, [player, element]);
}

export function OnlineLectureFilm({ lecture, player, duration, now, pins, step, onPin, onSeek }: {
  lecture: Lecture; player: YouTubePlayer; duration: number; now: number; pins: LecturePin[]; step?: LectureSpan; onPin: (seconds: number) => void; onSeek: (seconds: number) => void;
}) {
  const { t } = useThemeLanguage();
  const film = useRef<HTMLDivElement>(null);
  const online = lecture.online!;
  const [fault, setFault] = useState<YouTubeFault | 'offline' | null>(() => navigator.onLine ? null : 'offline');
  const [attempt, setAttempt] = useState(0);
  usePausedWhenHidden(player, film);
  const retry = useCallback(() => { setFault(navigator.onLine ? null : 'offline'); setAttempt(count => count + 1); }, []);
  useEffect(() => {
    let alive = true;
    const failed = () => {
      const said = player.fault ?? 'failed';
      setFault(navigator.onLine ? said : 'offline');
      // The player says the same of a video that is gone and of one its owner keeps on YouTube; YouTube itself knows which it is.
      if (said === 'blocked' && navigator.onLine) void window.electronAPI.lectures.online.check(lecture.id).then(state => { if (alive && state === 'gone') setFault('gone'); }).catch(() => {});
    };
    player.addEventListener('error', failed);
    return () => { alive = false; player.removeEventListener('error', failed); };
  }, [player, lecture.id]);
  useEffect(() => {
    if (fault !== 'offline' && fault !== 'silent') return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [fault, retry]);

  const keyboard = (event: PlayerKeyEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const step = (seconds: number) => { event.preventDefault(); onSeek(player.currentTime + seconds); };
    if (event.key === ' ' || matchesKeyCode(event, 'k')) { event.preventDefault(); if (player.paused) void player.play(); else player.pause(); }
    else if (matchesKeyCode(event, 'j')) step(-10);
    else if (matchesKeyCode(event, 'l')) step(10);
    else if (event.key === 'ArrowLeft') step(-5);
    else if (event.key === 'ArrowRight') step(5);
  };
  const whole = useRef<HTMLDivElement>(null);
  usePlayerKeys(whole, keyboard);
  const lost = fault === 'offline' || fault === 'silent', Sign = lost ? CloudOff : VideoOff;
  const marked = Boolean(step) || pins.length > 0 || lecture.sections.length > 0;
  return <div ref={whole} className="lecture-online" data-lecture-online={online.videoId} data-lecture-online-fault={fault ?? undefined} data-lecture-at={now} tabIndex={0} role="group" aria-label={t('lecturePlayerControls')} onKeyDown={event => { if (event.target === event.currentTarget) keyboard(event); }}>
    <div ref={film} className="lecture-film relative overflow-hidden bg-[#18262c] text-white">
      {fault ? <div role="alert" className="absolute inset-0 grid place-items-center overflow-y-auto p-6 text-center"><div className="max-w-md space-y-4">
        <Sign className="mx-auto size-9 text-white/60" aria-hidden="true" />
        <p className="text-balance text-xl font-medium leading-snug">{t(fault === 'offline' ? 'lectureOnlineOffline' : fault === 'silent' ? 'lectureOnlineSilent' : fault === 'gone' ? 'lectureOnlineGone' : fault === 'blocked' ? 'lectureOnlineBlocked' : 'lectureOnlineFailed')}</p>
        <p className="leading-relaxed text-white/75">{t('lectureOnlineNotesStay')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {fault !== 'gone' && fault !== 'blocked' && <button type="button" data-lecture-online-retry onClick={retry} className={button}><RotateCw className="size-4" aria-hidden="true" />{t('statisticsRetry')}</button>}
          {!lost && <button type="button" data-lecture-online-browser onClick={() => void window.electronAPI.openExternal(videoAddress(online.videoId, now))} className={button}><ExternalLink className="size-4" aria-hidden="true" />{t('lectureOnlineBrowser')}</button>}
        </div></div></div>
        : <YouTubeFrame key={attempt} player={player} what={online.videoId} title={lecture.title} />}
    </div>
    <div className="lecture-marks" data-lecture-marks dir="ltr">{marked && duration > 0 && <LectureTimeline under sections={lecture.sections} duration={duration} now={now} pins={pins} step={step} onSeek={onSeek} onPin={onPin} />}</div>
  </div>;
}
