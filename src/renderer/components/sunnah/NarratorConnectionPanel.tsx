'use client';

import React, { useEffect, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { selectPluralCategory } from '../../../shared/count-format';
import { livedTogether, type NarratorConnection, type NarratorPerson, type NarratorShared } from '../../../shared/narrator-path';

const DELAY_MS = 350;

/** How this narrator is connected with another (KEY-536). */
export function NarratorConnectionPanel({ id, onNarrator }: { id: string; onNarrator: (id: string) => void }) {
  const { t, lang } = useThemeLanguage();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: { id: string; name: string; detail?: string }[] } | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [state, setState] = useState<{ id: string; other: string; value: NarratorConnection | null } | null>(null);
  const text = query.trim();
  useEffect(() => {
    if (text.length < 2) return;
    let alive = true;
    const timer = setTimeout(() => void window.electronAPI.sunnah.narratorSearch(text).then(result => { if (alive) setFound({ query: text, items: result.ok ? result.data ?? [] : [] }); }, () => { if (alive) setFound({ query: text, items: [] }); }), DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [text]);
  useEffect(() => {
    if (!other) return;
    let alive = true;
    void window.electronAPI.sunnah.narratorConnection(id, other).then(result => { if (alive) setState({ id, other, value: result.ok ? result.data : null }); }, () => { if (alive) setState({ id, other, value: null }); });
    return () => { alive = false; };
  }, [id, other]);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const items = text.length >= 2 && found?.query === text ? found.items.filter(item => item.id !== id) : null;
  const shown = other && state?.id === id && state.other === other ? state : null;
  const dates = (person: NarratorPerson) => [person.tabaqah, person.deathYear === null ? '' : t('narratorDied', { year: number(person.deathYear).replace(/[٬,]/gu, '') })].filter(Boolean).join(' · ');
  const personButton = (person: NarratorPerson) => <button type="button" data-connection-person={person.id} onClick={() => onNarrator(person.id)} className="block max-w-full text-start hover:underline"><bdi dir="rtl" lang="ar" className="block break-words font-semibold">{person.name}</bdi>{dates(person) && <bdi className="block text-xs text-muted">{dates(person)}</bdi>}</button>;
  const sharedList = (title: string, shared: NarratorShared, kind: string) => shared.total === 0 ? null : <section data-connection-shared={kind}><h5>{title} <span>({number(shared.total)})</span></h5><div className="sunnah-root-chips">{shared.items.map(person => <button type="button" key={person.id} dir="rtl" lang="ar" title={person.name} onClick={() => onNarrator(person.id)}>{person.name}</button>)}</div></section>;
  const value = shown?.value;
  const met = value ? livedTogether(value.first.deathYear, value.second.deathYear) : null;
  const skippedKey = value && value.skipped > 0 ? (() => {
    const category = selectPluralCategory(value.skipped, lang);
    const suffix = category === 'zero' ? 'Other' : category[0].toUpperCase() + category.slice(1);
    return `narratorLinksLeftOut${suffix}` as 'narratorLinksLeftOutOne' | 'narratorLinksLeftOutTwo' | 'narratorLinksLeftOutFew' | 'narratorLinksLeftOutMany' | 'narratorLinksLeftOutOther';
  })() : null;
  return <details data-narrator-connection>
    <summary className="cursor-pointer text-sm font-semibold">{t('narratorConnection')}</summary>
    <div className="space-y-3 pt-2">
      <input type="search" data-connection-search dir="auto" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('narratorConnectionSearch')} aria-label={t('narratorConnectionSearch')} className="w-full rounded-lg border border-subtle bg-canvas px-3 py-1.5" />
      {items && <ul className="max-h-56 space-y-1 overflow-y-auto">{items.map(item => <li key={item.id}><button type="button" data-connection-choice={item.id} aria-pressed={other === item.id} onClick={() => { setOther(item.id); setQuery(''); }} className="w-full rounded-lg px-2 py-1 text-start hover:bg-canvas"><bdi dir="rtl" lang="ar" className="block break-words">{item.name}</bdi>{item.detail && <bdi className="block text-xs text-muted">{item.detail}</bdi>}</button></li>)}{!items.length && <li className="text-xs text-muted">{t('narratorConnectionNobody')}</li>}</ul>}
      {other && (!shown ? <FeedbackSkeleton /> : !value ? <p role="alert">{t('sunnahResearchError')}</p> : <div data-connection-ready className="space-y-3">
        {value.path ? <>
          <p className="text-xs text-muted">{t('narratorConnectionSteps', { value: number(value.path.length - 1) })}</p>
          <ol className="space-y-1">{value.path.map(step => <li key={step.id} data-connection-step={step.relation}>
            {step.relation !== 'start' && <p className="flex items-center gap-1 text-xs text-muted"><ArrowDown className="size-3.5" aria-hidden="true" />{t(step.relation === 'teacher' ? 'narratorFrom' : 'narratorTo')}</p>}
            {personButton(step)}
          </li>)}</ol>
        </> : <p data-connection-none>{t(value.partial ? 'narratorConnectionPartial' : 'narratorConnectionNone')}</p>}
        {met === false && <p data-connection-apart className="text-xs text-muted">{t('narratorApart')}</p>}
        {sharedList(t('narratorSharedTeachers'), value.teachers, 'teachers')}
        {sharedList(t('narratorSharedStudents'), value.students, 'students')}
        {value.skipped > 0 && skippedKey && <p data-connection-skipped className="text-xs text-muted">{t(skippedKey, { count: number(value.skipped) })}</p>}
        <p className="text-xs leading-relaxed text-muted">{t('narratorConnectionHint')}</p>
      </div>)}
    </div>
  </details>;
}
