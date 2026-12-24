'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuranAyahAudio } from '../../../shared/types/quran';
import { moveRecited, nextRecited, orderedRange, parseReciteHabits, QURAN_RECITE_SETTING, reciteRange, type ReciteAyah, type ReciteHabits, type ReciteKind, type RecitePlace, type RecitePlan } from '../../../shared/quran-recite';

export interface QuranAudioState { surah: number; ayah: number; isPlaying: boolean; activeWordIndex: number | null; reciterId: string }
/** What was asked for; a new key asks again, for the same ayah too. */
export interface ReciteRequest extends ReciteAyah { key: number; word?: number; kind?: ReciteKind; /** Open the choice of a range first. */ choose?: boolean }

/** Plays what was chosen, ayah after ayah, repeats it as asked, and stops at its end. */
export function useRecitation({ request, reciter, counts, onAyah, onState }: {
  request: ReciteRequest; reciter: string; counts: readonly { number: number; count: number }[];
  onAyah: (surah: number, ayah: number) => void; onState: (state: QuranAudioState | null) => void;
}) {
  const [habits, setHabits] = useState<ReciteHabits>(() => parseReciteHabits(null));
  const begin = useCallback((asked: ReciteRequest, kept: ReciteHabits): RecitePlan => {
    const kind = asked.kind === 'range' ? 'range' : asked.kind ?? kept.kind, at = { surah: asked.surah, ayah: asked.ayah };
    // A range begins with this ayah and is finished by the reader.
    return { kind, ...(kind === 'range' ? { from: at, to: at } : reciteRange(kind, at, counts)), each: kept.each, times: kept.times };
  }, [counts]);
  const [now, setNow] = useState<{ plan: RecitePlan; at: RecitePlace }>(() => ({ plan: begin(request, habits), at: { surah: request.surah, ayah: request.ayah, round: 1 } }));
  const [isPlaying, setIsPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [offline, setOffline] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const playing = useRef<Promise<void> | null>(null);
  const sequence = useRef(0);
  const gap = useRef<ReturnType<typeof setTimeout> | null>(null);
  const segments = useRef<QuranAyahAudio['segments']>([]);
  const startWord = useRef<number | null>(request.word ?? 1);
  const live = useRef({ now, habits, volume, reciter, counts, onAyah, onState });
  useEffect(() => { live.current = { now, habits, volume, reciter, counts, onAyah, onState }; });
  const ready = useRef(false);

  // How it was repeated last time is kept; it is read before the first ayah is played.
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.resolve(window.electronAPI?.settings?.get(QURAN_RECITE_SETTING)).catch(() => null).then(value => {
      if (!alive) return;
      const saved = parseReciteHabits(value);
      setHabits(saved); setNow(before => ({ ...before, plan: begin(request, saved) })); setKept(true); ready.current = true;
    });
    return () => { alive = false; };
    // Once: later requests use what is already known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const keep = useCallback((part: Partial<ReciteHabits>) => setHabits(before => { const next = parseReciteHabits({ ...before, ...part }); queueMicrotask(() => { void window.electronAPI?.settings?.set(QURAN_RECITE_SETTING, next).catch(() => {}); }); return next; }), []);

  const tell = useCallback((on: boolean, word: number | null) => { const { now: { at }, reciter: id, onState: say } = live.current; say({ surah: at.surah, ayah: at.ayah, isPlaying: on, activeWordIndex: word, reciterId: id }); }, []);
  const play = useCallback(async () => {
    if (document.documentElement.dataset.studyPaused === 'true' || !audio.current) return;
    if ('speechSynthesis' in window && window.speechSynthesis.speaking) window.speechSynthesis.cancel();
    try { playing.current = audio.current.play(); await playing.current; } catch (error) { if ((error as Error)?.name !== 'AbortError') setFailed(true); } finally { playing.current = null; }
  }, []);
  const pause = useCallback(async () => {
    if (gap.current) { clearTimeout(gap.current); gap.current = null; }
    try { await playing.current; } catch { /* it never began */ }
    audio.current?.pause();
  }, []);
  const go = useCallback((at: RecitePlace, plan?: RecitePlan) => {
    const before = live.current.now.at;
    setEnded(false);
    setNow(current => ({ plan: plan ?? current.plan, at }));
    if (before.surah === at.surah && before.ayah === at.ayah) { if (audio.current) audio.current.currentTime = 0; void play(); } else live.current.onAyah(at.surah, at.ayah);
  }, [play]);

  useEffect(() => {
    const element = new Audio();
    audio.current = element;
    const progress = () => {
      setTime(element.currentTime);
      const at = element.currentTime * 1000, segment = segments.current.find(item => at >= item[2] && at < item[3]);
      tell(!element.paused, segment && Number.isInteger(segment[1]) && segment[1] > 0 ? segment[1] : null);
    };
    const loaded = () => setDuration(element.duration || 0);
    const played = () => { setIsPlaying(true); setWaiting(false); setFailed(false); };
    const paused = () => { setIsPlaying(false); tell(false, null); };
    const finished = () => {
      setIsPlaying(false);
      const { now: { plan, at }, counts: all, habits: { gap: seconds } } = live.current, next = nextRecited(plan, at, all);
      if (!next) { setEnded(true); tell(false, null); return; }
      if (!seconds) { go(next); return; }
      setWaiting(true);
      gap.current = setTimeout(() => { setWaiting(false); go(next); }, seconds * 1000);
    };
    const broken = () => { if (element.getAttribute('src')) setFailed(true); };
    const all = { timeupdate: progress, loadedmetadata: loaded, play: played, pause: paused, ended: finished, error: broken };
    for (const [name, listener] of Object.entries(all)) element.addEventListener(name, listener);
    const studyPause = () => void pause();
    window.addEventListener('baglib:study-pause', studyPause);
    return () => {
      window.removeEventListener('baglib:study-pause', studyPause);
      for (const [name, listener] of Object.entries(all)) element.removeEventListener(name, listener);
      element.pause(); element.removeAttribute('src'); element.load();
      audio.current = null;
      if (gap.current) clearTimeout(gap.current);
      live.current.onState(null);
    };
  }, [go, pause, tell]);

  // Another ayah, a word of it or a range was asked for from outside.
  const asked = useRef(request.key);
  useEffect(() => {
    if (asked.current === request.key) return;
    asked.current = request.key;
    startWord.current = request.word ?? 1;
    const timer = setTimeout(() => { setEnded(false); setNow({ plan: begin(request, live.current.habits), at: { surah: request.surah, ayah: request.ayah, round: 1 } }); }, 0);
    return () => clearTimeout(timer);
  }, [request, begin]);

  const { surah, ayah } = now.at;
  useEffect(() => {
    if (!kept || !reciter) return;
    const mine = ++sequence.current;
    const timer = setTimeout(() => void (async () => {
      try {
        if (gap.current) { clearTimeout(gap.current); gap.current = null; }
        const result = await window.electronAPI.quran.recitationAudio({ pack: reciter, surah, ayah });
        if (mine !== sequence.current) return;
        if (!result.ok) throw new Error(result.error);
        segments.current = result.data.segments ?? [];
        setOffline(Boolean(result.data.cached)); setFailed(false);
        if (!result.data.cached) void window.electronAPI.quran.cacheAudio?.({ pack: reciter, surah, ayah, audioUrl: result.data.audioUrl });
        const element = audio.current;
        if (!element) return;
        try { await playing.current; } catch { /* the one before */ }
        if (mine !== sequence.current) return;
        element.pause();
        const source = result.data.localUrl || result.data.audioUrl;
        if (element.src !== source) element.src = source;
        element.playbackRate = live.current.habits.speed; element.volume = live.current.volume;
        const word = startWord.current;
        startWord.current = null;
        // Segments hold [fromWord, toWord, startMs, endMs]; without them the ayah starts from its beginning.
        if (word !== null) { const segment = word > 1 ? segments.current.find(item => item[1] >= word) : undefined; element.currentTime = segment ? segment[2] / 1000 : 0; }
        await play();
      } catch { if (mine === sequence.current) { setIsPlaying(false); setFailed(true); } }
    })(), 0);
    return () => { clearTimeout(timer); };
  }, [kept, reciter, surah, ayah, request.key, play]);

  const at = { surah, ayah };
  const setPlan = (plan: RecitePlan) => setNow(before => ({ plan, at: { ...before.at, round: 1 } }));
  return {
    plan: now.plan, at: now.at, habits, isPlaying, waiting, ended, failed, time, duration, volume, offline,
    toggle: () => { if (!audio.current) return; if (ended) { go({ ...now.plan.from, round: 1 }); return; } if (audio.current.paused) void play(); else void pause(); },
    move: (by: 1 | -1) => { const next = moveRecited(now.plan, now.at, by, counts); if (next) { startWord.current = 1; go(next.at, next.plan); } },
    canMove: (by: 1 | -1) => moveRecited(now.plan, now.at, by, counts) !== null,
    choose: (kind: Exclude<ReciteKind, 'range'>) => { keep({ kind }); setPlan({ ...now.plan, kind, ...reciteRange(kind, at, counts) }); },
    range: (from: ReciteAyah, to: ReciteAyah) => { const range = orderedRange(from, to, counts), plan: RecitePlan = { ...now.plan, kind: 'range', ...range }; startWord.current = 1; go({ ...range.from, round: 1 }, plan); },
    repeat: (part: Partial<Pick<RecitePlan, 'each' | 'times'>>) => { keep(part); setPlan({ ...now.plan, ...part }); },
    seek: (seconds: number) => { setTime(seconds); if (audio.current) audio.current.currentTime = seconds; },
    setSpeed: (speed: number) => { keep({ speed }); if (audio.current) audio.current.playbackRate = speed; },
    setGap: (seconds: number) => keep({ gap: seconds }),
    setVolume: (value: number) => { setVolume(value); if (audio.current) audio.current.volume = value; },
    pause,
  };
}
