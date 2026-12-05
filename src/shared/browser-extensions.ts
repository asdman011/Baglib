export const BROWSER_EXTENSIONS_SETTING = 'browser.extensions.v1';

export type BrowserExtensionScope = 'feed_browser' | 'whole_app';
export type BrowserExtensionReadyState = 'idle' | 'loading' | 'ready' | 'timeout' | 'error';

export const ELECTRON_UNSUPPORTED_PERMISSIONS = new Set([
  'offscreen',
  'sidePanel',
  'tabGroups',
  'bookmarks',
  'history',
  'topSites',
  'identity',
  'management',
  'proxy',
]);

export interface DnrRuleResourceEntry {
  id: string;
  enabled: boolean;
  path: string;
}

export interface BrowserExtensionRecord {
  id: string;
  path: string;
  name: string;
  version: string;
  manifestVersion?: number;
  description?: string;
  unsupportedPermissions?: string[];
  scope: BrowserExtensionScope;
  optionsPage?: string | null;
  hasDeclarativeNetRequest?: boolean;
  hasWebRequest?: boolean;
  installedCopy?: boolean;
  enabled: boolean;
  addedAt: string;
}

export interface BrowserExtensionStatus extends BrowserExtensionRecord {
  existsOnDisk: boolean;
  loadedExtensionId: string | null;
  loaded: boolean;
  loadedInFeed: boolean;
  loadedInCore: boolean;
  readyState: BrowserExtensionReadyState;
  optionsUrl: string | null;
  lastError: string | null;
}

export interface BrowserExtensionSystemInfo {
  electronVersion: string;
  sessionIsolationPatched: boolean;
  safeModeTriggered: boolean;
  wholeAppCount: number;
  feedReady: boolean;
}

export type BrowserExtensionErrorCode =
  | 'invalid-path'
  | 'missing-manifest'
  | 'invalid-manifest'
  | 'already-added'
  | 'not-found'
  | 'load-failed'
  | 'archive-failed';

export type BrowserExtensionActionResult<T = BrowserExtensionStatus[]> =
  | { ok: true; data: T }
  | { ok: false; error: BrowserExtensionErrorCode; detail?: string };

export interface ParsedManifestMetadata {
  name: string;
  version: string;
  manifestVersion: number;
  description?: string;
  defaultLocale?: string;
  unsupportedPermissions?: string[];
  optionsPage?: string | null;
  hasDeclarativeNetRequest?: boolean;
  hasWebRequest?: boolean;
  ruleResources?: DnrRuleResourceEntry[];
}

const ISOLATION_PATCHED_MIN_VERSIONS: Array<[number, number, number]> = [
  [39, 8, 8],
  [40, 9, 0],
  [41, 2, 1],
  [42, 11, 1],
  [43, 5, 1],
  [44, 1, 1],
];

/**
 * Checks whether an Electron version string includes the cross-session extension isolation patches
 * (39.8.8, 40.9.0, 41.2.1, 42.11.1, 43.5.1, or 44.1.1+).
 */
export function isElectronSessionIsolationPatched(version: string): boolean {
  const match = version.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (major > 44) return true;
  for (const [reqMajor, reqMinor, reqPatch] of ISOLATION_PATCHED_MIN_VERSIONS) {
    if (major === reqMajor) {
      if (minor !== reqMinor) return minor > reqMinor;
      return patch >= reqPatch;
    }
  }
  return false;
}

/**
 * Returns true for BagLib internal, asset, local file, and local loopback (e.g. Stirling-PDF) URLs
 * so extension DNR/request interceptors never interfere with core BagLib operations.
 */
export function isInternalBaglibUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('baglib-asset://') ||
    lower.startsWith('app://') ||
    lower.startsWith('file://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('devtools://') ||
    lower.startsWith('chrome://') ||
    lower.startsWith('about:') ||
    lower.startsWith('data:')
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Normalizes a directory path for storage and display (trims, standardizes separators,
 * strips trailing slashes while preserving filesystem roots like `/` or `C:\`).
 */
export function normalizeExtensionPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '';

  // Detect Windows drive/UNC or POSIX root so we never strip the root separator.
  const isUnc = trimmed.startsWith('\\\\') || trimmed.startsWith('//');
  const slashNorm = trimmed.replace(/[\\/]+/g, '/');

  if (isUnc) {
    const withoutTrailing = slashNorm.replace(/\/+$/, '');
    return withoutTrailing.replace(/\//g, '\\');
  }

  // Drive root e.g. "C:/" or "C:\"
  if (/^[a-zA-Z]:\/?$/.test(slashNorm)) {
    return `${slashNorm[0]}:\\`;
  }

  if (slashNorm === '/') {
    return '/';
  }

  const stripped = slashNorm.replace(/\/+$/, '');
  if (/^[a-zA-Z]:/.test(stripped)) {
    return stripped.replace(/\//g, '\\');
  }
  return stripped;
}

/**
 * Produces a canonical comparison key for deduplicating extension paths.
 */
export function extensionPathKey(rawPath: string, platform: string = process.platform): string {
  const normalized = normalizeExtensionPath(rawPath);
  if (!normalized) return '';
  return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * Defensively parses and validates persisted browser extension records from app_settings.
 */
export function parseBrowserExtensionsSetting(raw: unknown): BrowserExtensionRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  const records: BrowserExtensionRecord[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const rawPath = typeof obj.path === 'string' ? normalizeExtensionPath(obj.path) : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const version = typeof obj.version === 'string' ? obj.version.trim() : '0.0.0';
    if (!id || !rawPath || !name) continue;

    const pathKey = extensionPathKey(rawPath);
    if (seenIds.has(id) || seenPaths.has(pathKey)) continue;
    seenIds.add(id);
    seenPaths.add(pathKey);

    const scope: BrowserExtensionScope = obj.scope === 'whole_app' ? 'whole_app' : 'feed_browser';

    const record: BrowserExtensionRecord = {
      id,
      path: rawPath,
      name,
      version: version || '0.0.0',
      scope,
      enabled: obj.enabled !== false,
      addedAt: typeof obj.addedAt === 'string' && obj.addedAt.trim() ? obj.addedAt : new Date(0).toISOString(),
    };
    if (typeof obj.manifestVersion === 'number' && Number.isFinite(obj.manifestVersion)) {
      record.manifestVersion = obj.manifestVersion;
    }
    if (typeof obj.description === 'string' && obj.description.trim()) {
      record.description = obj.description.trim();
    }
    if (Array.isArray(obj.unsupportedPermissions)) {
      const perms = obj.unsupportedPermissions.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
      if (perms.length > 0) {
        record.unsupportedPermissions = perms;
      }
    }
    if (typeof obj.optionsPage === 'string' && obj.optionsPage.trim()) {
      record.optionsPage = obj.optionsPage.trim().replace(/^\/+/, '');
    }
    if (obj.hasDeclarativeNetRequest === true) {
      record.hasDeclarativeNetRequest = true;
    }
    if (obj.hasWebRequest === true) {
      record.hasWebRequest = true;
    }
    if (obj.installedCopy === true) {
      record.installedCopy = true;
    }
    records.push(record);
  }

  return records;
}

function resolveI18nMessage(
  value: string,
  messages?: Record<string, { message?: string }>
): string {
  if (!messages) return value;
  const lookup = new Map<string, string>();
  for (const [key, entry] of Object.entries(messages)) {
    if (entry && typeof entry.message === 'string') {
      lookup.set(key.toLowerCase(), entry.message);
    }
  }
  return value.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (full, key: string) => {
    const resolved = lookup.get(key.toLowerCase());
    return resolved !== undefined ? resolved : full;
  });
}

function isUnresolvedMsgToken(value: string): boolean {
  return /^__MSG_[A-Za-z0-9_@]+__$/.test(value.trim());
}

/**
 * Parses and validates an unpacked Chromium extension's manifest.json content.
 */
export function parseManifestMetadata(
  rawJson: string,
  fallbackName: string,
  messages?: Record<string, { message?: string }>
): { ok: true; data: ParsedManifestMetadata } | { ok: false } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false };
  }

  const manifest = parsed as Record<string, unknown>;
  const manifestVersion = manifest.manifest_version;
  if (manifestVersion !== 2 && manifestVersion !== 3) {
    return { ok: false };
  }

  if (typeof manifest.name !== 'string' || !manifest.name.trim()) {
    return { ok: false };
  }

  const resolvedName = resolveI18nMessage(manifest.name.trim(), messages).trim();
  const finalName = !resolvedName || isUnresolvedMsgToken(resolvedName)
    ? (fallbackName.trim() || 'Extension')
    : resolvedName;

  const rawVersion = typeof manifest.version === 'string' && manifest.version.trim()
    ? manifest.version.trim()
    : '0.0.0';

  const result: ParsedManifestMetadata = {
    name: finalName,
    version: rawVersion,
    manifestVersion,
  };

  if (typeof manifest.description === 'string' && manifest.description.trim()) {
    const resolvedDesc = resolveI18nMessage(manifest.description.trim(), messages).trim();
    if (resolvedDesc && !isUnresolvedMsgToken(resolvedDesc)) {
      result.description = resolvedDesc;
    }
  }

  if (typeof manifest.default_locale === 'string' && manifest.default_locale.trim()) {
    result.defaultLocale = manifest.default_locale.trim();
  }

  // Options page (options_ui.page takes precedence in MV3, fallback to options_page)
  const optionsUi = manifest.options_ui;
  if (optionsUi && typeof optionsUi === 'object' && !Array.isArray(optionsUi)) {
    const page = (optionsUi as Record<string, unknown>).page;
    if (typeof page === 'string' && page.trim()) {
      result.optionsPage = page.trim().replace(/^\/+/, '');
    }
  }
  if (!result.optionsPage && typeof manifest.options_page === 'string' && manifest.options_page.trim()) {
    result.optionsPage = manifest.options_page.trim().replace(/^\/+/, '');
  }

  const rawPerms: unknown[] = [
    ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
    ...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : []),
  ];
  const stringPerms = rawPerms.filter((p): p is string => typeof p === 'string');

  if (stringPerms.includes('webRequest') || stringPerms.includes('webRequestBlocking')) {
    result.hasWebRequest = true;
  }

  // Static DNR rulesets
  const dnrSection = manifest.declarative_net_request;
  if (
    stringPerms.includes('declarativeNetRequest') ||
    stringPerms.includes('declarativeNetRequestWithHostAccess') ||
    (dnrSection && typeof dnrSection === 'object')
  ) {
    result.hasDeclarativeNetRequest = true;
  }
  if (dnrSection && typeof dnrSection === 'object' && !Array.isArray(dnrSection)) {
    const resources = (dnrSection as Record<string, unknown>).rule_resources;
    if (Array.isArray(resources)) {
      const parsedResources: DnrRuleResourceEntry[] = [];
      for (const entry of resources) {
        if (!entry || typeof entry !== 'object') continue;
        const r = entry as Record<string, unknown>;
        if (typeof r.id === 'string' && r.id.trim() && typeof r.path === 'string' && r.path.trim()) {
          parsedResources.push({
            id: r.id.trim(),
            enabled: r.enabled !== false,
            path: r.path.trim().replace(/^\/+/, ''),
          });
        }
      }
      if (parsedResources.length > 0) {
        result.ruleResources = parsedResources;
      }
    }
  }

  const unsupported = Array.from(
    new Set(stringPerms.filter((p) => ELECTRON_UNSUPPORTED_PERMISSIONS.has(p)))
  ).sort();
  if (unsupported.length > 0) {
    result.unsupportedPermissions = unsupported;
  }

  return { ok: true, data: result };
}
