/**
 * Baglib — which requests were running when the main process stalled (KEY-595, for the KEY-585 freeze log).
 * Imported first in `index.ts`, so it wraps `ipcMain.handle` before any handler is registered.
 */
import { ipcMain } from 'electron';

export const STALL_REPORT_MS = 400;

let freezeLogSink: ((line: string) => void) | null = null;
export function setFreezeLogSink(sink: ((line: string) => void) | null): void {
  freezeLogSink = sink;
}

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

const TIMING_ENABLED = process.env.BAGLIB_IPC_TIMING === '1';

function approxBytes(value: unknown, depth = 0): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') return value.length * 2;
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (value instanceof Uint8Array) return value.byteLength;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (depth >= 4) return 32;
  if (Array.isArray(value)) {
    let total = 16;
    const limit = Math.min(value.length, 200);
    for (let i = 0; i < limit; i++) total += approxBytes(value[i], depth + 1);
    if (value.length > limit && limit > 0) total = Math.round((total / limit) * value.length);
    return total;
  }
  if (typeof value === 'object') {
    let total = 32;
    const entries = Object.entries(value as Record<string, unknown>);
    const limit = Math.min(entries.length, 100);
    for (let i = 0; i < limit; i++) {
      total += entries[i][0].length * 2 + approxBytes(entries[i][1], depth + 1);
    }
    return total;
  }
  return 0;
}

const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]) =>
  handle(channel, (event, ...args) => {
    const id = ++nextCall;
    const wallStart = Date.now();
    inFlight.set(id, { channel, since: wallStart });
    const argBytes = TIMING_ENABLED ? approxBytes(args) : 0;
    try {
      const started = performance.now();
      const result = listener(event, ...args);
      const held = Math.round(performance.now() - started);
      if (held >= STALL_REPORT_MS) {
        const line = `[baglib:freeze] ${channel} held the main process for ${held} ms.`;
        console.warn(line);
        freezeLogSink?.(line);
      }
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        return (result as Promise<unknown>).then(
          value => {
            if (TIMING_ENABLED) {
              const totalMs = Math.round(performance.now() - started);
              const resBytes = approxBytes(value);
              console.log(`[baglib:ipc-timing] ${JSON.stringify({ ts: wallStart, channel, syncMs: held, totalMs, argBytes, resBytes })}`);
            }
            done(id);
            return value;
          },
          error => {
            if (TIMING_ENABLED) {
              const totalMs = Math.round(performance.now() - started);
              console.log(`[baglib:ipc-timing] ${JSON.stringify({ ts: wallStart, channel, syncMs: held, totalMs, argBytes, resBytes: 0, err: true })}`);
            }
            done(id);
            throw error;
          },
        );
      }
      if (TIMING_ENABLED) {
        console.log(`[baglib:ipc-timing] ${JSON.stringify({ ts: wallStart, channel, syncMs: held, totalMs: held, argBytes, resBytes: approxBytes(result) })}`);
      }
      done(id);
      return result;
    } catch (error) {
      if (TIMING_ENABLED) {
        console.log(`[baglib:ipc-timing] ${JSON.stringify({ ts: wallStart, channel, syncMs: -1, totalMs: -1, argBytes, resBytes: 0, err: true })}`);
      }
      done(id);
      throw error;
    }
  });

/** Channels of the requests that were running at some point between `from` and now, with counts. */
export function requestsSince(from: number): string[] {
  const running = [...inFlight.values(), ...finished.filter(call => call.end >= from)].map(call => call.channel);
  return [...running.reduce((all, channel) => all.set(channel, (all.get(channel) ?? 0) + 1), new Map<string, number>())].map(([channel, n]) => (n > 1 ? `${channel}×${n}` : channel));
}
