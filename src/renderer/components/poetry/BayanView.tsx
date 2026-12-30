'use client';
import { FeatureNotice } from '../features/FeatureNotice';
import { useEdition } from '../../hooks/useEdition';
import React, { useEffect, useState } from 'react';
import { useOptionalTab, useThemeLanguage } from '../context/WorkspaceContext';
import { BookOpen, ChevronDown, Feather, Package, RefreshCw, SearchX, UsersRound } from 'lucide-react';
import { versesText } from './verse-count';
import { BarAction, BarName, BarSearch, BarViews, ScreenBar } from '../ui/ScreenBar';
import { FilterMenu, FilterWord, type FilterChoice } from '../ui/FilterMenu';
import { CONTINUE_KEY, continueReading } from '../islamic/continue-reading';
import type { PoetrySummary, PoetryDetail, PoetryFacets, PoetryProvisionStatus } from '../../../shared/types/poetry';
import { PoetryReader } from './PoetryReader';
import { PoetBrowser } from './PoetBrowser';
import { PoetHits, usePoetHit } from './PoetHits';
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
  const { poetryErasSoon } = useEdition();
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
    const isFresh = after === 0;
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
        setItems(prev => (isFresh ? result.data.items : [...prev, ...result.data.items.filter(item => !prev.some(p => p.id === item.id))]));
        if (isFresh && resultsElement.current) resultsElement.current.scrollTop = 0;
      }).catch(() => { if (alive) { setFault('failed'); setLoading(false); } });
    }, isFresh ? 250 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, after, language, era, meter, theme, variant, location, poetId, collection, revision, listPending, listChosen, listIds]);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setWaited(true), LONG_WAIT);
    return () => { clearTimeout(timer); setWaited(false); };
  }, [loading]);

  // BYN-05: a name that was typed alone may be a poet: that poet and those poems come first.
  const hit = usePoetHit(view === 'poems' && poetId === undefined && !era && !meter && !theme && !variant && !location && !collection && !listChosen ? query.trim() : '', language);
  const shownItems = hit.poets.length ? items.filter(item => !hit.poets.some(poet => poet.id === item.poetId)) : items;

  const retry = () => { setFault(null); setLoading(true); setRevision(value => value + 1); };
  // KEY-707: before the collection is set up, say so instead of showing an error.
  const notSetUp = !!provision && provision.phase !== 'error' && provision.phase !== 'ready';

  const formatVerseCount = (item: PoetrySummary) => {
    const count = item.language === 'ar' && item.layoutType === 'bayt' ? Math.ceil(item.verseCount / 2) : item.verseCount;
    return versesText(t, lang, count);
  };

  const card = (item: PoetrySummary) => <article key={item.id} dir={item.language === 'ar' ? 'rtl' : 'ltr'} className="rounded-2xl border border-border bg-surface p-4 text-start leading-loose shadow-xs transition-colors hover:bg-surface-raised focus-within:border-primary sm:p-5">
    <h2 className="font-semibold text-lg leading-loose"><button type="button" data-bayan-poem className="w-full text-start rounded focus-visible:outline-2 focus-visible:outline-focus" onClick={() => void openPoem(item.id)}>{item.title || item.poetName}</button></h2>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-primary-text">{item.poetName}</p>
      <ListItemControls item={{ kind: 'poem', itemRef: poemListRef(item.id), label: [item.title, item.poetName].filter(Boolean).join(' — ') }} heldBy={poemMembership[poemListRef(item.id)] ?? []} lists={lists} onFilter={id => { listFilter.only(id); setAfter(0); }} />
    </div>
    <p className="mt-1 text-xs text-muted leading-loose">{[item.meter, item.theme, formatVerseCount(item)].filter(Boolean).map((part, index) => <React.Fragment key={index}>{index > 0 && ' · '}<bdi>{part}</bdi></React.Fragment>)}</p>
    {item.match && <PoetryExcerpt lines={item.match.lines} query={matchedQuery} onOpen={() => void openPoem(item.id, item.match!.from, item.match!.from + item.match!.lines.length - 1)} />}
  </article>;

  const untouched = language === 'ar' && !query.trim() && !collection && poetId === undefined && !era && !meter && !theme && !variant && !location && !listChosen;
  const totalInLanguage = facets?.languages.find(item => item.language === language)?.count ?? 0;

  if (poem) return <PoetryReader key={`${poem.id}:${initialVerse}:${initialTo}`} initialVerse={initialVerse} initialTo={initialTo} poem={poem} onBack={() => setPoem(null)} onPoet={id => { setPoetName(poem.poet_name ?? ''); setView('poems'); setPoem(null); setPoetId(id); setQuery(''); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setAfter(0); }} />;

  const anew = (change: () => void) => { change(); setAfter(0); };
  const clear = () => anew(() => { setPoetId(undefined); setEra(''); setMeter(''); setTheme(''); setVariant(''); setLocation(''); setCollection(''); listFilter.clear(); });
  const facet = (id: string, key: 'bayanEra' | 'bayanMeter' | 'bayanTheme' | 'bayanLanguageType' | 'bayanLocation', value: string, update: (value: string) => void, options?: readonly string[] | null): FilterChoice[] => options?.length ? [{ id, label: t(key), value, none: '', onChange: nextValue => anew(() => update(nextValue)), options: [{ value: '', label: t('bayanAll') }, ...options.map(option => ({ value: option, label: option }))] }] : [];
  const held = lists.filter(list => list.counts.poem > 0 || listFilter.chosen.includes(list.id));
  const choices: FilterChoice[] = [
    { id: 'language', label: t('bayanLanguage'), value: language, onChange: value => { clear(); setLanguage(value as 'ar' | 'en'); }, options: (['ar', 'en'] as const).map(value => { const count = facets?.languages.find(item => item.language === value)?.count ?? 0; return { value, label: `${t(value === 'ar' ? 'bayanArabic' : 'bayanEnglish')} · ${count ? count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US') : t('bayanComingSoon')}` }; }) },
    ...(view === 'poems' && language === 'ar' && featured.length > 0 ? [{ id: 'collection', label: t('bayanCollection'), value: collection, none: '', onChange: (value: string) => anew(() => setCollection(value as '' | 'muallaqat')), options: [{ value: '', label: t('bayanAll') }, { value: 'muallaqat', label: t('bayanMuallaqat') }] }] : []),
    ...facet('era', 'bayanEra', era, setEra, facets?.eras).map(choice => ({ ...choice, options: [...choice.options, ...(language === 'ar' ? poetryErasSoon.filter(value => !facets?.eras.includes(value)) : []).map(value => ({ value, label: value, group: t('comingSoon'), disabled: true }))] })),
    ...facet('location', 'bayanLocation', location, setLocation, facets?.locations),
    ...(view === 'poems' ? [...facet('meter', 'bayanMeter', meter, setMeter, facets?.meters), ...facet('theme', 'bayanTheme', theme, setTheme, facets?.themes), ...facet('variant', 'bayanLanguageType', variant, setVariant, variants)] : []),
    ...(view === 'poems' && held.length ? [{ id: 'list', label: t('bayanInList'), value: listFilter.chosen[0] ?? '', none: '', onChange: (value: string) => anew(() => { if (value) listFilter.only(value); else listFilter.clear(); }), options: [{ value: '', label: t('bayanAll') }, ...held.map(list => ({ value: list.id, label: `${listName(list, t)} · ${list.counts.poem.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}` }))] }] : []),
  ];
  const narrowed = choices.filter(choice => choice.none !== undefined && choice.value !== choice.none);
  const openOne = () => { if (last) { void openPoem(last.id, last.from, last.to); return; } const from = featured.length ? featured : items; if (from.length) void openPoem(from[Math.floor(Math.random() * from.length)].id); };
  const latinInArabic = language === 'ar' && /[a-zA-Z]/u.test(query) && !/[\u0600-\u06FF]/u.test(query);

  const percent = provision?.total ? Math.min(100, Math.round((provision.downloaded / provision.total) * 100)) : null;

  return <section data-bayan-view dir={dir} className="flex h-full min-h-0 flex-col bg-canvas">
    <ScreenBar name={<BarName>{t('bayanPoetry')}</BarName>}
      end={!failed && !installing ? <><BarViews value={view} onChange={value => setView(value)} label={t('bayanPoetry')} attribute="data-bayan-show" options={[{ value: 'poems' as const, label: t('bayanPoems'), icon: <Feather className="size-4" /> }, { value: 'poets' as const, label: t('bayanPoets'), icon: <UsersRound className="size-4" /> }]} />
        <FilterMenu mark="bayan" choices={choices} count={poetId === undefined ? 0 : 1} onClear={clear} /></> : undefined}
      action={!failed && !installing ? <BarAction data-bayan-open-one disabled={!last && !featured.length && !items.length} title={last?.label} icon={<BookOpen className="size-4" aria-hidden="true" />} onClick={openOne}>{t(last ? 'bayanContinue' : 'bayanOpenPoem')}</BarAction> : undefined}>
      {!failed && !installing && <BarSearch value={query} onChange={value => anew(() => setQuery(value))} placeholder={t(view === 'poets' ? 'bayanPoetSearch' : 'bayanBarSearch')} label={t(view === 'poets' ? 'bayanPoetSearch' : 'bayanSearch')} inputProps={{ 'data-bayan-search': true }} />}
    </ScreenBar>
    {!failed && !installing && (narrowed.length > 0 || poetId !== undefined) && <div data-bayan-narrowed className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-surface px-3 pb-2 sm:px-5">
      {poetId !== undefined && <FilterWord mark="bayan" id="poet" onRemove={() => anew(() => setPoetId(undefined))}>{poetName || items[0]?.poetName || t('bayanPoets')}</FilterWord>}
      {narrowed.map(choice => <FilterWord key={choice.id} mark="bayan" id={choice.id} onRemove={() => choice.onChange('')}>{choice.options.find(option => option.value === choice.value)?.label}</FilterWord>)}
    </div>}
    <div className="flex min-h-0 flex-1 flex-col p-3 sm:px-5">
      {installing ? (
        <div data-bayan-installing role="status" className="m-auto flex w-full max-w-md flex-col items-center gap-3 p-6 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary-text">
            <Feather size={22} aria-hidden="true" />
          </span>
          <h2 className="font-display text-xl font-bold text-main">
            {t(provision.phase === 'unpacking' ? 'bayanUnpackingTitle' : provision.phase === 'importing' ? 'bayanImporting' : 'bayanDownloading')}
          </h2>
          <p className="text-sm leading-relaxed text-muted">{t('bayanUnpackingSubtitle')}</p>
          {provision.total !== null && (provision.phase === 'downloading' || provision.phase === 'unpacking') && (
            <div className="mt-1 w-full space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={percent ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={t(provision.phase === 'unpacking' ? 'bayanUnpacking' : 'bayanDownloading')}>
                <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent ?? 0}%` }} />
              </div>
              <div className="flex items-center justify-between gap-3 text-xs text-muted">
                <output>
                  {percent !== null ? `${percent.toLocaleString(lang)}%` : t('bayanDownloadProgress', { downloaded: (provision.downloaded / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }), total: '—', percent: '—' })}
                </output>
                {provision.phase === 'unpacking' && (
                  <button type="button" data-bayan-import-cancel onClick={() => void cancelImport()} className="font-medium text-primary-text hover:underline">
                    {t('bayanImportCancel')}
                  </button>
                )}
              </div>
            </div>
          )}
          {provision.phase === 'importing' && (
            <output className="text-xs text-muted">{provision.imported.toLocaleString(lang)}</output>
          )}
        </div>
      ) : failed ? (
        <div className="m-auto flex w-full max-w-lg flex-col items-center gap-3 p-6 text-center">
          <div className="w-full"><FeatureNotice id="poetry" /></div>
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary-text">
            <Feather size={22} aria-hidden="true" />
          </span>
          <h2 className="font-display text-xl font-bold text-main" data-bayan-not-set-up={notSetUp || undefined}>
            {provision?.bundled ? t('bayanReadyToUnpackTitle') : t(notSetUp ? 'bayanNotSetUp' : 'bayanUnavailable')}
          </h2>
          {provision?.bundled && (
            <p className="text-sm leading-relaxed text-muted">{t('bayanReadyToUnpackSubtitle')}</p>
          )}
          {provision?.phase === 'error' && (
            <p role="alert" data-bayan-provision-error={provision.error} className="text-sm text-danger">
              {t(provision.error === 'python' ? 'bayanPythonRequired' : provision.error === 'integrity' ? 'bayanIntegrityError' : provision.error === 'space' ? 'bayanPackNoSpace' : provision.error === 'pack' ? 'bayanPackInvalid' : 'bayanUnavailable')}
            </p>
          )}
          {provision?.phase === 'idle' && provision.error === 'cancelled' && (
            <p role="status" data-bayan-import-cancelled className="text-sm text-muted">{t('bayanImportCancelled')}</p>
          )}
          <div className="mt-2 flex flex-col items-center gap-2.5">
            {provision?.bundled && provision.phase !== 'ready' ? (
              <button
                type="button"
                data-bayan-import-bundled
                onClick={() => void importBundled()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-contrast"
              >
                <Package size={16} aria-hidden="true" />
                {t('bayanSetupPoems')}
              </button>
            ) : (
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => void install()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-contrast">{t('bayanInstall')}</button>
                {!notSetUp && <button type="button" data-bayan-retry onClick={retry} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-subtle bg-surface px-4 text-sm font-medium text-main hover:bg-surface-raised">{t('addTryAgain')}</button>}
              </div>
            )}
            <button
              type="button"
              data-bayan-import-pack
              onClick={() => void importPack()}
              className="text-xs font-medium text-muted hover:text-main hover:underline"
            >
              {t('bayanOwnPoetryFile')}
            </button>
          </div>
        </div>
      ) : fault ? (
        <div role="alert" data-bayan-fault={fault} className="m-auto flex max-w-md flex-col items-center gap-2 p-6 text-center">
          <span className="mb-2 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary-text"><RefreshCw className="size-6" aria-hidden="true" /></span>
          <h2 className="font-display text-xl font-bold leading-loose">{t(fault === 'slow' ? 'bayanSlow' : 'bayanFailed')}</h2>
          <p className="text-sm leading-loose text-muted">{t('bayanSlowHint')}</p>
          <button type="button" data-bayan-retry onClick={retry} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-contrast"><RefreshCw className="size-4" aria-hidden="true" />{t('addTryAgain')}</button>
        </div>
      ) : view === 'poets' ? (
        <PoetBrowser
          key={`${language}:${era}:${location}:${query}`}
          query={query}
          language={language}
          era={era}
          location={location}
          onPoet={(id, name) => { setPoetName(name); setQuery(''); setPoetId(id); setAfter(0); setView('poems'); }}
          onLookInPoems={() => setView('poems')}
          onClearSearch={() => anew(() => setQuery(''))}
        />
      ) : (
        <>
          {loading && items.length === 0 && <p role="status" className="pb-2 text-center text-sm text-muted">{t(waited ? 'bayanStillLoading' : 'bayanLoading')}</p>}
          <div ref={resultsElement} aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
            {untouched && featured.length > 0 && <section data-bayan-featured aria-labelledby="bayan-featured" className="mx-auto mb-8 max-w-5xl">
              <h2 id="bayan-featured" className="font-display text-xl font-bold leading-loose">{t('bayanMuallaqat')}</h2>
              <p className="mb-3 text-sm leading-relaxed text-muted">{t('bayanMuallaqatAbout')}</p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{featured.map(card)}</div>
              <h2 className="mt-8 font-display text-xl font-bold leading-loose">{t('bayanAllPoems')}</h2>
            </section>}
            {hit.poets.length > 0 && <PoetHits hit={hit} card={card} onPoet={poet => { setPoetName(poet.name); setQuery(''); setPoetId(poet.id); setAfter(0); }} />}
            {!items.length && !loading && !listPending && !hit.poets.length ? (
              <div role="status" data-bayan-poems-empty className="mx-auto my-12 flex max-w-md flex-col items-center gap-3 p-6 text-center">
                <span className="grid size-12 place-items-center rounded-2xl border border-subtle bg-surface text-muted">
                  <SearchX size={22} aria-hidden="true" />
                </span>
                <h2 className="font-display text-lg font-bold text-main">{t('bayanEmpty')}</h2>
                {latinInArabic && <p className="text-sm text-muted">{t('bayanArabicLettersHint')}</p>}
                {(query.trim() || narrowed.length > 0 || poetId !== undefined) && (
                  <button
                    type="button"
                    data-bayan-clear-all
                    onClick={() => { setQuery(''); clear(); }}
                    className="mt-1 inline-flex min-h-9 items-center rounded-xl border border-subtle bg-surface px-4 text-sm font-medium text-main hover:bg-surface-raised"
                  >
                    {t('bayanClearSearch')}
                  </button>
                )}
              </div>
            ) : (
              <>
                {hit.poets.length > 0 && shownItems.length > 0 && <h2 className="mx-auto mb-3 max-w-5xl text-base font-semibold leading-loose">{t('bayanPoemsNaming')}</h2>}
                <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
                  {shownItems.map(card)}
                </div>
                {items.length > 0 && next !== null && (
                  <div className="my-6 flex flex-col items-center gap-2">
                    <button
                      type="button"
                      data-bayan-show-more
                      disabled={loading}
                      onClick={() => { if (next !== null) setAfter(next); }}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-subtle bg-surface px-5 text-sm font-medium text-main hover:bg-surface-raised disabled:opacity-50"
                    >
                      <ChevronDown size={16} aria-hidden="true" />
                      {t('bayanShowMorePoems')}
                    </button>
                    <p className="text-xs tabular-nums text-muted">
                      {untouched && totalInLanguage > 0
                        ? t('bayanShowingOfTotal', { shown: (items.length + featured.length).toLocaleString(lang), total: totalInLanguage.toLocaleString(lang) })
                        : t('bayanShowingPoemsCount', { shown: items.length.toLocaleString(lang) })}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  </section>;
}
