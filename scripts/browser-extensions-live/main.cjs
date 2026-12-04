require('tsx/cjs');

const { app, BrowserWindow, WebContentsView, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { BrowserExtensionService } = require('../../src/main/services/extensions/browser-extension.service.ts');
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

function createSampleExtension(extDir) {
  fs.mkdirSync(extDir, { recursive: true });
  fs.writeFileSync(
    path.join(extDir, 'manifest.json'),
    JSON.stringify(
      {
        manifest_version: 3,
        name: 'BagLib Live Probe Extension',
        version: '1.0.0',
        description: 'Verifies content script and CSS injection inside WebContentsView.',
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
  await new Promise((r) => setTimeout(r, 200));
}

app.whenReady().then(async () => {
  const { server, url } = await startArticleServer();
  const extDir = path.join(directory, 'sample-mv3-ext');
  createSampleExtension(extDir);

  let hostWin = null;
  let view = null;

  try {
    const repo = createMemorySettingsRepo();
    const service = new BrowserExtensionService(repo);
    const feedSession = session.fromPartition(FEED_PARTITION);

    service.attachToSession(feedSession);
    await service.loadAllEnabled();

    const added = await service.addFromPath(extDir);
    assert.equal(added.ok, true, 'addFromPath must succeed');
    assert.equal(added.data.loaded, true, 'extension must report loaded');

    // 1 & 2: Verify defaultSession stays clean and feedSession has exactly 1 copy
    assert.equal(session.defaultSession.getAllExtensions().length, 0, 'defaultSession must stay clean');
    assert.equal(feedSession.getAllExtensions().length, 1, 'persist:baglib-feed must load extension once');
    console.log('CHECK 1/5 PASS: defaultSession clean, persist:baglib-feed has 1 extension');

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

    // 3: Verify content script + CSS run in integrated WebContentsView
    await loadAndWait(wc, url);
    const activeProbe = await wc.executeJavaScript(
      `({
        text: document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null,
        bg: getComputedStyle(document.body).backgroundColor
      })`,
      true
    );
    assert.equal(activeProbe.text, 'Extension Injected', 'content script must inject DOM element');
    assert.equal(activeProbe.bg, 'rgb(230, 245, 255)', 'content CSS must style page');
    console.log('CHECK 2/5 & 3/5 PASS: content script + CSS executed inside integrated WebContentsView');

    // 4: Disable and reload -> extension must not inject
    const disabled = await service.setEnabled(added.data.id, false);
    assert.equal(disabled.ok, true);
    assert.equal(feedSession.getAllExtensions().length, 0, 'extension must unload on disable');
    await loadAndWait(wc, url);
    const disabledProbe = await wc.executeJavaScript(
      `document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null`,
      true
    );
    assert.equal(disabledProbe, null, 'disabled extension must not run');
    console.log('CHECK 4/5 PASS: disabling unloads extension cleanly');

    // 5: Re-enable and reload -> extension injects again
    const enabled = await service.setEnabled(added.data.id, true);
    assert.equal(enabled.ok, true);
    assert.equal(feedSession.getAllExtensions().length, 1, 'extension must reload on enable');
    await loadAndWait(wc, url);
    const reenabledProbe = await wc.executeJavaScript(
      `document.querySelector('[data-baglib-ext-proof="active"]')?.textContent || null`,
      true
    );
    assert.equal(reenabledProbe, 'Extension Injected', 're-enabled extension must inject again');
    console.log('CHECK 5/5 PASS: re-enabling restores extension injection in integrated WebContentsView');
  } finally {
    try {
      if (view && !view.webContents.isDestroyed()) view.webContents.close();
      if (hostWin && !hostWin.isDestroyed()) hostWin.destroy();
    } catch {}
    server.close();
    app.exit(0);
  }
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
