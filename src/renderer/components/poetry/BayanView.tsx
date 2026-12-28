'use client';
import { FeatureNotice } from '../features/FeatureNotice';
import React, { useEffect, useState } from 'react';
import { useOptionalTab, useThemeLanguage } from '../context/WorkspaceContext';
import { BookOpen, Ellipsis, Feather, RefreshCw, Settings, UsersRound } from 'lucide-react';
import { BAR_ICON, BarAction, BarName, BarSearch, BarViews, ScreenBar } from '../ui/ScreenBar';
import { FilterMenu, FilterWord, type FilterChoice } from '../ui/FilterMenu';
import { Menu } from '../ui/Menu';
import { openSettingsWindow, SCREEN_SETTINGS_SECTION } from '../../utils/settings-navigation';
import { CONTINUE_KEY, continueReading } from '../islamic/continue-reading';
import type { PoetrySummary, PoetryDetail, PoetryFacets, PoetryProvisionStatus } from '../../../shared/types/poetry';
import { PoetryReader } from './PoetryReader';
import { PoetBrowser } from './PoetBrowser';
import { PoetryExcerpt } from './PoetryExcerpt';
import { consumePoetryReference, POETRY_OPEN_EVENT } from '../../utils/poetry-navigation';
import { isTabEventTarget } from '../../utils/study-navigation';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { usePersonalLists, useListFilter, useListMembership } from '../../libs/personal-lists';
import { ListItemControls, listName } from '../lists/PersonalListControls';
import { poemListRef } from '../../../shared/personal-lists';
import { parsePoetryTarget } from '../../../shared/study-notes';

/** KEY-910: what went wrong. Only `missing` speaks of the installation. */
export type PoetryFault = 'slow' | 'failed' | 'missing';
export const poetryFault = (error?: string): PoetryFault => error === 'poetry-slow' ? 'slow' : error === 'poetry-unavailable' ? 'missing' : 'failed';
/** How long the first list may take before the screen says so. */
const LONG_WAIT = 6000;

export function BayanView() {
  const { t, dir, lang } = useThemeLanguage();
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
  const [fault, setFault] = useState<PoetryFault | null>(null);
  const failed = fault === 'missing', setFailed = (value: boolean) => setFault(value ? 'missing' : null);
  const [listed, setListed] = useState(false);
  const [waited, setWaited] = useState(false);
  // KEY-911: the poems of the chosen list; null while no list is chosen or it is still being read.
  const listIds = listFilter.refs ? [...listFilter.refs].flatMap(ref => parsePoetryTarget(ref)?.poem ?? []).sort((a, b) => a - b).join(',') : null;
  const listChosen = listFilter.chosen.join(','), listPending = !!listChosen && listIds === null;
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
  const [view, setView] = useState<'poems' | 'poets'>('poems');
  const [poetName, setPoetName] = useState('');
  // The poem that was open last, for the bar's own button.
  const [last, setLast] = useState<{ id: number; from: number; to: number; label: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => void window.electronAPI?.settings?.get(`${CONTINUE_KEY}.poetry`).then((value: unknown) => {
      const entry = continueReading(value, 'poetry'), at = entry && /^poetry:ashaar:(\d+):(\d+):(\d+)$/u.exec(entry.target);
      if (alive) setLast(at ? { id: +at[1], from: +at[2], to: +at[3], label: entry.label } : null);
    }).catch(() => {});
    read();
    window.addEventListener('baglib:continue-reading', read);
    return () => { alive = false; window.removeEventListener('baglib:continue-reading', read); };
  }, []);
  const [variants, setVariants] = useState<string[] | null>(null);
  useEffect(() => {
    // Read once the poems are there: on a slow disk the two would hold each other up.
    if (variants || !listed) return;
    let alive = true;
    void window.electronAPI?.poetry?.variants().then(result => { if (alive && result.ok) setVariants(result.data); }).catch(() => {});
    return () => { alive = false; };
  }, [variants, revision, listed]);
  const [poetId, setPoetId] = useState<number | undefined>();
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
      if (result.ok && result.data) { setInitialVerse(from); setInitialTo(to); setPoem(result.data); }
      else if (result.ok) setFault('failed');
      else setFault(poetryFault(result.error));
    } catch { if (request === selection.current && mounted.current) setFault('failed'); }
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
    if (listPending) return;
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      const api = window.electronAPI?.poetry;
      if (!api) { setFailed(true); setLoading(false); return; }
      void api.search({ query, after, limit: 40, language, poetId, era: era || undefined, meter: meter || undefined, theme: theme || undefined, variant: variant || undefined, location: location || undefined, collection: collection || undefined, ids: listChosen && listIds !== null ? listIds.split(',').filter(Boolean).map(Number) : undefined }).then(result => {
        if (!alive) return;
        setLoading(false); setListed(true);
        if (!result.ok) { setFault(poetryFault(result.error)); return; }
        setFault(null); setNext(result.data.next);
        setMatchedQuery(query);
        setItems(result.data.items);
        if (resultsElement.current) resultsElement.current.scrollTop = 0;
      }).catch(() => { if (alive) { setFault('failed'); setLoading(false); } });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, after, language, era, meter, theme, variant, location, poetId, collection, revision, listPending, listChosen, listIds]);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setWaited(true), LONG_WAIT);
    return () => { clearTimeout(timer); setWaited(false); };
  }, [loading]);
  const cursorKey = JSON.stringify([query, language, era, meter, theme, variant, location, poetId, collection, listChosen]);
  const retry = () => { setFault(null); setLoading(true); setRevision(value => value + 1); };
  // KEY-707: before the collection is set up, say so instead of showing an error.
  const notSetUp = !!provision && provision.phase !== 'error' && provision.phase !== 'ready';
  const card = (item: PoetrySummary) => <article key={item.id} dir={item.language === 'ar' ? 'rtl' : 'ltr'} className="rounded-2xl border border-border bg-surface p-4 text-start leading-loose shadow-xs transition-colors hover:bg-surface-raised focus-within:border-primary sm:p-5">
        <h2 className="font-semibold text-lg leading-loose"><button type="button" data-bayan-poem className="w-full text-start rounded focus-visible:outline-2 focus-visible:outline-pale-sky-500" onClick={() => void openPoem(item.id)}>{item.title || item.poetName}</button></h2><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-primary-text">{item.poetName}</p><ListItemControls item={{ kind: 'poem', itemRef: poemListRef(item.id), label: [item.title, item.poetName].filter(Boolean).join(' — ') }} heldBy={poemMembership[poemListRef(item.id)] ?? []} lists={lists} onFilter={id => { listFilter.only(id); setAfter(0); }} /></div><p className="mt-1 text-xs text-muted leading-loose">{[item.meter, item.theme, t('bayanVerseCountShort', { count: item.verseCount.toLocaleString(lang) })].filter(Boolean).join(' · ')}</p>
        {item.match && <PoetryExcerpt lines={item.match.lines} query={matchedQuery} onOpen={() => void openPoem(item.id, item.match!.from, item.match!.from + item.match!.lines.length - 1)} />}
      </article>;
  const untouched = language === 'ar' && !query.trim() && !collection && !after && poetId === undefined && !era && !meter && !theme && !variant && !location && !listChosen;
  if (poem) return <PoetryReader key={`${poem.id}:${initialVerse}:${initialTo}`} initialVerse={initialVerse} initialTo={initialTo} poem={poem} onBack={() => setPoem(null)} onPoet={id => { setPoetName(poem.poet_name ?? ''); setView('poems'); setPoem(null); setPoetId(id); setQuery(''); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setAfter(0); }} />;
  const anew = (change: () => void) => { change(); setAfter(0); };
  const clear = () => anew(() => { setPoetId(undefined); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setCollection(''); listFilter.clear(); });
  const facet = (id: string, key: 'bayanEra' | 'bayanMeter' | 'bayanTheme' | 'bayanLanguageType' | 'bayanLocation', value: string, update: (value: string) => void, options?: readonly string[] | null): FilterChoice[] => options?.length ? [{ id, label: t(key), value, none: '', onChange: next => anew(() => update(next)), options: [{ value: '', label: t('bayanAll') }, ...options.map(option => ({ value: option, label: option }))] }] : [];
  const held = lists.filter(list => list.counts.poem > 0 || listFilter.chosen.includes(list.id));
  const choices: FilterChoice[] = [
    { id: 'language', label: t('bayanLanguage'), value: language, onChange: value => { clear(); setLanguage(value as 'ar' | 'en'); }, options: (['ar', 'en'] as const).map(value => { const count = facets?.languages.find(item => item.language === value)?.count ?? 0; return { value, label: `${t(value === 'ar' ? 'bayanArabic' : 'bayanEnglish')} · ${count ? count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US') : t('bayanComingSoon')}` }; }) },
    ...(view === 'poems' && language === 'ar' && featured.length > 0 ? [{ id: 'collection', label: t('bayanCollection'), value: collection, none: '', onChange: (value: string) => anew(() => setCollection(value as '' | 'muallaqat')), options: [{ value: '', label: t('bayanAll') }, { value: 'muallaqat', label: t('bayanMuallaqat') }] }] : []),
    ...facet('era', 'bayanEra', era, setEra, facets?.eras),
    ...facet('location', 'bayanLocation', location, setLocation, facets?.locations),
    ...(view === 'poems' ? [...facet('meter', 'bayanMeter', meter, setMeter, facets?.meters), ...facet('theme', 'bayanTheme', theme, setTheme, facets?.themes), ...facet('variant', 'bayanLanguageType', variant, setVariant, variants)] : []),
    ...(view === 'poems' && held.length ? [{ id: 'list', label: t('bayanInList'), value: listFilter.chosen[0] ?? '', none: '', onChange: (value: string) => anew(() => { if (value) listFilter.only(value); else listFilter.clear(); }), options: [{ value: '', label: t('bayanAll') }, ...held.map(list => ({ value: list.id, label: `${listName(list, t)} · ${list.counts.poem.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}` }))] }] : []),
  ];
  const narrowed = choices.filter(choice => choice.none !== undefined && choice.value !== choice.none);
  const openOne = () => { if (last) { void openPoem(last.id, last.from, last.to); return; } const from = featured.length ? featured : items; if (from.length) void openPoem(from[Math.floor(Math.random() * from.length)].id); };
  return <section data-bayan-view dir={dir} className="flex h-full min-h-0 flex-col bg-canvas">
    <ScreenBar name={<BarName>{t('bayanPoetry')}</BarName>}
      end={<><BarViews value={view} onChange={value => setView(value)} label={t('bayanPoetry')} attribute="data-bayan-show" options={[{ value: 'poems' as const, label: t('bayanPoems'), icon: <Feather className="size-4" /> }, { value: 'poets' as const, label: t('bayanPoets'), icon: <UsersRound className="size-4" /> }]} />
        <FilterMenu mark="bayan" choices={choices} count={poetId === undefined ? 0 : 1} onClear={clear} /></>}
      action={<BarAction data-bayan-open-one disabled={failed || !last && !featured.length && !items.length} title={last?.label} icon={<BookOpen className="size-4" aria-hidden="true" />} onClick={openOne}>{t(last ? 'bayanContinue' : 'bayanOpenPoem')}</BarAction>}
      menu={<Menu portal align="end" items={[{ id: 'settings', label: t('settingsForThisScreen'), icon: <Settings size={15} />, marks: { 'data-screen-settings-entry': 'bayan' }, onClick: () => openSettingsWindow({ section: SCREEN_SETTINGS_SECTION.bayan }) }]} trigger={({ onClick, ref, ...props }) => <button type="button" ref={ref} onClick={onClick} {...props} data-screen-more-menu="bayan" aria-label={t('todayMoreActions')} title={t('todayMoreActions')} className={BAR_ICON}><Ellipsis className="size-[18px]" aria-hidden="true" /></button>} />}>
      <BarSearch value={query} onChange={value => anew(() => setQuery(value))} placeholder={t(view === 'poets' ? 'bayanPoetSearch' : 'bayanBarSearch')} label={t(view === 'poets' ? 'bayanPoetSearch' : 'bayanSearch')} inputProps={{ 'data-bayan-search': true }} />
    </ScreenBar>
    {(narrowed.length > 0 || poetId !== undefined) && <div data-bayan-narrowed className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-surface px-3 pb-2 sm:px-5">
      {poetId !== undefined && <FilterWord mark="bayan" id="poet" onRemove={() => anew(() => setPoetId(undefined))}>{poetName || items[0]?.poetName || t('bayanPoets')}</FilterWord>}
      {narrowed.map(choice => <FilterWord key={choice.id} mark="bayan" id={choice.id} onRemove={() => choice.onChange('')}>{choice.options.find(option => option.value === choice.value)?.label}</FilterWord>)}
    </div>}
    <div className="flex min-h-0 flex-1 flex-col p-3 sm:px-5">
    {failed && provision?.bundled && provision.phase !== 'ready' && <div className="flex flex-col items-start gap-2"><p className="leading-loose">{t('bayanBundledHint')}</p><button type="button" data-bayan-import-bundled disabled={installing} onClick={() => void importBundled()} className="rounded bg-accent p-3 text-accent-contrast">{t('bayanImportBundled')}</button></div>}
    {failed && <div className="flex flex-wrap gap-2">{!provision?.bundled && <button type="button" disabled={installing} onClick={() => void install()} className="rounded border border-subtle p-3">{t('bayanInstall')}</button>}<button type="button" data-bayan-import-pack disabled={installing} onClick={() => void importPack()} className="rounded border border-subtle p-3">{t('bayanImportPack')}</button></div>}
    {provision?.phase === 'error' && <p role="alert" data-bayan-provision-error={provision.error}>{t(provision.error === 'python' ? 'bayanPythonRequired' : provision.error === 'integrity' ? 'bayanIntegrityError' : provision.error === 'space' ? 'bayanPackNoSpace' : provision.error === 'pack' ? 'bayanPackInvalid' : 'bayanUnavailable')}</p>}
    {provision?.phase === 'idle' && provision.error === 'cancelled' && <p role="status" data-bayan-import-cancelled>{t('bayanImportCancelled')}</p>}
    {installing && <div data-bayan-installing role="status" className="rounded border border-subtle p-3"><p>{t(provision.phase === 'importing' ? 'bayanImporting' : provision.phase === 'unpacking' ? 'bayanUnpacking' : 'bayanDownloading')}</p><output>{provision.phase === 'importing' ? provision.imported.toLocaleString(lang) : t('bayanDownloadProgress', { downloaded: (provision.downloaded / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }), total: provision.total === null ? '—' : (provision.total / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }), percent: provision.total ? Math.min(100, provision.downloaded / provision.total * 100).toLocaleString(lang, { maximumFractionDigits: 0 }) : '—' })}</output>{provision.total !== null && (provision.phase === 'downloading' || provision.phase === 'unpacking') && <progress aria-label={t(provision.phase === 'unpacking' ? 'bayanUnpacking' : 'bayanDownloading')} value={provision.downloaded} max={provision.total} className="block w-full" />}{provision.phase === 'unpacking' && <button type="button" data-bayan-import-cancel onClick={() => void cancelImport()} className="mt-2 rounded border border-subtle px-3 py-1">{t('bayanImportCancel')}</button>}</div>}
    {failed && <div className="max-h-[60%] shrink-0 overflow-y-auto py-2"><FeatureNotice id="poetry" /></div>}
    {fault && fault !== 'missing' ? <div role="alert" data-bayan-fault={fault} className="m-auto flex max-w-md flex-col items-center gap-2 p-6 text-center">
      <span className="mb-2 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary-text"><RefreshCw className="size-6" aria-hidden="true" /></span>
      <h2 className="font-display text-xl font-bold leading-loose">{t(fault === 'slow' ? 'bayanSlow' : 'bayanFailed')}</h2>
      <p className="text-sm leading-loose text-muted">{t('bayanSlowHint')}</p>
      <button type="button" data-bayan-retry onClick={retry} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast"><RefreshCw className="size-4" aria-hidden="true" />{t('addTryAgain')}</button>
    </div> : view === 'poets' && !failed ? <PoetBrowser key={`${language}:${era}:${location}:${query}`} query={query} language={language} era={era} location={location} onPoet={(id, name) => { setPoetName(name); setQuery(''); setPoetId(id); setAfter(0); setView('poems'); }} /> : <>
    {loading && <p role="status" className="pb-2 text-sm text-muted">{t(waited ? 'bayanStillLoading' : 'bayanLoading')}</p>}
    <div ref={resultsElement} aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
      {!failed && untouched && featured.length > 0 && <section data-bayan-featured aria-labelledby="bayan-featured" className="mx-auto mb-8 max-w-5xl">
        <h2 id="bayan-featured" className="font-display text-xl font-bold leading-loose">{t('bayanMuallaqat')}</h2>
        <p className="mb-3 text-sm leading-relaxed text-muted">{t('bayanMuallaqatAbout')}</p>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{featured.map(card)}</div>
        <h2 className="mt-8 font-display text-xl font-bold leading-loose">{t('bayanAllPoems')}</h2>
      </section>}
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
      {failed ? (notSetUp ? <p role="status" data-bayan-not-set-up>{t('bayanNotSetUp')}</p> : <div role="alert"><p>{t('bayanUnavailable')}</p><button type="button" data-bayan-retry onClick={retry} className="mt-2 rounded border border-subtle p-3">{t('addTryAgain')}</button></div>) : !items.length ? !loading && !listPending && <p role="status">{t('bayanEmpty')}</p> : items.map(card)}
      </div>
      {!failed && <div className="flex justify-between gap-3"><button type="button" disabled={loading || !after || history.key !== cursorKey || !history.cursors.length} onClick={() => { setLoading(true); setAfter(history.cursors.at(-1)!); setHistory(value => ({ ...value, cursors: value.cursors.slice(0, -1) })); }}>{t('bayanPrevious')}</button><button type="button" disabled={loading || next === null} onClick={() => { if (next === null) return; setLoading(true); setHistory(value => ({ key: cursorKey, cursors: [...(value.key === cursorKey ? value.cursors : []), after] })); setAfter(next); }}>{t('bayanNext')}</button></div>}
    </div>
    </>}
    </div>
  </section>;
}
