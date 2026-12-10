import type { QuranReaderCatalog, QuranResult } from '../../shared/types/quran';

type ReaderCatalogFn = () => Promise<QuranResult<QuranReaderCatalog>>;

let cachedResult: QuranResult<QuranReaderCatalog> | null = null;
let cachedFn: ReaderCatalogFn | null = null;
let inflight: Promise<QuranResult<QuranReaderCatalog> | null> | null = null;
let inflightFn: ReaderCatalogFn | null = null;
let unsubscribeOnChanged: (() => void) | null = null;
let subscribedOnChangedApi: unknown = null;

function currentQuranApi() {
  return typeof window !== 'undefined' ? window.electronAPI?.quran : undefined;
}

function ensureChangeSubscription() {
  const api = currentQuranApi();
  if (!api || subscribedOnChangedApi === api) return;
  unsubscribeOnChanged?.();
  unsubscribeOnChanged = null;
  subscribedOnChangedApi = api;
  if (typeof api.onChanged === 'function') {
    try {
      unsubscribeOnChanged = api.onChanged(() => {
        invalidateQuranCatalogCache();
      });
    } catch {
      unsubscribeOnChanged = null;
    }
  }
}

export function invalidateQuranCatalogCache(): void {
  cachedResult = null;
  cachedFn = null;
  inflight = null;
  inflightFn = null;
}

/**
 * KEY-594: Shared single-flight fetcher for `quran:reader-catalog`.
 * - Skips IPC when `quranEnabled === false`.
 * - Deduplicates concurrent calls into one in-flight promise.
 * - Caches successful catalogs until `quran:changed` or explicit invalidation.
 */
export function getQuranReaderCatalog(options?: {
  force?: boolean;
  quranEnabled?: boolean;
}): Promise<QuranResult<QuranReaderCatalog> | null> {
  if (options?.quranEnabled === false) {
    return Promise.resolve(null);
  }
  const api = currentQuranApi();
  const fn = api?.readerCatalog;
  if (typeof fn !== 'function') {
    return Promise.resolve(null);
  }
  ensureChangeSubscription();

  if (!options?.force && cachedResult && cachedFn === fn) {
    return Promise.resolve(cachedResult);
  }
  if (!options?.force && inflight && inflightFn === fn) {
    return inflight;
  }

  let rawPromise: Promise<QuranResult<QuranReaderCatalog>>;
  try {
    rawPromise = Promise.resolve(fn.call(api));
  } catch (error) {
    rawPromise = Promise.reject(error);
  }
  const promise = rawPromise
    .then((result) => {
      if (result?.ok) {
        cachedResult = result;
        cachedFn = fn;
      }
      return result ?? null;
    })
    .finally(() => {
      if (inflight === promise) {
        inflight = null;
        inflightFn = null;
      }
    });

  inflight = promise;
  inflightFn = fn;
  return promise;
}

/**
 * KEY-594: Defers `quran:reader-catalog` until browser idle (unless already cached or in flight),
 * skipping completely when Quran is disabled or cancelled before idle fires.
 */
export function getQuranReaderCatalogOnIdle(options?: {
  timeoutMs?: number;
  quranEnabled?: boolean;
}): {
  promise: Promise<QuranResult<QuranReaderCatalog> | null>;
  cancel: () => void;
} {
  if (options?.quranEnabled === false) {
    return { promise: Promise.resolve(null), cancel: () => {} };
  }
  const api = currentQuranApi();
  const fn = api?.readerCatalog;
  if (typeof fn !== 'function') {
    return { promise: Promise.resolve(null), cancel: () => {} };
  }
  if ((cachedResult && cachedFn === fn) || (inflight && inflightFn === fn)) {
    return { promise: getQuranReaderCatalog({ quranEnabled: true }), cancel: () => {} };
  }

  let cancelled = false;
  let cancelTimer: (() => void) | null = null;
  let resolveOuter!: (value: QuranResult<QuranReaderCatalog> | null) => void;

  const promise = new Promise<QuranResult<QuranReaderCatalog> | null>((resolve) => {
    resolveOuter = resolve;
    const run = () => {
      if (cancelled) {
        resolve(null);
        return;
      }
      void getQuranReaderCatalog({ quranEnabled: true }).then(
        (res) => resolve(cancelled ? null : res),
        () => resolve(null),
      );
    };

    const win = typeof window !== 'undefined' ? window : undefined;
    if (win && typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(run, { timeout: options?.timeoutMs ?? 2000 });
      cancelTimer = () => {
        try { win.cancelIdleCallback(id); } catch {}
      };
    } else {
      const timer = setTimeout(run, 150);
      cancelTimer = () => clearTimeout(timer);
    }
  });

  return {
    promise,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      cancelTimer?.();
      cancelTimer = null;
      resolveOuter(null);
    },
  };
}
