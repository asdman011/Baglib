require('tsx/cjs');

const { app, BrowserWindow, WebContentsView, ipcMain, protocol, session, webContents } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

// Match src/main/index.ts privileged schemes and IPC guard before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'crx',
    privileges: { standard: true, secure: true, bypassCSP: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

const { guardIpc } = require('../../src/main/ipc-guard.ts');
guardIpc(ipcMain, []);

const refusedExtensionCalls = [];
const origConsoleWarn = console.warn;
console.warn = (...args) => {
  const joined = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
  if (joined.includes('Refused a call from outside BagLib:')) {
    refusedExtensionCalls.push(joined);
  }
  origConsoleWarn(...args);
};

const { ElectronChromeExtensions } = require('electron-chrome-extensions');
const { BrowserExtensionLoader } = require('../../src/main/services/browser/extension-loader.ts');
const { dnrRuleEngine } = require('../../src/main/services/browser/dnr-shim.ts');
const { BROWSER_EXTENSIONS_SETTING, isElectronSessionIsolationPatched } = require('../../src/shared/browser-extensions.ts');
const { FEED_PARTITION } = require('../../src/shared/feed.ts');

const directory = path.resolve(process.env.BAGLIB_EXT_LIVE_DIR);
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);

function createMemorySettingsRepo() {
  const store = new Map();
  return {
    get(key, defaultValue) {
      return store.has(key) ? store.get(key) : defaultValue;
    },
    set(key, value) {
      store.set(key, JSON.parse(JSON.stringify(value)));
    },
    getAll() {
      return Object.fromEntries(store.entries());
    },
    delete(key) {
      return store.delete(key);
    },
  };
}

function createSampleMv3Extension(extDir) {
  fs.mkdirSync(extDir, { recursive: true });
  fs.writeFileSync(
    path.join(extDir, 'manifest.json'),
    JSON.stringify(
      {
        manifest_version: 3,
        name: 'BagLib Live Probe Extension',
        version: '1.0.0',
        description: 'Verifies 4-layer stack inside WebContentsView.',
        permissions: ['storage', 'cookies', 'declarativeNetRequest'],
        options_ui: { page: 'options.html' },
        declarative_net_request: {
          rule_resources: [{ id: 'static_rules', enabled: true, path: 'rules.json' }],
        },
        content_scripts: [
          {
            matches: ['http://127.0.0.1/*'],
            js: ['content.js'],
            css: ['content.css'],
            run_at: 'document_end',
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );

  fs.writeFileSync(
    path.join(extDir, 'rules.json'),
    JSON.stringify([
      {
        id: 1,
        priority: 1,
        action: { type: 'block' },
        condition: { urlFilter: '||mv3-blocked.example.test^', resourceTypes: ['script', 'xmlhttprequest'] },
      },
    ]),
    'utf8'
  );

  fs.writeFileSync(path.join(extDir, 'options.html'), '<!doctype html><html><body><h1>Options</h1></body></html>', 'utf8');

  fs.writeFileSync(
    path.join(extDir, 'content.css'),
    'body { background-color: rgb(230, 245, 255) !important; }\n',
    'utf8'
  );

  fs.writeFileSync(
    path.join(extDir, 'content.js'),
    `(() => {
      if (document.querySelector('[data-baglib-ext-proof]')) return;
      const badge = document.createElement('div');
      badge.setAttribute('data-baglib-ext-proof', 'active');
      badge.textContent = 'Extension Injected';
      document.body.appendChild(badge);
    })();\n`,
    'utf8'
  );
}

// Valid 1x1 PNG so fallback MV2 browser_action icon tests crx:// rendering cleanly when uBO isn't present
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function createFallbackMv2Extension(extDir) {
  fs.mkdirSync(extDir, { recursive: true });
  fs.writeFileSync(path.join(extDir, 'icon.png'), TINY_PNG);
  fs.writeFileSync(
    path.join(extDir, 'manifest.json'),
    JSON.stringify(
      {
        manifest_version: 2,
        name: 'Fallback MV2 Blocker',
        version: '1.0.0',
        background: { scripts: ['bg.js'], persistent: true },
        browser_action: { default_icon: 'icon.png', default_title: 'Fallback MV2' },
        permissions: ['tabs', 'webRequest', 'webRequestBlocking', '<all_urls>'],
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(
    path.join(extDir, 'bg.js'),
    `self.__mv2HeadersPresent = !!(chrome.webRequest && chrome.webRequest.onHeadersReceived && typeof chrome.webRequest.onHeadersReceived.addListener === 'function');
    chrome.webRequest.onBeforeRequest.addListener(
      (details) => {
        if (details && typeof details.tabId === 'number' && details.tabId >= 0 && /mv2-blocked\\.example\\.test/i.test(details.url)) {
          return { cancel: true };
        }
      },
      { urls: ['http://*/*', 'https://*/*'] },
      ['blocking']
    );\n`,
    'utf8'
  );
}

function startArticleServer() {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Article</title></head><body><h1>Test Article</h1></body></html>');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/article` });
    });
  });
}

async function loadAndWait(wc, url) {
  await new Promise((resolve, reject) => {
    const onStop = () => {
      cleanup();
      resolve();
    };
    const onFail = (_ev, code, desc) => {
      cleanup();
      reject(new Error(`Navigation failed (${code}): ${desc}`));
    };
    const cleanup = () => {
      wc.removeListener('did-stop-loading', onStop);
      wc.removeListener('did-fail-load', onFail);
    };
    wc.on('did-stop-loading', onStop);
    wc.on('did-fail-load', onFail);
    void wc.loadURL(url);
  });
  await new Promise((r) => setTimeout(r, 250));
}

app.whenReady().then(async () => {
  assert.equal(isElectronSessionIsolationPatched(process.versions.electron), true, 'Electron must be >= 44.1.1');

  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);

  const { server, url } = await startArticleServer();
  const extDir = path.join(directory, 'sample-mv3-ext');
  createSampleMv3Extension(extDir);

  // Find the user's installed uBlock Origin by its manifest name; its folder id changes on every reinstall.
  const extensionsBase = path.join(process.env.APPDATA || '', 'baglib', 'extensions');
  const realUboDir = fs.existsSync(extensionsBase)
    ? fs.readdirSync(extensionsBase).map((id) => path.join(extensionsBase, id)).find((dir) => {
        try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).name === 'uBlock Origin'; } catch { return false; }
      }) || ''
    : '';
  const usingRealUbo = Boolean(realUboDir);
  console.log(usingRealUbo ? 'Using the real uBlock Origin from ' + realUboDir : 'uBlock Origin not installed: using the fallback MV2 blocker');
  const mv2Dir = usingRealUbo ? realUboDir : path.join(directory, 'fallback-mv2-ext');
  if (!usingRealUbo) {
    createFallbackMv2Extension(mv2Dir);
  }

  let hostWin = null;
  let view = null;
  let loader = null;

  try {
    const repo = createMemorySettingsRepo();
    loader = new BrowserExtensionLoader(repo);
    const feedSession = session.fromPartition(FEED_PARTITION);

    repo.set(BROWSER_EXTENSIONS_SETTING, [
      {
        id: 'probe-mv2',
        path: mv2Dir,
        name: usingRealUbo ? 'uBlock Origin' : 'Fallback MV2 Blocker',
        version: '1.0.0',
        manifestVersion: 2,
        scope: 'feed_browser',
        hasWebRequest: true,
        enabled: true,
        addedAt: new Date().toISOString(),
      },
      {
        id: 'probe-mv3',
        path: extDir,
        name: 'BagLib Live Probe Extension',
        version: '1.0.0',
        manifestVersion: 3,
        scope: 'feed_browser',
        optionsPage: 'options.html',
        hasDeclarativeNetRequest: true,
        enabled: true,
        addedAt: new Date().toISOString(),
      },
    ]);

    // 1: Cold core startup must NOT touch defaultSession or eagerly load feed_browser extensions
    await loader.initializeCoreAppIfNeeded();
    assert.equal(session.defaultSession.extensions.getAllExtensions().length, 0, 'defaultSession must stay clean on cold startup');
    assert.equal(feedSession.extensions.getAllExtensions().length, 0, 'feedSession must remain lazy until Pre-Feed gate');
    console.log('CHECK 1/7 PASS: Cold startup keeps defaultSession clean and feedSession lazy');

    // 2: Lazy Pre-Feed Gate loads BOTH MV2 + MV3 extensions into persist:baglib-feed + DNR ruleset
    await loader.ensureFeedExtensionsReady();
    assert.equal(feedSession.extensions.getAllExtensions().length, 2, 'persist:baglib-feed must load both MV2 and MV3 extensions');
    assert.equal(session.defaultSession.extensions.getAllExtensions().length, 0, 'defaultSession must still stay clean');
    assert.deepEqual(dnrRuleEngine.evaluateBeforeRequest('https://mv3-blocked.example.test/ad.js', 'script'), { cancel: true });
    assert.equal(dnrRuleEngine.evaluateBeforeRequest('http://127.0.0.1:8080/api/v1/info', 'xmlhttprequest'), null);
    console.log('CHECK 2/7 PASS: Pre-Feed gate loaded MV2 + MV3 extensions + DNR (skipping 127.0.0.1)');

    // Off-screen host window matching feed-browser.ts WebContentsView configuration
    hostWin = new BrowserWindow({
      width: 900,
      height: 700,
      x: -20000,
      y: -20000,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });

    view = new WebContentsView({
      webPreferences: {
        partition: FEED_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    hostWin.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 900, height: 700 });

    const wc = view.webContents;
    loader.registerBrowserTab(wc, hostWin);
    loader.selectBrowserTab(wc);

    // Wait briefly so uBO's filter engine finishes initializing
    if (usingRealUbo) {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 300));
        const liveBg = webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html'));
        if (liveBg) {
          const ready = await liveBg.executeJavaScript('typeof µBlock !== "undefined" ? !!µBlock.readyToFilter : false').catch(() => false);
          if (ready) break;
        }
      }
    } else {
      await new Promise((r) => setTimeout(r, 400));
    }

    // 3: Verify background page APIs + guardIpc allowing extension tabs.query + browser === chrome + crx:// icon
    const mv2Status = loader.list().find((item) => item.id === 'probe-mv2');
    assert.ok(mv2Status?.loadedExtensionId, 'MV2 extension must have loadedExtensionId');
    const bgWc = webContents
      .getAllWebContents()
      .find((w) => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes(mv2Status.loadedExtensionId));
    assert.ok(bgWc, 'MV2 backgroundPage must be active');

    const bgDiag = await bgWc.executeJavaScript(
      `new Promise((resolve) => {
        chrome.tabs.query({}, (tabs) => {
          resolve({
            browserEqualsChrome: self.browser === self.chrome,
            hasOnHeadersReceived: !!(chrome.webRequest && chrome.webRequest.onHeadersReceived && typeof chrome.webRequest.onHeadersReceived.addListener === 'function'),
            tabCount: Array.isArray(tabs) ? tabs.length : -1,
            hasTargetTab: Array.isArray(tabs) && tabs.some((t) => t.id === ${wc.id}),
            lastError: chrome.runtime && chrome.runtime.lastError ? chrome.runtime.lastError.message : null
          });
        });
      })`,
      true
    );
    assert.equal(bgDiag.browserEqualsChrome, true, 'globalThis.browser must equal globalThis.chrome in main world');
    assert.equal(bgDiag.hasOnHeadersReceived, true, 'native chrome.webRequest.onHeadersReceived must remain intact');
    assert.equal(bgDiag.lastError, null, 'tabs.query must succeed under guardIpc');
    assert.equal(bgDiag.hasTargetTab, true, 'tabs.query must expose registered WebContentsView tab');
    assert.equal(refusedExtensionCalls.length, 0, `guardIpc must not refuse extension runtime IPC: ${refusedExtensionCalls.join('; ')}`);

    const iconRes = await session.defaultSession.fetch(
      `crx://extension-icon/${mv2Status.loadedExtensionId}/32/2?partition=${encodeURIComponent(FEED_PARTITION)}`
    );
    assert.equal(iconRes.status, 200, 'crx:// icon request must return HTTP 200');
    assert.equal(iconRes.headers.get('content-type'), 'image/png', 'crx:// icon must return PNG image');
    console.log(
      `CHECK 3/7 PASS: ${usingRealUbo ? 'Real uBlock Origin' : 'Fallback MV2'} APIs, tabs.query through guardIpc, and crx:// icon (200 PNG) verified`
    );

    // 4: Verify BOTH MV3 (content script + CSS + DNR) AND MV2/uBO blocking work together in WebContentsView!
    await loadAndWait(wc, url);
    const mv2TargetUrl = usingRealUbo
      ? 'https://stats.g.doubleclick.net/dc.js'
      : 'https://mv2-blocked.example.test/ad.js';
    const mv2HardCancelUrl = usingRealUbo
      ? 'https://adservice.google.com/adsid/integrator.js'
      : null;
    const combinedProbe = await wc.executeJavaScript(
      `(async () => {
        const probeFetch = async (targetUrl) => {
          const ac = new AbortController();
          const timer = setTimeout(() => ac.abort('timeout'), 3000);
          try {
            const res = await fetch(targetUrl, { signal: ac.signal, cache: 'no-store' });
            clearTimeout(timer);
            // uBlock's $xhr,redirect=noop.txt neuters doubleclick.net requests to a local data: URI (never contacting the tracker).
            if (typeof res.url === 'string' && res.url.startsWith('data:')) {
              return 'blocked:redirected-data';
            }
            return 'allowed:' + res.status;
          } catch (err) {
            clearTimeout(timer);
            return 'blocked:' + (err && err.message ? err.message : String(err));
          }
        };
        return {
          text: document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null,
          bg: getComputedStyle(document.body).backgroundColor,
          mv3Blocked: await probeFetch('https://mv3-blocked.example.test/script.js'),
          mv2Blocked: await probeFetch(${JSON.stringify(mv2TargetUrl)}),
          mv2HardCanceled: ${mv2HardCancelUrl ? `await probeFetch(${JSON.stringify(mv2HardCancelUrl)})` : 'null'},
        };
      })()`,
      true
    );
    // What uBlock says about itself, for the report when it does not block.
    { const bg = require('electron').webContents.getAllWebContents().find(c => c.getType() === 'backgroundPage');
      console.log('UBO-STATE', JSON.stringify(bg ? await bg.executeJavaScript(`(async () => { const u = self.µBlock || self.ubo || null; return { vapi: typeof vAPI, ubo: !!u, ready: u && u.readyToFilter, lists: u && Object.keys(u.availableFilterLists || {}).filter(k => u.availableFilterLists[k].off !== true).length, count: u && u.staticNetFilteringEngine && u.staticNetFilteringEngine.getFilterCount && u.staticNetFilteringEngine.getFilterCount(), hidden: u && u.userSettings && u.userSettings.advancedUserEnabled, netWhitelist: u && u.netWhitelist ? [...(u.netWhitelist.keys ? u.netWhitelist.keys() : [])].slice(0,10) : null, keys: Object.keys(self).filter(k => /ublock|µ|vapi/i.test(k)) }; })()`, true).catch(e => 'err ' + e.message) : 'no bg')); }
    // A fresh profile's uBlock loads its filter lists for a few seconds after start: ask again until then.
    for (let tries = 0; usingRealUbo && (!/^blocked:/.test(combinedProbe.mv2Blocked) || !/^blocked:/.test(combinedProbe.mv2HardCanceled || '')) && tries < 20; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (!/^blocked:/.test(combinedProbe.mv2Blocked)) {
        combinedProbe.mv2Blocked = await wc.executeJavaScript(
          `fetch(${JSON.stringify(mv2TargetUrl)}, { cache: 'no-store' }).then(r => (typeof r.url === 'string' && r.url.startsWith('data:')) ? 'blocked:redirected-data' : 'allowed:' + r.status, e => 'blocked:' + (e && e.message || e))`,
          true
        );
      }
      if (mv2HardCancelUrl && !/^blocked:/.test(combinedProbe.mv2HardCanceled || '')) {
        combinedProbe.mv2HardCanceled = await wc.executeJavaScript(
          `fetch(${JSON.stringify(mv2HardCancelUrl)}, { cache: 'no-store' }).then(r => (typeof r.url === 'string' && r.url.startsWith('data:')) ? 'blocked:redirected-data' : 'allowed:' + r.status, e => 'blocked:' + (e && e.message || e))`,
          true
        );
      }
    }
    assert.equal(combinedProbe.text, 'Extension Injected', 'MV3 content script must inject DOM element');
    assert.equal(combinedProbe.bg, 'rgb(230, 245, 255)', 'MV3 content CSS must style page');
    assert.match(combinedProbe.mv3Blocked, /^blocked:/, `MV3 DNR must block alongside MV2 (${combinedProbe.mv3Blocked})`);
    assert.match(
      combinedProbe.mv2Blocked,
      /^blocked:/,
      `${usingRealUbo ? 'uBlock Origin' : 'MV2 webRequest'} must block alongside MV3 DNR (${combinedProbe.mv2Blocked})`
    );
    if (mv2HardCancelUrl) {
      assert.match(
        combinedProbe.mv2HardCanceled,
        /^blocked:(?!redirected-data)/,
        `uBlock Origin must hard-cancel non-redirected tracker requests (${combinedProbe.mv2HardCanceled})`
      );
    }
    console.log('CHECK 4/7 PASS: MV3 DNR + content script/CSS AND MV2/uBlock Origin blocked simultaneously inside WebContentsView');

    // 5: Whole-App opt-in loads into defaultSession and reverting unloads from defaultSession
    const toWholeApp = await loader.setScope('probe-mv3', 'whole_app');
    assert.equal(toWholeApp.ok, true);
    assert.equal(session.defaultSession.extensions.getAllExtensions().length, 1, 'whole_app must load into defaultSession');

    const backToFeed = await loader.setScope('probe-mv3', 'feed_browser');
    assert.equal(backToFeed.ok, true);
    assert.equal(session.defaultSession.extensions.getAllExtensions().length, 0, 'reverting must unload from defaultSession');
    assert.equal(feedSession.extensions.getAllExtensions().length, 2, 'feedSession must retain both extensions');
    console.log('CHECK 5/7 PASS: Whole-App opt-in and revert cleanly isolate/unload defaultSession');

    // 6: Disable MV3 and reload -> MV3 must not inject while MV2 stays loaded
    const disabled = await loader.setEnabled('probe-mv3', false);
    assert.equal(disabled.ok, true);
    assert.equal(feedSession.extensions.getAllExtensions().length, 1, 'only MV2 should remain in feedSession when MV3 disabled');
    await loadAndWait(wc, url);
    const disabledProbe = await wc.executeJavaScript(
      `document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null`,
      true
    );
    assert.equal(disabledProbe, null, 'disabled MV3 extension must not run');
    console.log('CHECK 6/7 PASS: Disabling unloads extension cleanly without disturbing peer extensions');

    // 7: Re-enable MV3 and reload -> MV3 injects again alongside MV2
    const enabled = await loader.setEnabled('probe-mv3', true);
    assert.equal(enabled.ok, true);
    assert.equal(feedSession.extensions.getAllExtensions().length, 2, 'both extensions must be loaded after re-enable');
    await loadAndWait(wc, url);
    const reenabledProbe = await wc.executeJavaScript(
      `document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null`,
      true
    );
    assert.equal(reenabledProbe, 'Extension Injected', 're-enabled MV3 extension must inject again');
    assert.equal(refusedExtensionCalls.length, 0, 'zero guardIpc refusals across entire lifecycle');
    console.log('CHECK 7/7 PASS: Re-enabling restores MV3 extension alongside MV2/uBlock Origin');
  } finally {
    try {
      if (view && !view.webContents.isDestroyed()) {
        loader?.unregisterBrowserTab?.(view.webContents);
        view.webContents.close();
      }
      if (hostWin && !hostWin.isDestroyed()) hostWin.destroy();
    } catch {}
    server.close();
    app.exit(0);
  }
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
