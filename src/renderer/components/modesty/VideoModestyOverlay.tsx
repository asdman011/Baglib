'use client';
import React, { useEffect, useState } from 'react';
import type { ModestyResult } from '../../../shared/modesty';

/**
 * BagLib's modesty filter on its own video players (KEY-638: local lectures). KEY-732: the lecture plays at once;
 * the filter starts in the background and its covers appear as soon as a frame has been checked. While it plays a
 * frame is checked about every 1.5 s and women are covered by patches that move with them; nudity blurs the whole
 * picture. The filter is an add-on: when it is missing, off for lectures, fails or cannot read the video, the lecture
 * simply plays. Alt+click shows the video, and Alt+click again covers it again. Nothing is changed in the file itself.
 */
type Mode = 'pending' | 'clear' | 'faces' | 'blur';
const EVERY_MS = 1500;
const FRAME_SIDE = 640;
const HOLD_MS = 3000;

let asked: Promise<{ active: boolean; facesOnly: boolean; blurPx: number }> | null = null;
const filterStatus = () => asked ??= (window.electronAPI?.modesty?.status?.() ?? Promise.reject(Error('no-api')))
  .then(s => ({ active: s.active, facesOnly: s.settings.facesOnly, blurPx: s.settings.blurAmount }), () => ({ active: false, facesOnly: true, blurPx: 30 }));

/**
 * KEY-731: loading the filter's models takes several seconds the first time, and a lecture stayed blurred all that
 * time. The Lectures screen calls this when it opens, so the models are usually ready before a lecture is chosen.
 */
export function warmVideoModesty(): void {
  void Promise.all([filterStatus(), readLectureBlur()]).then(([s, on]) => {
    if (s.active && (lectureBlur ?? on)) void Promise.resolve(window.electronAPI?.modesty?.warm?.()).catch(() => undefined);
  }).catch(() => undefined);
}

/** KEY-732: the Lectures ⋯ menu's switch for the filter on lectures, kept in settings; on unless turned off. */
export const LECTURE_MODESTY_KEY = 'modesty.lectures.v1';
let lectureBlur: boolean | null = null;
const lectureBlurListeners = new Set<(on: boolean) => void>();
let lectureBlurRead: Promise<boolean> | null = null;
const readLectureBlur = () => lectureBlurRead ??= Promise.resolve(window.electronAPI?.settings?.get?.(LECTURE_MODESTY_KEY, { enabled: true }))
  .then(v => (lectureBlur = !(v && typeof v === 'object' && (v as { enabled?: unknown }).enabled === false)), () => (lectureBlur = true));

export function setLectureBlur(on: boolean): void {
  lectureBlur = on;
  for (const listener of lectureBlurListeners) listener(on);
  void Promise.resolve(window.electronAPI?.settings?.set?.(LECTURE_MODESTY_KEY, { enabled: on })).catch(() => undefined);
  if (on) warmVideoModesty();
}

/** Whether the filter can run here at all, and whether it is on for lectures. */
export function useLectureBlur(): { available: boolean; on: boolean } {
  const [available, setAvailable] = useState(false);
  const [on, setOn] = useState(lectureBlur ?? true);
  useEffect(() => {
    let alive = true;
    void filterStatus().then(s => { if (alive) setAvailable(s.active); });
    void readLectureBlur().then(v => { if (alive) setOn(lectureBlur ?? v); });
    lectureBlurListeners.add(setOn);
    return () => { alive = false; lectureBlurListeners.delete(setOn); };
  }, []);
  return { available, on };
}

async function frameBytes(video: HTMLVideoElement): Promise<Uint8Array | null> {
  const scale = Math.min(1, FRAME_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85)); // throws when unreadable
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

export function VideoModestyOverlay({ video, audio = false }: { video: React.RefObject<HTMLVideoElement | null>; audio?: boolean }) {
  const [status, setStatus] = useState<{ active: boolean; facesOnly: boolean; blurPx: number } | null>(null);
  const [state, setState] = useState<{ mode: Mode; result?: ModestyResult; shown: boolean }>({ mode: 'pending', shown: false });
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const { on } = useLectureBlur();
  useEffect(() => { warmVideoModesty(); void filterStatus().then(setStatus); }, []);

  useEffect(() => {
    const el = video.current;
    const check = window.electronAPI?.modesty?.checkBytes;
    if (!el || audio || !status?.active || !on || !check) return;
    let alive = true, busy = false, unreadable = false, lastCovered = 0;
    const sample = async () => {
      if (!alive || busy || unreadable || el.readyState < 2 || !el.videoWidth) return;
      busy = true;
      try {
        const bytes = await frameBytes(el);
        if (!bytes || !alive) return;
        const result = await check(bytes, true);
        // The filter could not check this frame (missing, starting over, failed): the lecture keeps playing as it is.
        if (!alive || !result || result.verdict === 'error') return;
        const mode: Mode = result.verdict === 'clear' ? 'clear' : result.verdict === 'face' && status.facesOnly && result.boxes.length && result.width ? 'faces' : 'blur';
        // One frame where she is missed does not uncover her: covers stay for HOLD_MS after she was last seen.
        if (mode === 'clear' && Date.now() - lastCovered < HOLD_MS) return;
        if (mode !== 'clear') lastCovered = Date.now();
        setState(previous => ({ ...previous, mode, result }));
      } catch {
        // Frames this player cannot read are not checked; the lecture plays uncovered rather than stuck.
        unreadable = true;
      } finally { busy = false; }
    };
    const onSource = () => { unreadable = false; lastCovered = 0; setState({ mode: 'pending', shown: false }); };
    const events = ['loadeddata', 'seeked', 'play'] as const;
    for (const type of events) el.addEventListener(type, sample);
    el.addEventListener('emptied', onSource);
    const timer = setInterval(() => { if (!el.paused) void sample(); }, EVERY_MS);
    const resize = new ResizeObserver(() => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.clientWidth, height: el.clientHeight }));
    resize.observe(el);
    // Alt+click shows the video, and Alt+click again covers it again.
    const toggle = (event: MouseEvent) => {
      if (!event.altKey) return;
      event.preventDefault(); event.stopPropagation();
      setState(previous => ({ ...previous, shown: !previous.shown }));
    };
    el.addEventListener('click', toggle, true);
    void sample();
    return () => {
      alive = false;
      for (const type of events) el.removeEventListener(type, sample);
      el.removeEventListener('emptied', onSource);
      el.removeEventListener('click', toggle, true);
      clearInterval(timer); resize.disconnect();
    };
  }, [video, audio, status, on]);

  const covered = Boolean(status?.active && on && !audio && !state.shown);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.style.setProperty('filter', covered && state.mode === 'blur' ? `blur(${status?.blurPx ?? 30}px)` : '');
    el.setAttribute('data-modesty', state.shown ? 'shown' : state.mode);
    return () => { el.style.removeProperty('filter'); };
  }, [video, covered, state.mode, state.shown, status?.blurPx]);

  const r = state.result;
  if (!covered || state.mode !== 'faces' || !box || !r?.width || !r.height) return null;
  // Where the picture is drawn inside the player (it keeps its shape, with bars on the sides).
  const scale = Math.min(box.width / r.width, box.height / r.height);
  const left = box.left + (box.width - r.width * scale) / 2, top = box.top + (box.height - r.height * scale) / 2;
  return (
    <div data-video-modesty-layer aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: 1 }}>
      {r.boxes.map((b, i) => (
        <div key={i} data-video-modesty-patch style={{
          position: 'absolute', left: left + b.x * scale, top: top + b.y * scale, width: b.w * scale, height: b.h * scale, borderRadius: '22%',
          backdropFilter: `blur(${status?.blurPx ?? 30}px)`, WebkitBackdropFilter: `blur(${status?.blurPx ?? 30}px)`, background: 'rgba(128,128,128,.25)', transition: 'all .4s ease',
        }} />
      ))}
    </div>
  );
}
