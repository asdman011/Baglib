// Startup freeze probe (KEY-620): starts BagLib on a throwaway copy of a real profile, records a CPU profile of the
// main process for the first 40 seconds and prints the functions that ran during each stall of 400 ms or more.
// Usage: BAGLIB_LIVE_DIR=.baglib-data/<copy> BAGLIB_LEXICON_AUTO=1 electron scripts/startup-freeze-live/main.cjs
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const inspector = require('node:inspector');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
if (path.dirname(directory) !== fs.realpathSync('.baglib-data')) throw Error('The profile must be a throwaway copy under .baglib-data');
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const session = new inspector.Session();
session.connect();
const post = (m, p) => new Promise((res, rej) => session.post(m, p, (e, r) => (e ? rej(e) : res(r))));
const stalls = [];
let last = Date.now();
setInterval(() => { const now = Date.now(); if (now - last - 100 >= 400) stalls.push([last, now]); last = now; }, 100).unref();
const t0 = Date.now();
(async () => {
  await post('Profiler.setSamplingInterval', { interval: 1000 });
  await post('Profiler.enable'); await post('Profiler.start');
  require(path.resolve(__dirname, '../../dist/main/index.js'));
  setTimeout(async () => {
    const { profile } = await post('Profiler.stop');
    const out = process.env.BAGLIB_PROFILE_OUT;
    if (out) fs.writeFileSync(out, JSON.stringify(profile));
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const frame = n => `${n.callFrame.functionName || '(anon)'} ${(n.callFrame.url || '').replace(/^.*[\\/]/u, '')}:${n.callFrame.lineNumber + 1}`;
    const start = profile.startTime / 1000; // ms, monotonic
    let tt = profile.startTime;
    const samples = profile.samples.map((id, i) => { tt += profile.timeDeltas[i]; return [tt / 1000, id]; });
    const firstSample = samples[0]?.[0] ?? start;
    console.log('STALLS', JSON.stringify(stalls.map(([a, b]) => [a - t0, b - a])));
    for (const [a, b] of stalls) {
      const from = firstSample + (a - t0) - 50, to = firstSample + (b - t0) + 50;
      const self = new Map(), incl = new Map();
      for (const [ts, id] of samples) {
        if (ts < from || ts > to) continue;
        const n = byId.get(id); const k = frame(n); self.set(k, (self.get(k) || 0) + 1);
        const seen = new Set(); let cur = id;
        while (cur !== undefined) { const f = frame(byId.get(cur)); if (!seen.has(f)) { seen.add(f); incl.set(f, (incl.get(f) || 0) + 1); } cur = parent.get(cur); }
      }
      console.log(`\nSTALL at +${a - t0} ms for ${b - a} ms`);
      console.log(' self:', [...self].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([k, v]) => `${v}ms ${k}`).join('\n       '));
      console.log(' incl:', [...incl].filter(([k]) => /dist[\\/]main|index\.js|\.ts/u.test(k) || !/^\(/u.test(k)).sort((x, y) => y[1] - x[1]).slice(0, 25).map(([k, v]) => `${v}ms ${k}`).join('\n       '));
    }
    app.exit(0);
  }, Number(process.env.BAGLIB_PROBE_MS || 40000));
})();
