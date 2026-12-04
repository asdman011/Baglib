export const BROWSER_EXTENSIONS_SETTING = 'browser.extensions.v1';

export const ELECTRON_UNSUPPORTED_PERMISSIONS = new Set([
  'cookies',
  'offscreen',
  'sidePanel',
  'tabGroups',
  'bookmarks',
  'history',
  'topSites',
  'identity',
  'management',
  'proxy',
  'declarativeNetRequest',
  'declarativeNetRequestWithHostAccess',
]);

export interface BrowserExtensionRecord {
  id: string;
  path: string;
  name: string;
  version: string;
  manifestVersion?: number;
  description?: string;
  unsupportedPermissions?: string[];
  enabled: boolean;
  addedAt: string;
}

export interface BrowserExtensionStatus extends BrowserExtensionRecord {
  existsOnDisk: boolean;
  loadedExtensionId: string | null;
  loaded: boolean;
  lastError: string | null;
}

export type BrowserExtensionErrorCode =
  | 'invalid-path'
  | 'missing-manifest'
  | 'invalid-manifest'
  | 'already-added'
  | 'not-found'
  | 'load-failed';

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

    const record: BrowserExtensionRecord = {
      id,
      path: rawPath,
      name,
      version: version || '0.0.0',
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

  const rawPerms: unknown[] = [
    ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
    ...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : []),
  ];
  const unsupported = Array.from(
    new Set(
      rawPerms.filter(
        (p): p is string => typeof p === 'string' && ELECTRON_UNSUPPORTED_PERMISSIONS.has(p)
      )
    )
  ).sort();
  if (unsupported.length > 0) {
    result.unsupportedPermissions = unsupported;
  }

  return { ok: true, data: result };
}
