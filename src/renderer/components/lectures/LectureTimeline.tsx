'use client';
/** The line of a lecture: its sections, how far one is, and the notes at their moments. Over a file's picture, and under a video from YouTube (KEY-835). */
import React, { useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { clockTime, type LectureSection } from '../../../shared/lectures';
import { timelineParts } from './lecture-notes';

/** A note on the timeline. */
export interface LecturePin { id: string; seconds: number; text: string }

export interface LectureSpan { start: number | null; end: number | null }

export function LectureTimeline({ sections, duration, now, pins, step, onSeek, onPin, under = false }: {
  sections: LectureSection[]; duration: number; now: number; pins: LecturePin[]; /** Where the pathway step begins and ends in this lecture (KEY-857). */ step?: LectureSpan; onSeek: (seconds: number) => void; onPin: (seconds: number) => void; /** It stands on the page, not over the picture. */ under?: boolean;
}) {
  const { t } = useThemeLanguage();
  const [hover, setHover] = useState<number | null>(null);
  const parts = timelineParts(sections, duration, now);
  const section = (at: number) => sections.findLast(item => item.start <= at)?.title ?? '';
  const place = (at: number) => duration ? Math.max(0, Math.min(100, at / duration * 100)) + '%' : '0%';
  const ends = duration > 0 && step ? [step.start, step.end].filter((at): at is number => at !== null && at > 0 && at < duration) : [];
  return <div className={`relative h-4 rounded ${under && ends.length ? 'mb-5' : ''} has-[input:focus-visible]:ring-2 ${under ? 'has-[input:focus-visible]:ring-focus' : 'has-[input:focus-visible]:ring-white'}`} data-lecture-timeline-wrapper onPointerLeave={() => setHover(null)}>
    <span className="pointer-events-none absolute inset-x-0 top-1 flex gap-[3px]" aria-hidden="true">
      {parts.map((part, index) => <span key={index} data-lecture-part={index} className={`h-[5px] min-w-0 overflow-hidden rounded-[3px] ${under ? 'bg-text/20' : 'bg-white/35'}`} style={{ flex: `${part.length} 1 0` }}><span data-lecture-timeline-played className={`block h-full ${under ? 'bg-success' : 'bg-[#8fd0a8]'}`} style={{ width: part.done * 100 + '%' }} /></span>)}
    </span>
    {ends.map(at => <span key={at} aria-hidden="true" data-lecture-step-mark={at} className="pointer-events-none absolute top-0 h-4" style={{ left: place(at) }}>
      <span className={`absolute -start-[1.5px] top-0 h-4 w-[3px] rounded-sm ${under ? 'bg-text' : 'bg-white'}`} />
      <span className={`absolute -translate-x-1/2 text-[13px] font-bold leading-none ${under ? 'top-full mt-1 text-text' : 'bottom-full mb-1.5 text-white'}`}>{clockTime(at)}</span></span>)}
    <input data-lecture-timeline type="range" min={0} max={duration || 0} step={0.1} value={now} disabled={!duration} aria-label={t('lectureSeek')} aria-valuetext={clockTime(now) + ' / ' + clockTime(duration)}
      className="absolute inset-0 m-0 h-4 w-full cursor-pointer opacity-0"
      onChange={event => onSeek(Number(event.target.value))} onPointerMove={event => { const bounds = event.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(1, (event.clientX - bounds.x) / bounds.width)) * duration); }} />
    {duration > 0 && pins.map(pin => <button key={pin.id} type="button" data-lecture-pin={pin.seconds} title={pin.text} aria-label={`${clockTime(pin.seconds)} ${pin.text}`} onClick={() => onPin(pin.seconds)} onPointerEnter={() => setHover(null)}
      className={`absolute top-0 -ms-[6px] size-[13px] rounded-full bg-[#f0c33c] hover:scale-125 focus-visible:outline-2 ${under ? 'shadow-[0_0_0_2px_var(--color-canvas)] focus-visible:outline-focus' : 'shadow-[0_0_0_2px_#0f181c] focus-visible:outline-white'}`} style={{ left: place(pin.seconds) }} />)}
    {/* Under YouTube's player it opens downwards: nothing may stand over that player. */}
    {hover !== null && <output data-lecture-hover-time className={`pointer-events-none absolute z-10 max-w-[60%] -translate-x-1/2 truncate rounded bg-black/90 px-2 py-0.5 text-[13px] text-white ${under ? 'top-full' : 'bottom-full mb-1'}`} style={{ left: `clamp(2rem, ${place(hover)}, calc(100% - 2rem))` }}>{clockTime(hover)}{section(hover) && <> · <bdi>{section(hover)}</bdi></>}</output>}
  </div>;
}
