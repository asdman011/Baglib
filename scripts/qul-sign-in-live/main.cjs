// See run.mjs. QUL is simulated inside the throwaway profile's own session.
const { app, session, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY488_DIR);
const evidence = process.env.BAGLIB_KEY488_EVIDENCE;
const phase = process.env.BAGLIB_KEY488_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const COOKIE = { url: 'https://qul.tarteel.ai', name: 'remember_user_token', value: 'simulated' };
app.whenReady().then(() => {
  const qul = session.fromPartition('persist:baglib-qul');
  qul.protocol.handle('https', async request => {
    const url = new URL(request.url);
    const signedIn = (await qul.cookies.get({ url: COOKIE.url, name: COOKIE.name })).length > 0;
    const page = body => new Response('<!doctype html><title>QUL</title>' + body, { headers: { 'content-type': 'text/html' } });
    if (url.pathname === '/users/sign_in') return page('<form action="/users/sign_in"></form>');
    return page(signedIn ? '<a href="/resources">Resources</a>' : '<a href="/users/sign_in">Login</a>');
  });
});
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code) => { for (let i = 0; i < 120; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-800)')); };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const state = async () => { const result = await evaluate('window.electronAPI.quran.signInState()'); assert.equal(result.ok, true); return result.data; };
  (async () => {
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    if (phase === 'sign-in') {
      assert.equal(await state(), false, 'no sign-in on a new profile');
      await evaluate('window.electronAPI.quran.signIn()');
      let child;
      for (let i = 0; i < 50 && !child; i++) { child = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().includes('/users/sign_in')); await pause(100); }
      assert.ok(child, 'sign-in window');
      await session.fromPartition('persist:baglib-qul').cookies.set({ ...COOKIE, expirationDate: Date.now() / 1000 + 86400 });
      child.loadURL('https://qul.tarteel.ai/').catch(() => {});
      for (let i = 0; i < 50 && !child.isDestroyed(); i++) await pause(100);
      assert.equal(child.isDestroyed(), true, 'the window closes after signing in');
      assert.equal(await state(), true);
      await session.fromPartition('persist:baglib-qul').cookies.flushStore();
    } else {
      assert.equal(await state(), true, 'still signed in after a restart');
      for (const lang of ['ar', 'en']) {
        win.setContentSize(1280, 900);
        await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
        await win.loadURL('http://localhost:3000');
        await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
        await evaluate("document.querySelector('[data-nav-item=quran]').click()");
        await until("!!document.querySelector('[data-quran-reader]')", 'reader');
        const label = lang === 'ar' ? 'موارد القرآن' : 'Quran Resources';
        await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim().toLowerCase() === ${JSON.stringify(label.toLowerCase())})?.click()`);
        await until("!!document.querySelector('[data-qul-signed-in]')", 'signed-in label');
        await evaluate("document.querySelector('[data-qul-signed-in]').scrollIntoView({ block: 'center' })");
        await shot('signed-in-' + lang);
      }
      await evaluate("document.querySelector('[data-qul-signed-in] button').click()");
      await until("!document.querySelector('[data-qul-signed-in]')", 'signed out');
      assert.equal(await state(), false);
      await shot('signed-out-en');
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ phase, passed: true }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
