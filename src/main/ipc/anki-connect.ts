import { ipcMain, net } from 'electron';
import { authorizeAppFrame } from './app-frame';

/**
 * AnkiConnect only answers pages from the origins in its own allow list (by default http://localhost), so with
 * web security on BagLib's pages can no longer call it directly. The main process makes the call instead. It is
 * pinned to the local AnkiConnect address and port; the page only chooses the action and its parameters.
 */
export const ANKI_CONNECT_URL = 'http://127.0.0.1:8765';

export function isAnkiConnectPayload(value: unknown): value is { action: string; version: number; params?: Record<string, unknown> } {
  if (!value || typeof value !== 'object') return false;
  const { action, version, params } = value as Record<string, unknown>;
  return typeof action === 'string' && /^[A-Za-z]{1,64}$/u.test(action) && typeof version === 'number'
    && (params === undefined || (typeof params === 'object' && params !== null && !Array.isArray(params)));
}

export function registerAnkiConnectIpc(): void {
  ipcMain.handle('pkm:anki-connect', async (event, payload: unknown) => {
    authorizeAppFrame(event);
    if (!isAnkiConnectPayload(payload)) return { ok: false, status: 0, error: 'invalid-request' };
    try {
      const res = await net.fetch(ANKI_CONNECT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      const body: unknown = res.ok ? await res.json() : null;
      return { ok: res.ok, status: res.status, body };
    } catch (err) {
      return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
