'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, Globe, Info, Loader2 } from 'lucide-react';
import type {
  FeedDomainPillar,
  FeedSource,
  FeedSourceSubjectMode,
  FeedSourceType,
  SelectorConfig,
} from '../../../shared/feed';
import { errorMessage } from '../../../shared/errors';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Modal } from '../ui/Modal';

interface FeedEditSourceModalProps {
  source: FeedSource;
  onClose: () => void;
  onSaved: (updated: FeedSource, shouldRefresh: boolean) => Promise<void>;
}

function parseSelector(raw: string | null): Partial<SelectorConfig> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Partial<SelectorConfig>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export const FeedEditSourceModal: React.FC<FeedEditSourceModalProps> = ({
  source,
  onClose,
  onSaved,
}) => {
  const { t, dir } = useThemeLanguage();
  const feedApi = typeof window !== 'undefined' ? window.electronAPI?.feed : undefined;
  const initialSelector = parseSelector(source.selectorConfigJson);

  const [title, setTitle] = useState(source.title);
  const [url, setUrl] = useState(source.url);
  const [feedUrl, setFeedUrl] = useState(source.feedUrl);
  const [sourceType, setSourceType] = useState<FeedSourceType>(source.sourceType);
  const [pillar, setPillar] = useState<FeedDomainPillar>(source.domainPillar);
  const [categorySlug, setCategorySlug] = useState(source.categorySlug);
  const [bypassExtensions, setBypassExtensions] = useState(source.bypassExtensions);
  const [subjectMode, setSubjectMode] = useState<FeedSourceSubjectMode | ''>(source.subjectMode ?? '');

  const [itemSelector, setItemSelector] = useState(initialSelector.itemSelector || 'article');
  const [titleSelector, setTitleSelector] = useState(
    initialSelector.titleSelector || '[class*="headline"], h1, h2, h3, h4, a[href]',
  );
  const [linkSelector, setLinkSelector] = useState(initialSelector.linkSelector || 'a[href]');
  const [summarySelector, setSummarySelector] = useState(initialSelector.summarySelector || 'p');

  const [previewItems, setPreviewItems] = useState<{ title: string; url: string }[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [visualPickerOpen, setVisualPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerHostRef = useRef<HTMLDivElement | null>(null);

  const showSelectors = sourceType === 'web_selector' || sourceType === 'ojs_journal';

  useEffect(() => {
    if (!showSelectors || !visualPickerOpen || !feedApi || !feedUrl.trim()) {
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
          url: feedUrl.trim(),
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
            .previewSelector({ url: feedUrl.trim(), selectorConfig: picked })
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
  }, [showSelectors, visualPickerOpen, feedApi, feedUrl]);

  const buildSelectorJson = (): string | null => {
    if (!showSelectors) return null;
    const cfg: SelectorConfig = {
      ...initialSelector,
      itemSelector: itemSelector.trim() || 'article',
      titleSelector: titleSelector.trim() || 'a[href]',
      linkSelector: linkSelector.trim() || 'a[href]',
      summarySelector: summarySelector.trim() || undefined,
    };
    return JSON.stringify(cfg);
  };

  const handlePreview = async () => {
    if (!feedApi || !feedUrl.trim()) return;
    setPreviewing(true);
    setError(null);
    try {
      const cfg: SelectorConfig = {
        itemSelector: itemSelector.trim() || 'article',
        titleSelector: titleSelector.trim() || 'a[href]',
        linkSelector: linkSelector.trim() || 'a[href]',
        summarySelector: summarySelector.trim() || undefined,
      };
      const res = await feedApi.previewSelector({ url: feedUrl.trim(), selectorConfig: cfg });
      setPreviewItems((res.items as { title: string; url: string }[]).slice(0, 6));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedApi) return;
    setSaving(true);
    setError(null);
    try {
      const nextUrl = url.trim();
      const nextFeedUrl = feedUrl.trim();
      const nextSelectorJson = buildSelectorJson();
      const updated = await feedApi.updateSource({
        id: source.id,
        patch: {
          title: title.trim() || nextUrl || source.title,
          url: nextUrl,
          feedUrl: nextFeedUrl,
          sourceType,
          domainPillar: pillar,
          categorySlug: categorySlug.trim() || pillar,
          selectorConfigJson: nextSelectorJson,
          isRaqaiqWird: pillar === 'raqaiq',
          bypassExtensions,
          subjectMode: subjectMode || null,
        },
      });
      if (updated) {
        const shouldRefresh =
          nextUrl !== source.url ||
          nextFeedUrl !== source.feedUrl ||
          sourceType !== source.sourceType ||
          nextSelectorJson !== source.selectorConfigJson;
        await onSaved(updated, shouldRefresh);
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} size="xl" title={t('feedEditSourceTitle')}>
      <form dir={dir} onSubmit={(e) => void handleSubmit(e)} className="flex flex-col max-h-[78vh]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 text-start"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-start">
              <span className="text-xs font-bold text-text-muted">{t('feedSourceTitlePlaceholder')}</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              />
            </label>

            <label className="space-y-1 text-start">
              <span className="text-xs font-bold text-text-muted">{t('feedSourceTypeLabel')}</span>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as FeedSourceType)}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              >
                <option value="rss">{t('feedSourceTypeRss')}</option>
                <option value="web_selector">{t('feedSourceTypeWeb')}</option>
                <option value="youtube_playlist">{t('feedSourceTypeYoutube')}</option>
                <option value="ojs_journal">{t('feedSourceTypeOjs')}</option>
              </select>
            </label>

            <label className="space-y-1 text-start">
              <span className="text-xs font-bold text-text-muted">{t('feedSourceWebsiteUrl')}</span>
              <input
                type="url"
                dir="ltr"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              />
            </label>

            <label className="space-y-1 text-start">
              <span className="text-xs font-bold text-text-muted">{t('feedSourceFeedUrl')}</span>
              <input
                type="url"
                dir="ltr"
                required
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              />
            </label>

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
              <span className="text-xs font-bold text-text-muted">{t('feedCategoryPlaceholder')}</span>
              <input
                type="text"
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              />
            </label>

            <label className="space-y-1 text-start sm:col-span-2">
              <span className="text-xs font-bold text-text-muted">{t('feedSubjectModeLabel')}</span>
              <select
                value={subjectMode}
                onChange={(e) => setSubjectMode(e.target.value as FeedSourceSubjectMode | '')}
                className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-text"
              >
                <option value="">{t('feedSubjectModeAuto')}</option>
                <option value="single">{t('feedSubjectModeSingle')}</option>
                <option value="mixed">{t('feedSubjectModeMixed')}</option>
              </select>
            </label>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-border bg-canvas/50 p-3 cursor-pointer text-start">
            <input
              type="checkbox"
              checked={bypassExtensions}
              onChange={(e) => setBypassExtensions(e.target.checked)}
              className="mt-0.5 rounded border-border"
            />
            <span className="space-y-0.5">
              <span className="block text-xs font-bold text-text">{t('feedBypassExtensions')}</span>
              <span className="block text-[11px] text-text-muted leading-relaxed">
                {t('feedBypassExtensionsExplain')}
              </span>
            </span>
          </label>

          {showSelectors && (
            <div className="space-y-3 rounded-xl border border-border bg-canvas/40 p-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedSelectorItem')}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={itemSelector}
                    onChange={(e) => setItemSelector(e.target.value)}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-mono text-text"
                  />
                </label>
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedSelectorTitle')}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={titleSelector}
                    onChange={(e) => setTitleSelector(e.target.value)}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-mono text-text"
                  />
                </label>
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedSelectorLink')}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={linkSelector}
                    onChange={(e) => setLinkSelector(e.target.value)}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-mono text-text"
                  />
                </label>
                <label className="space-y-1 text-start">
                  <span className="text-xs font-bold text-text-muted">{t('feedSelectorSummary')}</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={summarySelector}
                    onChange={(e) => setSummarySelector(e.target.value)}
                    className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-mono text-text"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!feedUrl.trim()}
                  title={t('feedVisualPickerHint')}
                  onClick={() => setVisualPickerOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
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
                  disabled={previewing || !feedUrl.trim()}
                  onClick={() => void handlePreview()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-3 py-1.5 text-xs font-bold text-text hover:border-primary cursor-pointer"
                >
                  {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>{t('feedSelectorPreviewBtn')}</span>
                </button>
              </div>

              {visualPickerOpen && (
                <div
                  ref={pickerHostRef}
                  className="h-60 rounded-xl border border-amber-500/40 bg-canvas"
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
        </div>

        <div className="px-5 py-3 border-t border-border bg-surface/60 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border bg-canvas px-4 py-1.5 text-xs font-semibold text-text hover:border-primary cursor-pointer"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>{t('feedSaveSourceChanges')}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
