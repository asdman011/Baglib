'use client';

import React, { useEffect, useState } from 'react';
import { FolderOpen, Library, Loader2 } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import type { ShamelaImportProgress, ShamelaImportResult, ShamelaLibrary } from '../../../shared/types/dictionary';

const AUTHORS = 'authors';

/** KEY-233: biographies and subject dictionaries from the Shamela library on this computer. */
export function ShamelaDictionaries({ science, onImported }: { science: string; onImported: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [library, setLibrary] = useState<ShamelaLibrary | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'looking' | 'missing' | 'wrong' | 'importing' | 'failed'>('idle');
  const [progress, setProgress] = useState<ShamelaImportProgress | null>(null);
  const [result, setResult] = useState<ShamelaImportResult | null>(null);
  useEffect(() => window.electronAPI.onDictionaryShamelaProgress?.(next => setProgress(next.done ? null : next)), []);
  const number = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB').format(value);

  const look = async (choose: boolean) => {
    setState('looking'); setResult(null);
    try {
      const found = await window.electronAPI.dictionaryShamela(choose);
      if (!found) { setState(choose ? (library ? 'idle' : 'missing') : 'missing'); return; }
      setLibrary(found);
      setChosen([...(found.authors ? [AUTHORS] : []), ...(found.books.filter(book => book.kind === 'biography').sort((first, second) => Number(/الرسالة/u.test(second.title)) - Number(/الرسالة/u.test(first.title)))).slice(0, 1).map(book => book.id)]);
      setState('idle');
    } catch { setState('wrong'); }
  };
  const run = async () => {
    setState('importing'); setResult(null);
    try { setResult(await window.electronAPI.dictionaryShamelaImport(chosen, science || undefined)); setState('idle'); onImported(); }
    catch { setState('failed'); }
  };
  const toggle = (id: string, on: boolean) => setChosen(previous => on ? [...previous, id] : previous.filter(value => value !== id));
  const busy = state === 'looking' || state === 'importing';
  return <section className="space-y-2 rounded border border-subtle p-2" data-shamela>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 font-medium"><Library className="size-4 text-muted" aria-hidden="true" />{t('shamelaTitle')}</h4>
      <span className="flex flex-wrap gap-2">
        {!library && <button type="button" data-shamela-find disabled={busy} onClick={() => void look(false)} className="rounded border border-subtle px-2 py-1 text-xs hover:bg-canvas disabled:opacity-50">{t('shamelaFind')}</button>}
        <button type="button" disabled={busy} onClick={() => void look(true)} className="inline-flex items-center gap-1 rounded border border-subtle px-2 py-1 text-xs hover:bg-canvas disabled:opacity-50"><FolderOpen className="size-3.5" aria-hidden="true" />{t('shamelaChoose')}</button>
      </span>
    </div>
    <p className="text-xs leading-loose text-muted">{t('shamelaHint')}</p>
    {state === 'missing' && <p role="status" className="text-xs">{t('shamelaMissing')}</p>}
    {state === 'wrong' && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{t('shamelaWrong')}</p>}
    {state === 'failed' && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{t('shamelaFailed')}</p>}
    {library && <>
      <ul className="max-h-60 space-y-1 overflow-y-auto" data-shamela-books>
        {library.authors && <li><label className="flex items-start gap-2 text-xs leading-loose"><input type="checkbox" className="mt-1.5" checked={chosen.includes(AUTHORS)} disabled={busy} onChange={event => toggle(AUTHORS, event.target.checked)} /><span>{t('shamelaAuthors')}</span></label></li>}
        {library.books.map(book => <li key={book.id}><label className="flex items-start gap-2 text-xs leading-loose"><input type="checkbox" className="mt-1.5" data-shamela-book={book.id} checked={chosen.includes(book.id)} disabled={busy} onChange={event => toggle(book.id, event.target.checked)} /><span className="min-w-0"><bdi className="break-words font-medium">{book.title}</bdi> <span className="text-muted">· <bdi>{book.category}</bdi> · {t('shamelaHeadings', { count: number(book.headings) })}</span></span></label></li>)}
      </ul>
      <button type="button" data-shamela-import disabled={busy || !chosen.length} onClick={() => void run()} className="rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-contrast disabled:opacity-50">{t('shamelaImport', { count: number(chosen.length) })}</button>
    </>}
    {state === 'importing' && <p role="status" className="flex items-center gap-2 text-xs"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{progress ? <>{t('shamelaImporting', { current: number(progress.current), total: number(progress.total) })} <bdi>{progress.title}</bdi></> : t('shamelaReading')}</p>}
    {result && <p role="status" data-shamela-result className="text-xs leading-loose">{result.added.map(item => `${item.title}: ${t('shamelaEntries', { count: number(item.entries) })}`).join(' · ')}{result.failed.length > 0 && <span className="text-red-600 dark:text-red-400"> {t('shamelaSomeFailed', { titles: result.failed.join('، ') })}</span>}</p>}
  </section>;
}
