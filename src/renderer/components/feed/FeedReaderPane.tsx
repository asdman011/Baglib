'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  BookPlus,
  Check,
  ExternalLink,
  FileDown,
  Globe,
  Highlighter,
  ListPlus,
  Loader2,
  MessageSquarePlus,
  Quote,
  RotateCw,
  Star,
  Trash2,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  type FeedBrowserBounds,
  type FeedBrowserState,
  type FeedItem,
  type FeedKnowledgeAnchor,
  type FeedList,
} from '../../../shared/feed';
import { useWorkspace } from '../context/WorkspaceContext';

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"], dialog[open], [data-floating-overlay]';

function getVisibleBounds(el: HTMLElement | null, doc: Document = document): FeedBrowserBounds | null {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return null;
  const overlays = [...doc.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].filter(
    (node) => !el.contains(node) && node.getClientRects().length > 0,
  );
  if (overlays.length > 0) return null;
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

interface FeedReaderPaneProps {
  item: FeedItem | null;
  lists: FeedList[];
  onToggleRead: (item: FeedItem) => Promise<void>;
  onToggleFavorite: (item: FeedItem) => Promise<void>;
  onToggleSavedLater: (item: FeedItem) => Promise<void>;
  onSetItemList: (itemId: string, listId: string, include: boolean) => Promise<void>;
  onPromoteSuccess?: (workId: string) => void;
}

export const FeedReaderPane: React.FC<FeedReaderPaneProps> = ({
  item,
  lists,
  onToggleRead,
  onToggleFavorite,
  onToggleSavedLater,
  onSetItemList,
  onPromoteSuccess,
}) => {
  const { t, dir, lang, refreshBooks, openBookForReading } = useWorkspace();
  const feedApi = typeof window !== 'undefined' ? window.electronAPI?.feed : undefined;

  const [mode, setMode] = useState<'reader' | 'browser'>('reader');
  const [extracting, setExtracting] = useState(() =>
    Boolean(item && (!item.contentHtml || item.contentHtml.trim().length < 40)),
  );
  const [readerHtml, setReaderHtml] = useState(item?.contentHtml || '');
  const [readerTitle, setReaderTitle] = useState(item?.title || '');
  const [readerAuthor, setReaderAuthor] = useState(item?.author || '');

  const [promoting, setPromoting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [listMenuOpen, setListMenuOpen] = useState(false);

  const [knowledgeItems, setKnowledgeItems] = useState<FeedKnowledgeAnchor[]>([]);
  const [quoteDraft, setQuoteDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingKnowledge, setSavingKnowledge] = useState(false);

  const browserHostRef = useRef<HTMLDivElement | null>(null);
  const [browserState, setBrowserState] = useState<FeedBrowserState>({
    attached: false,
    loading: false,
    url: '',
    title: '',
    canGoBack: false,
    canGoForward: false,
    pickerActive: false,
  });

  // Load reader content & knowledge anchors asynchronously for the mounted item
  useEffect(() => {
    if (!item || !feedApi) return;

    let alive = true;
    void feedApi
      .knowledgeList(item.id)
      .then((rows) => {
        if (alive) setKnowledgeItems(rows);
      })
      .catch(() => {});

    if (!item.contentHtml || item.contentHtml.trim().length < 40) {
      void feedApi
        .extractReader({ itemId: item.id })
        .then((res) => {
          if (!alive) return;
          if (res.contentHtml) setReaderHtml(res.contentHtml);
          if (res.title) setReaderTitle(res.title);
          if (res.author) setReaderAuthor(res.author);
        })
        .catch(() => {})
        .finally(() => {
          if (alive) setExtracting(false);
        });
    }

    return () => {
      alive = false;
    };
  }, [feedApi, item]);

  // Synchronize integrated WebContentsView bounds and auto-hide when overlays appear
  const syncBrowserBounds = useCallback(() => {
    if (!feedApi || mode !== 'browser' || !item?.url) return;
    const bounds = getVisibleBounds(browserHostRef.current);
    if (!bounds) {
      void feedApi.browserHide(true).then(setBrowserState).catch(() => {});
      return;
    }
    void feedApi.browserOpen({ url: item.url, bounds }).then(setBrowserState).catch(() => {});
  }, [feedApi, mode, item]);

  useEffect(() => {
    if (!feedApi) return;
    if (mode !== 'browser' || !item?.url) {
      void feedApi.browserHide(true).catch(() => {});
      return;
    }

    syncBrowserBounds();
    const ro = new ResizeObserver(() => syncBrowserBounds());
    if (browserHostRef.current) ro.observe(browserHostRef.current);
    const mo = new MutationObserver(() => syncBrowserBounds());
    mo.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener('resize', syncBrowserBounds);

    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', syncBrowserBounds);
    };
  }, [feedApi, mode, item?.url, syncBrowserBounds]);

  useEffect(() => {
    return () => {
      void feedApi?.browserHide?.(true).catch(() => {});
    };
  }, [feedApi]);

  if (!item) {
    return (
      <main className="flex-1 flex items-center justify-center bg-canvas/20 p-8 text-center">
        <div className="max-w-sm space-y-2">
          <BookOpen className="w-8 h-8 text-text-muted mx-auto opacity-60" />
          <p className="text-sm text-text-muted leading-relaxed">{t('feedSelectItemPrompt')}</p>
        </div>
      </main>
    );
  }

  const youtubeVideoId = item.mediaType === 'video' ? extractYouTubeVideoId(item.url) : null;
  const isPdfPaper =
    item.mediaType === 'pdf_paper' ||
    Boolean(item.mediaUrl && (/\.pdf($|\?)/i.test(item.mediaUrl) || /\/article\/download\//i.test(item.mediaUrl)));

  const handleCaptureSelection = () => {
    if (mode === 'browser' && feedApi) {
      void feedApi
        .browserSelection()
        .then((text) => {
          if (text) setQuoteDraft(text);
          else setStatusMsg(t('feedBrowserEmptySelection'));
        })
        .catch(() => {});
      return;
    }
    const sel = window.getSelection()?.toString()?.trim();
    if (sel) {
      setQuoteDraft(sel);
    }
  };

  const handleSaveKnowledge = async (knowledgeType: 'highlight' | 'quote' | 'note') => {
    if (!feedApi) return;
    const quoted = quoteDraft.trim();
    const note = noteDraft.trim();
    if (knowledgeType !== 'note' && !quoted) {
      handleCaptureSelection();
      return;
    }
    if (knowledgeType === 'note' && !note && !quoted) return;

    setSavingKnowledge(true);
    try {
      const saved = await feedApi.knowledgeSave({
        feedItemId: item.id,
        feedItemUrl: item.url,
        feedItemTitle: item.title,
        knowledgeType,
        quotedText: quoted || undefined,
        noteContent: note || undefined,
      });
      setKnowledgeItems((prev) => [saved, ...prev]);
      setQuoteDraft('');
      setNoteDraft('');
    } finally {
      setSavingKnowledge(false);
    }
  };

  const handleDeleteKnowledge = async (id: string) => {
    if (!feedApi) return;
    await feedApi.knowledgeDelete(id);
    setKnowledgeItems((prev) => prev.filter((k) => k.id !== id));
  };

  const handlePromote = async (preferPdf: boolean) => {
    if (!feedApi) return;
    setPromoting(true);
    setStatusMsg(null);
    try {
      const res = await feedApi.promoteToLibrary({ itemId: item.id, preferPdf });
      if (res.success && res.workId) {
        setStatusMsg(t('feedPromotedSuccess'));
        await refreshBooks();
        onPromoteSuccess?.(res.workId);
        if (preferPdf && window.electronAPI?.getAllBooks) {
          const allBooks = (await window.electronAPI.getAllBooks()) as { id: string }[];
          const promoted = allBooks.find((b) => b.id === res.workId);
          if (promoted) {
            openBookForReading(promoted as Parameters<typeof openBookForReading>[0]);
          }
        }
      } else if (res.error) {
        setStatusMsg(res.error);
      }
    } finally {
      setPromoting(false);
    }
  };

  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const ForwardIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-canvas/20">
      {/* Top Action Toolbar */}
      <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-border bg-canvas p-0.5">
          <button
            type="button"
            onClick={() => setMode('reader')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
              mode === 'reader' ? 'bg-primary text-white' : 'text-text-muted hover:text-text'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{t('feedModeReader')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('browser')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
              mode === 'browser' ? 'bg-primary text-white' : 'text-text-muted hover:text-text'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{t('feedModeBrowser')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void onToggleRead(item)}
            className="rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer"
          >
            {item.isRead ? t('feedMarkUnread') : t('feedMarkRead')}
          </button>

          <button
            type="button"
            onClick={() => void onToggleSavedLater(item)}
            title={t('feedSaveLater')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              item.isSavedLater
                ? 'border-primary bg-primary/15 text-primary-text'
                : 'border-border bg-surface-raised text-text hover:border-primary'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('feedSaveLater')}</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleFavorite(item)}
            title={t('feedFavorite')}
            aria-label={t('feedFavorite')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
              item.isFavorite
                ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'border-border bg-surface-raised text-text hover:border-primary'
            }`}
          >
            <Star className="w-3.5 h-3.5" fill={item.isFavorite ? 'currentColor' : 'none'} />
          </button>

          {lists.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setListMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{t('feedAddToList')}</span>
              </button>
              {listMenuOpen && (
                <div
                  role="menu"
                  className="absolute end-0 mt-1 w-48 rounded-xl border border-border bg-surface p-1.5 shadow-lg z-30 space-y-1"
                >
                  {lists.map((list) => {
                    const included = Boolean(item.listIds?.includes(list.id));
                    return (
                      <button
                        key={list.id}
                        type="button"
                        onClick={() => void onSetItemList(item.id, list.id, !included)}
                        className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-text hover:bg-surface-raised cursor-pointer text-start"
                      >
                        <span className="truncate">{list.name}</span>
                        {included && <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isPdfPaper ? (
            <button
              type="button"
              disabled={promoting}
              onClick={() => void handlePromote(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{promoting ? t('feedPromoting') : t('feedDownloadOpenPdf')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={promoting}
              onClick={() => void handlePromote(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <BookPlus className="w-3.5 h-3.5" />
              <span>{promoting ? t('feedPromoting') : t('feedPromoteLibrary')}</span>
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-1.5 bg-primary/10 border-b border-primary/20 text-xs font-semibold text-primary-text text-start">
          {statusMsg}
        </div>
      )}

      {/* Split Reading Surface + Knowledge Sidebar/Footer */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {mode === 'browser' ? (
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="px-3 py-1.5 border-b border-border bg-surface/60 flex items-center gap-1.5">
              <button
                type="button"
                disabled={!browserState.canGoBack}
                aria-label={t('courseraBack')}
                onClick={() => void feedApi?.browserNav('back').then(setBrowserState)}
                className="rounded-lg p-1 text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
              >
                <BackIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!browserState.canGoForward}
                aria-label={t('courseraForward')}
                onClick={() => void feedApi?.browserNav('forward').then(setBrowserState)}
                className="rounded-lg p-1 text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
              >
                <ForwardIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={t('courseraReload')}
                onClick={() => void feedApi?.browserNav('reload').then(setBrowserState)}
                className="rounded-lg p-1 text-text-muted hover:text-text cursor-pointer"
              >
                <RotateCw className={`w-4 h-4 ${browserState.loading ? 'animate-spin' : ''}`} />
              </button>
              <div className="flex-1 min-w-0 truncate rounded-lg bg-canvas px-2.5 py-1 text-xs text-text-muted" dir="ltr">
                {browserState.url || item.url}
              </div>
              <button
                type="button"
                onClick={handleCaptureSelection}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer"
              >
                <Quote className="w-3.5 h-3.5" />
                <span>{t('feedBrowserClipSelection')}</span>
              </button>
            </div>
            <div ref={browserHostRef} className="flex-1 min-h-64 bg-surface/30" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 sm:p-8 min-w-0">
            <article className="max-w-3xl mx-auto space-y-5">
              <header className="space-y-2 border-b border-border pb-4 text-start">
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span className="font-bold text-primary-text">{item.sourceTitle || ''}</span>
                  {readerAuthor && <span>• {readerAuthor}</span>}
                  {(item.publishedAt || item.fetchedAt) && (
                    <span>
                      • {new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium' }).format(new Date(item.publishedAt || item.fetchedAt))}
                    </span>
                  )}
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-primary-text hover:underline ms-auto"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{t('feedOpenExternal')}</span>
                    </a>
                  )}
                </div>
                <h1 dir="auto" className="text-xl sm:text-2xl font-bold text-text leading-relaxed">
                  {readerTitle || item.title}
                </h1>
              </header>

              {youtubeVideoId && (
                <div className="rounded-2xl overflow-hidden border border-border bg-black aspect-video">
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}`}
                    title={item.title}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              )}

              {extracting && (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('feedExtractRefreshing')}</span>
                </div>
              )}

              <div
                dir="auto"
                className="prose prose-sm sm:prose-base dark:prose-invert max-w-none leading-loose text-text break-words [&_img]:rounded-xl [&_img]:max-w-full [&_pre]:overflow-x-auto [&_blockquote]:border-is-4 [&_blockquote]:ps-4"
                // Content is sanitized server-side by sanitizeReaderHtml before storage/return
                dangerouslySetInnerHTML={{
                  __html: readerHtml || (item.summary ? `<p>${item.summary}</p>` : ''),
                }}
              />
            </article>
          </div>
        )}

        {/* Integrated Baglib Knowledge Layer Sidebar */}
        <aside className="w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-is border-border bg-surface/60 p-3 flex flex-col gap-3 min-h-0 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
              {t('feedKnowledgeTitle')}
            </span>
            <button
              type="button"
              onClick={handleCaptureSelection}
              className="rounded-lg border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-primary-text hover:border-primary cursor-pointer"
            >
              {t('feedKnowledgeSaveHighlight')}
            </button>
          </div>

          <textarea
            rows={2}
            dir="auto"
            value={quoteDraft}
            onChange={(e) => setQuoteDraft(e.target.value)}
            placeholder={t('feedKnowledgeQuotePlaceholder')}
            className="w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-xs text-text focus:outline-none focus:border-primary resize-none"
          />

          <textarea
            rows={3}
            dir="auto"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={t('feedKnowledgeNotePlaceholder')}
            className="w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-xs text-text focus:outline-none focus:border-primary resize-none"
          />

          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={savingKnowledge}
              onClick={() => void handleSaveKnowledge('highlight')}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
            >
              <Highlighter className="w-3 h-3" />
              <span>{t('feedKnowledgeSaveHighlight')}</span>
            </button>
            <button
              type="button"
              disabled={savingKnowledge}
              onClick={() => void handleSaveKnowledge('quote')}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-surface-raised py-1.5 text-[11px] font-bold text-text cursor-pointer"
            >
              <Quote className="w-3 h-3" />
              <span>{t('feedKnowledgeSaveQuote')}</span>
            </button>
            <button
              type="button"
              disabled={savingKnowledge}
              onClick={() => void handleSaveKnowledge('note')}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-primary py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              <MessageSquarePlus className="w-3 h-3" />
              <span>{t('feedKnowledgeSaveNote')}</span>
            </button>
          </div>

          <div className="flex-1 space-y-2 pt-2 border-t border-border">
            {knowledgeItems.length === 0 ? (
              <p className="text-xs text-text-muted leading-relaxed">{t('feedKnowledgeEmpty')}</p>
            ) : (
              knowledgeItems.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-border bg-canvas/70 p-2.5 space-y-1 text-start"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase text-primary-text">
                      {entry.knowledgeType}
                    </span>
                    <button
                      type="button"
                      aria-label={t('feedDeleteConfirm')}
                      onClick={() => void handleDeleteKnowledge(entry.id)}
                      className="rounded p-0.5 text-text-muted hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  {entry.quotedText && (
                    <blockquote dir="auto" className="text-xs italic text-text border-is-2 border-amber-500 ps-2">
                      {entry.quotedText}
                    </blockquote>
                  )}
                  {entry.noteContent && (
                    <p dir="auto" className="text-xs text-text-muted leading-relaxed">
                      {entry.noteContent}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </main>
  );
};
