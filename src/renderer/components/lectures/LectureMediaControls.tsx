'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { clockTime, PLAYBACK_RATES, type LectureSection } from '../../../shared/lectures';
import { matchesKeyCode } from '../actions/shortcuts';
import { usePlayerKeys, type PlayerKeyEvent } from './use-player-keys';
import { INITIAL_MEDIA_PLAYBACK_STATE, readMediaPlaybackState } from './lecture-media-state';
import { LectureTimeline, type LecturePin, type LectureSpan } from './LectureTimeline';

const iconButton = 'inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40';

/** The picture of the lecture and, over its foot, everything that moves through it. */
export function LectureMediaControls({ audio, sections, pins, step, onPin, onSave, subtitleControls, centerOverlay, children }: {
  audio: boolean;
  pins: LecturePin[];
  step?: LectureSpan;
  onPin: (seconds: number) => void;
  sections: LectureSection[];
  onSave: () => void;
  subtitleControls: { available: boolean; enabled: boolean; toggle: () => void };
  centerOverlay?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useThemeLanguage();
  const container = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLVideoElement | null>(null);
  const speedMenu = useRef<HTMLDetailsElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState(INITIAL_MEDIA_PLAYBACK_STATE);
  const [visible, setVisible] = useState(true);
  const [failed, setFailed] = useState(false);

  const wake = useCallback(() => {
    setVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!audio && media.current && !media.current.paused) {
      hideTimer.current = setTimeout(() => {
        if (!speedMenu.current?.open) setVisible(false);
      }, 2500);
    }
  }, [audio]);

  useEffect(() => {
    const element = container.current?.querySelector('video');
    media.current = element ?? null;
    if (!element) return;
    let alive = true;
    const sync = () => {
      setState(readMediaPlaybackState(element, document.fullscreenElement === container.current));
    };
    const events = ['play', 'pause', 'ended', 'timeupdate', 'seeked', 'loadedmetadata', 'durationchange', 'volumechange', 'ratechange'] as const;
    for (const name of events) element.addEventListener(name, sync);
    element.addEventListener('play', wake);
    element.addEventListener('pause', wake);
    document.addEventListener('fullscreenchange', sync);
    element.textTracks.addEventListener('change', sync);
    element.textTracks.addEventListener('addtrack', sync);
    const outside = (event: PointerEvent) => {
      if (!speedMenu.current?.contains(event.target as Node) && speedMenu.current) speedMenu.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    void Promise.resolve().then(() => {
      if (!alive) return;
      sync(); wake();
    });
    return () => {
      alive = false;
      for (const name of events) element.removeEventListener(name, sync);
      element.removeEventListener('play', wake);
      element.removeEventListener('pause', wake);
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('pointerdown', outside);
      element.textTracks.removeEventListener('change', sync);
      element.textTracks.removeEventListener('addtrack', sync);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [wake]);

  const play = () => {
    const element = media.current;
    if (!element) return;
    setFailed(false);
    if (element.paused) void element.play().catch(() => setFailed(true));
    else element.pause();
    wake();
  };
  const seek = (seconds: number) => {
    const element = media.current;
    if (!element || !Number.isFinite(element.duration)) return;
    element.currentTime = Math.max(0, Math.min(element.duration, seconds));
    onSave(); wake();
  };
  const speed = (rate: number) => {
    if (media.current) media.current.playbackRate = rate;
    onSave(); wake();
  };
  const mute = () => { if (media.current) media.current.muted = !media.current.muted; wake(); };
  const volume = (value: number) => {
    if (media.current) { media.current.volume = Math.max(0, Math.min(1, value)); media.current.muted = false; }
    wake();
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement === container.current) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch { setFailed(true); }
    wake();
  };
  const captions = () => {
    if (subtitleControls.available) { subtitleControls.toggle(); wake(); return; }
    const tracks = Array.from(media.current?.textTracks || []);
    const show = !tracks.some(track => track.mode === 'showing');
    tracks.forEach((track, index) => { track.mode = show && index === 0 ? 'showing' : 'hidden'; });
    wake();
  };
  const keyboard = (event: PlayerKeyEvent) => {
    if (event.target instanceof HTMLElement && (event.target.matches('input,textarea,select') || event.target.isContentEditable)) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === ' ' && event.target instanceof HTMLElement && event.target.closest('button,summary')) return;
    const element = media.current;
    if (!element) return;
    if (event.key === ' ' || matchesKeyCode(event, 'k')) { event.preventDefault(); play(); }
    else if (matchesKeyCode(event, 'j')) { event.preventDefault(); seek(element.currentTime - 10); }
    else if (matchesKeyCode(event, 'l')) { event.preventDefault(); seek(element.currentTime + 10); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); seek(element.currentTime - 5); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); seek(element.currentTime + 5); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); volume(element.volume + 0.05); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); volume(element.volume - 0.05); }
    else if (matchesKeyCode(event, 'f')) { event.preventDefault(); void fullscreen(); }
    else if (matchesKeyCode(event, 'm')) { event.preventDefault(); mute(); }
    else if (matchesKeyCode(event, 'c')) { event.preventDefault(); captions(); }
    else if (event.key === '<' || event.key === '>' || (event.shiftKey && (event.code === 'Comma' || event.code === 'Period'))) {
      event.preventDefault();
      const faster = event.key === '>' || event.code === 'Period';
      const index = PLAYBACK_RATES.indexOf(element.playbackRate as typeof PLAYBACK_RATES[number]);
      const next = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, index + (faster ? 1 : -1)));
      speed(PLAYBACK_RATES[next]);
    } else if (event.key === 'Escape') {
      if (speedMenu.current?.open) { speedMenu.current.open = false; speedMenu.current.querySelector('summary')?.focus(); event.stopPropagation(); }
    }
  };
  usePlayerKeys(container, keyboard);
  const showControls = audio || !state.playing || visible;
  const section = (at: number) => sections.findLast(item => item.start <= at)?.title ?? '';
  const play18 = state.playing ? <Pause className="size-[18px] fill-current" aria-hidden="true" /> : <Play className="size-[18px] fill-current" aria-hidden="true" />;

  return <div ref={container} data-lecture-controls data-controls-visible={showControls} data-lecture-kind={audio ? 'audio' : 'video'} tabIndex={0} role="group" aria-label={t('lecturePlayerControls')} dir="ltr"
    className={'lecture-film relative overflow-hidden bg-[#18262c] text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ' + (showControls ? '' : 'cursor-none')}
    onKeyDown={keyboard} onPointerMove={wake} onFocus={wake} onPointerDown={wake} onClick={event => { if (event.target === media.current) play(); }}>
    {children}
    {!state.playing && (centerOverlay ?? <button data-lecture-center-play type="button" className="absolute inset-0 bottom-16 grid place-items-center focus-visible:outline-2 focus-visible:outline-white" aria-label={t('lecturePlay')} title={t('lecturePlay')} onClick={play}>
      <span className={'grid place-items-center rounded-full bg-[rgb(12_20_24/.72)] ' + (audio ? 'size-14' : 'size-[72px]')}><Play className="size-7 fill-current" aria-hidden="true" /></span></button>)}
    <div data-lecture-control-bar dir="ltr" className={'absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[rgb(8_14_17/.85)] to-transparent px-[18px] pb-2.5 pt-6 transition-opacity motion-reduce:transition-none ' + (showControls ? 'opacity-100' : 'pointer-events-none opacity-0')} inert={!showControls}>
      <LectureTimeline sections={sections} duration={state.duration} now={state.now} pins={pins} step={step} onSeek={seek} onPin={onPin} />
      <div className="flex h-[34px] items-center gap-3 text-[14.5px]">
        <button data-lecture-play type="button" className={iconButton} aria-label={t(state.playing ? 'lecturePause' : 'lecturePlay')} title={t(state.playing ? 'lecturePause' : 'lecturePlay')} onClick={play}>{play18}</button>
        <bdi data-lecture-time dir="ltr" className="shrink-0 tabular-nums">{clockTime(state.now)} / {clockTime(state.duration)}</bdi>
        <span data-lecture-section-now className="min-w-0 flex-1 truncate"><bdi>{section(state.now)}</bdi></span>
        <span className="group/sound flex shrink-0 items-center">
          <input data-lecture-volume type="range" min={0} max={1} step={0.05} value={state.muted ? 0 : state.volume} aria-label={t('lectureVolume')} className="h-1 w-0 cursor-pointer opacity-0 accent-white transition-[width,opacity] focus-visible:w-16 focus-visible:opacity-100 group-hover/sound:w-16 group-hover/sound:opacity-100 motion-reduce:transition-none" onChange={event => volume(Number(event.target.value))} />
          <button data-lecture-mute type="button" className={iconButton} aria-label={t(state.muted ? 'lectureUnmute' : 'lectureMute')} title={t(state.muted ? 'lectureUnmute' : 'lectureMute')} onClick={mute}>{state.muted || state.volume === 0 ? <VolumeX className="size-[17px]" aria-hidden="true" /> : <Volume2 className="size-[17px]" aria-hidden="true" />}</button>
        </span>
        <details ref={speedMenu} className="relative shrink-0" onToggle={wake} data-lecture-speed-menu>
          <summary className="flex h-8 cursor-pointer list-none items-center rounded-md px-1.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white [&::-webkit-details-marker]:hidden" aria-label={t('lectureSpeed')} title={t('lectureSpeed')}><bdi>{state.rate}×</bdi></summary>
          <div role="group" aria-label={t('lectureSpeed')} className={'absolute bottom-full end-0 z-20 mb-1 grid w-28 grid-cols-2 overflow-auto rounded-lg bg-neutral-900 p-1 shadow-lg ' + (audio ? 'max-h-28' : 'max-h-52')}>{PLAYBACK_RATES.map(rate => <button data-lecture-speed={rate} type="button" key={rate} aria-pressed={state.rate === rate} className="rounded p-2 text-sm hover:bg-white/15 aria-pressed:bg-white/20" onClick={() => { speed(rate); if (speedMenu.current) speedMenu.current.open = false; }}><bdi>{rate}×</bdi></button>)}</div>
        </details>
        <button data-lecture-captions type="button" className="h-8 shrink-0 rounded-md px-1.5 opacity-70 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 aria-pressed:font-bold aria-pressed:opacity-100" aria-label={t('lectureCaptions')} title={t('lectureCaptions')} aria-pressed={subtitleControls.available ? subtitleControls.enabled : state.captions} disabled={!subtitleControls.available && !state.hasCaptions} onClick={captions}>CC</button>
        <button data-lecture-fullscreen type="button" className={iconButton} aria-label={t(state.fullscreen ? 'lectureExitFullscreen' : 'lectureFullscreen')} title={t(state.fullscreen ? 'lectureExitFullscreen' : 'lectureFullscreen')} onClick={() => void fullscreen()}>{state.fullscreen ? <Minimize className="size-[17px]" aria-hidden="true" /> : <Maximize className="size-[17px]" aria-hidden="true" />}</button>
      </div>
      {failed && <p role="alert" className="text-sm leading-relaxed">{t('lectureControlError')}</p>}
    </div>
  </div>;
}
