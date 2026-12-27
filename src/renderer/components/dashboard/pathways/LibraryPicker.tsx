'use client';
// KEY-853: "From library": covers to tick, several at once. A playlist is one thing here, as it is in the library.

import React, { useMemo, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { AddButton, AddWindow, Hint } from '../../add-material/add-ui';
import { useLibrarySeries } from '../../../libs/library-series';
import { matchesStudyQuery } from '../../../../shared/study-notes';
import { SourceCover } from './SourceCover';
import { authorOf, kindOfBook, type SourceView } from './pathway-sources';
import type { TranslationKey } from '../../../translations';

export interface Picked { workIds: string[]; seriesIds: string[] }
interface Row extends Pick<SourceView, 'key' | 'kind' | 'title' | 'by' | 'cover'> { workId?: string; seriesId?: string; words: string }
const CHIPS: [string, TranslationKey][] = [['all', 'pathwayPickAll'], ['book', 'pathwayPickBooks'], ['lecture', 'pathwayPickLectures'], ['article', 'pathwayPickArticles']];
const FIRST = 60;

export function LibraryPicker({ here, onPick, onBack, onClose, lessons = false, first }: {
  /** Keys of what is in the pathway already: shown with a check, and not offered again. */ here: ReadonlySet<string>;
  onPick: (picked: Picked) => void; onBack: () => void; onClose: () => void;
  /** Shown before the rest. */ first?: ReadonlySet<string>;
  /** For a step: single lessons can be picked, not only their playlist. */ lessons?: boolean;
}) {
  const { t, books, lang } = useWorkspace();
  const { series } = useLibrarySeries(books);
  const [words, setWords] = useState(''), [kind, setKind] = useState('all'), [all, setAll] = useState(false);
  const [ticked, setTicked] = useState<ReadonlyMap<string, Row>>(new Map());
  const box = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => {
    const byId = new Map(books.map(book => [book.id, book])), inSeries = new Set<string>(), found: Row[] = [];
    if (!lessons) for (const group of series) {
      const items = group.workIds.flatMap(id => byId.get(id) ?? []);
      if (!items.length) continue;
      for (const item of items) inSeries.add(item.id);
      found.push({ key: `book:series-${group.id}`, seriesId: group.id, kind: kindOfBook(items[0]), title: group.name, by: '', cover: items.find(item => item.coverImage)?.coverImage, words: [group.name, ...items.map(item => `${item.title} ${item.author}`)].join(' ') });
    }
    for (const book of books) if (!inSeries.has(book.id)) found.push({ key: `book:${book.id}`, workId: book.id, kind: kindOfBook(book), title: book.title, by: authorOf(book), cover: book.coverImage, words: `${book.title} ${book.author ?? ''}` });
    if (first?.size) {
      const early = new Set(first);
      for (const group of series) if (first.has(`book:series-${group.id}`)) for (const id of group.workIds) early.add(`book:${id}`);
      found.sort((a, b) => Number(early.has(b.key)) - Number(early.has(a.key)));
    }
    return found;
  }, [books, series, lessons, first]);
  const shown = rows.filter(row => (kind === 'all' || row.kind === kind) && (!words.trim() || matchesStudyQuery(row.words, words.trim())));
  const toggle = (row: Row) => setTicked(current => { const next = new Map(current); if (!next.delete(row.key)) next.set(row.key, row); return next; });
  const count = ticked.size;
  return <AddWindow title={t('pathwayFromLibrary')} width={860} onBack={onBack} onClose={onClose} initialFocus={box} data-library-picker
    foot={<div className="flex shrink-0 justify-end border-t border-border px-4 py-4 sm:px-7">
      <AddButton big data-pick-add disabled={!count} icon={<Plus className="size-5" aria-hidden="true" />} onClick={() => onPick({ workIds: [...ticked.values()].flatMap(row => row.workId ?? []), seriesIds: [...ticked.values()].flatMap(row => row.seriesId ?? []) })}>
        {count ? t('pathwayPickAdd', { number: count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US') }) : t('pathwaySourceAdd')}</AddButton>
    </div>}>
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="focus-field-shell flex h-12 min-w-0 flex-[1_1_260px] items-center gap-2.5 rounded-xl border border-border-hover bg-surface-raised px-4 focus-within:outline-2 focus-within:outline-focus">
        <Search className="size-5 shrink-0 text-text-muted" aria-hidden="true" />
        <input ref={box} type="search" data-pick-search value={words} onChange={event => setWords(event.target.value)} maxLength={200} dir="auto" aria-label={t('pathwayPickSearch')} placeholder={t('pathwayPickSearch')} className="min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-text-muted" />
      </label>
      {CHIPS.map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id} data-pick-kind={id} onClick={() => setKind(id)}
        className={`min-h-11 cursor-pointer rounded-xl border px-3.5 text-[15px] ${kind === id ? 'border-primary bg-primary font-bold text-primary-contrast' : 'border-border bg-surface-raised font-medium text-text hover:border-border-hover'}`}>{t(label)}</button>)}
    </div>
    {!shown.length && <Hint className="py-8 text-center">{t(rows.length ? 'pathwayPickNothing' : 'pathwayPickEmpty')}</Hint>}
    <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-3.5 gap-y-[18px] pt-2" data-pick-list>
      {shown.slice(0, all ? undefined : FIRST).map(row => {
        const had = here.has(row.key), on = had || ticked.has(row.key), name = row.by ? `${row.title}, ${row.by}` : row.title;
        return <button key={row.key} type="button" aria-pressed={on} aria-label={had ? `${name}. ${t('pathwayPickHere')}` : name} title={had ? t('pathwayPickHere') : name} disabled={had} data-pick={row.key} onClick={() => toggle(row)}
          className={`relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border-[3px] p-1.5 text-center focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-55 ${on ? 'border-primary bg-primary-subtle' : 'border-transparent hover:bg-text/5'}`}>
          <SourceCover view={row} width={100} />
          {row.cover && <span dir="auto" className="line-clamp-2 w-full break-words text-[13px] leading-snug">{row.title}</span>}
          {on && <span className="absolute -end-2 -top-2 grid size-8 place-items-center rounded-full border-2 border-surface bg-primary text-primary-contrast"><Check className="size-4" strokeWidth={3} aria-hidden="true" /></span>}
        </button>;
      })}
    </div>
    {!all && shown.length > FIRST && <AddButton kind="plain" className="self-center" onClick={() => setAll(true)}>{t('pathwayPickMore')}</AddButton>}
  </AddWindow>;
}
