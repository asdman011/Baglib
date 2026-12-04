import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  FEED_REGISTRY_SYNC_INTERVAL_MS,
  type FeedCatalogEntry,
  type FeedCatalogManifest,
  type FeedRecipeEntry,
  type FeedRecipesManifest,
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

/** Syncs optional remote catalog & recipes max once every 24h (never invoked on boot). */
export async function syncRemoteRegistryIfDue(
  repo: FeedRepository,
  lang: 'ar' | 'en',
  fetcher?: FeedFetcher,
  force = false,
): Promise<{ checked: boolean; updatedRecipes: number; addedDefaults: number }> {
  const onboarding = repo.getOnboardingState();
  const baseUrl = onboarding.remoteRegistryUrl?.trim();
  if (!baseUrl) {
    return { checked: false, updatedRecipes: 0, addedDefaults: 0 };
  }

  if (!force && onboarding.lastRegistrySyncAt) {
    const elapsed = Date.now() - Date.parse(onboarding.lastRegistrySyncAt);
    if (Number.isFinite(elapsed) && elapsed < FEED_REGISTRY_SYNC_INTERVAL_MS) {
      return { checked: false, updatedRecipes: 0, addedDefaults: 0 };
    }
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const { catalog: localCatalog, recipes: localRecipes } = loadBundledManifests();
  let catalog = localCatalog;
  let recipes = localRecipes;

  try {
    const catRes = await conditionalFetchText(`${normalizedBase}/catalog.json`, { fetcher });
    if (catRes.status === 200 && catRes.text) {
      const parsed = JSON.parse(catRes.text) as FeedCatalogManifest;
      if (Array.isArray(parsed?.sources)) catalog = parsed;
    }
  } catch {
    // Keep bundled fallback when remote catalog fetch fails
  }

  try {
    const recRes = await conditionalFetchText(`${normalizedBase}/recipes.json`, { fetcher });
    if (recRes.status === 200 && recRes.text) {
      const parsed = JSON.parse(recRes.text) as FeedRecipesManifest;
      if (Array.isArray(parsed?.recipes)) recipes = parsed;
    }
  } catch {
    // Keep bundled fallback when remote recipes fetch fails
  }

  const merged = applyCatalogAndRecipesMerge(repo, catalog, recipes, lang);
  repo.saveOnboardingState({ lastRegistrySyncAt: new Date().toISOString() });
  return { checked: true, ...merged };
}
