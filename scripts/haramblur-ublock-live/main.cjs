// Live check (2026-12-07): do the user's real uBlock Origin and HaramBlur work inside BagLib's feed browser?
// Off-screen, throwaway profile. Loads extensions read-only from where they already are; never modifies them.
require('tsx/cjs');
const { app, BrowserWindow, WebContentsView, ipcMain, protocol, session, webContents } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

protocol.registerSchemesAsPrivileged([{ scheme: 'crx', privileges: { standard: true, secure: true, bypassCSP: true, supportFetchAPI: true, corsEnabled: true } }]);
const { guardIpc } = require('../../src/main/ipc-guard.ts');
guardIpc(ipcMain, []);
const { ElectronChromeExtensions } = require('electron-chrome-extensions');
const { BrowserExtensionLoader } = require('../../src/main/services/browser/extension-loader.ts');
const { BROWSER_EXTENSIONS_SETTING } = require('../../src/shared/browser-extensions.ts');
const { FEED_PARTITION } = require('../../src/shared/feed.ts');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
const pause = ms => new Promise(r => setTimeout(r, ms));
const only = (process.env.BAGLIB_LIVE_ONLY || 'ublock,haramblur').split(',');

function findInstalled(name) {
  const base = path.join(process.env.APPDATA || '', 'baglib', 'extensions');
  if (!fs.existsSync(base)) return null;
  for (const id of fs.readdirSync(base)) {
    const manifest = path.join(base, id, 'manifest.json');
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).name === name) return path.join(base, id);
  }
  return null;
}

const extLogs = [];
app.on('web-contents-created', (_e, wc) => {
  wc.setMaxListeners(50);
  wc.on('console-message', event => {
    const message = String(event?.message ?? '');
    const url = (() => { try { return wc.getURL(); } catch { return ''; } })();
    if (url.startsWith('chrome-extension://')) extLogs.push(`[${wc.getType()} ${url.split('/').slice(3).join('/')}] ${message.slice(0, 240)}`);
  });
});

async function loadAndWait(wc, url, settle = 1500) {
  await new Promise(resolve => {
    let finished = false;
    const done = () => { if (finished) return; finished = true; wc.removeListener('did-stop-loading', done); wc.removeListener('did-fail-load', done); resolve(); };
    wc.on('did-stop-loading', done); wc.on('did-fail-load', done);
    setTimeout(done, 25_000); // busy news sites may never finish loading
    void wc.loadURL(url).catch(() => {});
  });
  await pause(settle);
}

process.on('exit', c => console.log('PROCESS-EXIT', c));
app.on('window-all-closed', () => console.log('WINDOWS-CLOSED'));
app.on('render-process-gone', (_e, w, d) => console.log('RENDER-GONE', d.reason));
app.on('child-process-gone', (_e, d) => console.log('CHILD-GONE', d.type, d.reason));
app.whenReady().then(async () => {
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  try {
    const store = new Map();
    const repo = { get: (k, d) => (store.has(k) ? store.get(k) : d), set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))), getAll: () => Object.fromEntries(store), delete: k => store.delete(k) };
    const uboDir = findInstalled('uBlock Origin');
    const hbDir = path.resolve(process.env.BAGLIB_HARAMBLUR_DIR || 'extensions/HaramBlur-0.2.6-chrome');
    const records = [];
    if (only.includes('ublock')) {
      assert.ok(uboDir, 'uBlock Origin is installed in the user profile');
      records.push({ id: 'ubo', path: uboDir, name: 'uBlock Origin', version: '1', manifestVersion: 2, scope: 'feed_browser', hasWebRequest: true, enabled: true, addedAt: new Date().toISOString() });
    }
    if (only.includes('haramblur')) {
      records.push({ id: 'hb', path: hbDir, name: 'HaramBlur', version: '0.2.6', manifestVersion: 3, scope: 'feed_browser', enabled: true, addedAt: new Date().toISOString() });
    }
    repo.set(BROWSER_EXTENSIONS_SETTING, records);
    const loader = new BrowserExtensionLoader(repo);
    await loader.initializeCoreAppIfNeeded();
    await loader.ensureFeedExtensionsReady();
    const feedSession = session.fromPartition(FEED_PARTITION);
    const loaded = feedSession.extensions.getAllExtensions().map(e => e.name);
    console.log('LOADED', JSON.stringify(loaded), JSON.stringify(loader.list().map(r => ({ name: r.name, loaded: r.loadedExtensionId, error: r.loadError || r.error }))));

    const hostWin = new BrowserWindow({ width: 1280, height: 900, x: -20000, y: -20000, show: false, webPreferences: { contextIsolation: true, sandbox: true } });
    const view = new WebContentsView({ webPreferences: { partition: FEED_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } });
    hostWin.contentView.addChildView(view);
    hostWin.showInactive(); // off-screen and unfocused, but capturable
    view.setBounds({ x: 0, y: 0, width: 1280, height: 900 });
    const wc = view.webContents;
    loader.registerBrowserTab(wc, hostWin);
    loader.selectBrowserTab(wc);
    const shot = async name => { await pause(300); fs.writeFileSync(path.join(evidence, `${name}.png`), (await wc.capturePage()).toPNG()); };

    if (only.includes('ublock')) {
      check('uBlock Origin is loaded into the feed browser', loaded.includes('uBlock Origin'), loaded);
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        await pause(500);
        const bg = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html'));
        if (bg) ready = await bg.executeJavaScript('typeof µBlock !== "undefined" && !!µBlock.readyToFilter').catch(() => false);
      }
      check('uBlock finished loading its filter lists', ready);
      const site = process.env.BAGLIB_UBO_SITE || 'https://www.cnn.com/';
      await loadAndWait(wc, site, 6000);
      // uBlock's own per-tab counter: the number on its toolbar badge.
      const bg = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html'));
      const counts = await bg.executeJavaScript(`(() => { const ps = µBlock.pageStoreFromTabId(${wc.id}); return ps ? { blocked: ps.counts.blocked.any, allowed: ps.counts.allowed.any, url: ps.tabHostname } : null; })()`).catch(e => ({ error: e.message }));
      check(`uBlock blocks ad and tracker requests on ${site}`, counts && counts.blocked > 0, counts);
      await shot('ublock-site');
    }

    if (only.includes('haramblur')) {
      check('HaramBlur is loaded into the feed browser', loaded.includes('HaramBlur'), loaded);
      const pages = (process.env.BAGLIB_HB_PAGES || 'https://en.wikipedia.org/wiki/Marie_Curie,https://en.wikipedia.org/wiki/Albert_Einstein').split(',');
      for (const page of pages) {
        await loadAndWait(wc, page, 2000);
        let state = null;
        for (let i = 0; i < 40; i++) {
          state = await wc.executeJavaScript(`({ stylesheet: !!document.getElementById('hb-stylesheet'), blurred: document.querySelectorAll('img.hb-blur, video.hb-blur').length, images: document.images.length, processed: document.querySelectorAll('img[crossorigin]').length })`).catch(() => null);
          if (state && state.blurred > 0) break;
          await pause(500);
        }
        check(`HaramBlur runs on ${page}`, state && state.stylesheet, state);
        console.log('HB-STATE', page, JSON.stringify(state));
        await shot('haramblur-' + page.split('/').pop());
      }
      const hbPages = webContents.getAllWebContents().filter(w => !w.isDestroyed() && w.getURL().startsWith('chrome-extension://')).map(w => `${w.getType()} ${w.getURL()}`);
      console.log('EXT-PAGES', JSON.stringify(hbPages));
    }
  } catch (error) {
    console.log('ERROR', error.stack || error.message);
    results.push(false);
  }
  console.log('EXT-LOGS', JSON.stringify(extLogs.slice(-40), null, 1));
  console.log('RESULT', results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
  app.exit(results.every(Boolean) ? 0 : 1);
});
