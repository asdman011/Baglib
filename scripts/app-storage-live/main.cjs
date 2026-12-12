// Live check (KEY-623): Settings > Space and storage on a throwaway profile under .baglib-data/ (windows off-screen).
// One run per language goes through three starts of BagLib, because a move restarts it:
//   ui    - page shows sizes; a 5 GB limit is passed (a 5.2 GB placeholder file) -> warning + notification;
//           browser caches cleared; data moved to an empty folder (BagLib restarts and copies)
//   after - BagLib runs from the new folder, the real books are still there, the old folder is removed;
//           then moved back to the standard place
//   back  - BagLib runs from the standard place again with the books, the other folder is removed
// Each start appends CHECK lines to <evidence>/log-<lang>.txt and the last one writes result-<lang>.json.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const target = path.resolve(process.env.BAGLIB_LIVE_TARGET);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const realFiles = JSON.parse(process.env.BAGLIB_LIVE_FILES || '[]');
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
assert.equal(path.dirname(target), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const stateFile = path.join(evidence, `state-${lang}.json`);
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { phase: 'ui', results: [] };
const pointer = (() => { try { return JSON.parse(fs.readFileSync(`${directory}.location.json`, 'utf8')); } catch { return {}; } })();
const log = line => { fs.appendFileSync(path.join(evidence, `log-${lang}.txt`), line + '\n'); console.log(line); };
const finish = passed => { fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify({ passed, results: state.results })); process.exit(passed ? 0 : 1); };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
if (pointer.pending) log(`PHASE ${lang} copying to ${pointer.pending.to}`);

dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
const pause = ms => new Promise(r => setTimeout(r, ms));
const consoleErrors = [];
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started || pointer.pending) return; // the copy start shows only a progress window
  started = true;
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) consoleErrors.push(String(message).slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 300) => {
    for (let i = 0; i < tries; i += 1) { try { if (await evaluate(code)) return true; } catch { /* not yet */ } await pause(150); }
    throw Error('Timeout: ' + label);
  };
  const check = (name, value, more) => { state.results.push(Boolean(value)); save(); log(`CHECK ${lang} ${state.phase} ${name} ${value ? 'ok' : 'FAULT'} ${more === undefined ? '' : JSON.stringify(more)}`); };
  const shot = async name => { await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const openPanel = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until('!!document.querySelector("[data-nav-item=\\"settings\\"]")', 'settings nav');
    await evaluate('document.querySelector("[data-nav-item=\\"settings\\"]").click()');
    await until('!!document.querySelector("[data-settings-entry=\\"appStorage\\"]")', 'appStorage entry');
    await evaluate('document.querySelector("[data-settings-entry=\\"appStorage\\"]").click()');
    await until('!!document.querySelector("[data-app-storage-total]")', 'storage report');
  };
  const books = () => evaluate('window.electronAPI.getAllBooks().then(list => list.map(b => b.title))');
  const moveVia = async selector => {
    await until(`!!document.querySelector('${selector}') && !document.querySelector('${selector}').disabled`, 'move button ready');
    await evaluate(`document.querySelector('${selector}').click()`);
    await until('!!document.querySelector("[data-app-storage-move-confirm]")', 'move confirm');
    await shot(`${state.phase}-move-confirm`);
    state.phase = state.phase === 'ui' ? 'after' : 'back'; save();
    await evaluate('document.querySelector("[data-app-storage-move-confirm] button").click()');
    await pause(30_000); // BagLib quits and restarts by itself; this start just waits to be closed
    log(`CHECK ${lang} restart did-not-happen FAULT`); finish(false);
  };

  (async () => {
    win.setContentSize(1300, 900);
    win.show();
    await until('!!window.electronAPI?.appStorage && !!document.querySelector("[data-app-shell]")', 'boot');
    if (state.phase === 'ui') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, libraryFolder: 'D:\\\\Private\\\\Books' })");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      for (const file of realFiles) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: file.id, title: file.title, author: file.author, filePath: file.filename, format: 'pdf' })})`);
      // A placeholder that takes no real disk space for long: size only, removed before the move.
      const big = path.join(directory, 'data', 'limit-placeholder.bin');
      const fd = fs.openSync(big, 'w'); fs.ftruncateSync(fd, Math.round(5.2 * 1024 ** 3)); fs.closeSync(fd);
      await openPanel();
      const report = await evaluate('window.electronAPI.appStorage.report(true)');
      check('location-is-profile', report.location === directory, report.location);
      check('total-counts-files', report.totalBytes > 5 * 1024 ** 3, report.totalBytes);
      check('categories-shown', await evaluate('document.querySelectorAll("[data-app-storage-category]").length') >= 3);
      await evaluate(`(() => { const s = document.querySelector('[data-app-storage-limit]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '5'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await until('document.querySelector("[data-app-storage-state]")?.dataset.appStorageState === "over"', 'over state');
      check('limit-over-shown', true);
      await shot('ui-over-limit');
      await until('window.electronAPI.notifications.history().then(list => list.some(r => r.kind === "storage" && r.target === "storage"))', 'storage notification', 100);
      const note = await evaluate('window.electronAPI.notifications.history().then(list => list.find(r => r.kind === "storage"))');
      check('notification-published', !!note, { title: note?.title, body: note?.body });
      fs.rmSync(big);
      await evaluate('document.querySelector("[data-app-storage-clear-caches]").click()');
      await until('!!document.querySelector("[data-app-storage-notice]")', 'caches cleared');
      check('caches-cleared', true);
      await evaluate('document.querySelector("[data-app-storage-refresh]")?.click()');
      await moveVia('[data-app-storage-move]');
      return;
    }
    await openPanel();
    const report = await evaluate('window.electronAPI.appStorage.report(true)');
    const titles = await books();
    const kept = realFiles.every(f => titles.includes(f.title));
    if (state.phase === 'after') {
      check('runs-from-new-folder', report.location === target && report.moved, report.location);
      check('books-kept', kept, titles);
      check('limit-kept', report.limitGb === 5, report.limitGb);
      for (let i = 0; i < 100 && fs.existsSync(directory); i += 1) await pause(200);
      check('old-folder-removed', !fs.existsSync(directory));
      await shot('after-moved');
      await moveVia('[data-app-storage-move-back]');
      return;
    }
    check('runs-from-standard-again', report.location === directory && !report.moved, report.location);
    check('books-kept-after-move-back', kept, titles);
    for (let i = 0; i < 100 && fs.existsSync(target); i += 1) await pause(200);
    check('moved-folder-removed', !fs.existsSync(target));
    await shot('back-standard');
    check('zero-console-errors', consoleErrors.length === 0, consoleErrors);
    finish(state.results.every(Boolean));
  })().catch(error => { log(`FATAL ${lang} ${state.phase} ${error && error.stack}`); finish(false); });
});
app.on('window-all-closed', () => {});
require('../../dist/main/index.js');
