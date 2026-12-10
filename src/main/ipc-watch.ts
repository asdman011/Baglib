/**
 * Baglib — which requests were running when the main process stalled (KEY-595, for the KEY-585 freeze log).
 * Imported first in `index.ts`, so it wraps `ipcMain.handle` before any handler is registered.
 */
import { ipcMain } from 'electron';

export const STALL_REPORT_MS = 400;

const inFlight = new Map<number, { channel: string; since: number }>();
// Requests that finished lately: an async handler that blocks after an await ends inside the stall.
const finished: { channel: string; since: number; end: number }[] = [];
let nextCall = 0;

const done = (id: number) => {
  const call = inFlight.get(id);
  inFlight.delete(id);
  if (!call) return;
  finished.push({ ...call, end: Date.now() });
  if (finished.length > 300) finished.shift();
};

const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]) =>
  handle(channel, (event, ...args) => {
    const id = ++nextCall;
    inFlight.set(id, { channel, since: Date.now() });
    try {
      const started = performance.now();
      const result = listener(event, ...args);
      const held = Math.round(performance.now() - started);
      if (held >= STALL_REPORT_MS) console.warn(`[baglib:freeze] ${channel} held the main process for ${held} ms.`);
      if (result && typeof (result as Promise<unknown>).finally === 'function') return (result as Promise<unknown>).finally(() => done(id));
      done(id);
      return result;
    } catch (error) {
      done(id);
      throw error;
    }
  });

/** Channels of the requests that were running at some point between `from` and now, with counts. */
export function requestsSince(from: number): string[] {
  const running = [...inFlight.values(), ...finished.filter(call => call.end >= from)].map(call => call.channel);
  return [...running.reduce((all, channel) => all.set(channel, (all.get(channel) ?? 0) + 1), new Map<string, number>())].map(([channel, n]) => (n > 1 ? `${channel}×${n}` : channel));
}
