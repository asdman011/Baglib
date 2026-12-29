'use client';

import React, { useEffect, useId, useState } from 'react';
import { ChevronDown, Play } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { TranslationKey } from '../../translations';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import type { DeckTreeNode, FilteredDeckOrder } from '../../../shared/srs';
import { ChoiceCard } from './ChoiceCard';

export interface FilteredDeckModalProps {
  onClose: () => void;
  onCreated: (deckId: string) => void;
}

const WAYS = [
  { id: 'weakest', label: 'practiceWeakest', hint: 'practiceWeakestHint', search: 'prop:r<0.85', order: 'retrievability_asc' },
  { id: 'missed', label: 'practiceMissed', hint: 'practiceMissedHint', search: 'rated:7:1', order: 'lapses_desc' },
  { id: 'week', label: 'practiceWeek', hint: 'practiceWeekHint', search: 'is:review prop:due<=7', order: 'due' },
] as const satisfies readonly { id: string; label: TranslationKey; hint: TranslationKey; search: string; order: FilteredDeckOrder }[];
type Way = typeof WAYS[number]['id'] | 'tag' | 'own';
const FIELD = 'w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text focus-visible:outline-2 focus-visible:outline-focus';
const tagSearch = (tag: string) => `tag:"${tag.replace(/"/gu, '')}"`;

/** REV-08: a deck that collects cards from the others, chosen in words; the search with its signs is behind "Your own search". */
export const FilteredDeckModal: React.FC<FilteredDeckModalProps> = ({ onClose, onCreated }) => {
  const { t, dir, lang } = useThemeLanguage();
  const group = useId();
  const [way, setWay] = useState<Way>('weakest');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const [own, setOwn] = useState('');
  const [name, setName] = useState('');
  const [limit, setLimit] = useState(100);
  const [order, setOrder] = useState<FilteredDeckOrder>('due');
  const [reschedule, setReschedule] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.knowledgeCards;
    for (const row of WAYS) void api?.countSearch?.(row.search).then(count => { if (alive) setCounts(value => ({ ...value, [row.search]: count })); }, () => {});
    void api?.browse?.({ limit: 1 }).then(found => { const names = found.facets.sciences.filter(row => row.kind === 'tag').map(row => row.label); if (alive) { setTags(names); setTag(names[0] ?? ''); } }, () => {});
    return () => { alive = false; };
  }, []);
  const chosen = WAYS.find(row => row.id === way);
  const search = chosen?.search ?? (way === 'tag' ? tag && tagSearch(tag) : own.trim());
  useEffect(() => {
    if (!search || chosen) return;
    let alive = true;
    const timer = window.setTimeout(() => void window.electronAPI?.knowledgeCards?.countSearch?.(search).then(count => { if (alive) setCounts(value => ({ ...value, [search]: count })); }, () => {}), 200);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [chosen, search]);

  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB');
  const cards = (key: string) => (counts[key] === undefined ? '' : counts[key] === 0 ? t('cardsNone') : t(`reviewCards_${new Intl.PluralRules(lang).select(counts[key])}` as TranslationKey, { count: number(counts[key]) }));
  const start = async () => {
    if (!search || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const label = way === 'own' && name.trim() ? name.trim() : chosen ? t(chosen.label) : way === 'tag' ? tag : t('practiceDeckTitle');
      // The same choice again fills the same deck again, so that they do not pile up.
      const decks = await window.electronAPI.knowledgeCards.deckTree().catch((): DeckTreeNode[] => []);
      const same = decks.find((deck: DeckTreeNode) => deck.kind === 'filtered' && deck.name === label && deck.filterSearch === search);
      const made = await window.electronAPI.knowledgeCards.createFilteredDeck({ ...(same ? { id: same.id } : {}), name: label, filterSearch: search, filterLimit: way === 'own' ? Math.max(1, Math.min(9999, limit || 100)) : 100, filterOrder: way === 'own' ? order : chosen?.order ?? 'due', filterReschedule: reschedule });
      if (same) await window.electronAPI.knowledgeCards.rebuildFilteredDeck(made.id);
      onCreated(made.id);
      onClose();
    } catch { setFailed(true); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={t('practiceDeckTitle')} size="md">
      <form dir={dir} data-filtered-deck-modal className="space-y-4" onSubmit={event => { event.preventDefault(); void start(); }}>
        <p className="text-sm leading-relaxed text-text-muted">{t('practiceDeckHint')}</p>
        <div role="radiogroup" aria-label={t('practiceDeckTitle')} className="space-y-2.5">
          {WAYS.map(row => <ChoiceCard key={row.id} name={group} data-filtered-preset={row.id} checked={way === row.id} onChoose={() => setWay(row.id)} title={t(row.label)} hint={t(row.hint)} end={cards(row.search)} />)}
          {tags.length > 0 && <ChoiceCard name={group} data-filtered-preset="tag" checked={way === 'tag'} onChoose={() => setWay('tag')} title={t('practiceTag')} hint={t('practiceTagHint')} end={way === 'tag' && tag ? cards(tagSearch(tag)) : ''}>
            <select data-filtered-tag aria-label={t('practiceTag')} value={tag} onChange={event => setTag(event.target.value)} className={FIELD}>{tags.map(row => <option key={row} value={row}>{row}</option>)}</select>
          </ChoiceCard>}
          <ChoiceCard name={group} data-filtered-preset="own" checked={way === 'own'} onChoose={() => setWay('own')} title={<span className="inline-flex items-center gap-1.5">{t('practiceOwn')}<ChevronDown className="size-4 text-text-muted" aria-hidden="true" /></span>} hint={t('practiceOwnHint')} end={way === 'own' && search ? cards(search) : ''}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[13px] sm:col-span-2"><span className="text-text-muted">{t('filteredDeckSearch')}</span><input dir="ltr" data-filtered-deck-search value={own} onChange={event => setOwn(event.target.value)} placeholder="is:lapsed source:sunnah" className={`${FIELD} font-mono`} /></label>
              <label className="space-y-1 text-[13px] sm:col-span-2"><span className="text-text-muted">{t('deckFieldName')}</span><input dir="auto" data-filtered-deck-name value={name} onChange={event => setName(event.target.value)} className={FIELD} /></label>
              <label className="space-y-1 text-[13px]"><span className="text-text-muted">{t('filteredDeckLimit')}</span><input type="number" min={1} max={9999} data-filtered-deck-limit value={limit} onChange={event => setLimit(Number(event.target.value))} className={FIELD} /></label>
              <label className="space-y-1 text-[13px]"><span className="text-text-muted">{t('filteredDeckOrder')}</span><select data-filtered-deck-order value={order} onChange={event => setOrder(event.target.value as FilteredDeckOrder)} className={FIELD}>
                <option value="due">{t('filteredDeckOrderDue')}</option><option value="retrievability_asc">{t('filteredDeckOrderRetrievability')}</option><option value="lapses_desc">{t('filteredDeckOrderLapses')}</option><option value="added">{t('filteredDeckOrderAdded')}</option><option value="random">{t('deckNewOrderRandom')}</option>
              </select></label>
            </div>
          </ChoiceCard>
        </div>
        {failed && <p role="alert" className="text-sm text-danger">{t('knowledgeCardFailed')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" role="switch" data-filtered-deck-reschedule checked={reschedule} onChange={event => setReschedule(event.target.checked)} className="size-[18px] accent-[var(--color-primary)]" />{t('practiceReschedule')}</label>
          <Button type="submit" data-filtered-deck-submit loading={busy} disabled={!search || counts[search] === 0} icon={<Play className="size-4 rtl:-scale-x-100" />}>{t('decksStart')}</Button>
        </div>
      </form>
    </Modal>
  );
};
