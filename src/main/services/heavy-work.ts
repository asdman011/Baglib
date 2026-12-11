import os from 'node:os';

/**
 * Heavy work in progress (KEY-619). Long, CPU-hungry jobs (OCR, transcription) announce themselves here, so background
 * chores such as the Feed refresh can wait for them to finish instead of competing for the computer.
 */
const active = new Map<string, number>();

/** Marks a heavy job as running; call the returned function exactly once when it ends. */
export function beginHeavyWork(kind: string): () => void {
  active.set(kind, (active.get(kind) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const left = (active.get(kind) ?? 1) - 1;
    if (left > 0) active.set(kind, left);
    else active.delete(kind);
  };
}

/** The kinds of heavy work running now. */
export function activeHeavyWork(): string[] {
  return [...active.keys()];
}

/** Wraps a class's async methods so each call counts as heavy work while it runs (nested calls are counted too). */
export function trackHeavyMethods(proto: object, kind: string, names: readonly string[]): void {
  const target = proto as Record<string, unknown>;
  for (const name of names) {
    const original = target[name];
    if (typeof original !== 'function' || (original as { __heavy?: boolean }).__heavy) continue;
    const wrapped = async function (this: unknown, ...args: unknown[]) {
      const done = beginHeavyWork(kind);
      try {
        return await (original as (...a: unknown[]) => Promise<unknown>).apply(this, args);
      } finally {
        done();
      }
    };
    (wrapped as { __heavy?: boolean }).__heavy = true;
    target[name] = wrapped;
  }
}

let lastCpu: { idle: number; total: number } | null = null;
export function cpuTotals(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

/**
 * How busy the whole computer's processors were (0–100) since the previous call, or null on the first call. Covers
 * work BagLib does not track itself (other programs, helper processes).
 */
export function sampleCpuBusyPercent(): number | null {
  const now = cpuTotals();
  const prev = lastCpu;
  lastCpu = now;
  return prev ? busyPercentBetween(prev, now) : null;
}

/** Busy share (0–100) of the whole computer's processors between two `cpuTotals()` readings, or null. */
export function busyPercentBetween(prev: { idle: number; total: number }, now: { idle: number; total: number }): number | null {
  const total = now.total - prev.total;
  if (total <= 0) return null;
  return Math.round(Math.max(0, Math.min(100, (1 - (now.idle - prev.idle) / total) * 100)));
}
