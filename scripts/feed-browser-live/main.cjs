// See run.mjs.
const { app, BrowserWindow, webContents } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const stage = process.env.BAGLIB_STAGE || 'all';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const mainErrors = [];
const origError = console.error;
console.error = (...args) => { mainErrors.push(args.map(a => (a && a.stack) || String(a)).join(' ').slice(0, 400)); origError(...args); };
const popups = [];
// Freeze meter: the longest stall of the main process's event loop, per phase.
let lagMax = 0, lagLast = Date.now();
setInterval(() => { const now = Date.now(); lagMax = Math.max(lagMax, now - lagLast - 50); lagLast = now; }, 50).unref();
const takeLag = () => { const v = lagMax; lagMax = 0; return v; };
const RAF_METER = "(() => { window.__gapMax = 0; let last = performance.now(); const tick = t => { window.__gapMax = Math.max(window.__gapMax, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); return true; })()";
const lags = {};
let started = false, mainWin = null;
app.on('browser-window-created', (_, win) => {
  if (started) {
    const record = { fails: [], url: '' };
    popups.push(record);
    win.webContents.on('did-fail-load', (_e, code, desc, url) => record.fails.push(`${code} ${desc} ${url}`));
    win.webContents.on('did-finish-load', () => { record.url = win.webContents.getURL(); record.finished = true; });
    return;
  }
  started = true; mainWin = win;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const shotOf = async (wc, name) => { await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await wc.capturePage()).toPNG()); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    if (stage !== 'launch') {
    const added = await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(process.env.BAGLIB_UBO_DIR)})`);
    check('uBlock is added', added && added.ok !== false, added && (added.error || added.data?.name));
    const extraDirs = (process.env.BAGLIB_EXTRA_EXT_DIRS || '').split(';').filter(Boolean);
    for (const dir of extraDirs) {
      const more = await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(dir)})`);
      console.log('EXTRA-EXT', dir, JSON.stringify(more && (more.error || more.data?.name)));
    }
    // uBlock Origin does not open a first-run page on install. When no extra extension (like Bypass Paywalls Clean)
    // is passed, install a tiny throwaway extension in the temp profile whose onInstalled opens a welcome page so
    // the notification-interception check (KEY-586) is exercised deterministically, then remove it after seed.
    let welcomeProbeId = null;
    if (stage === 'seed' && extraDirs.length === 0) {
      const probeDir = path.join(directory, 'welcome-probe-ext');
      fs.mkdirSync(probeDir, { recursive: true });
      fs.writeFileSync(path.join(probeDir, 'manifest.json'), JSON.stringify({
        manifest_version: 2,
        name: 'BagLib Welcome Probe',
        version: '1.0.0',
        permissions: ['tabs', 'storage'],
        background: { scripts: ['bg.js'], persistent: true },
      }, null, 2), 'utf8');
      fs.writeFileSync(path.join(probeDir, 'welcome.html'), '<!doctype html><html><body>Welcome</body></html>', 'utf8');
      fs.writeFileSync(path.join(probeDir, 'bg.js'), 'chrome.runtime.onInstalled.addListener(() => { chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") }); });\n', 'utf8');
      const probeRes = await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(probeDir)})`);
      if (probeRes && probeRes.ok && probeRes.data?.id) welcomeProbeId = probeRes.data.id;
    }
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);
    const feedUrl = process.env.BAGLIB_FEED_URL || 'https://feeds.bbci.co.uk/news/world/rss.xml';
    await evaluate(`window.electronAPI.feed.addSource({ title: 'Live feed', url: ${JSON.stringify(feedUrl)}, feedUrl: ${JSON.stringify(feedUrl)}, sourceType: 'rss', domainPillar: 'dunya' })`);
    await evaluate("window.electronAPI.feed.refresh({ scope: 'all' })");
    const items = await evaluate('window.electronAPI.feed.listItems({})');
    check('the feed has articles', items.length > 0, items.length);
    if (stage === 'seed') {
      await pause(4000);
      const extWindows = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && w.webContents.getURL().startsWith('chrome-extension://')).map(w => w.webContents.getURL());
      const notes = await evaluate('window.electronAPI.athan.notificationHistory()');
      const extNotes = notes.filter(n => n.kind === 'extension').map(n => n.title);
      check("an extension's own welcome/settings page opens no window", extWindows.length === 0, extWindows);
      check("it is announced in BagLib's notifications instead", extNotes.length > 0, extNotes);
      if (welcomeProbeId) {
        await evaluate(`window.electronAPI.browserExtensions.remove(${JSON.stringify(welcomeProbeId)})`);
      }
    }
    if (stage === 'seed') { console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', 'seed'); app.exit(results.every(Boolean) ? 0 : 1); return; }
    }
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    await evaluate("document.querySelector('[data-nav-item=feed]').click()");
    await until("!!document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer')", 'feed items');
    await evaluate("document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer').click()");
    await pause(1500);
    await evaluate(RAF_METER); takeLag();
    const browserLabel = lang === 'ar' ? 'المتصفح المدمج' : 'Integrated Browser';
    // Leave the feed right after asking for the browser: the page must not appear later over the other screen.
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(browserLabel)}).click()`);
    await pause(150);
    await evaluate("document.querySelector('[data-nav-item=dashboard]').click()");
    await pause(12000);
    const strays = win.contentView.children.filter(v => v.getVisible() && v.getBounds().width > 0).map(v => ({ bounds: v.getBounds(), url: v.webContents.getURL() }));
    check('no browser page shows over another screen after leaving the feed', strays.length === 0, strays);
    await evaluate("document.querySelector('[data-nav-item=feed]').click()");
    await until("!!document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer')", 'feed items again');
    await evaluate("document.querySelector('[data-feed-stream-pane] div.p-3.cursor-pointer').click()");
    await pause(1500);
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(browserLabel)}).click()`);
    await pause(15000);
    lags.article = { mainLoopMs: takeLag(), windowFrameGapMs: Math.round(await evaluate('window.__gapMax')) };
    await evaluate('window.__gapMax = 0');
    const views = win.contentView.children.map(v => ({ bounds: v.getBounds(), url: v.webContents?.getURL?.(), visible: v.getVisible?.() }));
    const host = await evaluate("(() => { const s = document.querySelector('[data-feed-browser-extensions-strip]'); const h = s && s.closest('main')?.querySelector('.w-full.h-full'); const r = h?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })()");
    console.log('VIEWS', JSON.stringify(views), 'HOST', JSON.stringify(host));
    const otherWindows = BrowserWindow.getAllWindows().filter(w => w !== win).map(w => w.webContents.getURL());
    console.log('OTHER-WINDOWS', JSON.stringify(otherWindows));
    const view = win.contentView.children.filter(v => v.webContents && /^https?:/.test(v.webContents.getURL())).sort((a, b) => b.getBounds().width - a.getBounds().width)[0];
    const text = view ? await view.webContents.executeJavaScript('document.body ? document.body.innerText.length : -1').catch(e => 'err ' + e.message) : null;
    check('the article shows in the built-in browser', view && view.getBounds().width > 100 && typeof text === 'number' && text > 200, { text, bounds: view?.getBounds() });
    win.webContents.invalidate();
    await pause(500);
    const composite = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `window-${lang}.png`), composite.toPNG());
    if (view) await shotOf(view.webContents, 'view');
    if (view) {
      // Smoothness of the article page itself while it is scrolled (images come into view and get processed).
      await view.webContents.executeJavaScript(RAF_METER);
      for (let i = 0; i < 12; i++) { await view.webContents.executeJavaScript('window.scrollBy(0, 600)').catch(() => {}); await pause(700); }
      lags.scroll = { pageFrameGapMs: Math.round(await view.webContents.executeJavaScript('window.__gapMax')), mainLoopMs: takeLag(), windowFrameGapMs: Math.round(await evaluate('window.__gapMax')) };
      await evaluate('window.__gapMax = 0');
    }
    const uboBg = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html'));
    const unprocessed = uboBg && view ? await uboBg.executeJavaScript(`vAPI.net.hasUnprocessedRequest(${view.webContents.id})`).catch(e => 'err ' + e.message) : 'no uBlock';
    check('uBlock filtered the article from its first request (no "could not filter" warning)', unprocessed === false, unprocessed);
    const actionButtons = await evaluate("(() => { const l = document.querySelector('browser-action-list'); const root = l?.shadowRoot; return root ? root.querySelectorAll('button, .action').length : -1; })()");
    console.log('ACTION-BUTTONS', actionButtons);
    const before = mainErrors.length;
    await evaluate("(() => { const b0 = document.querySelector('browser-action-list').shadowRoot; const b = [...b0.querySelectorAll('button')].find(x => /uBlock/.test(x.title)); const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + 5, clientY: r.y + 5, button: 0 })); })()").catch(e => console.log('CLICK-ERR', e.message));
    await pause(6000);
    lags.popup = { mainLoopMs: takeLag(), windowFrameGapMs: Math.round(await evaluate('window.__gapMax')) };
    console.log('LAGS', JSON.stringify(lags));
    console.log('POPUPS', JSON.stringify(popups));
    const popupErrors = mainErrors.slice(before).filter(e => /ERR_|popup/i.test(e));
    check('the uBlock popup opens', popups.some(p => p.finished && /popup-fenix/.test(p.url)) && popupErrors.length === 0, { popups, popupErrors });
    const popupWin = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('popup-fenix'));
    if (popupWin) await shotOf(popupWin.webContents, 'popup');
    if (popupWin && !popupWin.isDestroyed()) popupWin.destroy();
    // A page kept in the background must be marked hidden so Chromium slows it down.
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'القارئ' : 'Reader')}).click()`);
    await pause(3000);
    if (view) {
      const hidden = await view.webContents.executeJavaScript('document.visibilityState').catch(e => 'err ' + e.message);
      const pid = view.webContents.getOSProcessId();
      const cpu = () => (app.getAppMetrics().find(m => m.pid === pid)?.cpu.percentCPUUsage ?? -1);
      cpu(); await pause(8000);
      const usage = Math.round(cpu() * 10) / 10;
      console.log('HIDDEN-VIEW', JSON.stringify({ hidden, cpuPercent: usage }));
      check('an article kept in the background is marked hidden', hidden === 'hidden', { hidden, cpuPercent: usage });
    }
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
