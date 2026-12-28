import { BrowserWindow, ipcMain, powerMonitor, type IpcMainInvokeEvent } from 'electron';
import {
  isScholarlyInterestTag,
  isValidHttpUrl,
  shouldShowRaqaiqNudge,
  type FeedBootstrapPayload,
  type FeedBrowserBounds,
  type FeedBrowserState,
  normalizeFeedCleanupDays,
  type FeedCleanupDays,
  type FeedCountsSnapshot,
  type FeedDomainPillar,
  type FeedItem,
  type FeedKnowledgeAnchor,
  type FeedList,
  type FeedMarkAllReadResult,
  type FeedOnboardingState,
  type FeedPromoteResult,
  type FeedQueryFilter,
  type FeedRefreshRequest,
  type FeedResolveResult,
  type FeedRule,
  type FeedSource,
  type FeedSourceRemovalSummary,
  type FeedSourceSubjectMode,
  type FeedSourceType,
  type FeedSyncResult,
  type ScholarlyInterestTag,
  type SelectorConfig,
} from '../../shared/feed';
import {
  parseOpml,
  parseFeedPack,
  serializeFeedPack,
  serializeOpml,
} from '../../shared/feed-transfer';
import { closeFeedDatabase, getFeedRepository, type FeedItemInput } from '../services/feed/feed-db';
import {
  applyOnboardingInterests,
  getDirectoryCatalog,
  getRegistryStatus,
  setRegistryAutoUpdate,
  syncRemoteRegistryIfDue,
  loadBundledManifests,
  subscribeCatalogEntryById,
  toggleRaqaiqWirdSource,
} from '../services/feed/registry';
import { previewWebSelector, resolveFeedSource } from '../services/feed/resolver';
import { disposeReaderWorker, extractArticleContent } from '../services/feed/reader-extract';
import {
  deleteFeedKnowledge,
  listFeedKnowledge,
  promoteFeedItemToLibrary,
  saveFeedKnowledge,
  type SaveFeedKnowledgeInput,
} from '../services/feed/knowledge-bridge';
import { createFeedSyncScheduler, type FeedSyncScheduler } from '../services/feed/sync-scheduler';
import { isCleanupListingItem } from '../services/feed/listing-guard';
import { reclassifySourceItems, scheduleFeedSubjectBackfillOnce } from '../services/feed/subject-service';
import { saveBrowserPageAsArticle } from '../services/feed/save-page';
import { getFeedBrowserService } from '../services/feed/feed-browser';
import { rssHubSettingsState, setCustomRssHubInstances } from '../services/feed/rsshub-settings';
import { findDoiForItem, lookupOpenAccess } from '../services/feed/open-access';
import { makeFeedFlashcards } from '../services/feed/feed-cards';
import { activeHeavyWork, sampleCpuBusyPercent } from '../services/heavy-work';
import { getDatabase } from '../database/connection';
import { BrowserExtensionLoader } from '../services/browser/extension-loader';
import { feedReaderBlurActive, isBlurExtensionName, normalizeFeedReaderBlurMode } from '../../shared/feed';
import { modestyStatus } from './modesty';
import { disposeHiddenFetchWindow } from '../services/feed/hidden-fetch-window';

/** The feed browser, told which BagLib window is asking so its view and updates go there (KEY-580). */
function browserFor(event: IpcMainInvokeEvent) {
  const svc = getFeedBrowserService();
  svc.useHostWindow(BrowserWindow.fromWebContents(event.sender));
  return svc;
}

function authorize(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (
    url.username ||
    url.password ||
    !(
      (url.protocol === 'app:' && url.hostname === '-') ||
      (url.protocol === 'file:' && !url.hostname) ||
      url.origin === 'http://localhost:3000'
    )
  ) {
    throw new Error('invalid-request');
  }
}

let schedulerInstance: FeedSyncScheduler | null = null;

function safePower<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}
let sessionCountedThisLaunch = false;
let currentLanguage: 'ar' | 'en' = 'ar';

function getScheduler(): FeedSyncScheduler {
  if (!schedulerInstance) {
    const repo = getFeedRepository();
    schedulerInstance = createFeedSyncScheduler(repo, {
      getLang: () => currentLanguage,
      afterSync: () => runFeedCleanup(true),
      // KEY-619: refresh in the background about hourly, only when the user is away or reading, never during OCR,
      // transcription or other heavy load, and rarely on battery.
      smart: {
        readConditions: () => ({
          heavyWork: activeHeavyWork(),
          cpuBusyPercent: sampleCpuBusyPercent(),
          systemIdleSeconds: safePower(() => powerMonitor.getSystemIdleTime(), null),
          onBattery: safePower(() => powerMonitor.isOnBatteryPower(), false),
        }),
      },
    });
  }
  return schedulerInstance;
}

/** Arms the idle queue (10 min delay, zero network calls at boot). */
export function startFeedIdleSync(): void {
  getScheduler().startIdleSync();
}

export function isFeedIdleSyncRunning(): boolean {
  return Boolean(schedulerInstance?.isIdleScheduled() || schedulerInstance?.isSyncing());
}

export function shutdownFeedServices(): void {
  if (schedulerInstance) {
    schedulerInstance.stop();
    schedulerInstance = null;
  }
  getFeedBrowserService().close();
  disposeHiddenFetchWindow();
  disposeReaderWorker();
  closeFeedDatabase();
}

let feedExtensionsWarmed = false;

/**
 * Starts the reader's extensions (content blocker, modesty filter) shortly after the Feed opens, in the background,
 * so they are already running when the first article or the built-in browser opens instead of starting then.
 * Loading them does not hold the main process; each runs in its own process.
 */
function warmFeedExtensions(): void {
  if (feedExtensionsWarmed) return;
  feedExtensionsWarmed = true;
  setTimeout(() => {
    void import('../services/browser/extension-loader')
      .then((m) => m.ensureFeedExtensionsReady())
      .catch((error) => console.warn('[baglib:feed] Starting the reader extensions early failed:', error));
  }, 1500).unref?.();
}

const FEED_CLEANUP_MIN_INTERVAL_MS = 60 * 60 * 1000;
let lastFeedCleanupAt = 0;

/** Feed items with the reader's notes, quotes or highlights. */
const annotatedFeedItems = () => new Set(listFeedKnowledge().map((entry) => entry.feedItemId));

/**
 * Old-news cleanup (Settings > Feed): drops unread items older than the chosen age. Items with the reader's notes,
 * quotes or highlights are kept along with read, saved, favourite and listed ones. At most once an hour unless forced.
 */
export function runFeedCleanup(force = false): number {
  const now = Date.now();
  if (!force && now - lastFeedCleanupAt < FEED_CLEANUP_MIN_INTERVAL_MS) return 0;
  lastFeedCleanupAt = now;
  try {
    const repo = getFeedRepository();
    const annotated = annotatedFeedItems();
    // KEY-660: one-time per-profile cleanup of homepage/feed/section items on the source's own host.
    repo.hideListingItemsOnce(isCleanupListingItem, annotated);
    if (repo.getCleanupDays() === 0) return 0;
    return repo.pruneOldUnread(annotated, now);
  } catch (error) {
    console.warn('[baglib:feed] Old-news cleanup failed:', error);
    return 0;
  }
}

function buildBootstrap(repo = getFeedRepository()): FeedBootstrapPayload {
  const onboarding = repo.getOnboardingState();
  return {
    onboarding,
    sources: repo.listSources(false),
    lists: repo.listLists(),
    rules: repo.listRules(),
    counts: repo.getCounts(),
    directory: getDirectoryCatalog(repo),
    showRaqaiqNudge: shouldShowRaqaiqNudge(onboarding),
  };
}

export function registerFeedIpc(): void {
  // Wire the feed browser tab bridge up front (KEY-702) so extensions added from Settings before the Feed opens
  // still have self-opened welcome/options pages intercepted and announced in BagLib's notifications.
  getFeedBrowserService();

  // 1. Bootstrap & Onboarding (zero startup network calls; arm idle sync only once Feed is opened)
  ipcMain.handle('feed:get-bootstrap', (event, lang?: 'ar' | 'en'): FeedBootstrapPayload => {
    authorize(event);
    if (lang === 'ar' || lang === 'en') {
      currentLanguage = lang;
      getFeedBrowserService().setLanguage(lang);
    }
    const repo = getFeedRepository();
    if (!sessionCountedThisLaunch) {
      sessionCountedThisLaunch = true;
      repo.bumpSessionCount();
    }
    startFeedIdleSync();
    runFeedCleanup();
    scheduleFeedSubjectBackfillOnce(repo);
    warmFeedExtensions();
    return buildBootstrap(repo);
  });

  const readerBlurState = () => {
    const mode = normalizeFeedReaderBlurMode(getFeedRepository().getMeta<unknown>('reader.blur', 'auto'));
    let extensionOn = false;
    try {
      extensionOn = BrowserExtensionLoader.getInstance()
        .list()
        .some((ext) => ext.enabled && ext.scope !== 'whole_app' && isBlurExtensionName(ext.name));
    } catch {
      extensionOn = false;
    }
    // KEY-624: with BagLib's modesty filter ready, pictures are checked and only women's faces (and nudity) are blurred.
    const smart = mode !== 'off' && modestyStatus().active;
    return { mode, extensionOn, active: feedReaderBlurActive(mode, extensionOn), smart };
  };
  ipcMain.handle('feed:make-flashcards', (event, payload: { feedItemId?: string; deckName?: string }) => {
    authorize(event);
    const itemId = typeof payload?.feedItemId === 'string' ? payload.feedItemId : '';
    const entries = listFeedKnowledge(itemId || undefined);
    return makeFeedFlashcards(getDatabase(), entries, typeof payload?.deckName === 'string' ? payload.deckName : '');
  });
  ipcMain.handle('feed:find-open-access', async (event, itemId: string) => {
    authorize(event);
    const item = getFeedRepository().getItem(String(itemId || ''));
    if (!item) return { doi: null, copy: null };
    const doi = await findDoiForItem(item, { fetchPage: true });
    return { doi, copy: doi ? await lookupOpenAccess(doi) : null };
  });
  ipcMain.handle('feed:registry-status', (event) => {
    authorize(event);
    return getRegistryStatus(getFeedRepository());
  });
  ipcMain.handle('feed:registry-check', async (event) => {
    authorize(event);
    const repo = getFeedRepository();
    const result = await syncRemoteRegistryIfDue(repo, currentLanguage, undefined, true);
    return { ...getRegistryStatus(repo), changed: Boolean(result.changed), failed: Boolean(result.failed), addedDefaults: result.addedDefaults };
  });
  ipcMain.handle('feed:registry-auto', (event, on: unknown) => {
    authorize(event);
    const repo = getFeedRepository();
    setRegistryAutoUpdate(repo, on === true);
    return getRegistryStatus(repo);
  });
  ipcMain.handle('feed:get-rsshub', (event) => {
    authorize(event);
    return rssHubSettingsState();
  });
  ipcMain.handle('feed:set-rsshub', (event, values: unknown) => {
    authorize(event);
    setCustomRssHubInstances(values);
    return rssHubSettingsState();
  });
  ipcMain.handle('feed:get-reader-blur', (event) => {
    authorize(event);
    return readerBlurState();
  });
  ipcMain.handle('feed:set-reader-blur', (event, mode: unknown) => {
    authorize(event);
    getFeedRepository().setMeta('reader.blur', normalizeFeedReaderBlurMode(mode));
    return readerBlurState();
  });

  ipcMain.handle('feed:get-cleanup', (event): { days: FeedCleanupDays } => {
    authorize(event);
    return { days: getFeedRepository().getCleanupDays() };
  });

  // KEY-860: how many items an age would remove now. Changes nothing.
  ipcMain.handle('feed:preview-cleanup', (event, days: unknown): { count: number } => {
    authorize(event);
    return { count: getFeedRepository().oldUnreadIds(normalizeFeedCleanupDays(days), annotatedFeedItems()).length };
  });

  ipcMain.handle('feed:set-cleanup', (event, days: unknown, removeOld: unknown): { days: FeedCleanupDays; removed: number } => {
    authorize(event);
    const next = getFeedRepository().applyCleanup(days, removeOld === true, annotatedFeedItems());
    return { days: next, removed: runFeedCleanup(true) };
  });

  ipcMain.handle(
    'feed:complete-onboarding',
    (
      event,
      payload: {
        interests: ScholarlyInterestTag[];
        enableRaqaiqWird: boolean;
        lang?: 'ar' | 'en';
      },
    ): FeedBootstrapPayload => {
      authorize(event);
      const repo = getFeedRepository();
      const lang = payload.lang === 'en' ? 'en' : 'ar';
      currentLanguage = lang;
      applyOnboardingInterests(repo, payload.interests || [], Boolean(payload.enableRaqaiqWird), lang);
      return buildBootstrap(repo);
    },
  );

  ipcMain.handle(
    'feed:update-onboarding',
    (event, patch: Partial<FeedOnboardingState>): FeedOnboardingState => {
      authorize(event);
      return getFeedRepository().saveOnboardingState(patch || {});
    },
  );

  ipcMain.handle(
    'feed:toggle-raqaiq',
    (event, payload: { enabled: boolean; lang?: 'ar' | 'en' }): FeedBootstrapPayload => {
      authorize(event);
      const repo = getFeedRepository();
      const lang = payload.lang === 'en' ? 'en' : 'ar';
      currentLanguage = lang;
      toggleRaqaiqWirdSource(repo, Boolean(payload.enabled), lang);
      return buildBootstrap(repo);
    },
  );

  // 2. Directory & Universal URL Resolution
  ipcMain.handle('feed:list-directory', (event) => {
    authorize(event);
    return getDirectoryCatalog(getFeedRepository());
  });

  ipcMain.handle(
    'feed:subscribe-catalog',
    (event, payload: { catalogId: string; lang?: 'ar' | 'en' }): FeedSource | null => {
      authorize(event);
      const lang = payload.lang === 'en' ? 'en' : 'ar';
      currentLanguage = lang;
      return subscribeCatalogEntryById(getFeedRepository(), payload.catalogId, lang);
    },
  );

  ipcMain.handle('feed:resolve-url', async (event, url: string): Promise<FeedResolveResult> => {
    authorize(event);
    return resolveFeedSource(String(url || ''), { rssHubInstances: rssHubSettingsState().all });
  });

  ipcMain.handle(
    'feed:preview-selector',
    async (
      event,
      payload: { url: string; selectorConfig: SelectorConfig },
    ): Promise<{ items: FeedItemInput[]; count: number }> => {
      authorize(event);
      return previewWebSelector(payload.url, payload.selectorConfig);
    },
  );

  // 3. Sources CRUD
  ipcMain.handle(
    'feed:add-source',
    (
      event,
      input: {
        title: string;
        url: string;
        feedUrl: string;
        sourceType: FeedSourceType;
        domainPillar: FeedDomainPillar;
        categorySlug?: string;
        selectorConfig?: SelectorConfig | null;
        isRaqaiqWird?: boolean;
      },
    ): FeedSource => {
      authorize(event);
      if (!isValidHttpUrl(input.url) || !isValidHttpUrl(input.feedUrl)) {
        throw new Error('invalid-url');
      }
      const repo = getFeedRepository();
      return repo.upsertSource({
        title: String(input.title || input.url).trim(),
        url: input.url.trim(),
        feedUrl: input.feedUrl.trim(),
        sourceType: input.sourceType,
        domainPillar: input.domainPillar,
        categorySlug: input.categorySlug || input.domainPillar,
        selectorConfigJson: input.selectorConfig ? JSON.stringify(input.selectorConfig) : null,
        isRaqaiqWird: Boolean(input.isRaqaiqWird || input.domainPillar === 'raqaiq'),
        origin: 'user_custom',
        enabled: true,
        isDismissed: false,
      });
    },
  );

  ipcMain.handle(
    'feed:update-source',
    (
      event,
      payload: {
        id: string;
        patch: Partial<{
          title: string;
          url: string;
          feedUrl: string;
          sourceType: FeedSourceType;
          domainPillar: FeedDomainPillar;
          categorySlug: string;
          selectorConfigJson: string | null;
          enabled: boolean;
          isRaqaiqWird: boolean;
          bypassExtensions: boolean;
          subjectMode: FeedSourceSubjectMode | null;
        }>;
      },
    ): FeedSource | null => {
      authorize(event);
      const repo = getFeedRepository();
      const before = repo.getSource(payload.id);
      const rawPatch = { ...(payload.patch || {}) };
      if (rawPatch.title !== undefined) rawPatch.title = String(rawPatch.title).trim();
      if (rawPatch.url !== undefined) {
        rawPatch.url = String(rawPatch.url).trim();
        if (!isValidHttpUrl(rawPatch.url)) throw new Error('invalid-url');
      }
      if (rawPatch.feedUrl !== undefined) {
        rawPatch.feedUrl = String(rawPatch.feedUrl).trim();
        if (!isValidHttpUrl(rawPatch.feedUrl)) throw new Error('invalid-url');
        const collision = repo.getSourceByFeedUrl(rawPatch.feedUrl);
        if (collision && collision.id !== payload.id) {
          throw new Error('duplicate-feed-url');
        }
      }
      if (rawPatch.sourceType !== undefined) {
        const validTypes: FeedSourceType[] = ['rss', 'youtube_playlist', 'ojs_journal', 'web_selector'];
        if (!validTypes.includes(rawPatch.sourceType)) {
          throw new Error('invalid-source-type');
        }
      }
      if (rawPatch.subjectMode !== undefined) {
        if (rawPatch.subjectMode !== null && rawPatch.subjectMode !== 'single' && rawPatch.subjectMode !== 'mixed') {
          rawPatch.subjectMode = null;
        }
      }
      const updated = repo.updateSourceMeta(payload.id, rawPatch);
      if (updated && rawPatch.subjectMode !== undefined && before?.subjectMode !== updated.subjectMode) {
        reclassifySourceItems(repo, updated.id);
      }
      return updated;
    },
  );

  ipcMain.handle('feed:source-removal-summary', (event, sourceId: string): FeedSourceRemovalSummary => {
    authorize(event);
    return getFeedRepository().getSourceRemovalSummary(String(sourceId || ''));
  });

  ipcMain.handle('feed:remove-source', (event, sourceId: string): boolean => {
    authorize(event);
    getFeedRepository().removeSource(sourceId, annotatedFeedItems());
    return true;
  });

  // 4. Items & Counts
  ipcMain.handle('feed:list-items', (event, filter?: FeedQueryFilter): FeedItem[] => {
    authorize(event);
    return getFeedRepository().listItems(filter || {});
  });

  ipcMain.handle('feed:get-item', (event, itemId: string): FeedItem | null => {
    authorize(event);
    return getFeedRepository().getItem(itemId);
  });

  ipcMain.handle('feed:get-counts', (event): FeedCountsSnapshot => {
    authorize(event);
    return getFeedRepository().getCounts();
  });

  ipcMain.handle(
    'feed:update-item-flags',
    (
      event,
      payload: {
        itemId: string;
        patch: { isRead?: boolean; isFavorite?: boolean; isSavedLater?: boolean; isHidden?: boolean };
      },
    ): FeedItem | null => {
      authorize(event);
      return getFeedRepository().updateItemFlags(payload.itemId, payload.patch || {});
    },
  );

  ipcMain.handle(
    'feed:set-item-subjects',
    (
      event,
      payload: { itemId: string; subjects: ScholarlyInterestTag[] },
    ): FeedItem | null => {
      authorize(event);
      const repo = getFeedRepository();
      const itemId = String(payload?.itemId || '');
      if (!itemId) return null;
      const list = Array.isArray(payload?.subjects) ? payload.subjects.filter(isScholarlyInterestTag) : [];
      repo.setUserItemSubjects(itemId, list);
      return repo.getItem(itemId);
    },
  );

  ipcMain.handle(
    'feed:mark-all-read',
    (
      event,
      scope?: { sourceId?: string; pillar?: FeedDomainPillar; categorySlug?: string; listId?: string; smartView?: FeedQueryFilter['smartView'] },
    ): number => {
      authorize(event);
      return getFeedRepository().markAllRead(scope);
    },
  );

  ipcMain.handle(
    'feed:mark-all-read-with-ids',
    (
      event,
      scope?: { sourceId?: string; pillar?: FeedDomainPillar; categorySlug?: string; listId?: string; smartView?: FeedQueryFilter['smartView'] },
    ): FeedMarkAllReadResult => {
      authorize(event);
      const itemIds = getFeedRepository().markAllReadWithIds(scope);
      return { count: itemIds.length, itemIds };
    },
  );

  ipcMain.handle(
    'feed:mark-items-unread',
    (event, itemIds: string[]): number => {
      authorize(event);
      const safeIds = Array.isArray(itemIds) ? itemIds.filter((id): id is string => typeof id === 'string') : [];
      return getFeedRepository().markItemsUnread(safeIds);
    },
  );

  // 5. Defuddle Reader Extraction & Throttled Sync
  ipcMain.handle(
    'feed:extract-reader',
    async (event, payload: { itemId: string; forceRefresh?: boolean }) => {
      authorize(event);
      const repo = getFeedRepository();
      const item = repo.getItem(payload.itemId);
      if (!item) throw new Error('feed-item-not-found');
      return extractArticleContent(repo, item, { forceRefresh: payload.forceRefresh });
    },
  );

  ipcMain.handle(
    'feed:refresh',
    async (event, req?: FeedRefreshRequest): Promise<FeedSyncResult> => {
      authorize(event);
      const scheduler = getScheduler();
      const scope = req?.scope || 'all';
      if (scope === 'pillar' && req?.value) {
        return scheduler.refreshPillar(req.value as FeedDomainPillar);
      }
      if (scope === 'category' && req?.value) {
        return scheduler.refreshCategory(req.value);
      }
      if (scope === 'source' && req?.value) {
        return scheduler.refreshSourceById(req.value);
      }
      return scheduler.refreshAll();
    },
  );

  // 6. Custom Lists
  ipcMain.handle('feed:list-lists', (event): FeedList[] => {
    authorize(event);
    return getFeedRepository().listLists();
  });

  ipcMain.handle('feed:create-list', (event, name: string): FeedList => {
    authorize(event);
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('list-name-required');
    return getFeedRepository().createList(trimmed);
  });

  ipcMain.handle('feed:delete-list', (event, listId: string): boolean => {
    authorize(event);
    getFeedRepository().deleteList(listId);
    return true;
  });

  ipcMain.handle(
    'feed:set-item-list',
    (event, payload: { itemId: string; listId: string; include: boolean }): boolean => {
      authorize(event);
      getFeedRepository().setItemInList(payload.itemId, payload.listId, Boolean(payload.include));
      return true;
    },
  );

  // 7. Automation Rules
  ipcMain.handle('feed:list-rules', (event): FeedRule[] => {
    authorize(event);
    return getFeedRepository().listRules();
  });

  ipcMain.handle('feed:save-rule', (event, input: Omit<FeedRule, 'createdAt'>): FeedRule => {
    authorize(event);
    return getFeedRepository().saveRule(input);
  });

  ipcMain.handle('feed:delete-rule', (event, ruleId: string): boolean => {
    authorize(event);
    getFeedRepository().deleteRule(ruleId);
    return true;
  });

  // 8. OPML & .baglib-feeds.json Transfer (Stage 4)
  ipcMain.handle('feed:export-opml', (event): string => {
    authorize(event);
    const repo = getFeedRepository();
    return serializeOpml(repo.listSources(false));
  });

  ipcMain.handle('feed:import-opml', (event, xmlText: string): { importedCount: number } => {
    authorize(event);
    const repo = getFeedRepository();
    const parsed = parseOpml(String(xmlText || ''));
    let importedCount = 0;
    for (const entry of parsed) {
      if (!isValidHttpUrl(entry.feedUrl)) continue;
      repo.upsertSource({
        title: entry.title || entry.feedUrl,
        url: isValidHttpUrl(entry.url) ? entry.url : entry.feedUrl,
        feedUrl: entry.feedUrl,
        sourceType: entry.feedUrl.includes('youtube.com/feeds/videos.xml') ? 'youtube_playlist' : 'rss',
        domainPillar: entry.domainPillar || 'dunya',
        categorySlug: entry.categorySlug || 'general',
        origin: 'user_custom',
        enabled: true,
        isDismissed: false,
      });
      importedCount += 1;
    }
    return { importedCount };
  });

  ipcMain.handle('feed:export-pack', (event, title?: string): string => {
    authorize(event);
    const repo = getFeedRepository();
    return serializeFeedPack(repo.listSources(false), repo.listLists(), repo.listRules(), title);
  });

  ipcMain.handle('feed:import-pack', (event, jsonText: string): { importedCount: number } => {
    authorize(event);
    const repo = getFeedRepository();
    const pack = parseFeedPack(String(jsonText || ''));
    const listMap = new Map<string, string>();
    for (const list of repo.listLists()) {
      listMap.set(list.name, list.id);
    }
    for (const listDef of pack.lists || []) {
      const name = String(listDef.name || '').trim();
      if (name && !listMap.has(name)) {
        const created = repo.createList(name);
        listMap.set(name, created.id);
      }
    }

    let importedCount = 0;
    const { recipes } = loadBundledManifests();
    for (const entry of pack.sources) {
      if (!isValidHttpUrl(entry.feedUrl)) continue;
      const fallbackRecipe = recipes.recipes.find((r) => entry.url.includes(r.domain_pattern));
      repo.upsertSource({
        title: entry.title,
        url: isValidHttpUrl(entry.url) ? entry.url : entry.feedUrl,
        feedUrl: entry.feedUrl,
        sourceType: entry.sourceType,
        domainPillar: entry.domainPillar,
        categorySlug: entry.categorySlug,
        selectorConfigJson: entry.selectorConfig
          ? JSON.stringify(entry.selectorConfig)
          : fallbackRecipe
            ? JSON.stringify(fallbackRecipe.selector_config)
            : null,
        isRaqaiqWird: Boolean(entry.isRaqaiqWird),
        origin: 'community_pack',
        enabled: true,
        isDismissed: false,
      });
      importedCount += 1;
    }

    for (const ruleDef of pack.rules || []) {
      repo.saveRule({
        id: '',
        name: ruleDef.name,
        sourceId: null,
        matchField: ruleDef.matchField,
        pattern: ruleDef.pattern,
        isRegex: Boolean(ruleDef.isRegex),
        action: ruleDef.action,
        targetListId: ruleDef.listName ? listMap.get(ruleDef.listName) ?? null : null,
        enabled: ruleDef.enabled !== false,
      });
    }

    return { importedCount };
  });

  // 9. Knowledge Layer & Promote to Library
  ipcMain.handle(
    'feed:knowledge-save',
    (event, input: SaveFeedKnowledgeInput): FeedKnowledgeAnchor => {
      authorize(event);
      return saveFeedKnowledge(input);
    },
  );

  ipcMain.handle(
    'feed:knowledge-list',
    (event, feedItemId?: string): FeedKnowledgeAnchor[] => {
      authorize(event);
      return listFeedKnowledge(feedItemId);
    },
  );

  ipcMain.handle('feed:knowledge-delete', (event, knowledgeId: string): boolean => {
    authorize(event);
    deleteFeedKnowledge(knowledgeId);
    return true;
  });

  ipcMain.handle(
    'feed:promote-to-library',
    async (
      event,
      payload: { itemId: string; preferPdf?: boolean },
    ): Promise<FeedPromoteResult> => {
      authorize(event);
      const repo = getFeedRepository();
      const item = repo.getItem(payload.itemId);
      if (!item) {
        return { success: false, error: 'feed-item-not-found' };
      }
      return promoteFeedItemToLibrary(repo, item, { preferPdf: payload.preferPdf });
    },
  );

  // 10. Integrated Sandboxed Browser & Visual Selector Picker
  ipcMain.handle(
    'feed:browser-open',
    async (
      event,
      payload: { url: string; bounds?: FeedBrowserBounds; cacheKey?: string },
    ): Promise<FeedBrowserState> => {
      authorize(event);
      let bypassExtensions = false;
      if (payload.cacheKey) {
        try {
          const repo = getFeedRepository();
          const item = repo.getItem(payload.cacheKey);
          if (item) {
            const source = repo.getSource(item.sourceId);
            bypassExtensions = Boolean(source?.bypassExtensions);
          }
        } catch {
          // Ignore lookup error
        }
      }
      return browserFor(event).open(payload.url, payload.bounds, payload.cacheKey, bypassExtensions);
    },
  );

  ipcMain.handle(
    'feed:browser-bounds',
    (event, bounds: FeedBrowserBounds): FeedBrowserState => {
      authorize(event);
      return browserFor(event).setBounds(bounds);
    },
  );

  ipcMain.handle('feed:browser-hide', (event, hidden: boolean): FeedBrowserState => {
    authorize(event);
    return browserFor(event).setHidden(Boolean(hidden));
  });

  ipcMain.handle(
    'feed:browser-nav',
    (event, action: 'back' | 'forward' | 'reload'): FeedBrowserState => {
      authorize(event);
      const svc = getFeedBrowserService();
      if (action === 'back') return svc.goBack();
      if (action === 'forward') return svc.goForward();
      return svc.reload();
    },
  );

  ipcMain.handle('feed:browser-state', (event): FeedBrowserState => {
    authorize(event);
    return getFeedBrowserService().getState();
  });

  ipcMain.handle(
    'feed:browser-picker',
    async (event, active: boolean): Promise<FeedBrowserState> => {
      authorize(event);
      return getFeedBrowserService().setPickerMode(Boolean(active));
    },
  );

  ipcMain.handle('feed:browser-consume-pick', (event): SelectorConfig | null => {
    authorize(event);
    return getFeedBrowserService().consumePickedSelector();
  });

  ipcMain.handle('feed:browser-selection', async (event): Promise<string> => {
    authorize(event);
    return getFeedBrowserService().extractCurrentPageText();
  });

  ipcMain.handle('feed:browser-media-time', async (event): Promise<number | null> => {
    authorize(event);
    return getFeedBrowserService().getMediaTimestamp();
  });

  ipcMain.handle('feed:browser-media-seek', async (event, seconds: number): Promise<boolean> => {
    authorize(event);
    return getFeedBrowserService().seekMedia(Number(seconds));
  });

  ipcMain.handle(
    'feed:browser-save-page',
    async (
      event,
      payload?: { url?: string; title?: string },
    ): Promise<import('../../shared/feed').FeedSavePageResult> => {
      authorize(event);
      const captured = await getFeedBrowserService().captureCurrentPage();
      const url = (payload?.url || captured?.url || '').trim();
      const sameUrl = Boolean(captured?.url && (!payload?.url || captured.url === payload.url));
      return saveBrowserPageAsArticle(getFeedRepository(), {
        url,
        title: (payload?.title || (sameUrl ? captured?.title : '') || '').trim(),
        html: sameUrl ? captured?.html : undefined,
      });
    },
  );

  ipcMain.handle('feed:browser-close', (event): boolean => {
    authorize(event);
    getFeedBrowserService().close();
    return true;
  });
}
