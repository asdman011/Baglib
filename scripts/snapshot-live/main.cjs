// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const directory = path.resolve(process.env.BAGLIB_KEY497_DIR);
const evidence = process.env.BAGLIB_KEY497_EVIDENCE;
const phase = process.env.BAGLIB_KEY497_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-600)')); };
  const shot = async name => { await pause(500); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  // How long the app itself does not answer.
  let last = performance.now(), worst = 0;
  setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last - 20); last = now; }, 20);
  const measured = async action => { worst = 0; last = performance.now(); const at = Date.now(); const value = await action(); await pause(60); return { value, ms: Date.now() - at, worst: Math.round(worst) }; };
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
  };
  (async () => {
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.cloudSync && !!document.querySelector("[data-app-shell]")');
    const file = path.join(directory, 'data', 'baglib.db');
    if (phase === 'make') {
      const db = new Database(file);
      db.pragma('busy_timeout = 5000');
      const put = db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)");
      db.transaction(() => { for (let i = 0; i < 1500; i++) put.run('filler.' + i, JSON.stringify(Array.from({ length: 8000 }, (_, n) => ((n * 7919 + i * 104729) % 1000003).toString(36)).join(' '))); put.run('private.token', '"keep-me-here"'); })();
      db.exec("INSERT INTO work (id, title) VALUES ('w1', 'كتاب قبل اللقطة'); INSERT INTO knowledge (id, work_id, knowledge_type, location) VALUES ('n1','w1','note','1'), ('h1','w1','highlight','1')");
      db.close();
      const made = await measured(() => evaluate("window.electronAPI.cloudSync.createSnapshot('لقطة Live')"));
      console.log('create', fs.statSync(file).size, made.ms, 'worst', made.worst, JSON.stringify(made.value).slice(0, 400));
      assert.equal(made.value.success, true);
      assert.equal(made.value.data.stats.annotationsCount, 2);
      assert.ok(made.worst < 400, 'the app kept answering: ' + made.worst);
      const listed = await measured(() => evaluate('window.electronAPI.cloudSync.listSnapshots()'));
      console.log('list', listed.ms, listed.worst);
      assert.equal(listed.value.length, 1);
      const change = new Database(file); change.pragma('busy_timeout = 5000'); change.exec("UPDATE work SET title = 'بعد اللقطة' WHERE id = 'w1'"); change.close();
      const restored = await measured(() => evaluate(`window.electronAPI.cloudSync.restoreSnapshot(${JSON.stringify(made.value.data.fileName)})`));
      console.log('restore', restored.ms, 'worst', restored.worst, JSON.stringify(restored.value));
      assert.equal(restored.value.success, true);
      assert.ok(restored.worst < 400, 'the app kept answering: ' + restored.worst);
      assert.ok((await evaluate('window.electronAPI.getAllBooks()')).some(book => book.title === 'بعد اللقطة'), 'the library in use still answers');
    } else {
      const books = await evaluate('window.electronAPI.getAllBooks()');
      assert.ok(books.some(book => book.title === 'كتاب قبل اللقطة'), 'the restored library is in use after the restart');
      const db = new Database(file, { readonly: true });
      assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='private.token'").get().value, '"keep-me-here"');
      db.close();
    }
    for (const lang of ['ar', 'en']) {
      await load(lang);
      await until("!!document.querySelector('[data-nav-item=settings]') && !document.querySelector('[data-splash-brand]')");
      await pause(500);
      await evaluate("document.querySelector('[data-nav-item=settings]').click()");
      await until("!!document.querySelector('[data-settings-entry=sync]')", 'settings');
      await evaluate("(() => { const e = document.querySelector('[data-settings-entry=sync]'); const d = e.closest('details'); if (d) d.open = true; e.click(); })()");
      const tab = lang === 'ar' ? 'لقطات النظام والاستعادة الآمنة' : 'Snapshots & Safe Rollback';
      const found = await until(`(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.includes(${JSON.stringify(tab)})); b?.click(); return !!b; })()`, 'snapshots tab');
      await pause(1200);
      await shot(`${phase}-${lang}`);
      const state = await evaluate("({ pending: document.querySelector('[data-pending-library]')?.textContent ?? null, text: document.querySelector('[role=dialog]')?.innerText.slice(0, 900) ?? null })");
      console.log(lang, found, JSON.stringify(state).slice(0, 1200));
      if (found && phase === 'make') assert.ok(state.pending, 'says the library waits for a restart');
    }
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure-' + phase); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
