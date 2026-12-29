'use client';
/** KEY-956, PDF-20: reading a whole book has one card with the page, the time left and "Stop". */
import { Square } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { selectPluralCategory } from '../../../shared/count-format';
import type { OcrPageResult } from '../../../shared/types/ocr';
import type { TranslationKey } from '../../translations';

export interface OcrRunProgress { current: number; total: number; words: number; /** Milliseconds, once two pages have been read. */ left?: number | null; stopping?: boolean }

/** The pages this engine has not read yet; all of them when it has read every one. */
export function pagesToRead(total: number, read: ReadonlyMap<number, OcrPageResult>, engine: string): number[] {
  const all = Array.from({ length: total }, (_, index) => index + 1);
  const open = all.filter(page => { const result = read.get(page); return !result?.text || (result.requestedEngine ?? result.engine) !== engine; });
  return open.length ? open : all;
}

/** Reads page after page and hands each over at once, so that stopping, or a crash, loses nothing that was read. */
export async function readPages(pages: number[], read: (page: number) => Promise<OcrPageResult | null>, keep: (page: OcrPageResult) => Promise<void>, on: { stopped: () => boolean; progress: (index: number, words: number, left: number | null) => void; now?: () => number }): Promise<{ read: number; words: number; failed: boolean }> {
  const now = on.now ?? Date.now, started = now();
  let words = 0, done = 0, misses = 0;
  for (let index = 0; index < pages.length && !on.stopped(); index++) {
    on.progress(index, words, index >= 2 ? (now() - started) / index * (pages.length - index) : null);
    const result = await read(pages[index]).catch(() => null);
    // 'fallback_ocr': no engine could read the page, so nothing was read, however it is reported.
    if (!result || (result.engine as string) === 'fallback_ocr') { if (++misses >= 3 && !done) return { read: done, words, failed: true }; continue; }
    misses = 0; done++; words += result.words?.length ?? 0;
    await keep(result);
  }
  return { read: done, words, failed: done === 0 && misses > 0 };
}

const minutesKey = (minutes: number, lang: string): TranslationKey => {
  const form = selectPluralCategory(minutes, lang === 'ar' ? 'ar' : 'en');
  return form === 'one' ? 'ocrLeftOne' : form === 'two' ? 'ocrLeftTwo' : form === 'few' ? 'ocrLeftFew' : form === 'many' ? 'ocrLeftMany' : 'ocrLeftOther';
};

export function OcrRunCard({ progress, onStop }: { progress: OcrRunProgress; onStop?: () => void }) {
  const { t, lang } = useThemeLanguage();
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US').format(value);
  const minutes = progress.left == null ? null : Math.round(progress.left / 60_000);
  return <div data-ocr-run-card className="w-full space-y-3 rounded-xl border border-border bg-surface p-4 text-start">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <p role="status" className="text-sm font-bold text-text">{t('ocrReadingPage', { current: number(progress.current), total: number(progress.total) })}</p>
      {minutes !== null && <p className="text-xs text-text-muted">{minutes < 1 ? t('ocrLeftSoon') : t(minutesKey(minutes, lang), { count: number(minutes) })}</p>}
    </div>
    <div role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.current - 1} aria-label={t('ocrReadingPage', { current: number(progress.current), total: number(progress.total) })} className="h-1.5 overflow-hidden rounded-full bg-border">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round((progress.current - 1) / Math.max(1, progress.total) * 100)}%` }} />
    </div>
    <div className="flex flex-wrap items-center gap-3">
      {onStop && <button type="button" data-ocr-stop disabled={progress.stopping} onClick={onStop} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-medium text-text hover:bg-surface-raised disabled:opacity-60"><Square size={13} aria-hidden="true" />{t(progress.stopping ? 'ocrStopping' : 'ocrStop')}</button>}
      <p className="min-w-32 flex-1 text-xs leading-relaxed text-text-muted">{t('ocrReadKept')}</p>
    </div>
    <p className="text-xs leading-relaxed text-text-muted">{t('ocrRunHint')}</p>
  </div>;
}
