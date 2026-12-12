// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY470_DIR);
const evidence = process.env.BAGLIB_KEY470_EVIDENCE;
const phase = process.env.BAGLIB_KEY470_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  const outside = [];
  win.webContents.on('console-message', (_event, level, message, _line, source) => { if (level >= 3 && !/youtube/u.test(message + source) && !/ERR_BLOCKED_BY_CLIENT/u.test(message)) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const host = new URL(details.url).hostname;
    const local = ['localhost', '127.0.0.1'].includes(host);
    if (!local) outside.push(host);
    callback({ cancel: !local });
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 700)')); };
  const shot = async name => { await pause(900); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const fits = async label => assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('[data-feature-notice]')].every(e => { const r = e.getBoundingClientRect(); return !r.width || (r.left >= -1 && r.right <= innerWidth + 1); })"), true, label);
  const open = item => evaluate(`document.querySelector('[data-nav-item=${item}]').click()`);
  const list = () => evaluate("window.electronAPI.features.list('en')");
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const load = async lang => {
    win.setContentSize(1280, 900);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=quran]')`);
    await pause(700);
  };
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    if (phase === 'removed') {
      assert.equal((await list()).find(item => item.id === 'researchEditor').installed, false);
      assert.equal(fs.existsSync(path.join(directory, 'features', 'research-editor')), false);
      assert.equal(await evaluate('window.electronAPI.researchEditor.available()'), false);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ passed: 'removed' }));
      app.exit(0);
      return;
    }
    if (phase === 'restart') {
      const editor = (await list()).find(item => item.id === 'researchEditor');
      assert.deepEqual([editor.installed, editor.restart, editor.removable], [true, false, true]);
      assert.equal(await evaluate('window.electronAPI.researchEditor.available()'), true);
      assert.equal((await evaluate('window.electronAPI.sources.feed()')).serial, 7, 'the signed file was kept');
      await evaluate("window.electronAPI.features.remove('researchEditor')");
      const after = (await list()).find(item => item.id === 'researchEditor');
      assert.ok(!after.installed || after.removing, 'removed, or marked for the next start');
      console.log(JSON.stringify({ passed: 'restart', removing: after.removing }));
      app.exit(0);
      return;
    }
    assert.equal((await list()).filter(item => item.installed).length, 0);
    const before = await evaluate('window.electronAPI.sources.feed()');
    assert.deepEqual([before.configured, before.automatic, before.serial], [true, true, 0]);
    for (const lang of ['ar', 'en']) {
      await load(lang);
      // Data parts: the real sample is there, and the part that is not offered says so.
      for (const [item, id, sample] of [['quran', 'quran', 'Especially Merciful'], ['sunnah', 'sunnah', 'intentions'], ['bayan', 'poetry', 'امرؤ القيس']]) {
        await open(item);
        await until(`(document.querySelector('[data-feature-preview=${id}]')?.innerText || '').includes('${sample}')`, id + ' preview', 400);
        assert.equal(await evaluate(`document.querySelector('[data-feature-notice=${id}] [data-feature-get]').disabled`), true);
        assert.equal(await evaluate(`!!document.querySelector('[data-feature-notice=${id}] [data-feature-not-offered]')`), true);
        await fits(lang + ' ' + id);
        await shot(`feature-${id}-${lang}`);
        win.setContentSize(480, 900);
        await pause(500);
        await fits(lang + ' narrow ' + id);
        if (id === 'quran') await shot(`feature-${id}-narrow-${lang}`);
        win.setContentSize(1280, 900);
      }
      // The links file: checked on demand, then the editor is offered and the book-site links are new.
      await evaluate("window.dispatchEvent(new CustomEvent('baglib:open-settings'))").catch(() => {});
      const state = await evaluate('window.electronAPI.sources.checkFeed()');
      assert.deepEqual([state.serial, state.failed], [7, false]);
      assert.deepEqual((await evaluate('window.electronAPI.sources.get()')).file.sources.libgen, ['https://libgen-new.example']);
      // Settings: every part with its state, in the app's own dialog.
      await load(lang);
      await evaluate("document.querySelector('[data-open-settings], [data-nav-settings], [data-nav-item=settings]')?.click()");
      await until("!!document.querySelector('[data-setting-id=features], [data-setting=features], [data-settings-entry=features]')", 'settings entry');
      await evaluate("(document.querySelector('[data-setting-id=features] button, [data-setting=features] button, [data-settings-entry=features] button') || document.querySelector('[data-setting-id=features], [data-setting=features], [data-settings-entry=features]')).click()");
      await until("document.querySelectorAll('[data-features-settings] [data-feature-controls]').length === 7", 'seven parts');
      assert.equal(await evaluate("document.querySelector('[data-feature-controls=researchEditor] [data-feature-get]').disabled"), false);
      await evaluate("document.querySelector('[data-source-feed]').scrollIntoView({ block: 'end' })");
      assert.match(await evaluate("document.querySelector('[data-source-feed-state]').innerText"), /7/u);
      await shot(`feature-settings-${lang}`);
      await evaluate("document.querySelector('[data-source-feed-auto]').click()");
      await until("window.electronAPI.sources.feed().then(s => s.automatic === false)");
      await evaluate("window.electronAPI.sources.setFeedAutomatic(true)");
      // Tools: the page says what is missing and offers the video; YouTube is asked only after a press.
      await load(lang);
      await open('library');
      await pause(1500);
      await evaluate("document.querySelector('[data-library-dialog=more-menu]').click()");
      await pause(500);
      await evaluate("[...document.querySelectorAll('[role=menuitem], button')].find(b => /PDF/.test(b.textContent) && b.getAttribute('role') === 'menuitem')?.click()");
      await pause(1500);
      if (await evaluate("!!document.querySelector('[data-pdf-tools-hub]')")) {
        await until("!!document.querySelector('[data-feature-notice=pdfTools]') && !!document.querySelector('[data-feature-notice=ocr]')", 'pdf notices');
        assert.ok(!outside.some(host => /youtube/u.test(host)));
        await evaluate("document.querySelector('[data-feature-notice=pdfTools] [data-feature-play]').click()");
        await until("/youtube-nocookie\\.com\\/embed\\/dQw4w9WgXcQ/.test(document.querySelector('[data-feature-video]')?.src || '')");
        await shot(`feature-pdf-${lang}`);
        outside.length = 0;
      } else throw Error('PDF hub not reached');
    }
    // Install a real part, with progress, from the editor's own page.
    await load('en');
    await open('notes-editor');
    await until("!!document.querySelector('[data-feature-notice=researchEditor] [data-feature-get]:not(:disabled)')", 'editor page');
    await shot('feature-editor-en');
    await evaluate("document.querySelector('[data-feature-notice=researchEditor] [data-feature-get]').click()");
    await until("!!document.querySelector('[data-feature-notice=researchEditor] [data-feature-restart]')", 'installed', 400);
    await shot('feature-editor-installed-en');
    assert.ok(fs.existsSync(path.join(directory, 'features', 'research-editor', 'index.html')));
    assert.deepEqual(errors, []);
    assert.deepEqual([...new Set(outside)], []);
    console.log(JSON.stringify({ passed: 'first' }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('feature-failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
