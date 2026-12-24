'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  BookOpen,
  BookPlus,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileDown,
  Globe,
  ListPlus,
  Loader2,
  Maximize2,
  MessageSquare,
  MessageSquareText,
  Minimize2,
  Puzzle,
  Quote,
  RotateCw,
  Star,
  Unlock,
  X,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  FEED_OPEN_URL_EVENT,
  FEED_PARTITION,
  isValidHttpUrl,
  type FeedBrowserBounds,
  type FeedBrowserState,
  type FeedItem,
  type FeedKnowledgeAnchor,
  type FeedList,
} from '../../../shared/feed';
import { useWorkspace } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import type { MenuItemProps } from '../ui/Menu';
import { FeedKnowledgeDrawer, formatFeedTimestamp } from './FeedKnowledgeDrawer';
import { FeedSelectionMenu } from './FeedSelectionMenu';
import { filterArticlePictures, togglePatchAt } from '../../utils/modesty-filter';

const OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"], dialog[open], [data-floating-overlay]';

export function getVisibleBounds(el: HTMLElement | null, doc: Document = document): FeedBrowserBounds | null {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return null;
  const overlays = [...doc.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].filter(
    (node) => !el.contains(node) && !node.closest('details:not([open])') && node.getClientRects().length > 0,
  );
  if (overlays.length > 0) return null;
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

function sameFeedUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return a === b;
  }
}

interface FeedReaderPaneProps {
  item: FeedItem | null;
  standaloneBrowserUrl?: string | null;
  onCloseStandaloneBrowser?: () => void;
  lists: FeedList[];
  onToggleRead: (item: FeedItem) => Promise<void>;
  onToggleFavorite: (item: FeedItem) => Promise<void>;
  onToggleSavedLater: (item: FeedItem) => Promise<void>;
  onSetItemList: (itemId: string, listId: string, include: boolean) => Promise<void>;
  onPromoteSuccess?: (workId: string) => void;
  onPageSaved?: (item: FeedItem) => Promise<void> | void;
}

export const FeedReaderPane: React.FC<FeedReaderPaneProps> = ({
  item,
  standaloneBrowserUrl,
  onCloseStandaloneBrowser,
  lists,
  onToggleRead,
  onToggleFavorite,
  onToggleSavedLater,
  onSetItemList,
  onPromoteSuccess,
  onPageSaved,
}) => {
  const { t, dir, lang, refreshBooks, openBookForReading } = useWorkspace();
  const feedApi = typeof window !== 'undefined' ? window.electronAPI?.feed : undefined;

  const [mode, setMode] = useState<'reader' | 'browser'>(() => (standaloneBrowserUrl && !item ? 'browser' : 'reader'));
  const [browserUrl, setBrowserUrl] = useState(() => standaloneBrowserUrl || item?.url || '');
  const [extensionsReady, setExtensionsReady] = useState(false);
  const [immersive, setImmersive] = useState(false);
  // Knowledge Layer stays collapsed by default to maximize clean reading room
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);

  const readerArticleRef = useRef<HTMLDivElement | null>(null);
  const [extracting, setExtracting] = useState(() => Boolean(item && !extractYouTubeVideoId(item.url)));
  // Stored feed HTML is exactly what the site sent. Only the cleaned copy returned by extractReader is ever
  // put into the page, so the reader starts empty instead of showing item.contentHtml.
  const [readerHtml, setReaderHtml] = useState('');
  const [readerTitle, setReaderTitle] = useState(item?.title || '');
  const [readerAuthor, setReaderAuthor] = useState(item?.author || '');

  const [promoting, setPromoting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savingPage, setSavingPage] = useState(false);
  const [savePageNotice, setSavePageNotice] = useState<{
    tone: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);
  const [listMenuOpen, setListMenuOpen] = useState(false);

  const [knowledgeItems, setKnowledgeItems] = useState<FeedKnowledgeAnchor[]>([]);
  const [quoteDraft, setQuoteDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingKnowledge, setSavingKnowledge] = useState(false);

  // Inline YouTube quick-note/quote bar (saves without forcing Knowledge sidebar open)
  const [videoComposer, setVideoComposer] = useState<'comment' | 'quote' | null>(null);
  const [videoNoteText, setVideoNoteText] = useState('');
  const [videoCurrentSec, setVideoCurrentSec] = useState(0);

  // Floating text-selection mini-bar state for Clean Reader
  const articleRef = useRef<HTMLDivElement | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const rightClickUrlRef = useRef<string | null>(null);

  // YouTube embed iframe timestamp tracking (postMessage API)
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const youtubeTimeRef = useRef<number>(0);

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

  // Always call extractReader on mount for articles (backend skips network if full extraction is already cached)
  useEffect(() => {
    if (!item || !feedApi) return;

    let alive = true;
    void feedApi
      .knowledgeList(item.id)
      .then((rows) => {
        if (alive) setKnowledgeItems(rows);
      })
      .catch(() => {});

    // If the site couldn't be reached yet (a cold start), only the feed's summary came back: try twice more on our
    // own, so the first click ends with the whole article without pressing Refresh (KEY-613).
    const load = async () => {
      for (let attempt = 0; attempt < 3 && alive; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
        if (!alive) return;
        const res = await feedApi.extractReader({ itemId: item.id }).catch(() => null);
        if (!alive || !res) continue;
        if (res.contentHtml) setReaderHtml(res.contentHtml);
        if (res.title) setReaderTitle(res.title);
        if (res.author) setReaderAuthor(res.author);
        if (!res.partial) return;
      }
    };
    void load().finally(() => {
      if (alive) setExtracting(false);
    });

    return () => {
      alive = false;
    };
  }, [feedApi, item]);

  // Clean Reader is drawn by BagLib, where browser extensions such as HaramBlur cannot run. When picture blur is on
  // (by default whenever HaramBlur is turned on), pictures stay blurred until clicked (KEY-613).
  // KEY-624: with BagLib's modesty filter ready, each picture is checked and only women's faces (and nudity) stay
  // blurred; without it, every picture stays blurred as before.
  const [blurPictures, setBlurPictures] = useState(false);
  const [smartBlur, setSmartBlur] = useState<{ facesOnly: boolean; blurPx: number } | null>(null);
  useEffect(() => {
    let alive = true;
    void feedApi?.getReaderBlur?.().then(async (state) => {
      const status = state.smart ? await window.electronAPI?.modesty?.status?.().catch(() => null) : null;
      if (!alive) return;
      setSmartBlur(status?.active ? { facesOnly: status.settings.facesOnly, blurPx: status.settings.blurAmount } : null);
      setBlurPictures(state.active || Boolean(status?.active));
    }, () => {});
    return () => {
      alive = false;
    };
  }, [feedApi, item?.id]);
  const revealPicture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const media = target?.closest?.('img, video, picture') as HTMLElement | null;
    if (!media || media.dataset.modesty === 'clear') return;
    // KEY-638: a click shows only the covered woman under it, and a second click covers her again.
    if (media.dataset.modesty === 'faces') {
      if (!togglePatchAt(media, event.clientX, event.clientY)) return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    // A blurred picture is shown, and a second click blurs it again.
    media.dataset.revealed = media.dataset.revealed === 'true' ? 'false' : 'true';
  }, []);
  useEffect(() => {
    if (!smartBlur || !readerArticleRef.current) return;
    return filterArticlePictures(readerArticleRef.current, smartBlur.facesOnly, smartBlur.blurPx);
  }, [smartBlur, readerHtml]);
  useEffect(() => {
    if (!blurPictures || !readerArticleRef.current) return;
    for (const media of readerArticleRef.current.querySelectorAll<HTMLElement>('img, video')) {
      if (media.dataset.revealed !== 'true' && media.dataset.modesty !== 'clear') media.title = t('feedReaderBlurReveal');
    }
  }, [blurPictures, readerHtml, t]);

  // KEY-617: look for a legal free copy of a paper (Unpaywall, by its DOI) and offer to open it.
  const [openAccess, setOpenAccess] = useState<{ itemId: string; state: 'looking' | 'found' | 'none' | 'nodoi'; url?: string; version?: string | null } | null>(null);
  const findOpenAccess = useCallback(async () => {
    if (!feedApi || !item) return;
    const itemId = item.id;
    setOpenAccess({ itemId, state: 'looking' });
    try {
      const res = await feedApi.findOpenAccess(itemId);
      const url = res.copy?.pdfUrl || res.copy?.landingUrl || undefined;
      setOpenAccess({ itemId, state: url ? 'found' : res.doi ? 'none' : 'nodoi', url, version: res.copy?.version });
    } catch {
      setOpenAccess({ itemId, state: 'none' });
    }
  }, [feedApi, item]);

  // Refresh this one article: Clean Reader fetches and cleans the page again (skipping the cached copy); the built-in
  // browser reloads the page. For an article that came out empty or half-loaded.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const refreshArticle = useCallback(async () => {
    if (!feedApi || !item) return;
    setRefreshFailed(false);
    if (mode === 'browser') {
      await feedApi.browserNav('reload').then(setBrowserState).catch(() => setRefreshFailed(true));
      return;
    }
    setExtracting(true);
    try {
      const res = await feedApi.extractReader({ itemId: item.id, forceRefresh: true });
      if (res.contentHtml) setReaderHtml(res.contentHtml);
      if (res.title) setReaderTitle(res.title);
      if (res.author) setReaderAuthor(res.author);
      if (!res.contentHtml) setRefreshFailed(true);
    } catch {
      setRefreshFailed(true);
    } finally {
      setExtracting(false);
    }
  }, [feedApi, item, mode]);

  // Listen for instant browser state & in-page Shadow DOM floating selection actions
  const handleSaveKnowledge = useCallback(
    async (payload: {
      knowledgeType: 'highlight' | 'quote' | 'note';
      quotedText?: string;
      noteContent?: string;
      color?: string;
      anchorKind?: 'selection' | 'overview' | 'timestamp';
      timestampSeconds?: number | null;
    }) => {
      if (!feedApi || !item) return;
      setSavingKnowledge(true);
      try {
        const saved = await feedApi.knowledgeSave({
          feedItemId: item.id,
          feedItemUrl: item.url,
          feedItemTitle: readerTitle || item.title,
          knowledgeType: payload.knowledgeType,
          quotedText: payload.quotedText,
          noteContent: payload.noteContent,
          color: payload.color || 'amber',
          anchorKind: payload.anchorKind || 'selection',
          timestampSeconds: payload.timestampSeconds ?? null,
          author: readerAuthor || item.author || null,
        });
        setKnowledgeItems((prev) => {
          if (saved.anchorKind === 'overview') {
            return [saved, ...prev.filter((k) => k.anchorKind !== 'overview')];
          }
          return [saved, ...prev];
        });
        if (payload.anchorKind !== 'overview') {
          setQuoteDraft('');
          setNoteDraft('');
        }
      } finally {
        setSavingKnowledge(false);
      }
    },
    [feedApi, item, readerTitle, readerAuthor],
  );

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => {
      setStatusMsg((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  useEffect(() => {
    if (!feedApi?.onBrowserState || !feedApi?.onBrowserAction) return;
    const unsubState = feedApi.onBrowserState((next) => {
      setBrowserState(next);
    });
    const unsubAction = feedApi.onBrowserAction((action) => {
      if (!item) return;
      if (action.type === 'highlight') {
        void handleSaveKnowledge({
          knowledgeType: 'highlight',
          quotedText: action.text,
          color: action.color || '#f59e0b',
        }).then(() => flashStatus(t('feedKnowledgeSaved')));
      } else if (action.type === 'quote') {
        void handleSaveKnowledge({
          knowledgeType: 'quote',
          quotedText: action.text,
          noteContent: action.noteContent,
          color: action.color || '#f59e0b',
        }).then(() => flashStatus(t('feedKnowledgeSaved')));
      } else if (action.noteContent && action.noteContent.trim()) {
        void handleSaveKnowledge({
          knowledgeType: 'note',
          quotedText: action.text,
          noteContent: action.noteContent.trim(),
        }).then(() => flashStatus(t('feedKnowledgeSaved')));
      } else {
        // Fallback if inline note text was omitted: prefill draft without popping sidebar
        setQuoteDraft(action.text);
      }
    });
    return () => {
      unsubState();
      unsubAction();
    };
  }, [feedApi, item, handleSaveKnowledge, flashStatus, t]);

  // Listen for YouTube embed currentTime telemetry when watching inside Clean Reader
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (typeof ev.data !== 'string') return;
      if (!ev.origin.includes('youtube-nocookie.com') && !ev.origin.includes('youtube.com')) return;
      try {
        const parsed = JSON.parse(ev.data) as { event?: string; info?: { currentTime?: number } };
        if (typeof parsed?.info?.currentTime === 'number') {
          const secs = Math.floor(parsed.info.currentTime);
          youtubeTimeRef.current = secs;
          setVideoCurrentSec(secs);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (mode !== 'browser' || extensionsReady) return;
    let cancelled = false;
    const waitReady =
      window.baglib?.extensions?.waitUntilReady ??
      window.electronAPI?.browserExtensions?.waitUntilReady;
    void Promise.resolve(waitReady ? waitReady().catch(() => {}) : undefined).finally(() => {
      if (!cancelled) setExtensionsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, extensionsReady]);

  // Synchronize integrated WebContentsView bounds with LRU cacheKey without spamming IPC on DOM mutations
  const activeBrowserUrl = browserUrl || standaloneBrowserUrl || item?.url || '';
  const lastSyncedBoundsRef = useRef<string>('');
  const syncRafRef = useRef<number | null>(null);
  // Each bounds sync gets a number; a slow open that is no longer the latest request is dropped (KEY-586).
  const openSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const syncBrowserBounds = useCallback(
    (forceOpen = false) => {
      if (!feedApi || mode !== 'browser' || !isValidHttpUrl(activeBrowserUrl)) return;
      const bounds = getVisibleBounds(browserHostRef.current);
      if (!bounds) {
        if (lastSyncedBoundsRef.current !== 'hidden') {
          openSeqRef.current += 1;
          lastSyncedBoundsRef.current = 'hidden';
          void feedApi.browserHide(true).then(setBrowserState).catch(() => {});
        }
        return;
      }
      const cacheKey = item && sameFeedUrl(activeBrowserUrl, item.url) ? item.id : activeBrowserUrl;
      const sig = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}:${cacheKey}`;
      if (!forceOpen && lastSyncedBoundsRef.current === sig) return;

      const wasHiddenOrNew =
        forceOpen || !lastSyncedBoundsRef.current || lastSyncedBoundsRef.current === 'hidden';
      lastSyncedBoundsRef.current = sig;

      if (wasHiddenOrNew) {
        const seq = ++openSeqRef.current;
        const waitReady = window.baglib?.extensions?.waitUntilReady ?? window.electronAPI?.browserExtensions?.waitUntilReady;
        const openBrowser = async () => {
          if (waitReady) {
            try {
              await waitReady();
            } catch {
              // Non-fatal fallback
            }
          }
          // Waiting for the extensions can take seconds (KEY-586). If the reader left this screen meanwhile, opening
          // now would draw the page over whatever screen is showing, so measure again and open only if still visible.
          const freshBounds = mountedRef.current && openSeqRef.current === seq ? getVisibleBounds(browserHostRef.current) : null;
          if (!freshBounds) {
            if (openSeqRef.current === seq) lastSyncedBoundsRef.current = 'hidden';
            return feedApi.browserHide(true);
          }
          return feedApi.browserOpen({ url: activeBrowserUrl, bounds: freshBounds, cacheKey });
        };
        void openBrowser()
          .then(setBrowserState)
          .catch(() => {});
      } else {
        void feedApi.browserBounds(bounds).then(setBrowserState).catch(() => {});
      }
    },
    [feedApi, mode, item, activeBrowserUrl],
  );

  useEffect(() => {
    if (!feedApi) return;
    if (mode !== 'browser' || !isValidHttpUrl(activeBrowserUrl)) {
      openSeqRef.current += 1;
      lastSyncedBoundsRef.current = '';
      void feedApi.browserHide(true).catch(() => {});
      return;
    }

    syncBrowserBounds(true);

    const scheduleBoundsSync = () => {
      if (syncRafRef.current !== null) return;
      syncRafRef.current = window.requestAnimationFrame(() => {
        syncRafRef.current = null;
        syncBrowserBounds(false);
      });
    };

    const ro = new ResizeObserver(scheduleBoundsSync);
    if (browserHostRef.current) ro.observe(browserHostRef.current);
    // Only observe direct body children for modal/menu portals so WebContentsView yields cleanly to dialogs
    const mo = new MutationObserver(scheduleBoundsSync);
    mo.observe(document.body, { childList: true });
    window.addEventListener('resize', scheduleBoundsSync);

    return () => {
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', scheduleBoundsSync);
    };
  }, [feedApi, mode, item, activeBrowserUrl, immersive, knowledgeOpen, syncBrowserBounds]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openSeqRef.current += 1;
      void feedApi?.browserHide?.(true).catch(() => {});
    };
  }, [feedApi]);

  // F11 toggles Immersive Mode cleanly inside Feed, Escape exits it
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'F11') {
        ev.preventDefault();
        setImmersive((prev) => !prev);
      } else if (ev.key === 'Escape' && immersive) {
        setImmersive(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [immersive]);

  const openInsideIntegratedBrowser = useCallback(
    (targetUrl: string) => {
      if (!isValidHttpUrl(targetUrl)) return;
      setBrowserUrl(targetUrl);
      setMode('browser');
      setSelectionPopup(null);
    },
    [],
  );

  // Clear the "Save page as article" banner only when navigating from one loaded URL to a different URL.
  const prevBrowserUrlRef = useRef<string>('');
  useEffect(() => {
    const next = browserState.url || '';
    if (prevBrowserUrlRef.current && next && prevBrowserUrlRef.current !== next) {
      setSavePageNotice(null);
    }
    if (next) prevBrowserUrlRef.current = next;
  }, [browserState.url]);

  const handleSaveBrowserPage = useCallback(
    async (explicitUrl?: string) => {
      if (!feedApi?.browserSavePage || savingPage) return;
      const targetUrl = (explicitUrl || browserState.url || activeBrowserUrl || '').trim();
      if (!isValidHttpUrl(targetUrl)) {
        setSavePageNotice({ tone: 'warning', text: t('feedSavePageFailed') });
        return;
      }
      setSavingPage(true);
      setSavePageNotice(null);
      try {
        const res = await feedApi.browserSavePage({
          url: targetUrl,
          title: browserState.title || undefined,
        });
        if (res.ok) {
          if (res.status === 'already_saved') {
            setSavePageNotice({ tone: 'info', text: t('feedSavePageAlreadySaved') });
          } else {
            setSavePageNotice({ tone: 'success', text: t('feedSavePageSaved') });
            await onPageSaved?.(res.item);
          }
        } else if (res.reason === 'listing_page') {
          setSavePageNotice({ tone: 'warning', text: t('feedSavePageListingWarning') });
        } else {
          setSavePageNotice({ tone: 'warning', text: t('feedSavePageFailed') });
        }
      } catch {
        setSavePageNotice({ tone: 'warning', text: t('feedSavePageFailed') });
      } finally {
        setSavingPage(false);
      }
    },
    [feedApi, savingPage, browserState.url, browserState.title, activeBrowserUrl, t, onPageSaved],
  );

  const buildUrlContextMenuItems = useCallback(
    (targetUrl: string | null): MenuItemProps[] => {
      const resolved = targetUrl && isValidHttpUrl(targetUrl) ? targetUrl : item?.url || '';
      if (!isValidHttpUrl(resolved)) return [];
      return [
        {
          id: 'save-page-article',
          label: t('feedSavePageAsArticle'),
          icon: <BookmarkPlus className="w-3.5 h-3.5" />,
          onClick: () => {
            void handleSaveBrowserPage(resolved);
          },
        },
        {
          id: 'open-internal',
          label: t('feedOpenInInternalBrowser'),
          icon: <Globe className="w-3.5 h-3.5" />,
          separator: true,
          onClick: () => openInsideIntegratedBrowser(resolved),
        },
        {
          id: 'open-external',
          label: t('feedOpenInExternalBrowser'),
          icon: <ExternalLink className="w-3.5 h-3.5" />,
          onClick: () => {
            void window.electronAPI?.openExternal?.(resolved);
          },
        },
        {
          id: 'copy-url',
          label: t('feedCopyLink'),
          icon: <Copy className="w-3.5 h-3.5" />,
          separator: true,
          onClick: () => {
            void navigator.clipboard?.writeText?.(resolved).catch(() => {});
          },
        },
      ];
    },
    [item?.url, t, openInsideIntegratedBrowser, handleSaveBrowserPage],
  );

  const handleArticleSelection = () => {
    const sel = window.getSelection();
    const txt = sel?.toString()?.trim() || '';
    if (!txt || txt.length < 2 || !sel?.rangeCount) {
      setSelectionPopup(null);
      return;
    }
    const anchorNode = sel.anchorNode;
    if (articleRef.current && anchorNode && !articleRef.current.contains(anchorNode)) {
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setSelectionPopup(null);
      return;
    }
    setSelectionPopup({
      text: txt,
      x: rect.left + rect.width / 2,
      y: rect.bottom,
    });
  };

  const applyInlineVisualMark = (colorHex: string) => {
    try {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
        const mark = document.createElement('mark');
        mark.style.backgroundColor = `${colorHex}44`;
        mark.style.color = 'inherit';
        mark.style.borderRadius = '3px';
        mark.style.padding = '0 2px';
        range.surroundContents(mark);
      }
    } catch {
      // Safe fallback when selection spans multiple DOM nodes
    }
  };

  const extensionStrip = (
    <div className="flex items-center gap-1 shrink-0" data-feed-browser-extensions-strip>
      {extensionsReady && (
        <browser-action-list partition={FEED_PARTITION} tab={browserState.tabId} />
      )}
      <button
        type="button"
        data-feed-manage-extensions
        aria-label={t('browserExtensionsManageShortcut')}
        title={t('browserExtensionsManageShortcut')}
        onClick={() =>
          window.dispatchEvent(new CustomEvent('baglib:open-settings-panel', { detail: 'browserExtensions' }))
        }
        className="rounded-lg p-1 text-text-muted hover:bg-surface-raised hover:text-text cursor-pointer"
      >
        <Puzzle className="w-4 h-4" />
      </button>
    </div>
  );

  const savePageButton = (
    <button
      type="button"
      data-feed-save-page-article
      disabled={savingPage || !isValidHttpUrl(browserState.url || activeBrowserUrl)}
      aria-label={t('feedSavePageAsArticle')}
      title={t('feedSavePageAsArticle')}
      onClick={() => void handleSaveBrowserPage()}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-semibold text-text hover:border-primary hover:text-primary-text disabled:opacity-45 cursor-pointer shrink-0 transition-colors"
    >
      {savingPage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
      <span>{savingPage ? t('feedSavingPageAsArticle') : t('feedSavePageAsArticle')}</span>
    </button>
  );

  const savePageBanner = savePageNotice ? (
    <div
      role="status"
      data-feed-save-page-status={savePageNotice.tone}
      className={`px-3 py-1.5 border-b text-xs font-semibold text-start flex items-center justify-between gap-2 shrink-0 ${
        savePageNotice.tone === 'warning'
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
          : savePageNotice.tone === 'info'
            ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
      }`}
    >
      <span>{savePageNotice.text}</span>
      <button
        type="button"
        aria-label={t('close')}
        onClick={() => setSavePageNotice(null)}
        className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  if (!item && standaloneBrowserUrl) {
    const BackNavIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;
    const ForwardNavIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;
    return (
      <main
        className={
          immersive
            ? 'fixed inset-0 z-[70] flex flex-col min-w-0 min-h-0 bg-canvas'
            : 'flex-1 flex flex-col min-w-0 min-h-0 bg-canvas/20'
        }
      >
        <div className="px-3 py-2 border-b border-border bg-surface flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!browserState.canGoBack}
            aria-label={t('courseraBack')}
            onClick={() => void feedApi?.browserNav('back').then(setBrowserState)}
            className="rounded-lg p-1 text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
          >
            <BackNavIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!browserState.canGoForward}
            aria-label={t('courseraForward')}
            onClick={() => void feedApi?.browserNav('forward').then(setBrowserState)}
            className="rounded-lg p-1 text-text-muted hover:text-text disabled:opacity-35 cursor-pointer"
          >
            <ForwardNavIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={t('courseraReload')}
            onClick={() => void feedApi?.browserNav('reload').then(setBrowserState)}
            className="rounded-lg p-1 text-text-muted hover:text-text cursor-pointer"
          >
            <RotateCw className={`w-4 h-4 ${browserState.loading ? 'animate-spin' : ''}`} />
          </button>
          <ContextMenu
            as="div"
            onOpenMenu={() => [
              {
                id: 'save-page-article',
                label: t('feedSavePageAsArticle'),
                icon: <BookmarkPlus className="w-3.5 h-3.5" />,
                onClick: () => {
                  void handleSaveBrowserPage(browserState.url || activeBrowserUrl);
                },
              },
              {
                id: 'open-external',
                label: t('feedOpenInExternalBrowser'),
                icon: <ExternalLink className="w-3.5 h-3.5" />,
                separator: true,
                onClick: () => {
                  void window.electronAPI?.openExternal?.(browserState.url || activeBrowserUrl);
                },
              },
              {
                id: 'copy-url',
                label: t('feedCopyLink'),
                icon: <Copy className="w-3.5 h-3.5" />,
                separator: true,
                onClick: () => {
                  void navigator.clipboard?.writeText?.(browserState.url || activeBrowserUrl).catch(() => {});
                },
              },
            ]}
            className="flex-1 min-w-0 truncate rounded-lg bg-canvas px-2.5 py-1 text-xs text-text-muted"
          >
            <span dir="ltr">{browserState.url || activeBrowserUrl}</span>
          </ContextMenu>
          {savePageButton}
          {extensionStrip}
          <button
            type="button"
            aria-pressed={immersive}
            aria-label={immersive ? t('feedImmersiveExit') : t('feedImmersiveEnter')}
            title={immersive ? t('feedImmersiveExit') : t('feedImmersiveEnter')}
            onClick={() => setImmersive((prev) => !prev)}
            className={`rounded-lg border p-1.5 cursor-pointer transition-colors ${
              immersive
                ? 'border-primary bg-primary/15 text-primary-text'
                : 'border-border bg-surface-raised text-text-muted hover:text-text'
            }`}
          >
            {immersive ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          {onCloseStandaloneBrowser && (
            <button
              type="button"
              aria-label={t('close')}
              title={t('close')}
              onClick={onCloseStandaloneBrowser}
              className="rounded-lg border border-border bg-surface-raised p-1.5 text-text-muted hover:text-text cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {savePageBanner}
        <div className="relative flex-1 min-h-64 bg-surface/30">
          {(!browserState.attached || browserState.loading) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-text-muted pointer-events-none">
              <Loader2 className="w-5 h-5 animate-spin text-primary-text" />
              <span>{t('feedBrowserLoading')}</span>
            </div>
          )}
          <div ref={browserHostRef} className="w-full h-full" />
        </div>
      </main>
    );
  }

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

  const youtubeVideoId = extractYouTubeVideoId(item.url);
  const isPdfPaper =
    item.mediaType === 'pdf_paper' ||
    Boolean(item.mediaUrl && (/\.pdf($|\?)/i.test(item.mediaUrl) || /\/article\/download\//i.test(item.mediaUrl)));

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
        setStatusMsg(res.notesCopied ? `${t('feedPromotedSuccess')} ${t('feedPromotedNotesCopied', { count: res.notesCopied })}` : t('feedPromotedSuccess'));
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

  const handleReadVideoTimestamp = async (): Promise<number | null> => {
    if (mode === 'browser' && feedApi) {
      const browserSec = await feedApi.browserMediaTime().catch(() => null);
      if (typeof browserSec === 'number') return browserSec;
    }
    return youtubeTimeRef.current || 0;
  };

  const handleSeekVideoTimestamp = (seconds: number) => {
    if (mode === 'browser' && feedApi) {
      void feedApi.browserMediaSeek(seconds);
      return;
    }
    if (youtubeIframeRef.current?.contentWindow) {
      youtubeIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }),
        '*',
      );
      youtubeIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*',
      );
    }
  };

  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const ForwardIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const effectiveOrigin = typeof window !== 'undefined' && /^https?:/i.test(window.location.origin) ? `&origin=${encodeURIComponent(window.location.origin)}` : '';

  return (
    <main
      data-feed-reader-pane
      className={
        immersive
          ? 'fixed inset-0 z-[70] flex flex-col min-w-0 min-h-0 bg-canvas'
          : 'flex-1 flex flex-col min-w-0 min-h-0 bg-canvas/20'
      }
    >
      {/* Top Action Toolbar */}
      <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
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
              onClick={() => {
                setBrowserUrl(item.url);
                setMode('browser');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                mode === 'browser' ? 'bg-primary text-white' : 'text-text-muted hover:text-text'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{t('feedModeBrowser')}</span>
            </button>
          </div>
          <button
            type="button"
            data-feed-refresh-article
            disabled={extracting}
            onClick={() => void refreshArticle()}
            title={t('feedRefreshArticleHint')}
            aria-label={t('feedRefreshArticle')}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer disabled:opacity-50"
          >
            <RotateCw className={`w-3.5 h-3.5 ${extracting ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('feedRefreshArticle')}</span>
          </button>
          {refreshFailed && (
            <span role="alert" className="text-xs text-red-600 dark:text-red-300">{t('feedRefreshArticleFailed')}</span>
          )}
          {!youtubeVideoId && (
            <button
              type="button"
              data-feed-open-access
              disabled={openAccess?.itemId === item.id && openAccess.state === 'looking'}
              onClick={() => void findOpenAccess()}
              title={t('feedOpenAccessHint')}
              aria-label={t('feedOpenAccess')}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-raised px-2.5 py-1 text-xs font-semibold text-text hover:border-primary cursor-pointer disabled:opacity-50"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('feedOpenAccess')}</span>
            </button>
          )}
          {openAccess?.itemId === item.id && (
            <span role="status" data-feed-open-access-result={openAccess.state} className="inline-flex items-center gap-1.5 text-xs text-text-muted">
              {openAccess.state === 'looking' && t('feedOpenAccessLooking')}
              {openAccess.state === 'none' && t('feedOpenAccessNone')}
              {openAccess.state === 'nodoi' && t('feedOpenAccessNoDoi')}
              {openAccess.state === 'found' && openAccess.url && (
                <>
                  <span>{t(openAccess.version === 'publishedVersion' ? 'feedOpenAccessFoundPublished' : 'feedOpenAccessFound')}</span>
                  <button
                    type="button"
                    data-feed-open-access-open
                    onClick={() => window.dispatchEvent(new CustomEvent(FEED_OPEN_URL_EVENT, { detail: { url: openAccess.url } }))}
                    className="rounded-md bg-primary px-2 py-0.5 font-bold text-white cursor-pointer"
                  >
                    {t('feedOpenAccessOpen')}
                  </button>
                </>
              )}
            </span>
          )}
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

          {/* Collapsed-by-default Knowledge Layer toggle right next to Promote to Library */}
          <button
            type="button"
            data-feed-knowledge-toggle
            aria-expanded={knowledgeOpen}
            onClick={() => setKnowledgeOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
              knowledgeOpen
                ? 'border-primary bg-primary/15 text-primary-text'
                : 'border-border bg-surface-raised text-text hover:border-primary'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>{t('feedKnowledgeToggle')}</span>
            {knowledgeItems.length > 0 && (
              <span className="rounded-full bg-primary/20 px-1.5 text-[10px] font-bold text-primary-text">
                {knowledgeItems.length}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={immersive}
            aria-label={immersive ? t('feedImmersiveExit') : t('feedImmersiveEnter')}
            title={immersive ? t('feedImmersiveExit') : t('feedImmersiveEnter')}
            onClick={() => setImmersive((prev) => !prev)}
            className={`rounded-lg border p-1.5 cursor-pointer transition-colors ${
              immersive
                ? 'border-primary bg-primary/15 text-primary-text'
                : 'border-border bg-surface-raised text-text-muted hover:text-text'
            }`}
          >
            {immersive ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-1.5 bg-primary/10 border-b border-primary/20 text-xs font-semibold text-primary-text text-start shrink-0">
          {statusMsg}
        </div>
      )}

      {/* Main Content Surface + Optional Collapsible Knowledge Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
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
              <ContextMenu
                as="div"
                onOpenMenu={() => buildUrlContextMenuItems(browserState.url || activeBrowserUrl)}
                className="flex-1 min-w-0 truncate rounded-lg bg-canvas px-2.5 py-1 text-xs text-text-muted"
              >
                <span dir="ltr">{browserState.url || activeBrowserUrl}</span>
              </ContextMenu>
              {savePageButton}
              {extensionStrip}
            </div>
            {savePageBanner}

            <div className="relative flex-1 min-h-64 bg-surface/30">
              {(!browserState.attached || browserState.loading) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-text-muted pointer-events-none">
                  <Loader2 className="w-5 h-5 animate-spin text-primary-text" />
                  <span>{t('feedBrowserLoading')}</span>
                </div>
              )}
              <div ref={browserHostRef} className="w-full h-full" />
            </div>
          </div>
        ) : (
          <ContextMenu
            as="div"
            onOpenMenu={() => buildUrlContextMenuItems(rightClickUrlRef.current || item.url)}
            onContextMenu={(ev) => {
              const link = (ev.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null;
              rightClickUrlRef.current = link?.href || item.url;
            }}
            className="flex-1 overflow-y-auto p-6 sm:p-8 min-w-0 select-text"
          >
            <article
              ref={articleRef}
              onMouseUp={handleArticleSelection}
              onKeyUp={handleArticleSelection}
              onClick={(ev) => {
                const link = (ev.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null;
                if (link && link.href && isValidHttpUrl(link.href)) {
                  ev.preventDefault();
                  openInsideIntegratedBrowser(link.href);
                }
              }}
              className="max-w-3xl mx-auto space-y-5 select-text"
            >
              <header className="space-y-2 border-b border-border pb-4 text-start">
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <span className="font-bold text-primary-text">{item.sourceTitle || ''}</span>
                  {readerAuthor && (
                    <ContextMenu
                      id="feed-author"
                      items={[
                        {
                          id: 'author-wikipedia',
                          label: t('feedAuthorSearchWikipedia'),
                          icon: <BookOpen className="w-3.5 h-3.5" />,
                          onClick: () => {
                            const wikiLang = lang === 'ar' || /[\u0600-\u06FF]/u.test(readerAuthor) ? 'ar' : 'en';
                            openInsideIntegratedBrowser(
                              `https://${wikiLang}.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(readerAuthor)}`,
                            );
                          },
                        },
                        {
                          id: 'author-google',
                          label: t('feedAuthorSearchGoogle'),
                          icon: <Globe className="w-3.5 h-3.5" />,
                          onClick: () => {
                            openInsideIntegratedBrowser(
                              `https://www.google.com/search?q=${encodeURIComponent(readerAuthor)}`,
                            );
                          },
                        },
                      ]}
                    >
                      <span
                        data-feed-author
                        className="cursor-context-menu underline decoration-dotted underline-offset-4 hover:text-text"
                        title={t('feedAuthorSearchGoogle')}
                      >
                        • {readerAuthor}
                      </span>
                    </ContextMenu>
                  )}
                  {(item.publishedAt || item.fetchedAt) && (
                    <span>
                      •{' '}
                      {new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
                        dateStyle: 'medium',
                      }).format(new Date(item.publishedAt || item.fetchedAt))}
                    </span>
                  )}
                  {item.url && (
                    <button
                      type="button"
                      onClick={() => openInsideIntegratedBrowser(item.url)}
                      onContextMenu={() => {
                        rightClickUrlRef.current = item.url;
                      }}
                      className="inline-flex items-center gap-1 text-primary-text hover:underline ms-auto cursor-pointer font-semibold"
                    >
                      <Globe className="w-3 h-3" />
                      <span>{t('feedOpenExternal')}</span>
                    </button>
                  )}
                </div>
                <h1 dir="auto" className="text-xl sm:text-2xl font-bold text-text leading-relaxed select-text">
                  {readerTitle || item.title}
                </h1>
              </header>

              {youtubeVideoId && (
                <div className="space-y-2.5">
                  <div className="rounded-2xl overflow-hidden border border-border bg-black aspect-video">
                    <iframe
                      ref={youtubeIframeRef}
                      src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?enablejsapi=1${effectiveOrigin}`}
                      title={item.title}
                      onLoad={() => {
                        youtubeIframeRef.current?.contentWindow?.postMessage(
                          JSON.stringify({ event: 'listening' }),
                          '*',
                        );
                      }}
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>

                  {/* Inline YouTube floating-style timestamp action bar (saves directly without opening sidebar) */}
                  <div className="rounded-xl border border-border bg-surface/80 px-3 py-2 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-text-muted">
                        <Clock className="w-3.5 h-3.5 text-primary-text" />
                        <span className="font-mono font-bold text-text">
                          {formatFeedTimestamp(videoCurrentSec)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVideoComposer((prev) => (prev === 'comment' ? null : 'comment'))}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                            videoComposer === 'comment'
                              ? 'border-primary bg-primary/15 text-primary-text'
                              : 'border-border bg-canvas text-text hover:border-primary'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{t('commentAdd')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setVideoComposer((prev) => (prev === 'quote' ? null : 'quote'))}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                            videoComposer === 'quote'
                              ? 'border-primary bg-primary/15 text-primary-text'
                              : 'border-border bg-canvas text-text hover:border-primary'
                          }`}
                        >
                          <Quote className="w-3.5 h-3.5" />
                          <span>{t('saveQuoteAction')}</span>
                        </button>
                      </div>
                    </div>

                    {videoComposer && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          autoFocus
                          dir="auto"
                          value={videoNoteText}
                          onChange={(e) => setVideoNoteText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && videoNoteText.trim()) {
                              e.preventDefault();
                              const val = videoNoteText.trim();
                              const isQuote = videoComposer === 'quote';
                              setVideoNoteText('');
                              setVideoComposer(null);
                              void handleSaveKnowledge({
                                knowledgeType: isQuote ? 'quote' : 'note',
                                quotedText: isQuote ? val : undefined,
                                noteContent: isQuote ? undefined : val,
                                anchorKind: 'timestamp',
                                timestampSeconds: videoCurrentSec,
                              }).then(() => flashStatus(t('feedKnowledgeSaved')));
                            }
                          }}
                          placeholder={
                            videoComposer === 'quote'
                              ? t('feedKnowledgeQuotePlaceholder')
                              : t('feedKnowledgeNotePlaceholder')
                          }
                          className="flex-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          disabled={!videoNoteText.trim()}
                          onClick={() => {
                            const val = videoNoteText.trim();
                            if (!val) return;
                            const isQuote = videoComposer === 'quote';
                            setVideoNoteText('');
                            setVideoComposer(null);
                            void handleSaveKnowledge({
                              knowledgeType: isQuote ? 'quote' : 'note',
                              quotedText: isQuote ? val : undefined,
                              noteContent: isQuote ? undefined : val,
                              anchorKind: 'timestamp',
                              timestampSeconds: videoCurrentSec,
                            }).then(() => flashStatus(t('feedKnowledgeSaved')));
                          }}
                          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {videoComposer === 'quote' ? t('zenSaveQuote') : t('feedKnowledgeSaveNote')}
                        </button>
                      </div>
                    )}

                    {knowledgeItems.some((k) => typeof k.timestampSeconds === 'number') && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {knowledgeItems
                          .filter((k) => typeof k.timestampSeconds === 'number')
                          .slice(0, 6)
                          .map((k) => (
                            <button
                              key={k.id}
                              type="button"
                              onClick={() => handleSeekVideoTimestamp(k.timestampSeconds!)}
                              title={t('feedSeekTimestamp')}
                              className="inline-flex items-center gap-1 rounded-full bg-canvas border border-border px-2 py-0.5 text-[11px] font-mono text-primary-text hover:border-primary cursor-pointer max-w-xs truncate"
                            >
                              <span>[{formatFeedTimestamp(k.timestampSeconds!)}]</span>
                              <span dir="auto" className="truncate font-sans text-text">
                                {k.noteContent || k.quotedText}
                              </span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {extracting && (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('feedExtractRefreshing')}</span>
                </div>
              )}

              {readerHtml ? (
                <div
                  dir="auto"
                  ref={readerArticleRef}
                  data-feed-reader-blur={smartBlur ? 'smart' : blurPictures ? 'on' : 'off'}
                  onClickCapture={blurPictures ? revealPicture : undefined}
                  className={`${smartBlur ? '[&_img:not([data-revealed=true]):not([data-modesty=clear]):not([data-modesty=faces])]:blur-2xl [&_img:not([data-revealed=true]):not([data-modesty=clear])]:cursor-pointer [&_video:not([data-revealed=true])]:blur-2xl ' : blurPictures ? '[&_img:not([data-revealed=true])]:blur-2xl [&_img:not([data-revealed=true])]:cursor-pointer [&_video:not([data-revealed=true])]:blur-2xl ' : ''}prose prose-sm sm:prose-base dark:prose-invert max-w-none leading-loose text-text break-words select-text [&_img]:rounded-xl [&_img]:max-w-full [&_img]:h-auto [&_iframe]:w-full [&_iframe]:aspect-video [&_iframe]:rounded-xl [&_iframe]:border-0 [&_video]:w-full [&_video]:rounded-xl [&_video]:max-h-[70vh] [&_pre]:overflow-x-auto [&_blockquote]:border-is-4 [&_blockquote]:ps-4`}
                  // Cleaned in the main process by sanitizeReaderHtml (extractReader); never raw feed HTML.
                  dangerouslySetInnerHTML={{ __html: readerHtml }}
                />
              ) : item.summary && !extracting ? (
                // The summary is plain text whose entities were already decoded, so it must never be parsed as HTML.
                <div dir="auto" className="prose prose-sm sm:prose-base dark:prose-invert max-w-none leading-loose text-text break-words select-text">
                  <p>{item.summary}</p>
                </div>
              ) : null}
            </article>
          </ContextMenu>
        )}

        {/* Inline Floating Selection Mini-Bar for Clean Reader (matches PDF/EPUB ZenSelectionMenu UX) */}
        {selectionPopup && (
          <FeedSelectionMenu
            key={selectionPopup.text}
            anchor={{ x: selectionPopup.x, y: selectionPopup.y }}
            selectedText={selectionPopup.text}
            onHighlight={(colorHex) => {
              const text = selectionPopup.text;
              applyInlineVisualMark(colorHex);
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
              void handleSaveKnowledge({
                knowledgeType: 'highlight',
                quotedText: text,
                color: colorHex,
              }).then(() => flashStatus(t('feedKnowledgeSaved')));
            }}
            onSaveComment={(noteContent) => {
              const text = selectionPopup.text;
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
              void handleSaveKnowledge({
                knowledgeType: 'note',
                quotedText: text,
                noteContent,
              }).then(() => flashStatus(t('feedKnowledgeSaved')));
            }}
            onSaveQuote={(contextNote) => {
              const text = selectionPopup.text;
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
              void handleSaveKnowledge({
                knowledgeType: 'quote',
                quotedText: text,
                noteContent: contextNote,
              }).then(() => flashStatus(t('feedKnowledgeSaved')));
            }}
            onClose={() => {
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
            }}
          />
        )}

        {knowledgeOpen && (
          <FeedKnowledgeDrawer
            item={item}
            author={readerAuthor || item.author || ''}
            isVideo={Boolean(youtubeVideoId)}
            entries={knowledgeItems}
            quoteDraft={quoteDraft}
            noteDraft={noteDraft}
            saving={savingKnowledge}
            onChangeQuoteDraft={setQuoteDraft}
            onChangeNoteDraft={setNoteDraft}
            onSaveKnowledge={handleSaveKnowledge}
            onDeleteKnowledge={handleDeleteKnowledge}
            onReadVideoTimestamp={handleReadVideoTimestamp}
            onSeekVideoTimestamp={handleSeekVideoTimestamp}
            onOpenInBrowser={openInsideIntegratedBrowser}
          />
        )}
      </div>
    </main>
  );
};
