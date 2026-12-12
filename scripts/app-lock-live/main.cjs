// See run.mjs. Windows Hello is never called: it is made unavailable here, so no system prompt can appear.
const { app } = require('electron');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const realExecFile = childProcess.execFile;
childProcess.execFile = function (file, ...rest) {
  if (/powershell/i.test(String(file))) { const callback = rest.find(value => typeof value === 'function'); setImmediate(() => callback?.(null, '{"available":false,"status":"DeviceNotPresent"}', '')); return { kill() {}, on() {}, once() {} }; }
  return realExecFile.call(this, file, ...rest);
};
const directory = path.resolve(process.env.BAGLIB_KEY500_DIR);
const evidence = process.env.BAGLIB_KEY500_EVIDENCE;
const phase = process.env.BAGLIB_KEY500_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const PIN = '2468';
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-400)')); };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
  };
  const key = (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); };
  const locked = () => until("!!document.querySelector('[data-app-lock]')", 'the lock');
  const open = async pin => {
    await until("!!document.querySelector('[data-app-lock] input')", 'PIN field');
    await evaluate(`(() => { const e = document.querySelector('[data-app-lock] input'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${pin}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await pause(100);
    win.webContents.focus(); key('Enter');
  };
  const refused = code => evaluate(`${code}.then(() => 'done', error => error.message)`);
  /** What lies behind cannot be reached by mouse, focus or keys, in this view. */
  const closed = async label => {
    const facts = await evaluate(`(() => {
      const points = []; for (let x = 5; x < innerWidth; x += 60) for (let y = 5; y < innerHeight; y += 40) points.push([x, y]);
      const through = points.filter(([x, y]) => !document.elementFromPoint(x, y)?.closest('[data-app-lock]')).length;
      const behind = [...document.querySelectorAll('button, a, input')].find(e => !e.closest('[data-app-lock]') && e.getClientRects().length);
      behind?.focus();
      return { through, focused: document.activeElement === behind, inert: [...document.body.children].filter(e => !e.inert && !e.matches('[data-app-lock], script, style, link, next-route-announcer, nextjs-portal')).map(e => e.tagName) };
    })()`);
    assert.deepEqual([facts.through, facts.focused, facts.inert], [0, false, []], label);
    const before = await evaluate('document.body.children.length');
    win.webContents.focus();
    for (const [code, modifiers] of [['k', ['control']], ['t', ['control']], ['f', ['control']], ['Escape', []], ['F11', []]]) key(code, modifiers);
    await pause(400);
    assert.equal(await evaluate('document.body.children.length'), before, label + ' shortcuts');
    assert.equal(await evaluate("!!document.querySelector('[data-app-lock]')"), true, label + ' still locked');
  };
  (async () => {
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.appLock && !!document.querySelector("[data-app-shell]")');
    if (phase === 'set') {
      assert.match(await refused("window.electronAPI.appLock.setLockConfig({ enabled: true })"), /no-way-to-open/u);
      await evaluate(`window.electronAPI.appLock.setMasterPin('${PIN}')`);
      await evaluate('window.electronAPI.appLock.setLockConfig({ enabled: true, lockTimeoutMinutes: 15 })');
      assert.equal(await evaluate("'unlock' in window.electronAPI.appLock"), false, 'no way to unlock without the PIN');
      for (const lang of ['ar', 'en']) {
        await load(lang);
        for (const view of ['home', 'library', 'quran', 'settings']) {
          await evaluate(`document.querySelector('[data-nav-item=${view}]')?.click()`);
          await pause(1200);
          await evaluate("window.electronAPI.appLock.lock('manual')");
          await locked(); await pause(600);
          if (view === 'home' || view === 'library') await shot(`lock-${lang}-${view}`);
          await closed(`${lang} ${view}`);
          for (const call of ["window.electronAPI.appLock.setLockConfig({ enabled: false })", "window.electronAPI.appLock.clearMasterPin()", "window.electronAPI.appLock.setMasterPin('0000')"]) assert.match(await refused(call), /locked/u, call);
          await open(PIN);
          await until("!document.querySelector('[data-app-lock]')", 'opens with the PIN');
          assert.deepEqual(await evaluate("[...document.body.children].filter(e => e.inert).length"), 0, 'everything works again');
        }
      }
      // The message for a wrong PIN, and the wait after five.
      await evaluate("window.electronAPI.appLock.lock('manual')"); await locked();
      for (let i = 0; i < 5; i++) { await open('1111'); await pause(500); }
      await until("/Too many wrong tries/.test(document.querySelector('[data-app-lock]').innerText)", 'the wait is said');
      await shot('lock-wait');
      await open(PIN); await pause(800);
      assert.equal(await evaluate("!!document.querySelector('[data-app-lock]')"), true, 'not during the wait');
    } else {
      await locked();
      const ready = Date.now();
      await load('en');
      await locked();
      await closed('at the start');
      assert.ok(Date.now() - ready < 20000);
    }
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
