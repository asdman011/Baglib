'use client';

import { quranEditionName } from '../../../shared/quran-resource-names';
import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, Search } from 'lucide-react';
import type { QuranOnlineEdition, QuranOnlineError, QuranOnlineHit, QuranOnlineKind, QuranOnlineText } from '../../../shared/quran-online';
import type { TranslationKey } from '../../translations';
import type { VerseReference } from './quran-reading-mode';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
const errorKeys: Record<QuranOnlineError, TranslationKey> = {
  'online-off': 'quranOnlineOff', 'invalid-request': 'quranOnlineFailed', offline: 'quranOnlineOffline', busy: 'quranOnlineBusy', 'not-found': 'quranOnlineNotFound', failed: 'quranOnlineFailed',
};
const field = 'min-w-0 max-w-full rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm';
const action = 'rounded-lg border border-subtle px-3 py-1.5 text-sm leading-relaxed hover:bg-canvas disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary';

const languageName = (code: string, lang: 'ar' | 'en') => { try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code; } catch { return code; } };

/** The switch for online lookups, with what leaves the computer. Shown before the first use and in Settings. */
export function QuranOnlineSwitch({ enabled, onChange, t }: { enabled: boolean; onChange: (enabled: boolean) => void; t: Translate }) {
  const [failed, setFailed] = useState(false);
  const set = async (value: boolean) => {
    const result = await window.electronAPI.quranOnline.setEnabled(value).catch(() => null);
    setFailed(!result?.ok);
    if (result?.ok) onChange(result.data);
  };
  return <div data-quran-online-switch={enabled ? 'on' : 'off'} className="space-y-3 text-sm leading-loose">
    <p className="text-muted">{t('quranOnlineNotice')}</p>
    <button type="button" data-quran-online-toggle onClick={() => void set(!enabled)} className={action}>{t(enabled ? 'quranOnlineDisable' : 'quranOnlineEnable')}</button>
    {failed && <p role="alert">{t('quranOnlineFailed')}</p>}
  </div>;
}

const editionLabel = (edition: QuranOnlineEdition, lang: string) => { const { name, author } = quranEditionName(edition, lang); return author ? `${name} — ${author}` : name; };

function Passage({ kind, edition, reference, t }: { kind: QuranOnlineKind; edition: QuranOnlineEdition; reference: VerseReference; t: Translate }) {
  const named = quranEditionName(edition, document.documentElement.lang === 'en' ? 'en' : 'ar');
  const key = JSON.stringify([kind, edition.id, reference.surah, reference.ayah]);
  const [loaded, setLoaded] = useState<{ key: string; value: QuranOnlineText | QuranOnlineError } | null>(null);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.quranOnline.text({ kind, edition: edition.id, surah: reference.surah, from: reference.ayah })
      .then(result => { if (alive) setLoaded({ key, value: result.ok ? result.data : result.error }); })
      .catch(() => { if (alive) setLoaded({ key, value: 'failed' }); });
    return () => { alive = false; };
  }, [key, kind, edition.id, reference.surah, reference.ayah]);
  const value = loaded?.key === key ? loaded.value : null;
  if (value === null) return <p role="status" className="text-sm">{t('quranLoading')}</p>;
  if (typeof value === 'string') return <p role="alert" data-quran-online-error={value} className="text-sm leading-loose">{t(errorKeys[value])}</p>;
  return <article data-quran-online-text={edition.id} className="space-y-3">
    {value.items.map((item, index) => <section key={index}>
      <p dir="auto" lang={edition.language} className={`whitespace-pre-wrap break-words ${kind === 'tafsir' && edition.language === 'ar' ? 'font-reading text-xl leading-[2.2]' : 'text-base leading-loose'}`}>{item.text}</p>
      <footer className="mt-2 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-muted">
        <span><bdi>{named.name}</bdi>{named.author && <> · <bdi>{named.author}</bdi></>} · <bdi dir="ltr">{item.range}</bdi> · <bdi dir="ltr">quran.ai</bdi></span>
        {item.url && <button type="button" onClick={() => void window.electronAPI.openExternal(item.url!)} className="inline-flex items-center gap-1 rounded underline hover:text-main"><ExternalLink size={12} aria-hidden="true" />{t('quranOnlineOpen')}</button>}
      </footer>
    </section>)}
  </article>;
}

function Meanings({ onReference, t, lang }: { onReference: (reference: VerseReference) => void; t: Translate; lang: 'ar' | 'en' }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<QuranOnlineHit[] | QuranOnlineError | 'loading' | null>(null);
  const search = async () => {
    setState('loading');
    const result = await window.electronAPI.quranOnline.search({ text: query, language: lang }).catch(() => null);
    setState(result?.ok ? result.data : result?.error ?? 'failed');
  };
  return <section aria-label={t('quranOnlineSearch')} className="border-t border-subtle pt-4">
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (query.trim().length >= 2) void search(); }}>
      <input type="search" dir="auto" data-quran-online-search value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder={t('quranOnlineSearchHint')} aria-label={t('quranOnlineSearch')} className={`${field} flex-1`} />
      <button type="submit" data-quran-online-search-go disabled={query.trim().length < 2 || state === 'loading'} className={`${action} inline-flex items-center gap-1`}><Search size={14} aria-hidden="true" />{t('quranOnlineSearch')}</button>
    </form>
    {state === 'loading' && <p role="status" className="mt-2 text-sm">{t('quranLoading')}</p>}
    {typeof state === 'string' && state !== 'loading' && <p role="alert" className="mt-2 text-sm">{t(errorKeys[state])}</p>}
    {Array.isArray(state) && (state.length ? <ul className="mt-2">{state.map(hit => <li key={`${hit.surah}:${hit.ayah}`}><button type="button" data-quran-online-hit={`${hit.surah}:${hit.ayah}`} onClick={() => onReference(hit)} className="block w-full border-b border-subtle py-2 text-start hover:bg-canvas">
      <span className="block text-xs text-muted"><bdi dir="ltr">{hit.surah}:{hit.ayah}</bdi></span>
      <span dir="rtl" lang="ar" className="block break-words font-reading text-lg leading-loose">{hit.text}</span>
      {hit.translation && <span dir="auto" lang={hit.translation.language} className="block break-words text-sm leading-relaxed text-muted">{hit.translation.text} <bdi className="text-xs">({hit.translation.edition})</bdi></span>}
    </button></li>)}</ul> : <p className="mt-2 text-sm">{t('quranOnlineNotFound')}</p>)}
  </section>;
}

/** KEY-489: tafsirs and translations from quran.ai for one verse, and a search by meaning. Text is shown exactly as returned. */
export function QuranOnlineTab({ reference, profile, onReference, t, lang }: { reference: VerseReference; profile: 'hafs' | 'warsh'; onReference: (reference: VerseReference) => void; t: Translate; lang: 'ar' | 'en' }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [kind, setKind] = useState<QuranOnlineKind>('tafsir');
  const [chosen, setChosen] = useState<Record<QuranOnlineKind, string>>({ tafsir: '', translation: '' });
  const [editions, setEditions] = useState<{ kind: QuranOnlineKind; value: QuranOnlineEdition[] | QuranOnlineError } | null>(null);
  useEffect(() => {
    let alive = true;
    void window.electronAPI.quranOnline.state().then(result => { if (alive) setEnabled(result.ok && result.data); }).catch(() => { if (alive) setEnabled(false); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void window.electronAPI.quranOnline.editions(kind)
      .then(result => { if (alive) setEditions({ kind, value: result.ok ? result.data : result.error }); })
      .catch(() => { if (alive) setEditions({ kind, value: 'failed' }); });
    return () => { alive = false; };
  }, [enabled, kind]);
  if (profile !== 'hafs') return <p className="text-sm leading-loose text-muted">{t('quranOnlineHafsOnly')}</p>;
  if (enabled === null) return <p role="status" className="text-sm">{t('quranLoading')}</p>;
  if (!enabled) return <QuranOnlineSwitch enabled={false} onChange={setEnabled} t={t} />;
  const loaded = editions?.kind === kind ? editions.value : null;
  const available = Array.isArray(loaded) ? loaded : [];
  const preferred = kind === 'tafsir' ? (lang === 'ar' ? 'ar-muyassar' : 'en-ibn-kathir') : 'en-sahih-international';
  const edition = available.find(item => item.id === chosen[kind]) ?? available.find(item => item.id === preferred) ?? available.find(item => item.language === lang) ?? available[0];
  const languages = [...new Set(available.map(item => item.language))];
  return <div data-quran-online className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <Globe size={16} aria-hidden="true" className="shrink-0 text-muted" />
      <div role="group" aria-label={t('quranOnlineKind')} className="flex gap-1">{(['tafsir', 'translation'] as const).map(value => <button key={value} type="button" data-quran-online-kind={value} aria-pressed={kind === value} onClick={() => setKind(value)} className="rounded-full border border-subtle px-3 py-1 text-xs leading-relaxed aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text">{t(value === 'tafsir' ? 'quranCatTafsir' : 'quranCatTranslation')}</button>)}</div>
      {edition && <select data-quran-online-edition aria-label={t('quranOnlineEdition')} value={edition.id} onChange={event => setChosen(previous => ({ ...previous, [kind]: event.target.value }))} className={`${field} flex-1`}>
        {languages.map(code => <optgroup key={code} label={languageName(code, lang)}>{available.filter(item => item.language === code).map(item => <option key={item.id} value={item.id}>{editionLabel(item, lang)}</option>)}</optgroup>)}
      </select>}
    </div>
    {loaded === null ? <p role="status" className="text-sm">{t('quranLoading')}</p>
      : typeof loaded === 'string' ? <p role="alert" data-quran-online-error={loaded} className="text-sm leading-loose">{t(errorKeys[loaded])}</p>
      : edition ? <Passage kind={kind} edition={edition} reference={reference} t={t} /> : <p className="text-sm">{t('quranOnlineNotFound')}</p>}
    <Meanings onReference={onReference} t={t} lang={lang} />
    <details className="border-t border-subtle pt-3 text-sm"><summary className="cursor-pointer text-muted">{t('settingQuranOnline')}</summary><div className="mt-2"><QuranOnlineSwitch enabled onChange={setEnabled} t={t} /></div></details>
  </div>;
}
