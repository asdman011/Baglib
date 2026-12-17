'use client';
import React, { useEffect, useState } from 'react';
import type { ModestyResult } from '../../../shared/modesty';

/**
 * BagLib's modesty filter on its own video players (KEY-638: local lectures). The video stays blurred until a frame
 * has been checked; while it plays a frame is checked about every 1.5 s and women are covered by patches that move
 * with them; nudity, or a video whose frames cannot be read, stays blurred. Alt+click shows the video, and Alt+click
 * again covers it again. Nothing is changed in the file itself.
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
  void filterStatus().then(s => { if (s.active) void window.electronAPI?.modesty?.warm?.().catch(() => undefined); });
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
  useEffect(() => { warmVideoModesty(); void filterStatus().then(setStatus); }, []);

  useEffect(() => {
    const el = video.current;
    if (!el || audio || !status?.active) return;
    let alive = true, busy = false, unreadable = false, lastCovered = 0;
    const sample = async () => {
      if (!alive || busy || unreadable || el.readyState < 2 || !el.videoWidth) return;
      busy = true;
      try {
        const bytes = await frameBytes(el);
        if (!bytes || !alive) return;
        const result = await window.electronAPI.modesty.checkBytes(bytes, true);
        if (!alive) return;
        const mode: Mode = result.verdict === 'clear' ? 'clear' : result.verdict === 'face' && status.facesOnly && result.boxes.length && result.width ? 'faces' : 'blur';
        // One frame where she is missed does not uncover her: covers stay for HOLD_MS after she was last seen.
        if (mode === 'clear' && Date.now() - lastCovered < HOLD_MS) return;
        if (mode !== 'clear') lastCovered = Date.now();
        setState(previous => ({ ...previous, mode, result }));
      } catch {
        unreadable = true;
        setState(previous => ({ ...previous, mode: 'blur' }));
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
  }, [video, audio, status]);

  const covered = Boolean(status?.active && !audio && !state.shown);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.style.setProperty('filter', covered && (state.mode === 'pending' || state.mode === 'blur') ? `blur(${status?.blurPx ?? 30}px)` : '');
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
