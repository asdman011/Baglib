'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { QuranCommentary, QuranPassage, QuranReaderSource } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { quranResourceName } from '../../../shared/quran-resource-names';
import { commentaryOf, type QuranBook } from './quran-books';
import { QuranRichText } from './QuranRichText';
import { QuranTranslationText } from './QuranTranslationText';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Ayah = QuranPassage['ayahs'][number];
const sideOf = (source: QuranReaderSource) => source.language === 'ar' || source.kind === 'tafsir' && source.language !== 'en' ? 'rtl' : source.language === 'en' ? 'ltr' : 'auto';

/** The book chosen, on one ayah. */
export function QuranBookText({ book, script, surah, ayah, whole = false, t }: { book: QuranBook; script: string; surah: number; ayah: Ayah; /** Not folded: the book is what is being read. */ whole?: boolean; t: Translate }) {
  if (book.kind === 'translation') return ayah.translation ? <div lang={book.source.language} dir={sideOf(book.source)} className="mt-3 text-start text-base leading-loose"><QuranTranslationText translation={ayah.translation} t={t} /></div> : null;
  if (book.kind === 'meanings') return <dl data-quran-book="meanings" className="mt-3 flex flex-wrap gap-2">{ayah.words.filter(word => !word.marker && word.meaning).map(word => <div key={word.position} className="rounded-lg bg-canvas px-2.5 py-1.5 text-center"><dt dir="rtl" lang="ar" className="font-reading text-lg leading-loose">{word.text}</dt><dd dir="auto" className="text-xs leading-relaxed text-muted">{word.meaning}</dd></div>)}</dl>;
  return <Tafsir script={script} book={book} surah={surah} ayah={ayah.number} whole={whole} t={t} />;
}

function Tafsir({ script, book, surah, ayah, whole, t }: { script: string; book: QuranBook; surah: number; ayah: number; whole: boolean; t: Translate }) {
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
  const text = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => { if (text.current) setLong(text.current.scrollHeight > 300); }, [value]);
  return <div ref={box} data-quran-book="tafsir" className="mt-3 min-h-10">
    {value === undefined ? <span aria-hidden="true" className="block space-y-2 pt-2"><span className="block h-3 w-3/4 rounded-full bg-current opacity-10" /><span className="block h-3 w-1/2 rounded-full bg-current opacity-10" /></span>
      : value === null ? <p className="text-sm text-muted">{t('quranNoTafsir')}</p>
        : from < ayah ? <p className="text-sm text-muted">{t('quranExplainedWith', { ayah: from })}</p>
          : <>
            {to > from && <p className="text-xs text-muted">{t('quranTafsirRange', { from, to })}</p>}
            <div ref={text} dir={sideOf(book.source)} lang={book.source.language} className={`space-y-3 break-words font-reading text-lg leading-[2.1] ${long && !open && !whole ? 'max-h-60 overflow-hidden [mask-image:linear-gradient(black_70%,transparent)]' : ''}`}><QuranRichText nodes={value.nodes} /></div>
            {long && !whole && <button type="button" data-quran-book-more aria-expanded={open} onClick={() => setOpen(shown => !shown)} className="mt-1 cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-primary-text hover:bg-canvas">{t(open ? 'quranBookLess' : 'quranBookMore')}</button>}
          </>}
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
