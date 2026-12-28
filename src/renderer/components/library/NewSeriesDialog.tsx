'use client';

import { useMemo, useState } from 'react';
import { Layers } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';
import type { BookItem } from '../../../shared/types/work';
import type { LibrarySeries } from '../../../shared/library-series';
import { byPart, channelSeries, otherParts, sameChannel, seriesName, suggestedSeries } from '../../../shared/series-parts';
import { countedItems } from '../add-material/words';
import { librarySeries } from '../../libs/library-series';

/** A new series: empty, from one book or a few, or from parts BagLib sees in the library (KEY-529). */
export function NewSeriesDialog({ from, books, series, onClose, onMade }: { from: BookItem[]; books: BookItem[]; series: LibrarySeries[]; onClose: () => void; onMade: (id: string) => void }) {
  const { t, lang } = useThemeLanguage();
  const ordered = useMemo(() => [...from].sort(byPart), [from]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const taken = useMemo(() => new Set(series.flatMap(item => item.workIds)), [series]);
  const parts = useMemo(() => {
    const own = new Set(from.map(book => book.id));
    return [...new Map(from.flatMap(book => otherParts(book, books)).filter(book => !own.has(book.id) && !taken.has(book.id)).map(book => [book.id, book])).values()].sort(byPart);
  }, [from, books, taken]);
  // Videos that were added one by one belong together by their channel.
  const channel = useMemo(() => parts.length ? [] : [...new Map(from.flatMap(book => sameChannel(book, books, taken)).filter(book => !from.includes(book)).map(book => [book.id, book])).values()], [parts, from, books, taken]);
  const [name, setName] = useState(!ordered.length ? '' : (channel.length ? ordered[0].author : seriesName(ordered[0].title)).trim().slice(0, 200));
  const channels = useMemo(() => from.length ? [] : channelSeries(books, taken), [from, books, taken]);
  const suggestions = useMemo(() => from.length ? [] : suggestedSeries(books, taken), [from, books, taken]);
  const [withParts, setWithParts] = useState(true);
  const make = async (title: string, items: BookItem[]) => {
    setBusy(true);
    try { onMade((await librarySeries.create(title, [...items].sort(byPart).map(book => book.id))).id); }
    catch { setFailed(true); setBusy(false); }
  };
  const suggestion = (group: { name: string; items: BookItem[] }) => <li key={group.items[0].id}><button type="button" data-new-series-suggestion={group.name} disabled={busy} onClick={() => void make(group.name.slice(0, 200), group.items)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start leading-relaxed hover:bg-primary/10 disabled:opacity-50">
    <Layers className="size-4 shrink-0 text-primary-text" aria-hidden="true" /><span className="min-w-0"><bdi className="block break-words text-sm">{group.name}</bdi><span className="text-xs text-text-muted">{countedItems(t, lang, group.items)}</span></span>
  </button></li>;
  return <Modal open onClose={onClose} title={t('seriesNew')}>
    <div className="space-y-4" data-new-series>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void make(name, withParts ? [...from, ...parts, ...channel] : from); }}>
        <input data-new-series-name autoFocus dir="auto" maxLength={200} value={name} onChange={event => setName(event.target.value)} placeholder={t('lectureSeriesName')} aria-label={t('lectureSeriesName')} className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm leading-relaxed" />
        {ordered.length > 0 && <ul className="space-y-1 text-sm leading-relaxed">{ordered.map(book => <li key={book.id} className="break-words"><bdi>{book.title}</bdi></li>)}</ul>}
        {parts.length > 0 && <label className="flex items-start gap-2 text-sm leading-relaxed"><input data-new-series-parts type="checkbox" className="mt-1.5" checked={withParts} onChange={event => setWithParts(event.target.checked)} /><span>{t('seriesWithParts')}<span className="block text-xs text-text-muted">{parts.map(book => book.title).join(' · ')}</span></span></label>}
        {channel.length > 0 && <label className="flex items-start gap-2 text-sm leading-relaxed"><input data-new-series-channel type="checkbox" className="mt-1.5" checked={withParts} onChange={event => setWithParts(event.target.checked)} /><span>{t('seriesWithChannel', { what: countedItems(t, lang, channel) })}<span className="block text-xs text-text-muted"><bdi>{channel[0].author}</bdi></span></span></label>}
        {failed && <p role="alert" className="text-xs text-danger">{t('lectureSeriesError')}</p>}
        <button type="submit" data-new-series-create disabled={busy || !name.trim()} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-contrast disabled:opacity-50">{t(from.length ? 'seriesCreate' : 'seriesCreateEmpty')}</button>
      </form>
      {channels.length > 0 && <section className="space-y-2 border-t border-border pt-3" data-new-series-channels>
        <h3 className="text-sm font-bold">{t('seriesChannels')}</h3>
        <ul className="max-h-72 space-y-1 overflow-y-auto">{channels.map(suggestion)}</ul>
      </section>}
      {suggestions.length > 0 && <section className="space-y-2 border-t border-border pt-3" data-new-series-suggestions>
        <h3 className="text-sm font-bold">{t('seriesFound')}</h3>
        <ul className="max-h-72 space-y-1 overflow-y-auto">{suggestions.map(suggestion)}</ul>
      </section>}
      <p className="text-xs leading-relaxed text-text-muted">{t('seriesHint')}</p>
    </div>
  </Modal>;
}
