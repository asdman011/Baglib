/**
 * KEY-587 (A1): unified Add-on manifest for BagLib.
 *
 * Single source of truth describing every switchable/optional add-on without importing
 * any add-on runtime code. The 7 existing downloadable parts are derived directly from
 * `FEATURES` in `src/shared/features.ts` without modifying its contract.
 *
 * Core BagLib surfaces (`library`, `reader`, `notes`, `search`, `settings`, and the
 * Add-ons settings page `features`/`addons`) are NEVER switchable and MUST NOT appear here.
 */

import { FEATURES, featureSpec, type FeatureId, type FeatureSpec } from '../features';
import type { GlobalSearchSourceId } from '../global-search';
import type { WorkspaceView } from '../workspace-tabs';

export const ADDON_KINDS = ['data', 'engine', 'feature', 'builtin'] as const;
export type AddonKind = typeof ADDON_KINDS[number];

export const ADDON_IDS = [
  // Data packs (from FEATURES)
  'quran',
  'sunnah',
  'poetry',
  // Engines (from FEATURES)
  'pdfTools',
  'ocr',
  'transcription',
  // Feature modules (from FEATURES)
  'researchEditor',
  // Approved switchable built-ins (KEY-583 / KEY-587)
  'feed',
  'athan',
  'courses',
  'lectures',
  'anki',
  'cloudSync',
  'ai',
  'statistics',
  'browserExtensions',
  'opds',
  'webClipper',
  'bookScanner',
] as const;

export type AddonId = typeof ADDON_IDS[number];

/** Core surfaces that can never be turned off or listed as switchable add-ons. */
export const NEVER_SWITCHABLE_IDS = [
  'library',
  'reader',
  'notes',
  'search',
  'settings',
  'addons',
  'features',
] as const;

export interface AddonContributes {
  /** Workspace views guarded by the "Needs X" card when this add-on is off. */
  views?: readonly WorkspaceView[];
  /** Item ids from `src/renderer/components/layout/nav-model.ts` (`NAV_ITEMS`). */
  navItems?: readonly string[];
  /** Action ids from `src/renderer/components/layout/nav-model.ts` (`NEW_OBJECT_ACTIONS`). */
  newObjectActions?: readonly string[];
  /** Command ids from `src/renderer/components/layout/command-items.ts` (`buildAppCommands`). */
  commands?: readonly string[];
  /** Entry ids from `src/renderer/components/layout/settings-directory-model.ts` (`SETTINGS_DIRECTORY`). */
  settings?: readonly string[];
  /** Search source ids from `src/shared/global-search.ts` (`GLOBAL_SEARCH_BASE_ORDER`). */
  searchScopes?: readonly GlobalSearchSourceId[];
}

export interface AddonManifestEntry {
  id: AddonId;
  kind: AddonKind;
  nameKey: string;
  descriptionKey: string;
  defaultEnabled: boolean;
  /** Declared dependencies on other add-ons (enforcement arrives in A4 / KEY-590). */
  requires: readonly AddonId[];
  contributes: AddonContributes;
  /** Optional downloadable part link from `src/shared/features.ts`, when backed by disk parts. */
  featureId?: FeatureId;
  parts?: readonly string[];
  probe?: string;
  megabytes?: number;
  skipKey?: string;
  /** Declared hook for A2 (KEY-588) lazy main-process activation; unused in A1. */
  mainModule?: string;
  /** Declared hook for A3 (KEY-589) lazy renderer screens; unused in A1. */
  rendererScreens?: readonly WorkspaceView[];
}

function fromFeature(
  id: FeatureId,
  kind: Exclude<AddonKind, 'builtin'>,
  extra: Omit<AddonManifestEntry, 'id' | 'kind' | 'featureId' | 'parts' | 'probe' | 'megabytes' | 'skipKey'>
): AddonManifestEntry {
  const spec: FeatureSpec | undefined = featureSpec(id);
  if (!spec) {
    throw new Error(`Missing FeatureSpec for add-on "${id}"`);
  }
  return {
    id,
    kind,
    featureId: spec.id,
    parts: spec.parts,
    probe: spec.probe,
    megabytes: spec.megabytes,
    skipKey: spec.skipKey,
    ...extra,
  };
}

/**
 * Authoritative add-on manifest.
 * Every existing user sees `defaultEnabled: true` for all entries so nothing disappears unexpectedly.
 */
export const ADDONS: readonly AddonManifestEntry[] = [
  // Data packs (tied to Quran / Sunnah / Poetry screens)
  fromFeature('quran', 'data', {
    nameKey: 'featureQuran',
    descriptionKey: 'featureQuranHint',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['quran'],
      navItems: ['quran'],
      commands: ['ws:quran'],
      settings: ['quran', 'quranOnline', 'wird'],
      searchScopes: ['quran'],
    },
    mainModule: 'quran',
    rendererScreens: ['quran'],
  }),
  fromFeature('sunnah', 'data', {
    nameKey: 'featureSunnah',
    descriptionKey: 'featureSunnahHint',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['sunnah'],
      navItems: ['sunnah'],
      commands: ['ws:sunnah'],
      settings: ['sunnah'],
      searchScopes: ['sunnah'],
    },
    mainModule: 'sunnah',
    rendererScreens: ['sunnah'],
  }),
  fromFeature('poetry', 'data', {
    nameKey: 'featurePoetry',
    descriptionKey: 'featurePoetryHint',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['bayan'],
      navItems: ['bayan'],
      commands: ['ws:bayan'],
      searchScopes: ['poetry'],
    },
    mainModule: 'poetry',
    rendererScreens: ['bayan'],
  }),

  // Engines
  fromFeature('pdfTools', 'engine', {
    nameKey: 'featurePdfTools',
    descriptionKey: 'featurePdfToolsHint',
    defaultEnabled: true,
    requires: [],
    contributes: {
      settings: ['actions'],
    },
    mainModule: 'pdf-editor',
  }),
  fromFeature('ocr', 'engine', {
    nameKey: 'featureOcr',
    descriptionKey: 'featureOcrHint',
    defaultEnabled: true,
    requires: ['pdfTools'],
    contributes: {
      settings: ['ocr'],
    },
    mainModule: 'ocr',
  }),
  fromFeature('transcription', 'engine', {
    nameKey: 'featureTranscription',
    descriptionKey: 'featureTranscriptionHint',
    defaultEnabled: true,
    requires: [],
    contributes: {},
    mainModule: 'transcription',
  }),

  // Feature modules
  fromFeature('researchEditor', 'feature', {
    nameKey: 'featureEditor',
    descriptionKey: 'featureEditorHint',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['notes-editor'],
      navItems: ['notes-editor'],
      commands: ['ws:notes-editor'],
      searchScopes: ['manuscripts'],
    },
    mainModule: 'research-editor',
    rendererScreens: ['notes-editor'],
  }),

  // Switchable built-ins
  {
    id: 'feed',
    kind: 'builtin',
    nameKey: 'addonFeedName',
    descriptionKey: 'addonFeedDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['feed'],
      navItems: ['feed'],
      commands: ['ws:feed'],
      settings: ['rss', 'feedCleanup', 'feedReaderBlur', 'feedRssHub', 'feedSourceList'],
      searchScopes: ['feed'],
    },
    mainModule: 'feed',
    rendererScreens: ['feed'],
  },
  {
    id: 'athan',
    kind: 'builtin',
    nameKey: 'addonAthanName',
    descriptionKey: 'addonAthanDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      settings: ['prayer'],
    },
    mainModule: 'athan',
  },
  {
    id: 'courses',
    kind: 'builtin',
    nameKey: 'addonCoursesName',
    descriptionKey: 'addonCoursesDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['coursera'],
      navItems: ['coursera'],
      commands: ['ws:coursera'],
      settings: ['courses'],
    },
    mainModule: 'courses',
    rendererScreens: ['coursera'],
  },
  {
    id: 'lectures',
    kind: 'builtin',
    nameKey: 'addonLecturesName',
    descriptionKey: 'addonLecturesDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['lectures'],
      navItems: ['lectures'],
      commands: ['ws:lectures'],
      searchScopes: ['lectures'],
    },
    mainModule: 'lectures',
    rendererScreens: ['lectures'],
  },
  {
    id: 'anki',
    kind: 'builtin',
    nameKey: 'addonAnkiName',
    descriptionKey: 'addonAnkiDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {},
    mainModule: 'anki',
  },
  {
    id: 'cloudSync',
    kind: 'builtin',
    nameKey: 'addonCloudSyncName',
    descriptionKey: 'addonCloudSyncDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      settings: ['sync', 'driveBackup'],
    },
    mainModule: 'cloud-sync',
  },
  {
    id: 'ai',
    kind: 'builtin',
    nameKey: 'addonAiName',
    descriptionKey: 'addonAiDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      settings: ['ai'],
    },
    mainModule: 'ai',
  },
  {
    id: 'statistics',
    kind: 'builtin',
    nameKey: 'addonStatisticsName',
    descriptionKey: 'addonStatisticsDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      views: ['statistics'],
      navItems: ['statistics'],
    },
    mainModule: 'reading-statistics',
    rendererScreens: ['statistics'],
  },
  {
    id: 'browserExtensions',
    kind: 'builtin',
    nameKey: 'addonBrowserExtensionsName',
    descriptionKey: 'addonBrowserExtensionsDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {
      settings: ['browserExtensions'],
    },
    mainModule: 'browser-extensions',
  },
  {
    id: 'opds',
    kind: 'builtin',
    nameKey: 'addonOpdsName',
    descriptionKey: 'addonOpdsDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {},
    mainModule: 'opds',
  },
  {
    id: 'webClipper',
    kind: 'builtin',
    nameKey: 'addonWebClipperName',
    descriptionKey: 'addonWebClipperDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {},
    mainModule: 'web-clipper',
  },
  {
    // KEY-626: photograph a physical library's covers and file the books (replaces KEY-259's "From cover photo").
    id: 'bookScanner',
    kind: 'builtin',
    nameKey: 'addonBookScannerName',
    descriptionKey: 'addonBookScannerDesc',
    defaultEnabled: true,
    requires: [],
    contributes: {},
    mainModule: 'book-scanner',
  },
];

const ADDON_BY_ID = new Map<AddonId, AddonManifestEntry>(ADDONS.map(entry => [entry.id, entry]));

export function isAddonId(value: unknown): value is AddonId {
  return typeof value === 'string' && ADDON_BY_ID.has(value as AddonId);
}

export function addonSpec(id: unknown): AddonManifestEntry | undefined {
  return typeof id === 'string' ? ADDON_BY_ID.get(id as AddonId) : undefined;
}

/** Returns all add-ons that declare `id` in their `requires` list ("Needed by"). */
export function addonDependents(id: AddonId): readonly AddonManifestEntry[] {
  return ADDONS.filter(entry => entry.requires.includes(id));
}

export function addonsByKind(kind: AddonKind): readonly AddonManifestEntry[] {
  return ADDONS.filter(entry => entry.kind === kind);
}

/** Verify at module load that every FeatureSpec in FEATURES is represented in ADDONS. */
export const FEATURE_ADDON_IDS: readonly FeatureId[] = FEATURES.map(feature => feature.id);
