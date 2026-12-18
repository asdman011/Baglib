// Startup timing probe: launch → main phases → window shown → splash gone → home ready.
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const repo = process.env.BAGLIB_REPO;
const dir = path.resolve(process.env.BAGLIB_DATA_DIR);
const t0 = Number(process.env.BAGLIB_LAUNCH_MS);
const marks = {};
const mark = k => { if (!(k in marks)) marks[k] = Date.now() - t0; };
mark('mainScriptStart');
const inspector = require('node:inspector');
const prof = new inspector.Session(); prof.connect();
const post = (m, p) => new Promise((res, rej) => prof.post(m, p || {}, (e, r) => e ? rej(e) : res(r)));
const profiling = post('Profiler.enable').then(() => post('Profiler.setSamplingInterval', { interval: 1000 })).then(() => post('Profiler.start'));
async function saveProfile(name) {
  await profiling; const { profile } = await post('Profiler.stop');
  fs.writeFileSync(path.join(process.env.BAGLIB_PROFILE_OUT || dir, name + '.cpuprofile'), JSON.stringify(profile));
  await post('Profiler.start');
}
app.setPath('userData', dir);
app.setAppPath(repo);
const origLog = console.log, origWarn = console.warn;
const slow = [];
console.log = (...a) => { const s = a.join(' '); if (s.includes('Database initialized')) mark('dbInitialized'); if (s.includes('connected to dev server')) mark('devServerConnected'); origLog(...a); };
console.warn = (...a) => { const s = a.join(' '); if (s.includes('[baglib:freeze]') || s.includes('stall')) slow.push(`${Date.now()-t0}ms ${s.slice(0,200)}`); origWarn(...a); };
app.once('ready', () => mark('appReady'));
const { ipcMain } = require('electron');
const ipcTimes = {};
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => origHandle(channel, async (...args) => {
  const start = Date.now();
  try { return await fn(...args); } finally {
    const r = ipcTimes[channel] || (ipcTimes[channel] = { n: 0, total: 0, max: 0, first: start - t0 });
    const d = Date.now() - start; r.n++; r.total += d; r.max = Math.max(r.max, d);
  }
});
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  mark('windowCreated');
  const dbg = win.webContents.debugger;
  try { dbg.attach('1.3'); } catch {}
  const rendererProfiling = dbg.sendCommand('Profiler.enable').then(() => dbg.sendCommand('Profiler.setSamplingInterval', { interval: 500 })).then(() => dbg.sendCommand('Profiler.start')).catch(e => console.log('rprof fail', e.message));
  global.__saveRendererProfile = async () => { await rendererProfiling; const { profile } = await dbg.sendCommand('Profiler.stop'); fs.writeFileSync(path.join(process.env.BAGLIB_PROFILE_OUT || dir, 'renderer.cpuprofile'), JSON.stringify(profile)); };
  win.webContents.on('did-start-navigation', () => {});
  win.once('ready-to-show', () => mark('readyToShow'));
  win.webContents.once('did-finish-load', () => mark('didFinishLoad'));
  const ev = c => win.webContents.executeJavaScript(c, true).catch(() => null);
  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2 || /addon-disabled/i.test(msg)) consoleErrors.push(String(msg).slice(0, 200));
  });
  (async () => {
    for (let i = 0; i < 600; i++) {
      const s = await ev(`(() => { const q = x => !!document.querySelector(x); const splash = document.querySelector('[role="dialog"][aria-modal="true"]'); return { body: document.body ? document.body.innerText.length : 0, splash: !!splash, nav: q('nav, aside, [data-dashboard-view]'), books: q('[data-today-books-list], [data-today-books-none], [data-today-empty-library]'), hadith: q('[data-today-hadith]'), quran: q('[data-dashboard-quran-preview], [data-dashboard-quran-setup]') }; })()`);
      if (s && s.body > 0) mark('firstContent');
      if (s && s.splash) mark('splashShown');
      if (s && s.nav) mark('appShellPresent');
      if (s && s.nav && !s.splash && ('splashShown' in marks || i >= 4)) mark('splashGone');
      // KEY-740: Today's own cards, so the time to a filled home screen is measured, not only the shell.
      if (s && s.books) mark('todayBooks');
      if (s && s.hadith) mark('todayHadith');
      if (s && s.quran) mark('todayQuran');
      if ('splashGone' in marks && 'todayHadith' in marks && 'todayQuran' in marks) { mark('todayFilled'); break; }
      await new Promise(r => setTimeout(r, 25));
    }
    await new Promise(r => setTimeout(r, 3000));
    const perf = await ev(`JSON.stringify(performance.getEntriesByType('navigation').map(e=>({dcl:Math.round(e.domContentLoadedEventEnd),load:Math.round(e.loadEventEnd)})).concat(performance.getEntriesByType('paint').map(p=>({[p.name]:Math.round(p.startTime)}))))`);
    const res = await ev(`JSON.stringify((() => { const r = performance.getEntriesByType('resource'); const js = r.filter(x => /\\.js/.test(x.name)); return { count: r.length, jsCount: js.length, jsKB: Math.round(js.reduce((a,x)=>a+(x.transferSize||x.encodedBodySize||0),0)/1024), names: r.map(x=>x.name.split('/').slice(-2).join('/').slice(0,110)), slowest: js.sort((a,b)=>b.duration-a.duration).slice(0,5).map(x=>({n:x.name.split('/').pop().slice(0,60),ms:Math.round(x.duration),kb:Math.round((x.encodedBodySize||0)/1024)})) }; })())`);
    await new Promise(r => setTimeout(r, 7000));
    await saveProfile('startup');
    await global.__saveRendererProfile();
    let toggle = null;
    if (process.env.BAGLIB_TOGGLE_ON) {
      const ids = process.env.BAGLIB_TOGGLE_ON.split(',');
      const t = Date.now();
      for (const id of ids) await ev(`window.electronAPI.addons.setEnabled(${JSON.stringify(id)}, true)`);
      toggle = { setEnabledMs: Date.now() - t };
      await new Promise(r => setTimeout(r, 8000));
      await saveProfile('toggle');
    }
    const ipc = Object.entries(ipcTimes).sort((a,b)=>b[1].total-a[1].total);
    origLog('STARTUP_JSON ' + JSON.stringify({ marks, perf: JSON.parse(perf || 'null'), resources: JSON.parse(res || 'null'), slow, consoleErrors, ipcCalls: ipc.reduce((a,[,v])=>a+v.n,0), ipcChannels: ipc.length, ipcTop: ipc.slice(0,25), toggle }));
    app.exit(0);
  })();
});
// KEY-740: start through the app's real entry (compile cache on) unless BAGLIB_BOOT=0.
require(path.join(repo, process.env.BAGLIB_BOOT === '0' ? 'dist/main/index.js' : 'dist/main/boot.js'));
