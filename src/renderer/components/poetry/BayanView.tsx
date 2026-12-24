'use client';
import { FeatureNotice } from '../features/FeatureNotice';
import React, { useEffect, useState } from 'react';
import { useOptionalTab, useThemeLanguage } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import type { PoetrySummary, PoetryDetail, PoetryFacets, PoetryProvisionStatus } from '../../../shared/types/poetry';
import { togglePoetryPanel, type PoetryPanel } from '../../../shared/poetry';
import { PoetryReader } from './PoetryReader';
import { PoetBrowser } from './PoetBrowser';
import { PoetryExcerpt } from './PoetryExcerpt';
import { consumePoetryReference, POETRY_OPEN_EVENT } from '../../utils/poetry-navigation';
import { isTabEventTarget } from '../../utils/study-navigation';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { usePersonalLists, useListFilter, useListMembership } from '../../libs/personal-lists';
import { ListFilterBar, ListItemControls } from '../lists/PersonalListControls';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { poemListRef } from '../../../shared/personal-lists';

export function BayanView() {
  const { t, dir, lang } = useThemeLanguage();
  const { openLink } = useOpenStudyLink();
  const [query, setQuery] = useState(() => consumeSourceSearch('poetry') ?? '');
  useEffect(() => {
    const onSourceSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; query?: string }>).detail;
      if (detail?.source === 'poetry' && typeof detail.query === 'string') {
        setQuery(detail.query);
      }
    };
    window.addEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
    return () => window.removeEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
  }, []);
  const [matchedQuery, setMatchedQuery] = useState('');
  const [after, setAfter] = useState(0);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<{ key: string; cursors: number[] }>({ key: '', cursors: [] });
  const resultsElement = React.useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<PoetrySummary[]>([]);
  // KEY-811: the ten Mu'allaqat open the screen, before anything is looked for.
  const [featured, setFeatured] = useState<PoetrySummary[]>([]);
  // KEY-386: star, add-to-list and chips on each poem, and the "in list" filter.
  const { lists } = usePersonalLists();
  const listFilter = useListFilter('poem');
  const poemMembership = useListMembership('poem', [...items, ...featured].map(item => poemListRef(item.id)));
  const [next, setNext] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [provision, setProvision] = useState<PoetryProvisionStatus | null>(null);
  const [revision, setRevision] = useState(0);
  const installing = provision?.phase === 'downloading' || provision?.phase === 'importing' || provision?.phase === 'unpacking';
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.poetry?.status().then(result => { if (alive && result.ok) setProvision(result.data); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const install = async () => {
    try {
      const result = await window.electronAPI.poetry.provision();
      if (result.ok) {
        setProvision(result.data);
        if (result.data.phase === 'ready') { setFailed(false); setRevision(value => value + 1); }
        else if (result.data.phase === 'error') setFailed(true);
      } else setFailed(true);
    } catch { setFailed(true); }
  };
  // KEY-266: import a verified local pack instead of building the corpus with Python.
  const importPack = async () => {
    try {
      const result = await window.electronAPI.poetry.importPack(lang === 'ar' ? 'ar' : 'en');
      if (!result.ok) { setFailed(true); return; }
      if (result.data) setProvision(result.data);
    } catch { setFailed(true); }
  };
  const importBundled = async () => {
    try {
      const result = await window.electronAPI.poetry.importBundled();
      if (!result.ok) { setFailed(true); return; }
      setProvision(result.data);
    } catch { setFailed(true); }
  };
  const cancelImport = async () => { try { const result = await window.electronAPI.poetry.cancelImport(); if (result.ok) setProvision(result.data); } catch {} };
  useEffect(() => {
    if (!installing) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await window.electronAPI.poetry.status();
        if (!alive) return;
        if (!result.ok) { setFailed(true); return; }
        setProvision(result.data);
        if (result.data.phase === 'ready') { setFailed(false); setRevision(value => value + 1); }
        else if (result.data.phase === 'error') setFailed(true);
        else if (result.data.phase === 'downloading' || result.data.phase === 'importing' || result.data.phase === 'unpacking') timer = setTimeout(() => void poll(), 500);
        else if (result.data.phase === 'idle') setFailed(true);
      } catch { if (alive) setFailed(true); }
    };
    timer = setTimeout(() => void poll(), 500);
    return () => { alive = false; clearTimeout(timer); };
  }, [installing]);
  const [poem, setPoem] = useState<PoetryDetail | null>(null);
  const [initialVerse, setInitialVerse] = useState<number | undefined>();
  const [initialTo, setInitialTo] = useState<number | undefined>();
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [facets, setFacets] = useState<PoetryFacets | null>(null);
  const [era, setEra] = useState(''), [meter, setMeter] = useState(''), [theme, setTheme] = useState(''), [variant, setVariant] = useState(''), [location, setLocation] = useState('');
  const [collection, setCollection] = useState<'' | 'muallaqat'>('');
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.poetry?.search({ collection: 'muallaqat', limit: 40 }).then(result => { if (alive && result.ok) setFeatured(result.data.items); }).catch(() => {});
    return () => { alive = false; };
  }, [revision]);
  const [panel, setPanel] = useState<PoetryPanel>(null);
  const [variants, setVariants] = useState<string[] | null>(null);
  useEffect(() => {
    if (panel !== 'filters' || variants) return;
    let alive = true;
    void window.electronAPI?.poetry?.variants().then(result => { if (alive && result.ok) setVariants(result.data); }).catch(() => {});
    return () => { alive = false; };
  }, [panel, variants, revision]);
  const [poetId, setPoetId] = useState<number | undefined>();
  const cursorKey = JSON.stringify([query, language, era, meter, theme, variant, location, poetId, collection]);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.poetry?.facets(language).then(result => { if (alive && result.ok) setFacets(result.data); }).catch(() => {});
    return () => { alive = false; };
  }, [revision, language]);
  const selection = React.useRef(0);
  const mounted = React.useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const openPoem = React.useCallback(async (id: number, from?: number, to?: number) => {
    const request = ++selection.current;
    try {
      const result = await window.electronAPI.poetry.detail(id);
      if (request !== selection.current || !mounted.current) return;
      if (result.ok && result.data) { setInitialVerse(from); setInitialTo(to); setPoem(result.data); } else setFailed(true);
    } catch { if (request === selection.current && mounted.current) setFailed(true); }
  }, []);
  const tab = useOptionalTab();
  const tabRef = React.useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  useEffect(() => {
    const open = (event?: Event) => {
      if (event && !isTabEventTarget(tabRef.current, event)) return;
      const target = consumePoetryReference(tabRef.current);
      if (target) void openPoem(target.poemId, target.from, target.to);
    };
    open(); window.addEventListener(POETRY_OPEN_EVENT, open);
    return () => window.removeEventListener(POETRY_OPEN_EVENT, open);
  }, [openPoem]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      const api = window.electronAPI?.poetry;
      if (!api) { setFailed(true); setLoading(false); return; }
      void api.search({ query, after, limit: 40, language, poetId, era: era || undefined, meter: meter || undefined, theme: theme || undefined, variant: variant || undefined, location: location || undefined, collection: collection || undefined }).then(result => {
        if (!alive) return;
        setLoading(false);
        if (!result.ok) { setFailed(true); return; }
        setFailed(false); setNext(result.data.next);
        setMatchedQuery(query);
        setItems(result.data.items);
        if (resultsElement.current) resultsElement.current.scrollTop = 0;
      }).catch(() => { if (alive) { setFailed(true); setLoading(false); } });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, after, language, era, meter, theme, variant, location, poetId, collection, revision]);
  // KEY-707: before the collection is set up, say so instead of showing an error.
  const notSetUp = !!provision && provision.phase !== 'error' && provision.phase !== 'ready';
  const card = (item: PoetrySummary) => <article key={item.id} dir={item.language === 'ar' ? 'rtl' : 'ltr'} className="rounded-2xl border border-border bg-surface p-4 text-start leading-loose shadow-xs transition-colors hover:bg-surface-raised focus-within:border-primary sm:p-5">
        <h2 className="font-semibold text-lg leading-loose"><button type="button" data-bayan-poem className="w-full text-start rounded focus-visible:outline-2 focus-visible:outline-pale-sky-500" onClick={() => void openPoem(item.id)}>{item.title || item.poetName}</button></h2><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-primary-text">{item.poetName}</p><ListItemControls item={{ kind: 'poem', itemRef: poemListRef(item.id), label: [item.title, item.poetName].filter(Boolean).join(' — ') }} heldBy={poemMembership[poemListRef(item.id)] ?? []} lists={lists} onFilter={listFilter.only} /></div><p className="mt-1 text-xs text-muted leading-loose">{[item.meter, item.theme, t('bayanVerseCountShort', { count: item.verseCount.toLocaleString(lang) })].filter(Boolean).join(' · ')}</p>
        {item.match && <PoetryExcerpt lines={item.match.lines} query={matchedQuery} onOpen={() => void openPoem(item.id, item.match!.from, item.match!.from + item.match!.lines.length - 1)} />}
      </article>;
  const untouched = language === 'ar' && !query.trim() && !collection && !after && poetId === undefined && !era && !meter && !theme && !variant && !location && !listFilter.refs;
  if (poem) return <PoetryReader key={`${poem.id}:${initialVerse}:${initialTo}`} initialVerse={initialVerse} initialTo={initialTo} poem={poem} onBack={() => setPoem(null)} onPoet={id => { setPoem(null); setPoetId(id); setQuery(''); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setAfter(0); }} />;
  return <section data-bayan-view dir={dir} className="flex h-full min-h-0 flex-col bg-canvas p-3 sm:p-5">
    <div className="flex items-center justify-between gap-2">
      <h1 className="text-xl font-semibold leading-loose">{t('navBayan')}</h1>
      <ScreenSettingsMenu screen="bayan" />
    </div>
    {failed && provision?.bundled && provision.phase !== 'ready' && <div className="flex flex-col items-start gap-2"><p className="leading-loose">{t('bayanBundledHint')}</p><button type="button" data-bayan-import-bundled disabled={installing} onClick={() => void importBundled()} className="rounded bg-accent p-3 text-accent-contrast">{t('bayanImportBundled')}</button></div>}
    {failed && <div className="flex flex-wrap gap-2">{!provision?.bundled && <button type="button" disabled={installing} onClick={() => void install()} className="rounded border border-subtle p-3">{t('bayanInstall')}</button>}<button type="button" data-bayan-import-pack disabled={installing} onClick={() => void importPack()} className="rounded border border-subtle p-3">{t('bayanImportPack')}</button></div>}
    {provision?.phase === 'error' && <p role="alert" data-bayan-provision-error={provision.error}>{t(provision.error === 'python' ? 'bayanPythonRequired' : provision.error === 'integrity' ? 'bayanIntegrityError' : provision.error === 'space' ? 'bayanPackNoSpace' : provision.error === 'pack' ? 'bayanPackInvalid' : 'bayanUnavailable')}</p>}
    {provision?.phase === 'idle' && provision.error === 'cancelled' && <p role="status" data-bayan-import-cancelled>{t('bayanImportCancelled')}</p>}
    {installing && <div data-bayan-installing role="status" className="rounded border border-subtle p-3"><p>{t(provision.phase === 'importing' ? 'bayanImporting' : provision.phase === 'unpacking' ? 'bayanUnpacking' : 'bayanDownloading')}</p><output>{provision.phase === 'importing' ? provision.imported.toLocaleString(lang) : t('bayanDownloadProgress', { downloaded: (provision.downloaded / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }), total: provision.total === null ? '—' : (provision.total / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }), percent: provision.total ? Math.min(100, provision.downloaded / provision.total * 100).toLocaleString(lang, { maximumFractionDigits: 0 }) : '—' })}</output>{provision.total !== null && (provision.phase === 'downloading' || provision.phase === 'unpacking') && <progress aria-label={t(provision.phase === 'unpacking' ? 'bayanUnpacking' : 'bayanDownloading')} value={provision.downloaded} max={provision.total} className="block w-full" />}{provision.phase === 'unpacking' && <button type="button" data-bayan-import-cancel onClick={() => void cancelImport()} className="mt-2 rounded border border-subtle px-3 py-1">{t('bayanImportCancel')}</button>}</div>}
    {failed && <div className="max-h-[60%] shrink-0 overflow-y-auto py-2"><FeatureNotice id="poetry" /></div>}
    <nav className="border-b border-subtle py-3" aria-label={t('navBayan')}><span aria-current="page">{t('bayanPoetry')}</span></nav>
    <div className="flex shrink-0 flex-wrap items-center gap-2 py-3 [&>button]:rounded-xl [&>button]:border [&>button]:border-subtle [&>button]:px-3 [&>button]:py-2 [&>button]:text-sm [&>button]:leading-relaxed [&>button:hover]:bg-surface [&>button:focus-visible]:outline-2 [&>button:focus-visible]:outline-pale-sky-500 [&>button[aria-pressed=true]]:bg-pale-sky-500/15 [&>button[aria-pressed=true]]:text-pale-sky-700 dark:[&>button[aria-pressed=true]]:text-pale-sky-300 [&>button[aria-expanded=true]]:bg-pale-sky-500/15">
      {poetId !== undefined && <button type="button" onClick={() => { setPoetId(undefined); setAfter(0); }}>{t('bayanAll')}</button>}
      {(['ar', 'en'] as const).map(value => { const count = facets?.languages.find(item => item.language === value)?.count ?? 0; return <button type="button" key={value} aria-pressed={language === value} onClick={() => { setLanguage(value); setPoetId(undefined); setAfter(0); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setCollection(''); }} className="rounded-lg border border-subtle px-3 py-2">{t(value === 'ar' ? 'bayanArabic' : 'bayanEnglish')} · {count || t('bayanComingSoon')}</button>; })}
      <button type="button" aria-expanded={panel === 'filters'} onClick={() => setPanel(current => togglePoetryPanel(current, 'filters'))}>{t('bayanFilters')}</button>
      <button type="button" aria-expanded={panel === 'poet'} onClick={() => setPanel(current => togglePoetryPanel(current, 'poet'))}>{t('bayanPoets')}</button>
    </div>
    {panel === 'filters' && <aside aria-label={t('bayanFilters')} className="grid gap-3 rounded-xl border border-subtle bg-surface p-3 sm:grid-cols-3 lg:grid-cols-6">
      {language === 'ar' && featured.length > 0 && <label>{t('bayanCollection')}<select data-bayan-collection value={collection} onChange={event => { setCollection(event.target.value as '' | 'muallaqat'); setAfter(0); }} className="block w-full rounded border border-subtle bg-canvas p-2"><option value="">{t('bayanAll')}</option><option value="muallaqat">{t('bayanMuallaqat')}</option></select></label>}
      {([{ key: 'bayanEra', value: era, update: setEra, options: facets?.eras }, { key: 'bayanMeter', value: meter, update: setMeter, options: facets?.meters }, { key: 'bayanTheme', value: theme, update: setTheme, options: facets?.themes }, { key: 'bayanLanguageType', value: variant, update: setVariant, options: variants ?? undefined }, { key: 'bayanLocation', value: location, update: setLocation, options: facets?.locations }] as const).map(filter => <label key={filter.key}>{t(filter.key)}<select value={filter.value} onChange={event => { filter.update(event.target.value); setAfter(0); }} className="block w-full rounded border border-subtle bg-canvas p-2"><option value="">{t('bayanAll')}</option>{filter.options?.map(option => <option key={option} value={option}>{option}</option>)}</select></label>)}
    </aside>}
    {panel === 'poet' && <PoetBrowser key={`${language}:${era}:${location}`} language={language} era={era} location={location} onPoet={id => { setPoetId(id); setAfter(0); setPanel(null); }} />}
    <input data-bayan-search type="search" dir="auto" aria-label={t('bayanSearch')} placeholder={t('bayanSearch')} value={query} onChange={event => { setQuery(event.target.value); setAfter(0); }} className="my-4 rounded-lg border border-subtle bg-surface p-3 text-start" />
    <ListFilterBar kind="poem" lists={lists} filter={listFilter} className="pb-3" onOpen={(item, options) => { void openLink(item.itemRef, { ...options, title: item.label }).catch(() => {}); }} />
    {loading && <p role="status" className="pb-2 text-sm text-muted">{t('bayanLoading')}</p>}
    <div ref={resultsElement} aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
      {!failed && untouched && featured.length > 0 && <section data-bayan-featured aria-labelledby="bayan-featured" className="mx-auto mb-8 max-w-5xl">
        <h2 id="bayan-featured" className="font-display text-xl font-bold leading-loose">{t('bayanMuallaqat')}</h2>
        <p className="mb-3 text-sm leading-relaxed text-muted">{t('bayanMuallaqatAbout')}</p>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{featured.map(card)}</div>
        <h2 className="mt-8 font-display text-xl font-bold leading-loose">{t('bayanAllPoems')}</h2>
      </section>}
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
      {failed ? (notSetUp ? <p role="status" data-bayan-not-set-up>{t('bayanNotSetUp')}</p> : <p role="alert">{t('bayanUnavailable')}</p>) : !items.length ? !loading && <p role="status">{t('bayanEmpty')}</p> : items.filter(item => !listFilter.refs || listFilter.refs.has(poemListRef(item.id))).map(card)}
      </div>
      {!failed && <div className="flex justify-between gap-3"><button type="button" disabled={loading || !after || history.key !== cursorKey || !history.cursors.length} onClick={() => { setLoading(true); setAfter(history.cursors.at(-1)!); setHistory(value => ({ ...value, cursors: value.cursors.slice(0, -1) })); }}>{t('bayanPrevious')}</button><button type="button" disabled={loading || next === null} onClick={() => { if (next === null) return; setLoading(true); setHistory(value => ({ key: cursorKey, cursors: [...(value.key === cursorKey ? value.cursors : []), after] })); setAfter(next); }}>{t('bayanNext')}</button></div>}
    </div>
  </section>;
}
