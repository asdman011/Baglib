import { findWorkingRssHubUrl, rssHubInstances, rssHubRouteOf } from './rsshub';
import { getCustomRssHubInstances } from './rsshub-settings';
import {
  FEED_IDLE_DELAY_MS,
  FEED_MAX_CONCURRENT_FETCHES,
  type FeedDomainPillar,
  type FeedSource,
  type FeedSyncResult,
  type SelectorConfig,
} from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import type { FeedFetcher } from './http-fetch';
import { fetchRssAdapter, type AdapterFetchResult } from './adapters/rss.adapter';
import { fetchYouTubeAdapter } from './adapters/youtube.adapter';
import { fetchOjsAdapter } from './adapters/ojs.adapter';
import { fetchWebSelectorAdapter } from './adapters/web-selector.adapter';
import { syncRemoteRegistryIfDue } from './registry';

function parseSelectorConfig(raw: string | null): SelectorConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SelectorConfig>;
    if (!parsed.itemSelector || !parsed.titleSelector || !parsed.linkSelector) return null;
    return parsed as SelectorConfig;
  } catch {
    return null;
  }
}

export async function fetchSingleSource(
  source: FeedSource,
  fetcher?: FeedFetcher,
): Promise<AdapterFetchResult> {
  const opts = {
    etag: source.etag,
    lastModified: source.lastModified,
    fetcher,
    bypassExtensions: source.bypassExtensions,
  };

  switch (source.sourceType) {
    case 'youtube_playlist':
      return fetchYouTubeAdapter(source.feedUrl || source.url, opts);
    case 'ojs_journal':
      return fetchOjsAdapter(source.url, source.feedUrl, parseSelectorConfig(source.selectorConfigJson), opts);
    case 'web_selector': {
      const cfg = parseSelectorConfig(source.selectorConfigJson);
      if (!cfg) {
        throw new Error(`Missing selector config for web source "${source.title}"`);
      }
      return fetchWebSelectorAdapter(source.feedUrl || source.url, cfg, opts);
    }
    case 'rss':
    default:
      return fetchRssWithRssHubFallback(source.feedUrl, opts);
  }
}

export interface FeedSyncScheduler {
  startIdleSync(): void;
  stop(): void;
  isIdleScheduled(): boolean;
  isSyncing(): boolean;
  refreshSources(sources: FeedSource[]): Promise<FeedSyncResult>;
  refreshAll(): Promise<FeedSyncResult>;
  refreshPillar(pillar: FeedDomainPillar): Promise<FeedSyncResult>;
  refreshCategory(categorySlug: string): Promise<FeedSyncResult>;
  refreshSourceById(sourceId: string): Promise<FeedSyncResult>;
}

/**
 * Throttled Feed sync scheduler.
 * Hardware & startup discipline: NEVER triggers any network call at app launch.
 * Optional idle queue begins strictly after `FEED_IDLE_DELAY_MS` (~10 minutes) with concurrency = 2.
 */
export function createFeedSyncScheduler(
  repo: FeedRepository,
  options?: {
    fetcher?: FeedFetcher;
    idleDelayMs?: number;
    maxConcurrent?: number;
    getLang?: () => 'ar' | 'en';
    /** Runs after each refresh batch (old-news cleanup); errors are only logged. */
    afterSync?: () => void;
  },
): FeedSyncScheduler {
  const idleDelayMs = options?.idleDelayMs ?? FEED_IDLE_DELAY_MS;
  const maxConcurrent = Math.max(1, options?.maxConcurrent ?? FEED_MAX_CONCURRENT_FETCHES);
  const fetcher = options?.fetcher;

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSync: Promise<FeedSyncResult> | null = null;
  let activeIds: Set<string> | null = null;

  async function syncOne(source: FeedSource): Promise<{
    newItems: number;
    unchanged: boolean;
    error?: string;
  }> {
    try {
      const res = await fetchSingleSource(source, fetcher);

      if (res.permanentRedirectUrl && res.permanentRedirectUrl !== source.feedUrl) {
        try {
          const collision = repo.getSourceByFeedUrl(res.permanentRedirectUrl);
          if (!collision || collision.id === source.id) {
            repo.updateSourceMeta(source.id, { feedUrl: res.permanentRedirectUrl });
          }
        } catch {
          // Ignore unique index collisions on redirected destinations
        }
      }

      if (res.notModified) {
        repo.recordFetchSuccess(source.id, {
          etag: res.etag ?? source.etag,
          lastModified: res.lastModified ?? source.lastModified,
        });
        return { newItems: 0, unchanged: true };
      }

      const inserted = repo.upsertItems(source.id, res.items);
      repo.recordFetchSuccess(source.id, {
        etag: res.etag ?? null,
        lastModified: res.lastModified ?? null,
      });
      if (!source.title && res.feedTitle && source.origin === 'user_custom') {
        repo.updateSourceMeta(source.id, { title: res.feedTitle });
      }

      return { newItems: inserted.inserted, unchanged: false };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      repo.recordFetchError(source.id, message);
      return { newItems: 0, unchanged: false, error: message };
    }
  }

  async function refreshSources(sources: FeedSource[]): Promise<FeedSyncResult> {
    const targets = sources.filter((s) => s.enabled && !s.isDismissed);

    // Share a running sync only when it already covers every requested source; otherwise wait for it and then
    // sync these, so refreshing one source during a full or pillar sync is never silently skipped.
    while (activeSync) {
      const running = activeSync;
      if (activeIds && targets.every((s) => activeIds?.has(s.id))) return running;
      await running.catch(() => undefined);
    }
    const runner = (async (): Promise<FeedSyncResult> => {
      // The feed's own session carries the reader's sign-ins and extensions; a refresh before the built-in browser
      // was ever opened must not run without them (it would fetch as a stranger, without subscriber cookies).
      if (!fetcher) {
        await import('../browser/extension-loader')
          .then((m) => m.ensureFeedExtensionsReady())
          .catch((error) => console.warn('[baglib:feed] Extensions were not ready before a refresh:', error));
      }
      let cursor = 0;
      let syncedCount = 0;
      let newItemsCount = 0;
      let unchangedCount = 0;
      const failedSources: FeedSyncResult['failedSources'] = [];

      const workers = Array.from({ length: Math.min(maxConcurrent, Math.max(1, targets.length)) }, async () => {
        while (cursor < targets.length) {
          const idx = cursor;
          cursor += 1;
          const src = targets[idx];
          if (!src) continue;
          const outcome = await syncOne(src);
          if (outcome.error) {
            failedSources.push({ sourceId: src.id, title: src.title, error: outcome.error });
          } else {
            syncedCount += 1;
            newItemsCount += outcome.newItems;
            if (outcome.unchanged) unchangedCount += 1;
          }
        }
      });

      await Promise.all(workers);

      // Check optional remote registry updates lazily at most once per 24h during active syncs
      const lang = options?.getLang?.() ?? 'ar';
      await syncRemoteRegistryIfDue(repo, lang, fetcher).catch(() => {});
      try {
        options?.afterSync?.();
      } catch (error) {
        console.warn('[baglib:feed] After-refresh step failed:', error);
      }

      return {
        syncedCount,
        newItemsCount,
        unchangedCount,
        failedSources,
        syncedAt: new Date().toISOString(),
      };
    })();

    activeSync = runner;
    activeIds = new Set(targets.map((s) => s.id));
    try {
      return await runner;
    } finally {
      activeSync = null;
      activeIds = null;
    }
  }

  return {
    startIdleSync() {
      if (idleTimer) return;
      idleTimer = setTimeout(() => {
        idleTimer = null;
        void this.refreshAll();
      }, idleDelayMs);
      if (typeof idleTimer.unref === 'function') {
        idleTimer.unref();
      }
    },

    stop() {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    },

    isIdleScheduled() {
      return idleTimer !== null;
    },

    isSyncing() {
      return activeSync !== null;
    },

    refreshSources,

    refreshAll() {
      const enabled = repo.listSources(false).filter((s) => s.enabled);
      return refreshSources(enabled);
    },

    refreshPillar(pillar) {
      const enabled = repo.listSources(false).filter((s) => s.enabled && s.domainPillar === pillar);
      return refreshSources(enabled);
    },

    refreshCategory(categorySlug) {
      const enabled = repo
        .listSources(false)
        .filter((s) => s.enabled && s.categorySlug === categorySlug);
      return refreshSources(enabled);
    },

    refreshSourceById(sourceId) {
      const source = repo.getSource(sourceId);
      return refreshSources(source ? [source] : []);
    },
  };
}

/**
 * An RSSHub feed lives on one public server, and mirrors come and go (KEY-615). When its server fails, the same
 * route is tried on the other RSSHub servers; the working address is reported as a permanent move so the source
 * keeps it from then on.
 */
async function fetchRssWithRssHubFallback(
  feedUrl: string,
  opts: Parameters<typeof fetchRssAdapter>[1],
): Promise<Awaited<ReturnType<typeof fetchRssAdapter>>> {
  try {
    return await fetchRssAdapter(feedUrl, opts);
  } catch (error) {
    const instances = rssHubInstances(getCustomRssHubInstances());
    const route = rssHubRouteOf(feedUrl, instances);
    if (!route) throw error;
    const others = instances.filter((i) => !feedUrl.startsWith(i));
    const working = await findWorkingRssHubUrl(route, others, { fetcher: opts?.fetcher });
    if (!working) throw error;
    const result = await fetchRssAdapter(working, { ...opts, etag: null, lastModified: null });
    return { ...result, permanentRedirectUrl: result.permanentRedirectUrl ?? working };
  }
}
