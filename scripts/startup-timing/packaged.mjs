// KEY-740 phase 8: time the start of the packaged app (the files the installer lays down), unchanged.
//   node scripts/startup-timing/packaged.mjs --exe=<Baglib.exe> --profile=<throwaway dir> [--runs=4] [--label=x]
// The profile goes in with --user-data-dir, so the user's own library is never opened. The window stays off-screen:
// the extra script-like argument (it doesn't exist, so nothing opens it) is what isLiveHarnessRun() looks for.
// Marks are taken over the DevTools protocol, in ms from launch. Each run waits 10 s before closing, so the
// compile cache (written 8 s after start) is in place for the next run, as it is for a user.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const arg = (name, fallback) => process.argv.slice(2).find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const exe = path.resolve(arg('exe', 'release/win-unpacked/Baglib.exe'));
const profile = path.resolve(arg('profile', '.baglib-data/packaged-timing'));
const runs = Number(arg('runs', '4'));
const label = arg('label', 'packaged');
const port = Number(arg('port', '9471'));
// --new-day: Today forgets its remembered cards after each run, so every start fetches them as on a new day's first start.
const newDay = process.argv.includes('--new-day');
if (!fs.existsSync(exe)) throw new Error(`No app at ${exe}`);
if (!profile.includes(`${path.sep}.baglib-data${path.sep}`)) throw new Error('The profile must be a throwaway folder under .baglib-data');
fs.mkdirSync(profile, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROBE = `(() => { const q = x => !!document.querySelector(x); const splash = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].find(d => !d.querySelector('[data-first-run]') && !d.closest('[data-first-run]') && !d.querySelector('[data-modal-panel], form, input'));
  return { body: document.body ? document.body.innerText.length : 0, splash: !!splash, shell: q('[data-dashboard-view]'), firstRun: q('[data-first-run]'),
    hadith: q('[data-today-hadith]'), quran: q('[data-dashboard-quran-preview], [data-dashboard-quran-setup]') }; })()`;

async function pageTarget(deadline) {
  while (performance.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(t => t.type === 'page' && /^app:/.test(t.url));
      if (page) return page;
    } catch { /* not listening yet */ }
    await sleep(15);
  }
  throw new Error('no page');
}

function connect(url) {
  const socket = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  socket.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const ready = new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
  const evaluate = async expression => {
    await ready;
    const key = ++id;
    const reply = await new Promise(res => { pending.set(key, res); socket.send(JSON.stringify({ id: key, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); setTimeout(() => { if (pending.delete(key)) res({}); }, 2000); });
    return reply.result?.result?.value;
  };
  return { evaluate, close: () => { try { socket.close(); } catch {} } };
}

async function once(n) {
  const marks = {};
  const t0 = performance.now();
  const mark = name => { if (!(name in marks)) marks[name] = Math.round(performance.now() - t0); };
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'scripts/startup-timing/packaged-offscreen.cjs'], { stdio: 'ignore', windowsHide: true });
  try {
    const page = await pageTarget(t0 + 60_000);
    mark('pageTarget');
    const cdp = connect(page.webSocketDebuggerUrl);
    let sawSplash = false;
    while (performance.now() - t0 < 45_000) {
      const s = await cdp.evaluate(PROBE).catch(() => null);
      if (s?.body > 0) mark('firstContent');
      if (s?.splash) { sawSplash = true; mark('splashShown'); }
      if (s?.shell && !s.splash && (sawSplash || 'firstContent' in marks)) mark('splashGone');
      if (s?.firstRun) mark('firstRunGuide');
      if (s?.hadith) mark('todayHadith');
      if (s?.quran) mark('todayQuran');
      if (s?.hadith && s?.quran && !s.splash) { mark('todayFilled'); break; }
      await sleep(20);
    }
    // Let the page write its card cache first, then (for --new-day) take it out again before the close.
    if (newDay) { await sleep(2_000); await cdp.evaluate(`Object.keys(localStorage).filter(k => k.startsWith('baglib.todayCard.')).forEach(k => localStorage.removeItem(k)); true`); }
    cdp.close();
    // At least 10 s from launch and 3 s after Today filled, so the page's own saves are on disk before the close.
    await sleep(Math.max(3_000, 10_000 - (performance.now() - t0)));
  } finally {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    await sleep(1500);
  }
  console.log(`PACKAGED_JSON ${JSON.stringify({ label, run: n, marks })}`);
  return marks;
}

const all = [];
for (let n = 1; n <= runs; n++) all.push(await once(n));
const keys = ['pageTarget', 'firstContent', 'splashGone', 'todayHadith', 'todayQuran', 'todayFilled'];
const median = xs => { const v = xs.filter(x => typeof x === 'number').sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
const warm = all.slice(1);
console.log(`PACKAGED_SUMMARY ${JSON.stringify({ label, first: all[0], warmMedian: Object.fromEntries(keys.map(k => [k, median(warm.map(m => m[k]))])) })}`);
