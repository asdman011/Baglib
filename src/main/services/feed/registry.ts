import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  FEED_REGISTRY_SYNC_INTERVAL_MS,
  type FeedCatalogEntry,
  type FeedCatalogManifest,
  type FeedRecipeEntry,
  type FeedRecipesManifest,
  type FeedRegistryStatus,
  type FeedSource,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import type { FeedRepository } from './feed-db';
import { conditionalFetchText, type FeedFetcher } from './http-fetch';

const EMBEDDED_CATALOG: FeedCatalogManifest = {
  version: 1,
  updated_at: '2026-12-04T00:00:00.000Z',
  sources: [
    {
      catalog_id: 'tafsir-articles',
      title_ar: 'مركز تفسير للدراسات القرآنية — المقالات',
      title_en: 'Tafsir Center for Quranic Studies — Articles',
      url: 'https://tafsir.net/articles',
      feed_url: 'https://tafsir.net/collection/656/',
      source_type: 'web_selector',
      domain_pillar: 'akhirah',
      category_slug: 'quran',
      interest_tags: ['quran', 'arabic'],
      language: 'ar',
      is_default_bundle: true,
      recipe_id: 'tafsir-articles',
    },
    {
      catalog_id: 'yt-raqaiq-wird',
      title_ar: 'ورد الرقائق — تزكية وتذكير',
      title_en: "Raqa'iq Wird — Spiritual Reminders",
      url: 'https://www.youtube.com/playlist?list=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC',
      feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC',
      source_type: 'youtube_playlist',
      domain_pillar: 'raqaiq',
      category_slug: 'raqaiq',
      interest_tags: ['raqaiq'],
      language: 'ar',
      is_default_bundle: true,
      recipe_id: null,
      is_raqaiq_wird: true,
    },
    {
      catalog_id: 'dorar-articles',
      title_ar: 'مقالات الدرر السنية',
      title_en: 'Al-Dorar Al-Saniyya Articles',
      url: 'https://dorar.net/article',
      feed_url: 'https://dorar.net/article/rss',
      source_type: 'rss',
      domain_pillar: 'akhirah',
      category_slug: 'aqeedah',
      interest_tags: ['aqeedah', 'hadith', 'fiqh'],
      language: 'ar',
      is_default_bundle: false,
      recipe_id: null,
    },
    {
      catalog_id: 'ijasat-arabic-journal',
      title_ar: 'المجلة الدولية للدراسات الإسلامية والعلوم الإنسانية التطبيقية (إجازات)',
      title_en: 'IJASAT Arabic Academic Journal',
      url: 'https://ijasat.com/index.php/ijasat_ar/issue/archive',
      feed_url: 'https://ijasat.com/index.php/ijasat_ar/gateway/plugin/WebFeedGatewayPlugin/rss2',
      source_type: 'ojs_journal',
      domain_pillar: 'akhirah',
      category_slug: 'fiqh',
      interest_tags: ['fiqh', 'hadith', 'arabic', 'aqeedah'],
      language: 'ar',
      is_default_bundle: true,
      recipe_id: 'ojs-issue-archive',
    },
    {
      catalog_id: 'ijasat-english-journal',
      title_ar: 'مجلة IJASAT الأكاديمية (النسخة الإنجليزية)',
      title_en: 'IJASAT English Academic Journal',
      url: 'https://ijasat.com/index.php/ijasat_en/issue/archive',
      feed_url: 'https://ijasat.com/index.php/ijasat_en/gateway/plugin/WebFeedGatewayPlugin/rss2',
      source_type: 'ojs_journal',
      domain_pillar: 'dunya',
      category_slug: 'history',
      interest_tags: ['history', 'economics'],
      language: 'en',
      is_default_bundle: true,
      recipe_id: 'ojs-issue-archive',
    },
    {
      catalog_id: 'newscientist-home',
      title_ar: 'مجلة New Scientist — آخر الأخبار العلمية',
      title_en: 'New Scientist — Home & Science News',
      url: 'https://www.newscientist.com/',
      feed_url: 'https://www.newscientist.com/feed/home/',
      source_type: 'rss',
      domain_pillar: 'dunya',
      category_slug: 'science-news',
      interest_tags: ['physics', 'biology', 'cs_ai', 'world_affairs'],
      language: 'en',
      is_default_bundle: true,
      recipe_id: null,
    },
    {
      catalog_id: 'quantamagazine',
      title_ar: 'مجلة Quanta للرياضيات والفيزياء',
      title_en: 'Quanta Magazine',
      url: 'https://www.quantamagazine.org/',
      feed_url: 'https://www.quantamagazine.org/feed/',
      source_type: 'rss',
      domain_pillar: 'dunya',
      category_slug: 'mathematics',
      interest_tags: ['math', 'physics', 'cs_ai', 'biology'],
      language: 'en',
      is_default_bundle: false,
      recipe_id: null,
    },
  ],
};

const EMBEDDED_RECIPES: FeedRecipesManifest = {
  version: 1,
  updated_at: '2026-12-04T00:00:00.000Z',
  recipes: [
    {
      recipe_id: 'tafsir-articles',
      version: 1,
      domain_pattern: 'tafsir.net',
      source_type: 'web_selector',
      selector_config: {
        itemSelector: '.card, article, .article-item',
        titleSelector: "a[href*='/articles/'], h2 a, h3 a",
        linkSelector: "a[href*='/articles/']",
        summarySelector: 'p, .excerpt, .description, .summary',
        authorSelector: "a[href*='/authors/'], .author, .writer, .byline",
        dateSelector: 'time, .date, .published',
        thumbnailSelector: 'img',
      },
    },
    {
      recipe_id: 'ojs-issue-archive',
      version: 1,
      domain_pattern: '/index.php/',
      source_type: 'ojs_journal',
      selector_config: {
        itemSelector: '.obj_article_summary, .article-summary, article',
        titleSelector: '.title a, h3 a, h4 a, a[href*="/article/view/"]',
        linkSelector: '.title a, h3 a, h4 a, a[href*="/article/view/"]',
        authorSelector: '.authors, .meta .authors',
        dateSelector: '.published, .date',
        pdfLinkSelector: 'a.obj_galley_link.pdf, a[href*="/article/view/"][class*="pdf"], a[href*="/article/download/"]',
      },
    },
  ],
};

export function resolveFeedRegistryDir(): string | null {
  const candidates: string[] = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'feed-registry'));
  }
  try {
    if (app && typeof app.getAppPath === 'function') {
      candidates.push(path.join(app.getAppPath(), 'resources', 'feed-registry'));
    }
  } catch {
    // Ignore when running outside Electron main context
  }
  candidates.push(path.join(process.cwd(), 'resources', 'feed-registry'));

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

export function loadBundledManifests(): {
  catalog: FeedCatalogManifest;
  recipes: FeedRecipesManifest;
} {
  const dir = resolveFeedRegistryDir();
  let catalog = EMBEDDED_CATALOG;
  let recipes = EMBEDDED_RECIPES;

  if (dir) {
    try {
      const catPath = path.join(dir, 'catalog.json');
      if (fs.existsSync(catPath)) {
        const parsed = JSON.parse(fs.readFileSync(catPath, 'utf-8')) as FeedCatalogManifest;
        if (Array.isArray(parsed?.sources)) catalog = parsed;
      }
    } catch {
      catalog = EMBEDDED_CATALOG;
    }

    try {
      const recPath = path.join(dir, 'recipes.json');
      if (fs.existsSync(recPath)) {
        const parsed = JSON.parse(fs.readFileSync(recPath, 'utf-8')) as FeedRecipesManifest;
        if (Array.isArray(parsed?.recipes)) recipes = parsed;
      }
    } catch {
      recipes = EMBEDDED_RECIPES;
    }
  }

  // KEY-616: a newer list fetched online (kept in the cache file) replaces the bundled one.
  const online = readOnlineRegistryCache();
  if (online?.catalog && isNewerManifest(online.catalog, catalog)) catalog = online.catalog;
  if (online?.recipes && isNewerManifest(online.recipes, recipes)) recipes = online.recipes;

  return { catalog, recipes };
}

export function pickCatalogTitle(entry: FeedCatalogEntry, lang: 'ar' | 'en'): string {
  return lang === 'ar' ? entry.title_ar : entry.title_en;
}

export function findRecipeById(
  recipes: FeedRecipesManifest,
  recipeId: string | null | undefined,
): FeedRecipeEntry | undefined {
  if (!recipeId) return undefined;
  return recipes.recipes.find((r) => r.recipe_id === recipeId);
}

export function findRecipeForUrl(
  recipes: FeedRecipesManifest,
  targetUrl: string,
): FeedRecipeEntry | undefined {
  const lower = targetUrl.toLowerCase();
  return recipes.recipes.find((recipe) => lower.includes(recipe.domain_pattern.toLowerCase()));
}

export interface DirectoryCatalogEntry extends FeedCatalogEntry {
  subscribed: boolean;
  enabled: boolean;
  sourceId: string | null;
  isDismissed: boolean;
}

export function getDirectoryCatalog(repo: FeedRepository): DirectoryCatalogEntry[] {
  const { catalog } = loadBundledManifests();
  const existing = repo.listSources(true);
  const byCatalogId = new Map<string, FeedSource>();
  const byFeedUrl = new Map<string, FeedSource>();

  for (const source of existing) {
    if (source.catalogId) byCatalogId.set(source.catalogId, source);
    byFeedUrl.set(source.feedUrl, source);
  }

  return catalog.sources.map((entry) => {
    const matched = byCatalogId.get(entry.catalog_id) || byFeedUrl.get(entry.feed_url);
    return {
      ...entry,
      subscribed: Boolean(matched && !matched.isDismissed),
      enabled: matched ? matched.enabled && !matched.isDismissed : false,
      sourceId: matched?.id ?? null,
      isDismissed: Boolean(matched?.isDismissed),
    };
  });
}

export function subscribeCatalogEntries(
  repo: FeedRepository,
  entries: readonly FeedCatalogEntry[],
  recipes: FeedRecipesManifest,
  lang: 'ar' | 'en',
  options?: { forceReactivate?: boolean },
): FeedSource[] {
  const createdOrUpdated: FeedSource[] = [];

  for (const entry of entries) {
    const existing =
      repo.getSourceByCatalogId(entry.catalog_id) || repo.getSourceByFeedUrl(entry.feed_url);
    if (existing?.isDismissed && !options?.forceReactivate) {
      continue;
    }

    const recipe = findRecipeById(recipes, entry.recipe_id);
    const saved = repo.upsertSource({
      id: existing?.id,
      title: existing?.origin === 'user_custom' ? existing.title : pickCatalogTitle(entry, lang),
      url: entry.url,
      feedUrl: entry.feed_url,
      sourceType: entry.source_type,
      domainPillar: entry.domain_pillar,
      categorySlug: entry.category_slug,
      selectorConfigJson: recipe ? JSON.stringify(recipe.selector_config) : existing?.selectorConfigJson ?? null,
      enabled: true,
      isRaqaiqWird: Boolean(entry.is_raqaiq_wird),
      catalogId: entry.catalog_id,
      origin: entry.is_default_bundle ? 'developer_default' : 'developer_directory',
      recipeId: entry.recipe_id,
      recipeVersion: recipe?.version ?? 1,
      isDismissed: false,
    });
    createdOrUpdated.push(saved);
  }

  return createdOrUpdated;
}

export function subscribeCatalogEntryById(
  repo: FeedRepository,
  catalogId: string,
  lang: 'ar' | 'en',
): FeedSource | null {
  const { catalog, recipes } = loadBundledManifests();
  const entry = catalog.sources.find((item) => item.catalog_id === catalogId);
  if (!entry) return null;
  const [saved] = subscribeCatalogEntries(repo, [entry], recipes, lang, { forceReactivate: true });
  return saved ?? null;
}

export function applyOnboardingInterests(
  repo: FeedRepository,
  selectedInterests: ScholarlyInterestTag[],
  enableRaqaiqWird: boolean,
  lang: 'ar' | 'en',
): { state: ReturnType<FeedRepository['saveOnboardingState']>; subscribedSources: FeedSource[] } {
  const { catalog, recipes } = loadBundledManifests();
  const interestSet = new Set<string>(selectedInterests);

  const selectedEntries = catalog.sources.filter((entry) => {
    if (entry.is_raqaiq_wird) {
      return enableRaqaiqWird;
    }
    if (entry.is_default_bundle) {
      return true;
    }
    return entry.interest_tags.some((tag) => interestSet.has(tag));
  });

  const subscribedSources = subscribeCatalogEntries(repo, selectedEntries, recipes, lang, {
    forceReactivate: false,
  });

  const state = repo.saveOnboardingState({
    completed: true,
    selectedInterests,
    raqaiqWirdEnabled: enableRaqaiqWird,
  });

  return { state, subscribedSources };
}

export function toggleRaqaiqWirdSource(
  repo: FeedRepository,
  enabled: boolean,
  lang: 'ar' | 'en',
): FeedSource | null {
  repo.saveOnboardingState({
    raqaiqWirdEnabled: enabled,
    raqaiqPromptDismissed: enabled ? false : undefined,
  });

  const { catalog, recipes } = loadBundledManifests();
  const raqaiqEntries = catalog.sources.filter((item) => item.is_raqaiq_wird);
  const existingWird = repo.listSources(true).filter((source) => source.isRaqaiqWird);

  if (enabled) {
    if (existingWird.length > 0) {
      let last: FeedSource | null = null;
      for (const src of existingWird) {
        last = repo.updateSourceMeta(src.id, { enabled: true, isDismissed: false, isRaqaiqWird: true });
      }
      return last;
    }
    const [saved] = subscribeCatalogEntries(repo, raqaiqEntries, recipes, lang, {
      forceReactivate: true,
    });
    return saved ?? null;
  }

  for (const src of existingWird) {
    repo.updateSourceMeta(src.id, { enabled: false });
  }
  return null;
}

/** Non-destructively merges updated recipes/catalog metadata into existing subscriptions. */
export function applyCatalogAndRecipesMerge(
  repo: FeedRepository,
  catalog: FeedCatalogManifest,
  recipes: FeedRecipesManifest,
  lang: 'ar' | 'en',
): { updatedRecipes: number; addedDefaults: number } {
  const existing = repo.listSources(true);
  let updatedRecipes = 0;
  let addedDefaults = 0;

  for (const src of existing) {
    const recipe = findRecipeById(recipes, src.recipeId) || findRecipeForUrl(recipes, src.url);
    if (recipe && recipe.version > src.recipeVersion) {
      repo.updateSourceMeta(src.id, {
        selectorConfigJson: JSON.stringify(recipe.selector_config),
        recipeId: recipe.recipe_id,
        recipeVersion: recipe.version,
      });
      updatedRecipes += 1;
    }
  }

  const onboarding = repo.getOnboardingState();
  if (onboarding.completed) {
    for (const entry of catalog.sources) {
      if (!entry.is_default_bundle) continue;
      if (entry.is_raqaiq_wird && !onboarding.raqaiqWirdEnabled) continue;

      const matched =
        repo.getSourceByCatalogId(entry.catalog_id) || repo.getSourceByFeedUrl(entry.feed_url);
      if (matched) continue;

      subscribeCatalogEntries(repo, [entry], recipes, lang, { forceReactivate: false });
      addedDefaults += 1;
    }
  }

  return { updatedRecipes, addedDefaults };
}

/**
 * Online source list (KEY-616). BagLib's catalog and site recipes are published in its public repository; the app
 * checks them at most once a day while the Feed refreshes, with ETags so an unchanged list costs a 304. A valid newer
 * list is kept in `<userData>/feed-cache/registry-online.json` and used instead of the bundled copy. Entries that are
 * not well formed are dropped. The user can turn the automatic check off or check now in Settings.
 */
export const DEFAULT_FEED_REGISTRY_URL = 'https://raw.githubusercontent.com/asdman011/Baglib/feature/library-domain/resources/feed-registry';
const REGISTRY_MAX_BYTES = 2 * 1024 * 1024;
const SOURCE_TYPES = new Set(['rss', 'youtube_playlist', 'ojs_journal', 'web_selector']);
const PILLARS = new Set(['akhirah', 'dunya', 'raqaiq']);

interface OnlineRegistryCache {
  catalog?: FeedCatalogManifest;
  recipes?: FeedRecipesManifest;
  catalogEtag?: string | null;
  recipesEtag?: string | null;
  checkedAt?: string;
  error?: string | null;
}

let registryCacheOverride: string | null = null;
/** Tests point the cache somewhere else. */
export function setOnlineRegistryCacheFileForTests(file: string | null): void {
  registryCacheOverride = file;
  cachedRead = null;
}

function onlineRegistryCacheFile(): string | null {
  if (registryCacheOverride) return registryCacheOverride;
  let dir = '';
  try {
    dir = app?.getPath?.('userData') || '';
  } catch {
    dir = '';
  }
  if (!dir) dir = process.env.BAGLIB_DATA_DIR || '';
  return dir ? path.join(dir, 'feed-cache', 'registry-online.json') : null;
}

let cachedRead: { file: string; mtimeMs: number; data: OnlineRegistryCache } | null = null;
function readOnlineRegistryCache(): OnlineRegistryCache | null {
  const file = onlineRegistryCacheFile();
  if (!file) return null;
  try {
    const stat = fs.statSync(file);
    if (cachedRead && cachedRead.file === file && cachedRead.mtimeMs === stat.mtimeMs) return cachedRead.data;
    const data = JSON.parse(fs.readFileSync(file, 'utf-8')) as OnlineRegistryCache;
    cachedRead = { file, mtimeMs: stat.mtimeMs, data };
    return data;
  } catch {
    return null;
  }
}

function writeOnlineRegistryCache(data: OnlineRegistryCache): void {
  const file = onlineRegistryCacheFile();
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data), 'utf-8');
  cachedRead = null;
}

function isNewerManifest(a: { version: number; updated_at: string }, b: { version: number; updated_at: string }): boolean {
  if (a.version !== b.version) return a.version > b.version;
  return (Date.parse(a.updated_at) || 0) > (Date.parse(b.updated_at) || 0);
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Keeps only well-formed catalog entries; null when the file itself is not a catalog. */
export function sanitizeCatalogManifest(raw: unknown): FeedCatalogManifest | null {
  const m = raw as Partial<FeedCatalogManifest> | null;
  if (!m || typeof m.version !== 'number' || typeof m.updated_at !== 'string' || !Array.isArray(m.sources)) return null;
  const seen = new Set<string>();
  const sources = m.sources.filter((e): e is FeedCatalogEntry => {
    if (!e || typeof e !== 'object') return false;
    const ok =
      typeof e.catalog_id === 'string' && e.catalog_id.length > 0 && e.catalog_id.length <= 120 && !seen.has(e.catalog_id) &&
      typeof e.title_ar === 'string' && typeof e.title_en === 'string' &&
      isHttpUrl(e.url) && isHttpUrl(e.feed_url) &&
      SOURCE_TYPES.has(e.source_type) && PILLARS.has(e.domain_pillar) &&
      typeof e.category_slug === 'string' && Array.isArray(e.interest_tags) &&
      (e.language === 'ar' || e.language === 'en') && typeof e.is_default_bundle === 'boolean';
    if (ok) seen.add(e.catalog_id);
    return ok;
  });
  return { version: m.version, updated_at: m.updated_at, sources };
}

export function sanitizeRecipesManifest(raw: unknown): FeedRecipesManifest | null {
  const m = raw as Partial<FeedRecipesManifest> | null;
  if (!m || typeof m.version !== 'number' || typeof m.updated_at !== 'string' || !Array.isArray(m.recipes)) return null;
  const recipes = m.recipes.filter((r): r is FeedRecipeEntry =>
    Boolean(r) && typeof r.recipe_id === 'string' && typeof r.version === 'number' && typeof r.domain_pattern === 'string' &&
    r.domain_pattern.length >= 3 && SOURCE_TYPES.has(r.source_type) && Boolean(r.selector_config) &&
    typeof r.selector_config.itemSelector === 'string' && typeof r.selector_config.titleSelector === 'string' &&
    typeof r.selector_config.linkSelector === 'string',
  );
  return { version: m.version, updated_at: m.updated_at, recipes };
}

export function isRegistryAutoUpdateOn(repo: FeedRepository): boolean {
  return repo.getMeta<boolean>('registry.auto', true) !== false;
}

export function setRegistryAutoUpdate(repo: FeedRepository, on: boolean): void {
  repo.setMeta('registry.auto', Boolean(on));
}


export function getRegistryStatus(repo: FeedRepository): FeedRegistryStatus {
  const { catalog } = loadBundledManifests();
  const online = readOnlineRegistryCache();
  return {
    autoUpdate: isRegistryAutoUpdateOn(repo),
    origin: online?.catalog && online.catalog.updated_at === catalog.updated_at && online.catalog.version === catalog.version ? 'online' : 'bundled',
    catalogVersion: catalog.version,
    catalogUpdatedAt: catalog.updated_at,
    sourceCount: catalog.sources.length,
    lastCheckedAt: repo.getOnboardingState().lastRegistrySyncAt,
    lastCheckFailed: Boolean(online?.error),
  };
}

/** Checks the online source list at most once every 24h (never on boot); `force` checks now. */
export async function syncRemoteRegistryIfDue(
  repo: FeedRepository,
  lang: 'ar' | 'en',
  fetcher?: FeedFetcher,
  force = false,
): Promise<{ checked: boolean; updatedRecipes: number; addedDefaults: number; changed?: boolean; failed?: boolean }> {
  const onboarding = repo.getOnboardingState();
  if (!force && !isRegistryAutoUpdateOn(repo)) {
    return { checked: false, updatedRecipes: 0, addedDefaults: 0 };
  }
  const baseUrl = onboarding.remoteRegistryUrl?.trim() || DEFAULT_FEED_REGISTRY_URL;

  if (!force && onboarding.lastRegistrySyncAt) {
    const elapsed = Date.now() - Date.parse(onboarding.lastRegistrySyncAt);
    if (Number.isFinite(elapsed) && elapsed < FEED_REGISTRY_SYNC_INTERVAL_MS) {
      return { checked: false, updatedRecipes: 0, addedDefaults: 0 };
    }
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const before = loadBundledManifests();
  const cache: OnlineRegistryCache = { ...(readOnlineRegistryCache() ?? {}) };
  let failed = false;

  try {
    const catRes = await conditionalFetchText(`${normalizedBase}/catalog.json`, {
      fetcher, etag: cache.catalog ? cache.catalogEtag ?? null : null, accept: 'application/json', maxBytes: REGISTRY_MAX_BYTES, bypassExtensions: true, allowHiddenBrowserFallback: false,
    });
    if (catRes.status === 200) {
      const parsed = sanitizeCatalogManifest(JSON.parse(catRes.text));
      if (!parsed) throw new Error('not a catalog');
      cache.catalog = parsed;
      cache.catalogEtag = catRes.etag ?? null;
    }
  } catch {
    failed = true;
  }

  try {
    const recRes = await conditionalFetchText(`${normalizedBase}/recipes.json`, {
      fetcher, etag: cache.recipes ? cache.recipesEtag ?? null : null, accept: 'application/json', maxBytes: REGISTRY_MAX_BYTES, bypassExtensions: true, allowHiddenBrowserFallback: false,
    });
    if (recRes.status === 200) {
      const parsed = sanitizeRecipesManifest(JSON.parse(recRes.text));
      if (!parsed) throw new Error('not recipes');
      cache.recipes = parsed;
      cache.recipesEtag = recRes.etag ?? null;
    }
  } catch {
    failed = true;
  }

  const checkedAt = new Date().toISOString();
  try {
    writeOnlineRegistryCache({ ...cache, checkedAt, error: failed ? 'fetch-failed' : null });
  } catch {
    // The cache is optional
  }
  const { catalog, recipes } = loadBundledManifests();
  const changed = catalog.updated_at !== before.catalog.updated_at || catalog.version !== before.catalog.version ||
    recipes.updated_at !== before.recipes.updated_at || recipes.version !== before.recipes.version;
  const merged = applyCatalogAndRecipesMerge(repo, catalog, recipes, lang);
  repo.saveOnboardingState({ lastRegistrySyncAt: checkedAt });
  return { checked: true, ...merged, changed, failed };
}
