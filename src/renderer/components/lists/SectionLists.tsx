'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { NotesRoot } from '../../../shared/notes-tree';
import { sectionListKinds } from '../../../shared/notes-tree';
import { matchListName, type PersonalList, type PersonalListItem } from '../../../shared/personal-lists';
import { matchesStudyQuery } from '../../../shared/study-notes';
import { personalLists } from '../../libs/personal-lists';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { AddToListButton, createListWith, KIND_ICON, listName } from './PersonalListControls';

/**
 * KEY-817: the Lists folder of a section in the notes log. Quran, Sunnah, Library, Poetry and Lectures each have one, with the
 * same lists as everywhere else and only the section's own items in them.
 */
export function SectionLists({ root, list: chosen, lists, title, onBack }: { root: NotesRoot; /** One list, or all of them. */ list: string | null; lists: readonly PersonalList[]; title: string; onBack: () => void }) {
  const { t, dir, lang } = useThemeLanguage();
  const { linkHandlers } = useOpenStudyLink();
  const kinds = sectionListKinds(root);
  const [items, setItems] = useState<Record<string, PersonalListItem[]> | null>(null);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const shown = useMemo(() => lists.filter(list => chosen ? list.id === chosen : kinds.some(kind => list.counts[kind]) || list.kind === 'custom'), [lists, chosen, kinds]);
  useEffect(() => {
    let alive = true;
    void Promise.all(shown.map(async list => [list.id, (await personalLists.items(list.id)).filter(item => kinds.includes(item.itemKind))] as const)).then(all => { if (alive) { setItems(Object.fromEntries(all)); setFailed(false); } }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [shown, kinds]);
  const holders = useMemo(() => { const found = new Map<string, string[]>(); for (const [id, held] of Object.entries(items ?? {})) for (const item of held) found.set(item.itemRef, [...found.get(item.itemRef) ?? [], id]); return found; }, [items]);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
  const wanted = query.trim();
  return <section dir={dir} data-section-lists={root} data-section-list={chosen ?? undefined} aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
    <header className="flex flex-wrap items-center gap-2 border-b border-subtle bg-surface p-3"><button type="button" onClick={onBack} className="cursor-pointer rounded-lg px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-main lg:hidden">{t('bayanBack')}</button>
      <h2 dir="auto" className="min-w-0 flex-1 truncate font-bold">{title}</h2>
      <label className="flex min-w-40 items-center gap-2 rounded-xl border border-subtle bg-canvas px-3 py-1.5 text-xs"><Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" /><input type="search" data-section-lists-search dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('listsSearch')} aria-label={t('listsSearch')} className="min-w-0 flex-1 bg-transparent outline-none" /></label>
      <button type="button" data-section-list-new onClick={() => createListWith(null)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-subtle px-2.5 py-1.5 text-xs font-semibold hover:bg-canvas"><Plus className="size-3.5" aria-hidden="true" />{t('listsNew')}</button></header>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
      {failed && <p role="alert" className="text-sm text-danger">{t('listsActionFailed')}</p>}
      {items && shown.map(list => {
        const held = (items[list.id] ?? []).filter(item => !wanted || matchListName(list, wanted) || matchesStudyQuery(item.label, wanted));
        if (wanted && !held.length) return null;
        return <div key={list.id} data-section-list-group={list.id} className="rounded-2xl border border-subtle bg-surface p-2"><h3 className="flex items-baseline gap-2 px-2 py-1 text-sm font-bold"><span dir="auto" className="min-w-0 truncate">{listName(list, t)}</span><span className="text-xs font-normal tabular-nums text-muted">{number(held.length)}</span></h3>
          {held.length ? <ul>{held.map(item => { const Icon = KIND_ICON[item.itemKind]; return <li key={item.id} data-section-list-item={item.itemRef} className="group flex items-center gap-1 rounded-xl hover:bg-canvas focus-within:bg-canvas">
            <button type="button" {...linkHandlers(item.itemRef)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-start text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-focus"><Icon className="size-4 shrink-0 text-muted" /><span dir="auto" className="min-w-0 flex-1 truncate">{item.label || item.itemRef}</span></button>
            <AddToListButton item={{ kind: item.itemKind, itemRef: item.itemRef, label: item.label }} heldBy={holders.get(item.itemRef) ?? []} lists={[...lists]} />
            <button type="button" data-section-list-remove onClick={() => void personalLists.removeItem(list.id, item.itemKind, item.itemRef).catch(() => setFailed(true))} title={t('listsRemoveItem')} aria-label={t('listsRemoveItem')} className="cursor-pointer rounded-lg p-1.5 text-muted opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"><X className="size-4" /></button></li>; })}</ul>
            : <p className="px-2 pb-1.5 text-xs leading-relaxed text-muted">{t('notesListsEmpty')}</p>}</div>;
      })}
      {items && !shown.length && <p className="text-sm leading-relaxed text-muted">{t('notesListsNone')}</p>}
    </div>
  </section>;
}
