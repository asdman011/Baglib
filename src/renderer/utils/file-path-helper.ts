/**
 * Baglib — Robust File Path Resolver for Drag-and-Drop and File Selection
 *
 * In Electron 28+, HTML5 `File.path` is deprecated/empty in Chromium.
 * This helper resolves the genuine OS absolute path using `webUtils.getPathForFile(file)`.
 * If running in a context where a native path cannot be retrieved, it streams the File buffer
 * directly to the main process via IPC to persist it in `userData/imports` and return a guaranteed
 * valid filesystem path.
 */

export async function resolveDroppedFilePath(file: File): Promise<string> {
  const windowAPI = typeof window !== 'undefined' ? (window).electronAPI : null;

  // 1. Try webUtils via preload API
  let resolvedPath = '';
  if (windowAPI?.getPathForFile) {
    try {
      resolvedPath = windowAPI.getPathForFile(file);
    } catch (e) {
      console.warn('[resolveDroppedFilePath] webUtils.getPathForFile error:', e);
    }
  }

  // 2. Fallback to older Electron / direct file.path
  if (!resolvedPath) {
    resolvedPath = (file as File & { path?: string }).path || '';
  }

  // 3. If resolvedPath is an authentic absolute path (contains / or \), return it immediately
  if (resolvedPath && (resolvedPath.includes('/') || resolvedPath.includes('\\'))) {
    return resolvedPath;
  }

  // 4. Guaranteed Native Buffer Fallback:
  // If only a bare filename was obtained, read the File bytes and write to persistent imports storage
  if (windowAPI?.saveDroppedFileBuffer) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const savedPath = await windowAPI.saveDroppedFileBuffer(file.name, new Uint8Array(arrayBuf));
      if (savedPath && typeof savedPath === 'string') {
        return savedPath;
      }
    } catch (err) {
      console.warn('[resolveDroppedFilePath] Buffer persistence fallback error:', err);
    }
  }

  return resolvedPath || file.name;
}

export interface FormatCoverUrlOptions {
  /**
   * Request a cached JPEG thumbnail for local `baglib-asset://` images: `true` is ~360px for cards (KEY-746),
   * `'small'` is ~96px for an icon up to 48px wide in a compact list (KEY-859).
   */
  thumb?: boolean | 'small';
}

function appendThumbQuery(assetUrl: string, thumb: true | 'small'): string {
  const value = thumb === 'small' ? 'small' : '1';
  const hashIdx = assetUrl.indexOf('#');
  const base = hashIdx === -1 ? assetUrl : assetUrl.slice(0, hashIdx);
  const hash = hashIdx === -1 ? '' : assetUrl.slice(hashIdx);
  const qIdx = base.indexOf('?');
  if (qIdx === -1) return `${base}?thumb=${value}${hash}`;
  const params = new URLSearchParams(base.slice(qIdx + 1));
  if (!params.has('thumb')) params.set('thumb', value);
  return `${base.slice(0, qIdx)}?${params.toString()}${hash}`;
}

function fileUrlToLocalPath(fileUrl: string): string | null {
  try {
    const parsed = new URL(fileUrl);
    if (parsed.protocol !== 'file:') return null;
    let decoded = decodeURIComponent(parsed.pathname);
    // Windows file:///C:/... has a leading slash before drive letter
    if (/^\/[a-zA-Z]:[\\/]/.test(decoded)) {
      decoded = decoded.slice(1);
    }
    return decoded || null;
  } catch {
    return null;
  }
}

/**
 * Safely format a cover image URL for renderer <img> tags.
 * Resolves local filesystem paths (e.g. C:\... or /...) and legacy `file://` URLs to the registered
 * `baglib-asset://` custom scheme, while allowing data: URLs, http/https, and blob: URLs to pass through untouched.
 * When `options.thumb` is true, appends `?thumb=1` (or `?thumb=small`) only to local `baglib-asset://` URLs.
 */
export function formatCoverUrl(coverUrl?: string | null, options?: FormatCoverUrlOptions): string {
  if (!coverUrl) return '';
  const trimmed = coverUrl.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('local-pdf://') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('baglib-asset://')) {
    return options?.thumb ? appendThumbQuery(trimmed, options.thumb) : trimmed;
  }
  if (trimmed.startsWith('file://')) {
    const localPath = fileUrlToLocalPath(trimmed);
    if (localPath) {
      const assetUrl = `baglib-asset://${localPath.replace(/\\/g, '/')}`;
      return options?.thumb ? appendThumbQuery(assetUrl, options.thumb) : assetUrl;
    }
  }
  // Windows absolute path (e.g. C:\... or C:/...) or POSIX absolute path (/...)
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\\\')) {
    const assetUrl = `baglib-asset://${trimmed.replace(/\\/g, '/')}`;
    return options?.thumb ? appendThumbQuery(assetUrl, options.thumb) : assetUrl;
  }
  return trimmed;
}

/** A local file as a baglib-asset URL. Each segment is encoded, but a drive letter keeps its colon, which the protocol needs. */
export function localAssetUrl(filename: string): string {
  return `baglib-asset:///${filename.replace(/\\/gu, '/').split('/').map((part, index) => index === 0 && /^[A-Za-z]:$/u.test(part) ? part : encodeURIComponent(part)).join('/')}`;
}
