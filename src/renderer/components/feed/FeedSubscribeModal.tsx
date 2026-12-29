'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crosshair,
  Download,
  Globe,
  Info,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  FeedDirectoryEntry,
  FeedDiscoveryCandidate,
  FeedDomainPillar,
  FeedResolveResult,
  FeedSource,
  SelectorConfig,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';

interface FeedSubscribeModalProps {
  open: boolean;
  directory: FeedDirectoryEntry[];
  onClose: () => void;
  onRefreshBootstrap: () => Promise<void>;
  onSourceAdded?: (source: FeedSource) => void;
}

export const FeedSubscribeModal: React.FC<FeedSubscribeModalProps> = ({
  open,
  directory,
  onClose,
  onRefreshBootstrap,
  onSourceAdded,
}) => {
  const { t, lang, dir } = useThemeLanguage();
  const feedApi = typeof window !== 'undefined' ? window.electronAPI?.feed : undefined;

  const [tab, setTab] = useState<'resolver' | 'directory' | 'selector' | 'transfer'>('resolver');
  const [urlInput, setUrlInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveResult, setResolveResult] = useState<FeedResolveResult | null>(null);

  const [pillar, setPillar] = useState<FeedDomainPillar>('dunya');
  const [categorySlug, setCategorySlug] = useState('general');
  const [slugTouched, setSlugTouched] = useState(false);
  const [advancedSelectorsOpen, setAdvancedSelectorsOpen] = useState(false);

  const toSlug = (raw: string) =>
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'general';

  // Stage 3 custom CSS selector builder
  const [selUrl, setSelUrl] = useState('');
  const [selTitle, setSelTitle] = useState('');
  const [itemSelector, setItemSelector] = useState('article');
  const [titleSelector, setTitleSelector] = useState('h2 a, h3 a');
  const [linkSelector, setLinkSelector] = useState('h2 a, h3 a');
  const [summarySelector, setSummarySelector] = useState('p');
  const [previewItems, setPreviewItems] = useState<{ title: string; url: string }[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [visualPickerOpen, setVisualPickerOpen] = useState(false);
  const pickerHostRef = useRef<HTMLDivElement | null>(null);

  // Stage 4 OPML / Pack transfer
  const [transferText, setTransferText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open || tab !== 'selector' || !visualPickerOpen || !feedApi || !selUrl.trim()) {
      void feedApi?.browserPicker?.(false).catch(() => {});
      void feedApi?.browserHide?.(true).catch(() => {});
      return;
    }

    const syncBounds = () => {
      const el = pickerHostRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 20) return;
      void feedApi
        .browserOpen({
          url: selUrl.trim(),
          bounds: {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
        })
        .then(() => feedApi.browserPicker(true))
        .catch(() => {});
    };

    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    if (pickerHostRef.current) ro.observe(pickerHostRef.current);

    const poller = setInterval(() => {
      void feedApi
        .browserConsumePick()
        .then((picked) => {
          if (!picked) return;
          setItemSelector(picked.itemSelector);
          setTitleSelector(picked.titleSelector);
          setLinkSelector(picked.linkSelector);
          if (picked.summarySelector) setSummarySelector(picked.summarySelector);
          setVisualPickerOpen(false);
          setPreviewing(true);
          void feedApi
            .previewSelector({ url: selUrl.trim(), selectorConfig: picked })
            .then((res) => setPreviewItems((res.items as { title: string; url: string }[]).slice(0, 6)))
            .finally(() => setPreviewing(false));
        })
        .catch(() => {});
    }, 350);

    return () => {
      ro.disconnect();
      clearInterval(poller);
      void feedApi.browserPicker(false).catch(() => {});
      void feedApi.browserHide(true).catch(() => {});
    };
  }, [open, tab, visualPickerOpen, feedApi, selUrl]);

  if (!open) return null;

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedApi || !urlInput.trim()) return;
    setResolving(true);
    setMessage(null);
    try {
      const res = await feedApi.resolveUrl(urlInput.trim());
      setResolveResult(res);
      if (res.requiresCustomSelector) {
        setSelUrl(res.normalizedUrl);
      }
    } finally {
      setResolving(false);
    }
  };

  const handleSubscribeCandidate = async (cand: FeedDiscoveryCandidate) => {
    if (!feedApi) return;
    const added = await feedApi.addSource({
      title: cand.title,
      url: cand.url,
      feedUrl: cand.feedUrl,
      sourceType: cand.sourceType,
      domainPillar: pillar,
      categorySlug: categorySlug.trim() || pillar,
      selectorConfig: cand.selectorConfig ?? null,
      isRaqaiqWird: pillar === 'raqaiq',
    });
    await feedApi.refresh({ scope: 'source', value: added.id }).catch(() => {});
    await onRefreshBootstrap();
    onSourceAdded?.(added);
    onClose();
  };

  const handleSubscribeCatalog = async (catalogId: string) => {
    if (!feedApi) return;
    const added = await feedApi.subscribeCatalog({ catalogId, lang });
    await feedApi.refresh({ scope: 'all' }).catch(() => {});
    await onRefreshBootstrap();
    if (added) onSourceAdded?.(added);
  };

  const handlePreviewSelector = async () => {
    if (!feedApi || !selUrl.trim()) return;
    setPreviewing(true);
    try {
      const cfg: SelectorConfig = {
        itemSelector,
        titleSelector,
        linkSelector,
        summarySelector: summarySelector.trim() || undefined,
      };
      const res = await feedApi.previewSelector({ url: selUrl.trim(), selectorConfig: cfg });
      setPreviewItems((res.items as { title: string; url: string }[]).slice(0, 6));
    } finally {
      setPreviewing(false);
    }
  };

  const handleSaveCustomSelector = async () => {
    if (!feedApi || !selUrl.trim()) return;
    const cfg: SelectorConfig = {
      itemSelector,
      titleSelector,
      linkSelector,
      summarySelector: summarySelector.trim() || undefined,
    };
    const added = await feedApi.addSource({
      title: selTitle.trim() || selUrl.trim(),
      url: selUrl.trim(),
      feedUrl: selUrl.trim(),
      sourceType: 'web_selector',
      domainPillar: pillar,
      categorySlug: categorySlug.trim() || pillar,
      selectorConfig: cfg,
      isRaqaiqWird: pillar === 'raqaiq',
    });
    await feedApi.refresh({ scope: 'source', value: added.id }).catch(() => {});
    await onRefreshBootstrap();
    onSourceAdded?.(added);
    onClose();
  };

  const triggerDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportOpml = async () => {
    if (!feedApi) return;
    const xml = await feedApi.exportOpml();
    setTransferText(xml);
    triggerDownload('baglib-feeds.opml', xml, 'text/xml;charset=utf-8');
  };

  const handleExportPack = async () => {
    if (!feedApi) return;
    const json = await feedApi.exportPack('Baglib Scholarly Feed Pack');
    setTransferText(json);
    triggerDownload('baglib-scholarly-pack.baglib-feeds.json', json, 'application/json;charset=utf-8');
  };

  const handleImportOpmlText = async (rawText?: string) => {
    if (!feedApi) return;
    const body = rawText ?? transferText;
    if (!body.trim()) return;
    const res = await feedApi.importOpml(body);
    await onRefreshBootstrap();
    setMessage(t('feedImportSuccess').replace('{count}', String(res.importedCount)));
  };

  const handleImportPackText = async (rawText?: string) => {
    if (!feedApi) return;
    const body = rawText ?? transferText;
    if (!body.trim()) return;
    const res = await feedApi.importPack(body);
    await onRefreshBootstrap();
    setMessage(t('feedImportSuccess').replace('{count}', String(res.importedCount)));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, kind: 'opml' | 'pack') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setTransferText(content);
      if (kind === 'opml') void handleImportOpmlText(content);
      else void handleImportPackText(content);
    };
    reader.readAsText(file, 'utf-8');
  };

  return (
    <Modal open={open} onClose={onClose} size="xl" title={t('feedSubscribeTitle')}>
      <div dir={dir} className="flex flex-col max-h-[75vh]">
        {/* 4 Tabs */}
        <div className="px-4 pt-2 border-b border-border flex flex-wrap gap-1 bg-canvas/40">
          {(
            [
              ['resolver', t('feedTabResolver')],
              ['directory', t('feedTabDirectory')],
              ['selector', t('feedTabSelector')],
              ['transfer', t('feedTabTransfer')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-t-xl px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                tab === key
                  ? 'border-primary text-primary-text bg-surface'
                  : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {message && (
            <div className="rounded-xl bg-primary/10 px-3 py-2 text-xs font-semibold text-primary-text text-start">
              {message}
            </div>
          )}

          {/* Shared Pillar + Category Controls for Resolver / Selector */}
          {(tab === 'resolver' || tab === 'selector') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-start">
                <span className="text-xs font-bold text-text-muted">{t('feedPillarLabel')}</span>
                <select
                  value={pillar}
                  onChange={(e) => setPillar(e.target.value as FeedDomainPillar)}
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
                >
                  <option value="akhirah">{t('feedPillarAkhirah')}</option>
                  <option value="dunya">{t('feedPillarDunya')}</option>
                  <option value="raqaiq">{t('feedPillarRaqaiq')}</option>
                </select>
              </label>

              <label className="space-y-1 text-start">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-text-muted">
                  <span>{t('feedCategoryPlaceholder')}</span>
                  <span title={t('feedCategorySlugTooltip')} className="cursor-help text-primary-text">
                    <Info className="w-3.5 h-3.5" />
                  </span>
                </span>
                <input
                  type="text"
                  value={categorySlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setCategorySlug(e.target.value);
                  }}
                  onBlur={() => {
                    if (categorySlug.trim()) setCategorySlug(toSlug(categorySlug));
                  }}
                  title={t('feedCategorySlugTooltip')}
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
                />
              </label>
            </div>
          )}

          {tab === 'resolver' && (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleResolve(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={t('feedUrlInputPlaceholder')}
                  className="flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text focus:outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={resolving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {resolving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  <span>{resolving ? t('feedResolving') : t('feedResolveBtn')}</span>
                </button>
              </form>

              {resolveResult && resolveResult.candidates.length === 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-text leading-relaxed space-y-2 text-start">
                  <p>{t('feedNoCandidates')}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelUrl(resolveResult.normalizedUrl);
                      setTab('selector');
                    }}
                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-contrast cursor-pointer"
                  >
                    {t('feedTabSelector')}
                  </button>
                </div>
              )}

              {resolveResult && resolveResult.candidates.length > 0 && (
                <div className="space-y-2">
                  {resolveResult.candidates.map((cand) => (
                    <div
                      key={`${cand.sourceType}:${cand.feedUrl}`}
                      className="rounded-xl border border-border bg-canvas/60 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 text-start">
                        <div className="text-sm font-bold text-text truncate" dir="auto">
                          {cand.title}
                        </div>
                        {cand.via === 'rsshub' && (
                          <div data-feed-candidate-rsshub className="text-[11px] text-primary-text" title={t('feedRssHubCandidateHint')}>
                            {t('feedRssHubCandidate')}
                          </div>
                        )}
                        <div className="text-[11px] text-text-muted truncate" dir="ltr">
                          {cand.feedUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSubscribeCandidate(cand)}
                        className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-white shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('feedSubscribeBtn')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'directory' && (
            <div className="space-y-2.5">
              {directory.map((entry) => {
                const title = lang === 'ar' ? entry.title_ar : entry.title_en;
                return (
                  <div
                    key={entry.catalog_id}
                    className="rounded-xl border border-border bg-canvas/60 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 text-start">
                      <div className="text-sm font-bold text-text truncate" dir="auto">
                        {title}
                      </div>
                      <div className="text-[11px] text-text-muted truncate" dir="ltr">
                        {entry.url}
                      </div>
                    </div>
                    {entry.subscribed ? (
                      <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-600 shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('feedSubscribedBadge')}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSubscribeCatalog(entry.catalog_id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-white shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('feedSubscribeBtn')}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'selector' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedUrlInputPlaceholder')}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={selUrl}
                    onChange={(e) => setSelUrl(e.target.value)}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
                  />
                </label>
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedSourceTitlePlaceholder')}</span>
                  <input
                    type="text"
                    value={selTitle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelTitle(val);
                      if (!slugTouched && val.trim()) setCategorySlug(toSlug(val));
                    }}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
                  />
                </label>
              </div>

              {/* Collapsed by default: hide geeky CSS selectors unless requested */}
              <div className="rounded-xl border border-border bg-canvas/40 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={advancedSelectorsOpen}
                  onClick={() => setAdvancedSelectorsOpen((prev) => !prev)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-bold text-text-muted hover:text-text cursor-pointer"
                >
                  <span>{t('feedAdvancedSelectorsToggle')}</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${advancedSelectorsOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {advancedSelectorsOpen && (
                  <div className="p-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-border">
                    <label className="space-y-1 text-start">
                      <span className="text-xs font-bold text-text-muted">{t('feedSelectorItem')}</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={itemSelector}
                        onChange={(e) => setItemSelector(e.target.value)}
                        className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text font-mono"
                      />
                    </label>
                    <label className="space-y-1 text-start">
                      <span className="text-xs font-bold text-text-muted">{t('feedSelectorTitle')}</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={titleSelector}
                        onChange={(e) => setTitleSelector(e.target.value)}
                        className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text font-mono"
                      />
                    </label>
                    <label className="space-y-1 text-start">
                      <span className="text-xs font-bold text-text-muted">{t('feedSelectorLink')}</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={linkSelector}
                        onChange={(e) => setLinkSelector(e.target.value)}
                        className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text font-mono"
                      />
                    </label>
                    <label className="space-y-1 text-start">
                      <span className="text-xs font-bold text-text-muted">{t('feedSelectorSummary')}</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={summarySelector}
                        onChange={(e) => setSummarySelector(e.target.value)}
                        className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text font-mono"
                      />
                    </label>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-text-muted leading-relaxed text-start">
                {t('feedVisualPickerHint')}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!selUrl.trim()}
                  title={t('feedVisualPickerHint')}
                  onClick={() => setVisualPickerOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer ${
                    visualPickerOpen
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-border bg-surface-raised text-text hover:border-primary'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>{t('feedSelectorVisualPick')}</span>
                  <Info className="w-3 h-3 opacity-70" />
                </button>
                <button
                  type="button"
                  disabled={previewing}
                  onClick={() => void handlePreviewSelector()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3.5 py-2 text-xs font-bold text-text hover:border-primary cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{t('feedSelectorPreviewBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveCustomSelector()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('feedSubscribeBtn')}</span>
                </button>
              </div>

              {visualPickerOpen && (
                <div
                  ref={pickerHostRef}
                  className="h-64 rounded-xl border border-amber-500/40 bg-canvas"
                />
              )}

              {previewItems.length > 0 && (
                <div className="rounded-xl border border-border bg-canvas/70 p-3 space-y-1.5 text-start">
                  <div className="text-xs font-bold text-primary-text">
                    {t('feedSelectorPreviewCount').replace('{count}', String(previewItems.length))}
                  </div>
                  <ul className="space-y-1 text-xs text-text list-disc ps-4">
                    {previewItems.map((it, idx) => (
                      <li key={idx} className="truncate" dir="auto">
                        {it.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tab === 'transfer' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportOpml()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 py-2 text-xs font-bold text-text hover:border-primary cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('feedExportOpml')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPack()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 py-2 text-xs font-bold text-text hover:border-primary cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('feedExportPack')}</span>
                </button>

                <label className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-bold text-text hover:border-primary cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('feedImportOpml')}</span>
                  <input
                    type="file"
                    accept=".opml,.xml,text/xml"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'opml')}
                  />
                </label>

                <label className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-bold text-text hover:border-primary cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('feedImportPack')}</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'pack')}
                  />
                </label>
              </div>

              <textarea
                rows={6}
                dir="ltr"
                value={transferText}
                onChange={(e) => setTransferText(e.target.value)}
                placeholder={t('feedTransferPastePlaceholder')}
                className="w-full rounded-xl border border-border bg-canvas p-3 text-xs font-mono text-text focus:outline-none focus:border-primary"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleImportOpmlText()}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  {t('feedImportOpml')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportPackText()}
                  className="rounded-xl border border-primary bg-primary/10 px-4 py-2 text-xs font-bold text-primary-text cursor-pointer"
                >
                  {t('feedImportPack')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
