import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const COVER_THUMB_WIDTH = 360;
/** For covers drawn as a small icon in a compact list, up to 48px wide (KEY-859). */
export const COVER_THUMB_SMALL_WIDTH = 96;
export const COVER_THUMB_QUALITY = 82;

const THUMB_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.ico']);

export interface CoverThumbnailResult {
  path: string;
  mimeType: 'image/jpeg';
  cached: boolean;
}

export type ImageResizer = (sourcePath: string, width: number, quality: number) => Buffer | null;

const inFlight = new Map<string, Promise<CoverThumbnailResult | null>>();

/** Width asked for by `?thumb=`: `1` for cards, `small` for list icons, null for the original file. */
export function thumbnailWidthFromQuery(value: string | null): number | null {
  return value === '1' ? COVER_THUMB_WIDTH : value === 'small' ? COVER_THUMB_SMALL_WIDTH : null;
}

/**
 * Deterministic cache key for a cover thumbnail: sha1(resolvedPath|size|mtimeMs), plus the width when it is not the
 * card width, so thumbnails made before other widths existed stay valid.
 */
export function thumbnailCacheKey(filePath: string, size: number, mtimeMs: number, width = COVER_THUMB_WIDTH): string {
  const normalized = path.resolve(filePath);
  return crypto.createHash('sha1').update(`${normalized}|${size}|${Math.trunc(mtimeMs)}${width === COVER_THUMB_WIDTH ? '' : `|w${width}`}`).digest('hex');
}

export function thumbnailCachePath(thumbsDir: string, filePath: string, size: number, mtimeMs: number, width = COVER_THUMB_WIDTH): string {
  return path.join(thumbsDir, `${thumbnailCacheKey(filePath, size, mtimeMs, width)}.jpg`);
}

export function isThumbnailableImagePath(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return THUMB_IMAGE_EXTENSIONS.has(ext);
}

/**
 * Default resizer using Electron's built-in nativeImage (zero external dependencies).
 */
export function resizeWithElectronNativeImage(sourcePath: string, width: number, quality: number): Buffer | null {
  try {
    // Lazy require so unit tests in plain Node can inject a custom resizer without loading Electron.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as {
      nativeImage?: {
        createFromPath: (p: string) => {
          isEmpty: () => boolean;
          getSize: () => { width: number; height: number };
          resize: (opts: { width: number; quality?: 'good' | 'better' | 'best' }) => { toJPEG: (q: number) => Buffer };
          toJPEG: (q: number) => Buffer;
        };
      };
    };
    const nativeImage = electron?.nativeImage;
    if (!nativeImage?.createFromPath) return null;
    const img = nativeImage.createFromPath(sourcePath);
    if (!img || img.isEmpty()) return null;
    const size = img.getSize();
    if (!size || size.width <= 0 || size.height <= 0) return null;
    const target = size.width > width ? img.resize({ width, quality: 'good' }) : img;
    const jpeg = target.toJPEG(quality);
    return jpeg && jpeg.length > 0 ? jpeg : null;
  } catch {
    return null;
  }
}

/**
 * Returns a cached JPEG thumbnail (~360px unless `width` is given) for a local image file, generating it once.
 * Returns `null` on any failure (missing file, non-image, corrupt image, or write error) so the caller
 * can fall back seamlessly to serving the original file.
 */
export async function getOrCreateCoverThumbnail(
  filePath: string,
  options: {
    thumbsDir: string;
    width?: number;
    quality?: number;
    resizeImage?: ImageResizer;
  }
): Promise<CoverThumbnailResult | null> {
  if (!isThumbnailableImagePath(filePath)) return null;

  let info;
  try {
    info = await fs.stat(filePath);
  } catch {
    return null;
  }
  if (!info.isFile() || info.size <= 0) return null;

  const width = options.width ?? COVER_THUMB_WIDTH;
  const quality = options.quality ?? COVER_THUMB_QUALITY;
  const thumbPath = thumbnailCachePath(options.thumbsDir, filePath, info.size, info.mtimeMs, width);

  // Fast path: already cached on disk
  try {
    const cachedInfo = await fs.stat(thumbPath);
    if (cachedInfo.isFile() && cachedInfo.size > 0) {
      return { path: thumbPath, mimeType: 'image/jpeg', cached: true };
    }
  } catch {
    // Cache miss — proceed to generate
  }

  const existing = inFlight.get(thumbPath);
  if (existing) return existing;

  const work = (async (): Promise<CoverThumbnailResult | null> => {
    try {
      const resize = options.resizeImage ?? resizeWithElectronNativeImage;
      const jpeg = resize(filePath, width, quality);
      if (!jpeg || jpeg.length === 0) return null;

      await fs.mkdir(options.thumbsDir, { recursive: true });
      const tmpPath = `${thumbPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      try {
        await fs.writeFile(tmpPath, jpeg);
        await fs.rename(tmpPath, thumbPath);
      } catch (writeErr) {
        await fs.unlink(tmpPath).catch(() => {});
        // Another request may have written thumbPath concurrently
        try {
          const check = await fs.stat(thumbPath);
          if (check.isFile() && check.size > 0) {
            return { path: thumbPath, mimeType: 'image/jpeg', cached: true };
          }
        } catch {
          // Ignore and fall back
        }
        throw writeErr;
      }
      return { path: thumbPath, mimeType: 'image/jpeg', cached: false };
    } catch {
      return null;
    } finally {
      inFlight.delete(thumbPath);
    }
  })();

  inFlight.set(thumbPath, work);
  return work;
}
