'use client';

/**
 * BagLib — renderer uncaught error and unhandled rejection forwarder (KEY-686).
 * Sends main-world `window.onerror` and `unhandledrejection` events to main over IPC
 * so they are written to the local rotating crash log.
 */
export interface RendererErrorPayload {
  event: 'window.onerror' | 'unhandledrejection';
  message: string;
  stack?: string;
  source?: string;
  line?: number;
  column?: number;
}

const RATE_WINDOW_MS = 10_000;
const MAX_PER_WINDOW = 20;

export function installRendererCrashLog(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
  report?: (payload: RendererErrorPayload) => unknown,
): () => void {
  const send = (payload: RendererErrorPayload) => {
    const fn = report ?? (typeof window !== 'undefined' ? window.electronAPI?.reportRendererError : undefined);
    if (!fn) return;
    try {
      void Promise.resolve(fn(payload)).catch(() => undefined);
    } catch {
      /* ignore */
    }
  };

  let windowStart = Date.now();
  let countInWindow = 0;
  const allow = (): boolean => {
    const now = Date.now();
    if (now - windowStart > RATE_WINDOW_MS) {
      windowStart = now;
      countInWindow = 0;
    }
    if (countInWindow >= MAX_PER_WINDOW) return false;
    countInWindow += 1;
    return true;
  };

  const onError = (ev: Event) => {
    if (!allow()) return;
    const errEvent = ev as ErrorEvent;
    const err = errEvent.error as Error | undefined;
    const message = (err?.message || errEvent.message || 'Uncaught renderer error').slice(0, 2000);
    const stack = typeof err?.stack === 'string' ? err.stack.slice(0, 8000) : undefined;
    send({
      event: 'window.onerror',
      message,
      stack,
      source: typeof errEvent.filename === 'string' && errEvent.filename ? errEvent.filename.slice(0, 240) : undefined,
      line: typeof errEvent.lineno === 'number' && errEvent.lineno > 0 ? errEvent.lineno : undefined,
      column: typeof errEvent.colno === 'number' && errEvent.colno > 0 ? errEvent.colno : undefined,
    });
  };

  const onUnhandledRejection = (ev: Event) => {
    if (!allow()) return;
    const rej = ev as PromiseRejectionEvent;
    const reason = rej.reason;
    const isErr = reason instanceof Error;
    const message = (
      isErr
        ? reason.message || reason.name
        : typeof reason === 'string'
          ? reason
          : (() => {
              try { return JSON.stringify(reason); } catch { return String(reason); }
            })()
    ).slice(0, 2000);
    const stack = isErr && typeof reason.stack === 'string' ? reason.stack.slice(0, 8000) : undefined;
    send({
      event: 'unhandledrejection',
      message: message || 'Unhandled promise rejection',
      stack,
    });
  };

  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onUnhandledRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
