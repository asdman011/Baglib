// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// What same-origin protection blocks shows up as one of these console lines.
const BLOCKED = /CORS|Access-Control-Allow|blocked by|Not allowed to load local resource|SecurityError|cross-origin frame|Refused to (load|frame|connect)|Unsafe attempt/i;
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const blocked = [], errors = [];
  win.webContents.on('console-message', (event, legacyLevel, legacyMessage) => {
    const message = typeof event?.message === 'string' ? event.message : String(legacyMessage ?? '');
    const level = typeof event?.level === 'string' ? event.level : ['verbose', 'info', 'warning', 'error'][legacyLevel] ?? 'info';
    if (BLOCKED.test(message)) blocked.push(message.slice(0, 300));
    else if (level === 'error' && !/ResizeObserver/.test(message)) errors.push(message.slice(0, 200));
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const home = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
  };
  const visit = async id => {
    const found = await evaluate(`(() => { const e = document.querySelector('[data-nav-item=${id}]'); if (!e) return false; e.click(); return true; })()`);
    await pause(2500);
    return found;
  };
  const openBook = async file => {
    const read = lang === 'ar' ? 'قراءة' : 'Read';
    await home();
    await visit('library');
    await until(`[...document.querySelectorAll('h3,h4')].some(e => e.textContent.trim() === ${JSON.stringify(file.title)})`, 'book card ' + file.id);
    await evaluate(`(() => {
      let node = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === ${JSON.stringify(file.title)});
      while (node) {
        const btn = [...node.querySelectorAll('button')].find(b => b.title === ${JSON.stringify(read)} || b.textContent.trim() === ${JSON.stringify(read)});
        if (btn) { btn.click(); return; }
        node = node.parentElement;
      }
      throw Error('no read button');
    })()`);
    await until('!!document.querySelector("[data-reader-shared-header]")', 'reader');
    if (file.kind === 'pdf') await until('!!document.querySelector(".pdf-page-container canvas[data-pdf-painted-at]")', 'pdf painted');
    else await until('!!document.querySelector("[data-epub-marks-status]")', 'epub ready');
    await pause(1500);
  };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
    for (const file of files) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: file.id, title: file.title, author: 'BagLib', workType: 'book', bookType: 'digital', digitalFormat: file.kind.toUpperCase(), filePath: file.filename })})`);
    check('the page runs with same-origin protection on', await evaluate("(async () => { try { await fetch('https://example.com/'); return false; } catch { return true; } })()"));
    await home();
    for (const id of ['home', 'library', 'feed', 'dashboard', 'statistics', 'notes', 'quran', 'settings']) {
      const before = blocked.length;
      const found = await visit(id);
      if (found) check(`screen "${id}" opens with nothing blocked`, blocked.length === before, blocked.slice(before));
    }
    await shot('feed-or-last-screen');
    for (const file of files) {
      const before = blocked.length;
      let ok = true;
      try { await openBook(file); } catch (error) { ok = false; console.log('OPEN-ERROR', file.id, error.message); }
      check(`${file.kind} "${file.id}" opens and paints with nothing blocked`, ok && blocked.length === before, blocked.slice(before));
      await shot(`book-${file.id}`);
    }
    const anki = await evaluate("window.electronAPI.ankiConnect({ action: 'version', version: 6 })");
    check('Anki export goes through the main process (answers even when Anki is closed)', anki && typeof anki.ok === 'boolean', anki);
    console.log('OTHER-ERRORS', lang, JSON.stringify([...new Set(errors)].slice(0, 15)));
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message, JSON.stringify(blocked.slice(0, 5))); try { await shot('failure'); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
