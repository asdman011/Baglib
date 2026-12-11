/**
 * Baglib — freeze recorder for development runs (KEY-621).
 *
 * A main-process stall that uses little processor time (BagLib waiting on a file, a lock or a native call) cannot be
 * seen in the freeze line alone. In development (or with BAGLIB_FREEZE_PROFILE=1) this keeps V8's sampling profiler
 * running at a light 5 ms interval and, after each stall, prints the JavaScript frames that were on the stack while it
 * lasted: the caller of the blocking call is among them.
 */
import inspector from 'node:inspector';

export interface CpuProfileNode { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }
export interface CpuProfile { nodes: CpuProfileNode[]; startTime: number; samples: number[]; timeDeltas: number[] }

const frameName = (n: CpuProfileNode) => `${n.callFrame.functionName || '(anonymous)'} ${(n.callFrame.url || '').replace(/^.*[\\/]/u, '')}:${n.callFrame.lineNumber + 1}`;

/**
 * The frames most often on the stack between `fromMs` and `toMs` (milliseconds since the profile started), with how
 * many milliseconds each covered. Engine-internal entries like (program) and (idle) are left out.
 */
export function stallFrames(profile: CpuProfile, fromMs: number, toMs: number, limit = 12): Array<{ frame: string; ms: number }> {
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const counts = new Map<string, number>();
  let t = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const delta = profile.timeDeltas[i] / 1000;
    t += delta;
    if (t < fromMs || t > toMs) continue;
    const seen = new Set<string>();
    for (let id: number | undefined = profile.samples[i]; id !== undefined; id = parent.get(id)) {
      const node = byId.get(id);
      if (!node || /^\(/u.test(node.callFrame.functionName) || !node.callFrame.url) continue;
      const name = frameName(node);
      if (!seen.has(name)) { seen.add(name); counts.set(name, (counts.get(name) ?? 0) + Math.max(delta, 0)); }
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([frame, ms]) => ({ frame, ms: Math.round(ms) }));
}

export interface FreezeProfiler { report(stallStartWallMs: number, stallEndWallMs: number): void }

/** Starts the recorder; `report` prints the frames of a stall that just ended and starts a fresh recording. */
export function startFreezeProfiler(log: (line: string) => void = line => console.warn(line)): FreezeProfiler | null {
  let session: inspector.Session;
  try { session = new inspector.Session(); session.connect(); } catch { return null; }
  const post = <T>(method: string, params?: object) => new Promise<T>((resolve, reject) => session.post(method, params ?? {}, (error, result) => (error ? reject(error) : resolve(result as T))));
  let startedWall = 0;
  let busy = false;
  const begin = async () => { await post('Profiler.start'); startedWall = Date.now(); };
  void post('Profiler.enable').then(() => post('Profiler.setSamplingInterval', { interval: 5000 })).then(begin).catch(() => {});
  // Restart every minute so the recording stays small.
  const rotate = setInterval(() => {
    if (busy) return;
    busy = true;
    void post('Profiler.stop').then(begin).catch(() => {}).finally(() => { busy = false; });
  }, 60_000);
  rotate.unref?.();
  return {
    report(stallStartWallMs, stallEndWallMs) {
      if (busy || !startedWall) return;
      busy = true;
      const started = startedWall;
      void post<{ profile: CpuProfile }>('Profiler.stop').then(({ profile }) => {
        const frames = stallFrames(profile, stallStartWallMs - started - 20, stallEndWallMs - started + 20);
        log(`[baglib:freeze] What ran during the ${stallEndWallMs - stallStartWallMs} ms stall:${frames.length ? '' : ' nothing in JavaScript (a native or Electron task)'}`);
        for (const { frame, ms } of frames) log(`[baglib:freeze]   ${ms} ms  ${frame}`);
        return begin();
      }).catch(() => {}).finally(() => { busy = false; });
    },
  };
}

export interface TraceEvent { name?: string; ph?: string; pid?: number; tid?: number; ts?: number; dur?: number; args?: Record<string, unknown> }

/** The longest tasks on Electron's main thread (CrBrowserMain) in a Chromium trace, longest first. */
export function longMainThreadTasks(events: TraceEvent[], minMs = 1000): Array<{ name: string; ms: number; where: string }> {
  const main = events.find(e => e.ph === 'M' && e.name === 'thread_name' && (e.args as { name?: string } | undefined)?.name === 'CrBrowserMain');
  if (!main) return [];
  const out: Array<{ name: string; ms: number; where: string }> = [];
  for (const e of events) {
    if (e.ph !== 'X' || e.pid !== main.pid || e.tid !== main.tid || (e.dur ?? 0) < minMs * 1000) continue;
    const a = (e.args ?? {}) as Record<string, unknown>;
    const src = (a.src ?? a.task ?? a.data ?? {}) as Record<string, unknown>;
    const where = [a.src_file ?? src.file_name ?? src.src_file, a.src_func ?? src.function_name ?? src.src_func].filter(Boolean).join(' ');
    out.push({ name: e.name ?? '?', ms: Math.round((e.dur ?? 0) / 1000), where: String(where) });
  }
  return out.sort((x, y) => y.ms - x.ms).slice(0, 15);
}

/**
 * Development only (KEY-621): records a Chromium trace of the first `ms` after start and, when a stall of two seconds
 * or more happened, prints the native tasks that held the main thread. `stalled()` says whether one happened.
 */
export function traceStartup(electron: { contentTracing: { startRecording(o: object): Promise<void>; stopRecording(p?: string): Promise<string> } }, file: string, stalled: () => boolean, ms = 25_000, log: (line: string) => void = line => console.warn(line)): void {
  void electron.contentTracing.startRecording({
    included_categories: ['toplevel', 'toplevel.flow', 'ipc', 'electron', 'extensions', 'browser', 'navigation', 'loading', 'disabled-by-default-toplevel.flow', 'disabled-by-default-ipc.flow'],
  }).then(() => new Promise(r => setTimeout(r, ms))).then(async () => {
    const fs = await import('node:fs');
    // Chromium cannot create the folder itself.
    fs.mkdirSync((await import('node:path')).dirname(file), { recursive: true });
    return electron.contentTracing.stopRecording(file);
  }).then(async written => {
    const fs = await import('node:fs');
    if (!stalled()) { fs.rmSync(written, { force: true }); return; }
    const raw = JSON.parse(fs.readFileSync(written, 'utf8')) as { traceEvents?: TraceEvent[] } | TraceEvent[];
    const tasks = longMainThreadTasks(Array.isArray(raw) ? raw : raw.traceEvents ?? []);
    log(`[baglib:freeze] Chromium tasks that held the main thread (trace: ${written}):${tasks.length ? '' : ' none over one second'}`);
    for (const t of tasks) log(`[baglib:freeze]   ${t.ms} ms  ${t.name}${t.where ? `  (${t.where})` : ''}`);
  }).catch(error => log(`[baglib:freeze] Start-up trace unavailable: ${(error as Error).message}`));
}
