import React, { useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { calendarCells, donutSegments, progressRatio, type ChartPoint } from '../../../shared/statistics-workspace';
import { civilDate, parseCivilDate } from '../../../shared/study-planner';
import { formatCountText } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';

export const CHART_COLORS = ['var(--color-primary-text)', 'var(--color-accent)', 'var(--color-focus)', 'var(--color-text-muted)'];

type TranslateFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

export interface ChartBucket {
  date: string;
  endDate: string;
  value: number;
}

/**
 * Keeps daily bars up to a month (31 days) so each bar stands for one real day,
 * and aggregates longer ranges into at most `maxBuckets` buckets while preserving
 * both start and end dates and exact totals.
 */
export function buildChartBuckets(points: readonly ChartPoint[], dailyThreshold = 31, maxBuckets = 14): ChartBucket[] {
  if (!points.length) return [];
  if (points.length <= dailyThreshold) {
    return points.map(point => ({ date: point.date, endDate: point.date, value: point.value }));
  }
  const size = Math.max(1, Math.ceil(points.length / Math.max(1, maxBuckets)));
  const result: ChartBucket[] = [];
  for (let index = 0; index < points.length; index += size) {
    const slice = points.slice(index, index + size);
    result.push({
      date: slice[0].date,
      endDate: slice[slice.length - 1].date,
      value: slice.reduce((sum, point) => sum + point.value, 0),
    });
  }
  return result;
}

/** Computes a quiet three-line scale (0, mid, max) with whole-number labels >= maxValue. */
export function computeChartScale(maxValue: number): { max: number; ticks: readonly [number, number, number] } {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 2, ticks: [0, 1, 2] };
  }
  const half = maxValue / 2;
  const pow = 10 ** Math.floor(Math.log10(Math.max(half, 1e-6)));
  const multipliers = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  let step = Math.max(1, Math.ceil(half));
  for (const mult of multipliers) {
    const candidate = Math.round(mult * pow);
    if (candidate >= 1 && candidate * 2 >= maxValue) {
      step = candidate;
      break;
    }
  }
  return { max: step * 2, ticks: [0, step, step * 2] };
}

/** Chooses bar indices for date labels below the chart: all days for a week, up to 5 evenly spaced for longer ranges. */
export function pickAxisDateIndices(count: number): number[] {
  if (count <= 0) return [];
  if (count <= 7) return Array.from({ length: count }, (_, index) => index);
  const raw = [
    0,
    Math.round((count - 1) * 0.25),
    Math.round((count - 1) * 0.5),
    Math.round((count - 1) * 0.75),
    count - 1,
  ];
  return [...new Set(raw)].sort((a, b) => a - b);
}

/**
 * Formats a duration in minutes as plain words in hours and minutes
 * (e.g. "6 hours 3 minutes" / "٦ ساعات و٣ دقائق"), using full Arabic plural rules.
 */
export function formatDurationMinutes(totalMinutes: number, lang: 'ar' | 'en', t: TranslateFn): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return t('statisticsDurationMinuteZero');
  }
  if (totalMinutes < 0.5) {
    return t('statisticsDurationLessThanMinute');
  }
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;

  const formatHours = (count: number) =>
    formatCountText(
      count,
      lang,
      {
        ar: {
          zero: t('statisticsDurationHourOther'),
          one: t('statisticsDurationHourOne'),
          two: t('statisticsDurationHourTwo'),
          few: t('statisticsDurationHourFew'),
          many: t('statisticsDurationHourMany'),
          other: t('statisticsDurationHourOther'),
        },
        en: {
          one: t('statisticsDurationHourOne'),
          other: t('statisticsDurationHourOther'),
        },
      },
      { localizeDigits: true }
    );

  const formatMins = (count: number) =>
    formatCountText(
      count,
      lang,
      {
        ar: {
          zero: t('statisticsDurationMinuteZero'),
          one: t('statisticsDurationMinuteOne'),
          two: t('statisticsDurationMinuteTwo'),
          few: t('statisticsDurationMinuteFew'),
          many: t('statisticsDurationMinuteMany'),
          other: t('statisticsDurationMinuteOther'),
        },
        en: {
          zero: t('statisticsDurationMinuteZero'),
          one: t('statisticsDurationMinuteOne'),
          other: t('statisticsDurationMinuteOther'),
        },
      },
      { localizeDigits: true }
    );

  if (hours > 0 && mins > 0) {
    return t('statisticsDurationHoursMinutes', { hours: formatHours(hours), minutes: formatMins(mins) });
  }
  if (hours > 0) return formatHours(hours);
  return formatMins(mins);
}

function useChartFormat() {
  const { lang, dir, t } = useThemeLanguage();
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const integer = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 0 });
  const date = (value: string) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(parseCivilDate(value));
  const shortDate = (value: string, includeYear = false) =>
    new Intl.DateTimeFormat(locale, includeYear ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }).format(parseCivilDate(value));
  const dayLongDate = (value: string, includeYear = false) =>
    new Intl.DateTimeFormat(
      locale,
      includeYear
        ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
        : { weekday: 'long', day: 'numeric', month: 'long' }
    ).format(parseCivilDate(value));
  return { dir, lang, t, number, integer, date, shortDate, dayLongDate };
}

export function SeriesChart({ title, points, unit, kind = 'bar', valueKind }: {
  title: string; points: ChartPoint[]; unit: string; kind?: 'bar' | 'heatmap' | 'area'; valueKind?: 'minutes';
}) {
  const { dir, lang, t, number, integer, date, shortDate, dayLongDate } = useChartFormat();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const isMinutes = valueKind === 'minutes' || unit === t('statisticsMinutesUnit');
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const todayStr = civilDate(new Date());

  const buckets = kind === 'heatmap'
    ? points.slice(-366).map(point => ({ date: point.date, endDate: point.date, value: point.value }))
    : buildChartBuckets(points);
  const cells = calendarCells(buckets, lang === 'ar' ? 6 : 0);
  const rawMax = Math.max(0, ...buckets.map(point => point.value));
  const scale = computeChartScale(rawMax);
  const heatMax = Math.max(1, rawMax);

  const spansYears = points.length > 1 && points[0].date.slice(0, 4) !== points[points.length - 1].date.slice(0, 4);
  const formatValue = (value: number) => (isMinutes ? formatDurationMinutes(value, lang, t) : `${number(value)} ${unit}`);
  const formatBucketRange = (bucket: ChartBucket, longDay = false) => {
    if (bucket.date === bucket.endDate) {
      return longDay ? dayLongDate(bucket.date, spansYears) : date(bucket.date);
    }
    return `${shortDate(bucket.date, spansYears)} – ${shortDate(bucket.endDate, spansYears)}`;
  };
  const formatAxisLabel = (bucket: ChartBucket) => {
    if (bucket.date === bucket.endDate && bucket.endDate === todayStr) {
      return t('plannerToday');
    }
    return shortDate(bucket.date, spansYears && buckets.length > 7);
  };

  const totalLabel = isMinutes ? formatDurationMinutes(total, lang, t) : number(total);
  const summary = points.length
    ? (isMinutes
        ? t('statisticsChartDurationSummary', {
            duration: totalLabel,
            from: date(points[0].date),
            to: date(points[points.length - 1].date),
          })
        : t('statisticsChartSummary', {
            count: number(total),
            unit,
            from: date(points[0].date),
            to: date(points[points.length - 1].date),
          }))
    : t('statisticsEmpty');

  const plotTop = 8;
  const plotBottom = 112;
  const plotHeight = plotBottom - plotTop;
  const areaPoints = buckets.map((point, index) => ({
    x: dir === 'rtl'
      ? 400 - ((index + 0.5) * 400) / Math.max(1, buckets.length)
      : ((index + 0.5) * 400) / Math.max(1, buckets.length),
    y: plotBottom - (Math.max(0, point.value) / scale.max) * plotHeight,
  }));
  const linePath = areaPoints.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');

  const columns = Math.max(1, (cells[cells.length - 1]?.column || 0) + 1);
  const heatWidth = Math.max(120, columns * 14 + 8);
  const activeBucket = activeIndex !== null && activeIndex >= 0 && activeIndex < buckets.length ? buckets[activeIndex] : null;
  const axisIndices = pickAxisDateIndices(buckets.length);

  const tooltipStyle = (): React.CSSProperties => {
    if (activeIndex === null || !buckets.length) return {};
    const pct = ((activeIndex + 0.5) / buckets.length) * 100;
    if (pct < 20) return { insetInlineStart: '0%' };
    if (pct > 80) return { insetInlineEnd: '0%' };
    return {
      insetInlineStart: `${pct}%`,
      transform: dir === 'rtl' ? 'translateX(50%)' : 'translateX(-50%)',
    };
  };

  return <figure className="min-w-0 rounded-2xl border border-border bg-canvas/40 p-4 space-y-3">
    <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-sm font-semibold leading-relaxed">{title}</h3>
      <span data-chart-total className="text-xs font-medium text-primary-text tabular-nums">
        {isMinutes ? totalLabel : t('statisticsTotal', { count: totalLabel })}
      </span>
    </figcaption>
    {kind !== 'heatmap' ? (
      <div className="space-y-1.5" onMouseLeave={() => setActiveIndex(null)}>
        <div className="text-xs text-text-muted leading-none" aria-hidden="true">
          {unit}
        </div>
        <div className="flex items-stretch gap-2">
          <div
            data-chart-scale
            aria-hidden="true"
            className="flex flex-col justify-between items-end shrink-0 w-9 py-1 text-xs leading-none text-text-muted tabular-nums select-none"
          >
            <span>{integer(scale.ticks[2])}</span>
            <span>{integer(scale.ticks[1])}</span>
            <span>{integer(scale.ticks[0])}</span>
          </div>
          <div className="relative flex-1 min-w-0">
            {activeBucket && (
              <div
                role="status"
                data-chart-tooltip
                style={tooltipStyle()}
                className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-medium text-text shadow-md whitespace-nowrap"
              >
                {formatBucketRange(activeBucket, true)} · {formatValue(activeBucket.value)}
              </div>
            )}
            <svg role="img" aria-label={summary} viewBox="0 0 400 120" className="w-full h-36 text-primary-text overflow-visible" preserveAspectRatio="none">
              <title>{summary}</title>
              {[plotTop, plotTop + plotHeight / 2, plotBottom].map((y, index) => (
                <line key={index} x1="0" x2="400" y1={y} y2={y} stroke="var(--color-border)" strokeDasharray={index === 2 ? undefined : '3 4'} />
              ))}
              {kind === 'area' && areaPoints.length > 0 && <>
                <path d={`${linePath} L ${areaPoints[areaPoints.length - 1].x} ${plotBottom} L ${areaPoints[0].x} ${plotBottom} Z`} fill="currentColor" opacity="0.16" />
                <path d={linePath} fill="none" stroke="currentColor" strokeWidth="2.5" />
                {areaPoints.map((point, index) => {
                  const bucket = buckets[index];
                  const label = `${formatBucketRange(bucket, true)} · ${formatValue(bucket.value)}`;
                  const isActive = activeIndex === index;
                  return (
                    <g
                      key={bucket.date}
                      tabIndex={0}
                      role="button"
                      data-chart-bar={bucket.date}
                      aria-label={label}
                      onMouseEnter={() => setActiveIndex(index)}
                      onFocus={() => setActiveIndex(index)}
                      onBlur={() => setActiveIndex(prev => (prev === index ? null : prev))}
                      onKeyDown={event => {
                        if (event.key === 'Escape') setActiveIndex(null);
                      }}
                      className="cursor-pointer outline-none"
                    >
                      <title>{label}</title>
                      <circle cx={point.x} cy={point.y} r="10" fill="transparent" />
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={isActive ? '4.5' : '3'}
                        fill="currentColor"
                        stroke={isActive ? 'var(--color-focus)' : 'none'}
                        strokeWidth={isActive ? '2' : undefined}
                      />
                    </g>
                  );
                })}
              </>}
              {kind === 'bar' && buckets.map((bucket, index) => {
                const slotWidth = 400 / Math.max(1, buckets.length);
                const gap = buckets.length > 20 ? 2.5 : buckets.length > 10 ? 4 : 6;
                const barWidth = Math.max(2, Math.min(44, slotWidth - gap));
                const slotStart = dir === 'rtl' ? 400 - (index + 1) * slotWidth : index * slotWidth;
                const barX = slotStart + (slotWidth - barWidth) / 2;
                const height = bucket.value > 0 ? Math.max(2, (bucket.value / scale.max) * plotHeight) : 0;
                const isActive = activeIndex === index;
                const label = `${formatBucketRange(bucket, true)} · ${formatValue(bucket.value)}`;
                return (
                  <g
                    key={bucket.date}
                    tabIndex={0}
                    role="button"
                    data-chart-bar={bucket.date}
                    aria-label={label}
                    onMouseEnter={() => setActiveIndex(index)}
                    onFocus={() => setActiveIndex(index)}
                    onBlur={() => setActiveIndex(prev => (prev === index ? null : prev))}
                    onKeyDown={event => {
                      if (event.key === 'Escape') setActiveIndex(null);
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <title>{label}</title>
                    <rect x={slotStart} y={0} width={slotWidth} height={120} fill="transparent" />
                    {isActive && (
                      <rect
                        x={Math.max(0, barX - 1.5)}
                        y={plotTop}
                        width={barWidth + 3}
                        height={plotHeight}
                        rx="4"
                        fill="currentColor"
                        opacity="0.1"
                        stroke="var(--color-focus)"
                        strokeWidth="1"
                      />
                    )}
                    {height > 0 && (
                      <rect
                        x={barX}
                        y={plotBottom - height}
                        width={barWidth}
                        height={height}
                        rx="3"
                        fill="currentColor"
                        opacity={isActive ? 1 : 0.78}
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
        {buckets.length > 0 && (
          <div className="flex items-start gap-2">
            <span aria-hidden="true" className="shrink-0 w-9" />
            {buckets.length <= 7 ? (
              <div
                data-chart-axis-dates
                className="flex-1 min-w-0 grid gap-1 text-xs text-text-muted text-center"
                style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}
              >
                {axisIndices.map(index => (
                  <time key={buckets[index].date} dateTime={buckets[index].date} className="truncate">
                    {formatAxisLabel(buckets[index])}
                  </time>
                ))}
              </div>
            ) : (
              <div data-chart-axis-dates className="flex-1 min-w-0 flex justify-between gap-2 text-xs text-text-muted">
                {axisIndices.map(index => (
                  <time key={buckets[index].date} dateTime={buckets[index].date} className="truncate">
                    {formatAxisLabel(buckets[index])}
                  </time>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    ) : (
      <>
        <svg role="img" aria-label={summary} viewBox={`0 0 ${heatWidth} 106`} className="w-full h-32 text-primary-text" preserveAspectRatio="xMidYMid meet">
          <title>{summary}</title>
          {cells.map(point => {
            const column = point.column;
            return <rect key={point.date} x={4 + (dir === 'rtl' ? columns - column - 1 : column) * 14} y={4 + point.row * 14} width="11" height="11" rx="2" fill={point.value ? 'currentColor' : 'var(--color-border)'} opacity={point.value ? 0.3 + point.value / heatMax * 0.7 : 1}><title>{date(point.date)} · {formatValue(point.value)}</title></rect>;
          })}
        </svg>
        {points.length > 0 && <div className="flex justify-between gap-2 text-[11px] text-text-muted"><time>{date(points[0].date)}</time><time>{date(points[points.length - 1].date)}</time></div>}
      </>
    )}
    {kind === 'heatmap' && points.length > 366 && <p className="text-xs text-text-muted">{t('statisticsHeatmapWindow')}</p>}
    <p className="text-xs text-text-muted leading-relaxed">{total ? summary : t('statisticsEmpty')}</p>
    <details className="text-xs text-text-muted">
      <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-focus">{t('statisticsChartDetail')}</summary>
      <ul className="mt-2 max-h-40 overflow-y-auto space-y-1">
        {buckets.map(bucket => (
          <li key={bucket.date}>
            {formatBucketRange(bucket, false)} · {formatValue(bucket.value)}
          </li>
        ))}
      </ul>
    </details>
  </figure>;
}

export function ProgressRing({ title, value, total, detail }: { title: string; value: number; total: number; detail?: string }) {
  const { t, lang, number } = useChartFormat();
  const fraction = progressRatio(value, total);
  const fractionText = t('statisticsFraction', { value: number(value), total: number(total) });
  const summary = `${title} · ${fractionText}`;
  return <figure className="flex min-w-0 items-center gap-4 rounded-2xl border border-border bg-canvas/40 p-4">
    <div className="relative shrink-0 w-24 h-24">
      <svg role="img" aria-label={summary} viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <title>{summary}</title>
        <circle cx="50" cy="50" r="40" fill="none" stroke="var(--color-border)" strokeWidth="8" />
        <circle cx="50" cy="50" r="40" fill="none" stroke="var(--color-primary-text)" strokeWidth="8" strokeLinecap="round" pathLength="100" strokeDasharray={`${fraction * 100} 100`} />
      </svg>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-base font-bold tabular-nums">{new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { style: 'percent', maximumFractionDigits: 0 }).format(fraction)}</span>
    </div>
    <figcaption className="min-w-0 space-y-1 leading-relaxed">
      <h3 className="font-semibold text-sm break-words" dir="auto">{title}</h3>
      <p className="text-sm text-primary-text tabular-nums">{fractionText}</p>
      <p className="text-xs text-text-muted">{detail || (total ? '' : t('statisticsEmpty'))}</p>
    </figcaption>
  </figure>;
}

export function SubjectDonut({ items }: { items: { label: string; value: number }[] }) {
  const { t, number } = useChartFormat();
  const segments = donutSegments(items.map(item => item.value));
  const summary = items.map(item => `${item.label} ${number(item.value)}`).join(' · ') || t('statisticsEmpty');
  return <figure className="rounded-2xl border border-border bg-canvas/40 p-4 space-y-3 min-w-0">
    <figcaption className="text-sm font-semibold">{t('statisticsSubjects')}</figcaption>
    <div className="flex flex-wrap items-center gap-4">
      <svg role="img" aria-label={summary} viewBox="0 0 100 100" className="h-32 w-32 shrink-0 -rotate-90">
        <title>{summary}</title>
        <circle cx="50" cy="50" r="38" fill="none" stroke="var(--color-border)" strokeWidth="16" />
        {segments.map((segment, index) => <circle key={index} cx="50" cy="50" r="38" fill="none" stroke={CHART_COLORS[index % CHART_COLORS.length]} strokeWidth="16" pathLength="100" strokeDasharray={`${segment.fraction * 100} ${100 - segment.fraction * 100}`} strokeDashoffset={-segment.offset * 100} />)}
      </svg>
      <ul className="space-y-2 text-xs flex-1 min-w-0">{items.map((item, index) => <li key={index} className="flex items-start gap-2"><span aria-hidden="true" className="w-2.5 h-2.5 mt-1 rounded-full shrink-0" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} /><bdi className="break-words flex-1">{item.label}</bdi><span className="tabular-nums">{number(item.value)}</span></li>)}</ul>
    </div>
    {!items.length && <p className="text-xs text-text-muted">{t('statisticsEmpty')}</p>}
  </figure>;
}
