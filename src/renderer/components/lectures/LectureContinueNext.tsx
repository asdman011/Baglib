'use client';
import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { lectureLength } from './lecture-list';

const INITIAL_SECONDS = 5;
const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function LectureContinueNext({ title, seriesName, duration, autoplay, onNext }: {
  title: string;
  seriesName?: string;
  duration?: number;
  autoplay: boolean;
  onNext: () => void;
}) {
  const { t, lang } = useThemeLanguage();
  const nextCallback = useRef(onNext);
  useEffect(() => { nextCallback.current = onNext; }, [onNext]);
  const [remaining, setRemaining] = useState(INITIAL_SECONDS);
  const [cancelled, setCancelled] = useState(false);
  useEffect(() => {
    if (!autoplay || cancelled) return;
    if (remaining === 0) { nextCallback.current(); return; }
    const timer = setTimeout(() => setRemaining(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [autoplay, cancelled, remaining]);

  const counting = autoplay && !cancelled;
  const formatNumber = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en');
  const announcement = cancelled
    ? t('lectureNextAnnounceCancelled')
    : autoplay
      ? t('lectureNextAnnounceAuto', { title })
      : t('lectureSeriesNext', { title });
  const progressOffset = RING_CIRCUMFERENCE * (1 - Math.max(0, remaining) / INITIAL_SECONDS);

  return (
    <section
      data-lecture-next
      aria-label={t('lectureSeriesNext', { title })}
      className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface-raised px-5 py-4 text-text"
    >
      <span data-lecture-next-announce role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>

      {counting && (
        <div
          data-lecture-next-countdown
          aria-hidden="true"
          className="relative grid size-11 shrink-0 place-items-center"
        >
          <svg viewBox="0 0 44 44" className="size-11 -rotate-90">
            <circle cx="22" cy="22" r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth="3" className="text-border" />
            <circle
              cx="22"
              cy="22"
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={progressOffset}
              className="text-primary-text transition-[stroke-dashoffset] duration-700 ease-linear motion-reduce:transition-none"
            />
          </svg>
          <span className="absolute text-base font-bold tabular-nums text-text">{formatNumber(remaining)}</span>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-xs text-text-muted">
          {seriesName ? t('lectureNextInSeries', { series: seriesName }) : t('lectureNextOne')}
        </p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-base leading-snug">
          <strong dir="auto" className="min-w-0 break-words font-bold text-text">{title}</strong>
          {!!duration && duration > 0 && (
            <span className="shrink-0 text-sm text-text-muted">· {lectureLength(duration, lang)}</span>
          )}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {counting && (
          <button
            data-lecture-next-cancel
            type="button"
            onClick={() => setCancelled(true)}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-text/6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t('lectureNextStayHere')}
          </button>
        )}
        <button
          data-lecture-next-play
          type="button"
          onClick={onNext}
          className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-medium text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <Play className="size-4" aria-hidden="true" />
          <span>{t('lectureNextPlayNow')}</span>
        </button>
      </div>
    </section>
  );
}
