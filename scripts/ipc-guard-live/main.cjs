// See run.mjs. Links are never opened in the real browser: shell.openExternal is replaced.
const { app, shell, BrowserWindow } = require('electron');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY501_DIR);
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const opened = [];
shell.openExternal = async url => { opened.push(url); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const refusedChannels = [];
const warn = console.warn;
console.warn = (...values) => { if (String(values[0]).includes('Refused a call')) refusedChannels.push(values[1]); warn(...values); };
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code) => { for (let i = 0; i < 300; i++) { try { if (await evaluate(code)) return; } catch {} await pause(100); } throw Error('Timeout: ' + label); };
  (async () => {
    const server = http.createServer((_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>other</title><h1>Another site</h1>'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const other = `http://127.0.0.1:${server.address().port}/`;
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    for (const lang of ['ar', 'en']) {
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      for (const view of ['home', 'library', 'quran', 'settings']) { await evaluate(`document.querySelector('[data-nav-item=${view}]')?.click()`); await pause(1500); }
      assert.deepEqual(refusedChannels, [], 'nothing of BagLib is refused');
      // A link, a script and a form cannot put another page where the app is.
      for (const go of [`location.href = '${other}'`, `(() => { const a = document.createElement('a'); a.href = '${other}?a'; document.body.append(a); a.click(); })()`, `(() => { const f = document.createElement('form'); f.action = '${other}'; document.body.append(f); f.submit(); })()`]) {
        await evaluate(go); await pause(500);
        assert.ok(win.webContents.getURL().startsWith('http://localhost:3000'), go);
      }
      await evaluate("location.href = 'file:///C:/Windows/win.ini'").catch(() => {}); await pause(400);
      assert.ok(win.webContents.getURL().startsWith('http://localhost:3000'));
      // A save sent while the page closes still arrives, and a reload is a page of its own.
      await evaluate(`addEventListener('pagehide', () => window.electronAPI.settings.set('key501.${lang}', 'kept'))`);
      win.webContents.reload(); await pause(1500);
      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      assert.equal(await evaluate(`window.electronAPI.settings.get('key501.${lang}')`), 'kept');
    }
    // The small windows work, and keep their pages too.
    const before = new Set(BrowserWindow.getAllWindows());
    await evaluate('window.electronAPI.planner.toggleMiniWindow()');
    await pause(4000);
    const small = BrowserWindow.getAllWindows().find(value => !before.has(value));
    assert.ok(small, 'planner window');
    await small.webContents.executeJavaScript(`location.href = '${other}'; 0`).catch(() => {}); await pause(500);
    assert.ok(small.webContents.getURL().includes('widget=planner'));
    assert.deepEqual(refusedChannels, [], 'small windows are not refused');
    small.destroy();
    assert.deepEqual([...new Set(opened)].sort(), [other, other + '?', other + '?a'].sort(), 'web links open in the browser');
    // If another page were shown all the same, its calls are refused, old handlers and new.
    await win.loadURL(other);
    const calls = ['settings.getAll()', "settings.set('x', 1)", 'getAllBooks()', 'studyInsights.summary()', 'appLock.getLockState()'];
    for (const call of calls) assert.match(String(await evaluate(`window.electronAPI.${call}.then(() => 'done', error => error.message)`)), /invalid-request/u, call);
    console.log('refused', JSON.stringify(refusedChannels));
    server.close();
    app.exit(0);
  })().catch(error => { console.error(error, refusedChannels, opened); app.exit(1); });
});
require('../../dist/main/index.js');
