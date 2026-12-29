'use client';

import { quranResourceName, quranTagName } from '../../../shared/quran-resource-names';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, Download, FolderOpen, RefreshCw, Search, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import { QURAN_CATEGORIES, type QuranCategory, type QuranError, type QuranLibrary, type QuranResource, type QuranJob } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { useOptionalTab, useThemeLanguage } from '../context/WorkspaceContext';
import { QuranReaderView } from './QuranReaderView';
import { QuranKhatmah } from './QuranKhatmah';
import { QuranFrequencyPanel } from './QuranFrequencyPanel';
import { QURAN_OPEN_EVENT } from '../../utils/quran-navigation';
import { isTabEventTarget } from '../../utils/study-navigation';
import { quranErrorKeys as errorKeys } from '../../utils/quran-errors';
import { quranResourceBundles, quranResourceGuidance, type QuranResourceBundle, type QuranResourceFeature } from '../../../shared/quran-resource-guidance';
import { qulLicence, qulRights } from '../../../shared/qul-licences';
import { readerPresets } from '../../../shared/quran-resource-presets';

export const quranCategoryKeys: Record<QuranCategory, TranslationKey> = {
  'quran-script': 'quranCatScript', 'mushaf-layout': 'quranCatLayout', font: 'quranCatFont', 'quran-metadata': 'quranCatMetadata', translation: 'quranCatTranslation', tafsir: 'quranCatTafsir', recitation: 'quranCatRecitation', transliteration: 'quranCatTransliteration', 'surah-info': 'quranCatSurah', 'ayah-topics': 'quranCatTopics', morphology: 'quranCatMorphology', mutashabihat: 'quranCatMutashabihat', 'similar-ayah': 'quranCatSimilar', 'ayah-theme': 'quranCatTheme',
};
type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Tab = 'all' | 'installed' | 'downloads';
/** KEY-488: the QUL sign-in kept by QUL's own "Remember me". */
function QulSignIn({ t, onSignIn }: { t: Translate; onSignIn: () => void }) {
  const [signedIn, setSignedIn] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    const client = window.electronAPI?.quran;
    if (!client?.signInState) return;
    let alive = true;
    const check = () => { void client.signInState!().then(result => { if (alive && result.ok) setSignedIn(result.data); }).catch(() => {}); };
    check();
    // QUL is asked again only after the user opened its sign-in window.
    const onFocus = () => { if (asked.current) { asked.current = false; check(); } };
    window.addEventListener('focus', onFocus);
    return () => { alive = false; window.removeEventListener('focus', onFocus); };
  }, []);
  const signOut = () => { void window.electronAPI.quran.signOut?.().then(result => { if (result.ok) setSignedIn(false); }).catch(() => {}); };
  return signedIn
    ? <span data-qul-signed-in className="inline-flex flex-wrap items-center gap-2 text-sm"><span className="text-emerald-700 dark:text-emerald-300">{t('quranSignedIn')}</span><button type="button" onClick={signOut} className="rounded-xl border border-subtle px-3 py-2 text-sm">{t('quranSignOut')}</button></span>
    : <><button type="button" onClick={() => { asked.current = true; onSignIn(); }} className="rounded-xl border border-subtle px-3 py-2 text-sm">{t('quranSignIn')}</button><span className="text-xs leading-relaxed text-muted">{t('quranRememberHint')}</span></>;
}
const bundleLabels: Record<QuranResourceBundle, [TranslationKey, TranslationKey]> = {
  'hafs-reader': ['quranBundleHafsReader', 'quranBundleHafsReaderDescription'],
  'hafs-study': ['quranBundleHafsStudy', 'quranBundleHafsStudyDescription'],
  'hafs-v4': ['quranBundleV4', 'quranBundleV4Description'],
  'warsh-reader': ['quranBundleWarsh', 'quranBundleWarshDescription'],
};
const featureLabels: Record<QuranResourceFeature, TranslationKey> = { search: 'quranFeatureSearch', words: 'quranFeatureWords', footnotes: 'quranFeatureFootnotes', tafsir: 'quranFeatureTafsir', glyphs: 'quranFeatureGlyphs', vectors: 'quranFeatureVectors', recitation: 'quranFeatureRecitation', timings: 'quranFeatureTimings', morphology: 'quranFeatureMorphology', topics: 'quranFeatureTopics', transliteration: 'quranFeatureTransliteration', metadata: 'quranFeatureMetadata' };

export function QuranResourceRecommendations({ t, busy, onInstall }: { t: Translate; busy: boolean; onInstall: (ids: string[]) => void }) {
  return <section aria-label={t('quranRecommendationTitle')} className="space-y-3"><h2 className="font-semibold">{t('quranRecommendationTitle')}</h2><div className="grid gap-3 md:grid-cols-2">{quranResourceBundles.map(bundle => <article key={bundle.id} className="rounded-xl border border-subtle bg-surface p-4 space-y-2"><h3 className="font-semibold text-sm">{t(bundleLabels[bundle.id][0])}</h3><p className="text-sm text-muted leading-relaxed">{t(bundleLabels[bundle.id][1])}</p><button type="button" disabled={busy} onClick={() => onInstall([...bundle.resources])} className="rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-40">{t('quranInstallBundle')}</button></article>)}</div><p className="text-xs text-muted leading-relaxed">{t('quranDependencyHint')}</p></section>;
}
const empty: QuranLibrary = { resources: [], installed: [], jobs: [], directory: '', hasMore: false, catalogStatus: 'cached-partial' };

export function QuranLibraryPanel({ library, t, lang, tab, onDownload, onImport, onRemove, onCancel, onRetry, busy, selectedIds = [], onSelect, readableIds = [] }: {
  library: QuranLibrary; t: Translate; lang: 'ar' | 'en'; tab: Tab; busy: boolean;
  onDownload: (resource: QuranResource) => void; onImport: (resource: QuranResource) => void;
  onRemove: (id: string) => void; onCancel: (id: string) => void;
  onRetry?: (resourceId: string, job?: QuranJob) => void;
  selectedIds?: string[]; readableIds?: string[]; onSelect?: (id: string, checked: boolean) => void;
}) {
  const size = (bytes: number) => new Intl.NumberFormat(lang, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(bytes / 1048576);
  if (tab === 'downloads') return <div className="space-y-3">
    {!library.jobs.length && <p className="p-6 text-muted leading-relaxed">{t('quranNoDownloads')}</p>}
    {library.jobs.map(job => {
      const active = ['queued', 'awaiting-download', 'downloading', 'installing'].includes(job.state);
      const stateKeys: Record<typeof job.state, TranslationKey> = { queued: 'quranQueued', 'awaiting-download': 'quranAwaiting', downloading: 'quranDownloading', installing: 'quranInstalling', complete: 'quranComplete', failed: 'quranFailed', cancelled: 'quranCancelled' };
      return <article key={job.id} className="rounded-2xl border border-subtle bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="min-w-0 break-words font-semibold leading-relaxed" dir="auto">{quranResourceName({ resourceId: job.resourceId, title: job.title }, lang)}</h3>{active && <button type="button" onClick={() => onCancel(job.id)} className="rounded-lg border border-subtle px-3 py-2 text-sm inline-flex gap-2 items-center"><X className="size-4" />{t('quranCancel')}</button>}</div>
        <p className="text-sm text-muted" role="status">{t(stateKeys[job.state])}{job.error ? ` — ${t(errorKeys[job.error])}` : ''}</p>
        {job.recitation && <p className="text-sm text-muted">{job.recitation.surah ? `${t('quranSurah')} ${new Intl.NumberFormat(lang).format(job.recitation.surah)}` : t('quranAudioWholeQuran')}</p>}
        {!active && job.state !== 'complete' && onRetry && <button type="button" disabled={busy} onClick={() => onRetry(job.resourceId, job)} className="rounded-lg border border-subtle px-3 py-2 text-sm disabled:opacity-50">{t('quranRetry')}</button>}
        {job.state === 'downloading' && <><progress className="w-full h-2 accent-pale-sky-500" value={job.total > 0 ? job.received : undefined} max={job.total || 1} aria-label={t('quranDownloading')} /><p className="text-xs text-muted">{job.progressUnit === 'files' ? t('quranAudioFilesProgress', { completed: job.received, total: job.total }) : `${size(job.received)}${job.total > 0 ? ` / ${size(job.total)}` : ` · ${t('quranSizeUnknown')}`}`}</p></>}
      </article>;
    })}
  </div>;
  const resources = tab === 'installed' ? library.installed.map(pack => pack.resource) : library.resources;
  return <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
    {!resources.length && <p className="col-span-full rounded-2xl border border-dashed border-subtle p-8 text-muted leading-relaxed">{t(tab === 'installed' ? 'quranNoInstalled' : 'quranNoResources')}</p>}
    {resources.map((resource, position) => {
      const pack = tab === 'installed' ? library.installed[position] : library.installed.find(item => item.resource.id === resource.id);
      const guidance = quranResourceGuidance(resource);
      const local = Boolean(pack || library.localResources?.includes(resource.id));
      return <article key={pack?.id || resource.id} className="min-w-0 rounded-2xl border border-subtle bg-surface p-4 flex flex-col gap-3">
        {tab === 'all' && onSelect && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedIds.includes(resource.id)} disabled={guidance.importOnly} onChange={event => onSelect(resource.id, event.target.checked)} />{t('quranSelectResource')}</label>}
        <div className="flex items-start gap-3"><BookOpen className="size-5 text-primary-text shrink-0 mt-1" /><div className="min-w-0"><p className="text-xs text-muted mb-1">{t(quranCategoryKeys[resource.category])}</p><h3 dir="auto" className="font-semibold text-main text-base leading-relaxed break-words">{quranResourceName(resource, lang)}</h3></div></div>
        <p className="text-xs leading-relaxed text-muted">{t(local ? 'quranLocalNoAccount' : resource.downloadAccess === 'sign-in-required' ? 'quranSourceSignIn' : 'quranAccessCheck')}</p>
        <details className="text-xs"><summary className="w-fit cursor-pointer rounded-lg py-0.5 text-muted hover:text-main">{t('quranResourceDetails')}</summary><div className="mt-2 space-y-2">
        <p data-quran-rights={qulRights(resource.id, resource.restricted)} className="text-xs text-muted leading-relaxed">{t(resource.restricted ? 'quranRightsCopyrighted' : qulLicence(resource.id) ? 'quranRightsStated' : qulRights(resource.id, false) === 'unstated' ? 'quranRightsUnstated' : 'quranRightsNotice')}{qulLicence(resource.id) && <> <bdi dir="auto" lang="en">{qulLicence(resource.id)}</bdi></>}</p>
        <p className="text-xs text-muted leading-relaxed">{t(guidance.supported || (pack && readableIds.includes(pack.id)) ? (pack && readableIds.includes(pack.id) ? 'quranReaderReady' : 'quranReaderSupported') : !pack && guidance.standardKind ? 'quranReaderWhenStandard' : 'quranStorageOnly')}</p>
        {guidance.unmatched && <p data-quran-unmatched={guidance.unmatched} className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">{t(guidance.unmatched === 'incomplete' ? 'quranLayoutIncomplete' : 'quranLayoutUnstated')}</p>}
        <p className="text-xs text-muted leading-relaxed">{t(guidance.profile === 'hafs' ? 'quranProfileHafs' : guidance.profile === 'warsh' ? 'quranProfileWarsh' : guidance.profile === 'shared-layout' ? 'quranProfileSharedLayout' : 'quranProfileUnverified')}</p>
        <p className="text-xs text-muted">{t('quranPreferredFormat', { format: guidance.preferredFormat === 'source' ? t('quranFormatAuto') : guidance.preferredFormat })}</p>
        {resource.tags.length > 0 && <p dir="auto" className="text-xs text-muted leading-relaxed break-words">{resource.tags.map(tag => quranTagName(tag, lang)).join(' · ')}</p>}
        {guidance.requirements.length > 0 && <p className="text-xs text-muted leading-relaxed">{t('quranRequiredResources', { resources: guidance.requirements.map(id => quranResourceName({ resourceId: id, title: readerPresets.find(preset => preset.id === id)?.title || library.resources.find(item => item.id === id)?.title || library.installed.find(item => item.resource.id === id)?.resource.title }, lang) || id).join(' · ') })}</p>}
        {guidance.features.length > 0 && <ul className="flex flex-wrap gap-2">{guidance.features.map(feature => <li key={feature} className="text-xs rounded-lg bg-emerald-500/10 px-2 py-1">{t(featureLabels[feature])}</li>)}</ul>}
        {guidance.audioMetadataOnly && <p className="text-xs text-muted leading-relaxed">{t('quranAudioDatasetOnly')}</p>}
        </div></details>
        {pack && <div className="rounded-xl bg-canvas p-3 text-sm leading-relaxed"><p className="font-semibold">{t('quranStored')} · {size(pack.bytes)}</p><p className="text-muted mt-1">{t('quranStoredHint')}</p></div>}
        <div className="mt-auto flex flex-wrap gap-2">
          {tab === 'all' && <>{!guidance.importOnly && <button type="button" disabled={busy} onClick={() => onDownload(resource)} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-primary text-primary-contrast text-sm disabled:opacity-50"><Download className="size-4" />{t('quranDownload')}</button>}<button type="button" disabled={busy} onClick={() => onImport(resource)} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-subtle text-sm disabled:opacity-50"><Upload className="size-4" />{t('quranImport')}</button></>}
          {tab === 'installed' && pack && <button type="button" disabled={busy} onClick={() => onRemove(pack.id)} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-subtle text-sm disabled:opacity-50"><Trash2 className="size-4" />{t('quranRemove')}</button>}
        </div>
      </article>;
    })}
  </div>;
}

export function QuranResourceView({ requestedTab }: { requestedTab?: { tab: Tab; key: number } | null } = {}) {
  const { t, lang, dir } = useThemeLanguage();
  const [library, setLibrary] = useState<QuranLibrary>(empty);
  const [tab, setTab] = useState<Tab>(requestedTab?.tab ?? 'all');
  const [lastRequestedKey, setLastRequestedKey] = useState(requestedTab?.key ?? 0);
  if (requestedTab && requestedTab.key !== lastRequestedKey) {
    setLastRequestedKey(requestedTab.key);
    setTab(requestedTab.tab);
  }
  const [category, setCategory] = useState<QuranCategory | 'all'>('tafsir'); // most come here for a book to read
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [readableIds, setReadableIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const load = useCallback(async () => {
    const request = ++generation.current;
    const api = window.electronAPI?.quran;
    if (!api) { setError('quranDesktopRequired'); setLoading(false); return; }
    try {
      const result = await api.library({ category: tab === 'all' && category !== 'all' ? category : undefined, search: tab === 'all' ? search : undefined, offset, view: tab });
      if (request !== generation.current) return;
      if (result.ok) setLibrary(result.data); else setError(errorKeys[result.error]);
    } catch { if (request === generation.current) setError('quranStorageError'); }
    finally { if (request === generation.current) setLoading(false); }
  }, [category, search, offset, tab]);
  const latestLoad = useRef(load);
  useEffect(() => { latestLoad.current = load; }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 120);
    const unsubscribe = window.electronAPI?.quran?.onChanged(() => { void load(); });
    return () => { clearTimeout(timer); invalidate(); unsubscribe?.(); };
  }, [load, invalidate]);
  // Which installed packs the reader can really use.
  useEffect(() => {
    const client = window.electronAPI?.quran;
    if (!client?.readerCatalog) return;
    let alive = true;
    const check = () => { void client.readerCatalog().then(result => { if (alive && result.ok) setReadableIds(result.data.sources.map(source => source.id)); }).catch(() => {}); };
    check();
    const unsubscribe = client.onChanged?.(check);
    return () => { alive = false; unsubscribe?.(); };
  }, []);
  const perform = async (action: () => Promise<{ ok: boolean; error?: QuranError }>) => {
    setBusy(true);
    setError(null);
    try { const result = await action(); if (!result.ok) setError(errorKeys[result.error || 'storage']); await latestLoad.current(); }
    catch { setError('quranStorageError'); }
    finally { setBusy(false); }
  };
  const api = () => window.electronAPI.quran;
  return <section dir={dir} className="flex-1 min-w-0 min-h-0 flex flex-col text-main" aria-label={t('navQuran')}>
    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-5xl space-y-5">
      <div className="flex w-fit rounded-xl bg-canvas p-0.5" role="tablist" aria-label={t('quranResources')}>
        {(['all', 'installed', 'downloads'] as const).map(value => <button key={value} type="button" role="tab" aria-selected={value === tab} onClick={() => { setTab(value); setOffset(0); }} className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold leading-relaxed text-muted focus-visible:outline-2 focus-visible:outline-focus aria-selected:bg-surface aria-selected:text-main aria-selected:shadow-sm">{t(value === 'all' ? 'quranAllResources' : value === 'installed' ? 'quranInstalled' : 'quranDownloads')}</button>)}
      </div>
      {tab === 'all' && <><div className="flex flex-wrap gap-3"><label className="text-sm flex flex-col gap-1 min-w-0 flex-1">{t('quranCategory')}<select value={category} onChange={event => { setCategory(event.target.value as QuranCategory | 'all'); setOffset(0); }} className="w-full rounded-xl border border-subtle bg-surface px-3 py-2 min-w-0"><option value="all">{t('quranAllKinds')}</option>{QURAN_CATEGORIES.map(value => <option key={value} value={value}>{t(quranCategoryKeys[value])}</option>)}</select></label><label className="text-sm flex flex-col gap-1 min-w-0 flex-1">{t('quranSearch')}<span className="flex items-center gap-2 rounded-xl border border-subtle bg-surface px-3 py-2"><Search className="size-4 shrink-0" /><input value={search} maxLength={200} onChange={event => { setSearch(event.target.value); setOffset(0); }} className="bg-transparent w-full min-w-0 outline-none" placeholder={t('quranSearchPlaceholder')} /></span></label></div><p className="text-xs text-muted leading-relaxed">{t('quranCatalogNotice')}</p></>}
      {tab === 'all' && selectedIds.length > 0 && <div data-quran-selection className="flex flex-wrap items-center gap-2 rounded-2xl border border-subtle bg-surface p-4">
        <button type="button" disabled={busy} onClick={() => setSelectedIds(previous => [...new Set([...previous, ...library.resources.map(resource => resource.id)])])} className="rounded-xl border border-subtle px-3 py-2 text-sm">{t('quranSelectResults')}</button>
        <button type="button" onClick={() => setSelectedIds([])} className="rounded-xl border border-subtle px-3 py-2 text-sm">{t('quranClearSelection')}</button>
        <button type="button" disabled={busy || !selectedIds.length} onClick={() => { setTab('downloads'); void perform(() => api().downloadBatch(selectedIds)); }} className="rounded-xl bg-primary text-primary-contrast px-4 py-2 text-sm disabled:opacity-40">{t('quranDownloadSelected', { count: selectedIds.length })}</button>
      </div>}
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 leading-relaxed">{t(error)}</p>}
      {loading ? <p role="status" className="text-muted">{t('quranLoading')}</p> : <QuranLibraryPanel library={library} t={t} lang={lang} tab={tab} busy={busy} selectedIds={selectedIds} readableIds={readableIds} onSelect={(id, checked) => setSelectedIds(previous => checked ? [...new Set([...previous, id])] : previous.filter(value => value !== id))} onDownload={resource => { setTab('downloads'); void perform(() => api().downloadBatch([resource.id])); }} onImport={resource => { setTab('downloads'); void perform(() => api().importFile(resource.id)); }} onRemove={id => { if (window.confirm(t('quranRemoveConfirm'))) void perform(() => api().remove(id)); }} onCancel={id => { void perform(() => api().cancel(id)); }} onRetry={(id, job) => { void perform(() => job?.recitation ? api().downloadRecitation(job.recitation) : api().downloadBatch([id])); }} />}
      {tab !== 'downloads' && <div className="flex flex-wrap gap-3"><button type="button" disabled={offset === 0} onClick={() => setOffset(value => Math.max(0, value - 60))} className="border border-subtle rounded-xl px-3 py-2 text-sm disabled:opacity-40">{t('quranPrevious')}</button><button type="button" disabled={!library.hasMore} onClick={() => setOffset(value => value + 60)} className="border border-subtle rounded-xl px-3 py-2 text-sm disabled:opacity-40">{t('quranNext')}</button></div>}
      <details data-quran-library-more className="rounded-2xl border border-subtle bg-surface p-4"><summary className="cursor-pointer text-sm font-semibold leading-relaxed">{t('quranLibraryMore')}</summary><div className="mt-4 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
        <QulSignIn t={t} onSignIn={() => void perform(() => api().signIn())} />
          <button type="button" disabled={busy} onClick={() => void perform(() => api().chooseDirectory())} className="inline-flex gap-2 items-center border border-subtle rounded-xl px-3 py-2 text-sm disabled:opacity-50"><FolderOpen className="size-4" />{t('quranDirectory')}</button><button type="button" disabled={busy} onClick={() => void perform(() => (async () => { for (const kind of category === 'all' ? QURAN_CATEGORIES : [category]) { const result = await api().refresh(kind); if (!result.ok) return result; } return { ok: true }; })())} className="inline-flex gap-2 items-center border border-subtle rounded-xl px-3 py-2 text-sm disabled:opacity-50"><RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />{t('quranRefresh')}</button>
        </div>
      <div className="flex gap-3"><ShieldCheck className="size-5 text-muted shrink-0 mt-1" /><div className="text-sm leading-relaxed min-w-0"><p>{t('quranCatalogAccessNotice')}</p><p className="text-muted mt-1">{t('quranQiraatHint')}</p></div></div>
      <QuranResourceRecommendations t={t} busy={busy} onInstall={ids => { setTab('downloads'); void perform(() => api().downloadBatch(ids)); }} />
        <p className="text-xs leading-relaxed text-muted">{t('quranBatchHint')}</p>
      <p className="text-xs text-muted break-all leading-relaxed">{t('quranLocationHint')} <bdi>{library.directory}</bdi></p>
      </div></details>
    </div></div>
  </section>;
}

export function QuranView() {
  const { t, dir } = useThemeLanguage();
  const tab = useOptionalTab();
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  const [view, setView] = useState<'reader' | 'resources' | 'khatmah' | 'frequency'>(() => {
    try {
      const pending = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('baglib.quran.open-place') : null;
      if (pending === 'resources' || pending === 'khatmah' || pending === 'frequency') {
        sessionStorage.removeItem('baglib.quran.open-place');
        return pending;
      }
    } catch { /* ignore storage errors */ }
    return 'reader';
  });
  const [resourcesTab, setResourcesTab] = useState<{ tab: Tab; key: number } | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      if (!isTabEventTarget(tabRef.current, event)) return;
      setView('reader');
    };
    const openPlace = (event: Event) => {
      const place = (event as CustomEvent<string>).detail;
      if (place === 'resources' || place === 'khatmah' || place === 'frequency' || place === 'reader') {
        setView(place);
      }
    };
    window.addEventListener(QURAN_OPEN_EVENT, open);
    window.addEventListener('baglib:quran-place', openPlace);
    return () => {
      window.removeEventListener(QURAN_OPEN_EVENT, open);
      window.removeEventListener('baglib:quran-place', openPlace);
    };
  }, []);
  const handleGetMushaf = useCallback(() => {
    const bundle = quranResourceBundles.find(item => item.id === 'hafs-reader');
    if (bundle && window.electronAPI?.quran?.downloadBatch) {
      void window.electronAPI.quran.downloadBatch([...bundle.resources]).catch(() => {});
      setResourcesTab(prev => ({ tab: 'downloads', key: (prev?.key ?? 0) + 1 }));
    }
    setView('resources');
  }, []);
  const title = { reader: 'quranRead', resources: 'settingProfile', khatmah: 'khatmahTitle', frequency: 'quranFrequencyTitle' } as const;
  return <div dir={dir} className="flex-1 min-h-0 min-w-0 flex flex-col">
    {view !== 'reader' && <nav aria-label={t('navQuran')} className="flex shrink-0 items-center gap-3 border-b border-subtle bg-surface px-3 py-2">
      <button type="button" data-quran-view="reader" onClick={() => setView('reader')} className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-subtle px-3 py-1.5 text-sm leading-relaxed hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t('navQuran')}</button>
      <h1 data-quran-view-title={view} className="text-sm font-bold leading-relaxed">{t(title[view])}</h1>
    </nav>}
    <div className={`${view === 'reader' ? 'flex' : 'hidden'} flex-1 min-h-0 min-w-0`}><QuranReaderView visible={view === 'reader'} onPlace={setView} onGetMushaf={handleGetMushaf} /></div>
    <div data-quran-resources className={`${view === 'resources' ? 'flex' : 'hidden'} flex-1 min-h-0 min-w-0`}><QuranResourceView requestedTab={resourcesTab} /></div>
    {view === 'khatmah' && <QuranKhatmah />}
    {view === 'frequency' && <QuranFrequencyPanel />}
  </div>;
}
