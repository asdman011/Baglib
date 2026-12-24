'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { QuranCommentary, QuranPassage, QuranReaderSource } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { isGharibBook } from '../../../shared/quran-gharib';
import { quranResourceName } from '../../../shared/quran-resource-names';
import { commentaryOf, type QuranBook } from './quran-books';
import { QuranRichText } from './QuranRichText';
import { QuranTranslationText } from './QuranTranslationText';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Ayah = QuranPassage['ayahs'][number];
const sideOf = (source: QuranReaderSource) => source.language === 'ar' || source.kind === 'tafsir' && source.language !== 'en' ? 'rtl' : source.language === 'en' ? 'ltr' : 'auto';

/** The book chosen, on one ayah: two lines of it, or all of it. */
export function QuranBookText({ book, script, surah, ayah, whole = false, onWhole, t }: { book: QuranBook; script: string; surah: number; ayah: Ayah; /** Every ayah's text is shown whole. */ whole?: boolean; onWhole: (whole: boolean) => void; t: Translate }) {
  if (book.kind === 'translation') return ayah.translation ? <Folded whole={whole} onWhole={onWhole} t={t}><div lang={book.source.language} dir={sideOf(book.source)} className="text-start text-base leading-loose"><QuranTranslationText translation={ayah.translation} t={t} /></div></Folded> : null;
  if (book.kind === 'meanings') return <Folded whole={whole} onWhole={onWhole} t={t}><dl data-quran-book="meanings" className="flex flex-wrap gap-2">{ayah.words.filter(word => !word.marker && word.meaning).map(word => <div key={word.position} className="rounded-lg bg-canvas px-2.5 py-1.5 text-center"><dt dir="rtl" lang="ar" className="font-reading text-lg leading-loose">{word.text}</dt><dd dir="auto" className="text-xs leading-relaxed text-muted">{word.meaning}</dd></div>)}</dl></Folded>;
  return <Tafsir script={script} book={book} surah={surah} ayah={ayah.number} whole={whole} onWhole={onWhole} t={t} />;
}

/** Two lines, then "Show more" for this ayah and "Always expand" for all of them. */
function Folded({ whole, onWhole, children, t }: { whole: boolean; onWhole: (whole: boolean) => void; children: React.ReactNode; t: Translate }) {
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // How high two lines are, and whether there is more; both follow the text's own size, language and width.
  const [fold, setFold] = useState<{ height: number; long: boolean } | null>(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => {
      const first = element.firstElementChild as HTMLElement | null, line = [...element.querySelectorAll<HTMLElement>('p,div')].find(node => node.textContent?.trim() && !node.querySelector('p,div')) ?? first;
      const style = line ? getComputedStyle(line) : null, height = Math.ceil((parseFloat(style?.lineHeight ?? '') || parseFloat(style?.fontSize ?? '16') * 1.8) * 2) + 2;
      setFold(before => { const next = { height, long: element.scrollHeight > height + 4 }; return before && before.height === next.height && before.long === next.long ? before : next; });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element); if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [children]);
  const folded = Boolean(fold?.long && !open && !whole);
  return <div className="mt-2" data-quran-book-folded={folded || undefined}>
    <div ref={body} className={folded || !fold ? 'overflow-hidden' : ''} style={{ maxHeight: folded || !fold ? fold?.height ?? 72 : undefined }}>{children}</div>
    {fold?.long && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {!whole && <button type="button" data-quran-book-more aria-expanded={open} onClick={() => setOpen(shown => !shown)} className="cursor-pointer rounded-md py-0.5 text-xs font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">{t(open ? 'quranBookLess' : 'quranBookMore')}</button>}
      <button type="button" data-quran-book-always aria-pressed={whole} onClick={() => { setOpen(false); onWhole(!whole); }} className="cursor-pointer rounded-md py-0.5 text-[10px] leading-relaxed text-muted hover:text-main hover:underline focus-visible:outline-2 focus-visible:outline-focus">{t(whole ? 'quranBookAlwaysFold' : 'quranBookAlwaysOpen')}</button>
    </div>}
  </div>;
}

function Tafsir({ script, book, surah, ayah, whole, onWhole, t }: { script: string; book: QuranBook; surah: number; ayah: number; whole: boolean; onWhole: (whole: boolean) => void; t: Translate }) {
  const box = useRef<HTMLDivElement>(null);
  const key = `${script}:${book.key}:${surah}:${ayah}`;
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  const [loaded, setLoaded] = useState<{ key: string; value: QuranCommentary | null } | null>(null);
  useEffect(() => {
    if (near || !box.current) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); }, { rootMargin: '600px 0px' });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let alive = true;
    void commentaryOf({ script, pack: book.source.id, surah, ayah }).then(value => { if (alive) setLoaded({ key, value }); });
    return () => { alive = false; };
  }, [near, key, script, book.source.id, surah, ayah]);
  const value = loaded?.key === key ? loaded.value : undefined;
  // Some tafsirs explain several ayahs together; the words stand under the first of them.
  const from = Number(value?.from.split(':').at(-1)), to = Number(value?.to.split(':').at(-1));
  const nodes = value?.nodes;
  const text = useMemo(() => nodes && <div dir={sideOf(book.source)} lang={book.source.language} className="space-y-3 break-words font-reading text-lg leading-[2.1]"><QuranRichText nodes={nodes} /></div>, [nodes, book.source]);
  // A book of gharib says nothing on many ayahs, and that is not worth a line under each.
  if (value === null && isGharibBook(book.source.resourceId)) return null;
  return <div ref={box} data-quran-book="tafsir" className="mt-3 min-h-10">
    {value === undefined ? <span aria-hidden="true" className="block space-y-2 pt-2"><span className="block h-3 w-3/4 rounded-full bg-current opacity-10" /><span className="block h-3 w-1/2 rounded-full bg-current opacity-10" /></span>
      : value === null ? <p className="text-sm text-muted">{t('quranNoTafsir')}</p>
        : from < ayah ? <p className="text-sm text-muted">{t('quranExplainedWith', { ayah: from })}</p>
          : <>{to > from && <p className="text-xs text-muted">{t('quranTafsirRange', { from, to })}</p>}<Folded whole={whole} onWhole={onWhole} t={t}>{text}</Folded></>}
  </div>;
}

export function QuranBookPicker({ books, value, onChange, onMore, none, lang, t }: { books: readonly QuranBook[]; value: string; onChange: (key: string) => void; onMore: () => void; /** Offer to show no book at all. */ none: boolean; lang: 'ar' | 'en'; t: Translate }) {
  const groups = [['tafsir', 'quranBooksTafsir'], ['translation', 'quranBooksTranslation'], ['meanings', 'quranBooksMeanings']] as const;
  return <select data-quran-book-picker aria-label={t('quranBookChoice')} title={t('quranBookChoice')} value={value} onChange={event => { if (event.target.value === 'more') onMore(); else onChange(event.target.value); }} className="min-w-0 max-w-64 rounded-full border border-subtle bg-canvas px-3 py-1.5">
    {none && <option value="none">{t('quranBookNone')}</option>}
    {groups.map(([kind, label]) => books.some(book => book.kind === kind) && <optgroup key={kind} label={t(label)}>{books.filter(book => book.kind === kind).map(book => <option key={book.key} value={book.key}>{quranResourceName(book.source, lang)}</option>)}</optgroup>)}
    <option value="more">{t('quranBookGet')}</option>
  </select>;
}
