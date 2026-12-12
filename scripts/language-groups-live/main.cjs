// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const headings = () => evaluate("[...document.querySelectorAll('[data-group-toggle] bdi')].map(e => e.textContent.trim())");
  const open = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'language'); await pause(1200);
    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    await until("!!document.querySelector('[data-library-view]')", 'library'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1200);
  };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'app');
    const books = [['a', 'كتاب الصبر', 'AR'], ['b', 'كتاب الشكر', 'ara'], ['c', 'كتاب العلم', 'العربية'], ['d', 'Patience', 'EN'], ['e', 'Gratitude', 'ENG'], ['f', 'Knowledge', 'English'], ['g', 'La patience', 'fre']];
    for (const [id, title, language] of books) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id, title, author: 'BagLib', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', categories: [], tags: [], language })})`);
    // A value saved before this change, written straight to the database.
    const Database = require('better-sqlite3');
    const db = new Database(path.join(directory, 'data', 'baglib.db'));
    db.prepare("UPDATE edition SET language = 'AR' WHERE work_id = 'c'").run();
    db.close();
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await open();
    const saved = await evaluate("window.electronAPI.getAllBooks()").catch(() => []);
    check('new books are saved under the language\'s own name', Array.isArray(saved) && saved.filter(book => 'abdefg'.includes(book.id)).every(book => ['العربية', 'English', 'Français'].includes(book.language)), Array.isArray(saved) ? saved.map(book => [book.id, book.language]) : saved);
    await evaluate(`(() => { const e = document.querySelector('[data-library-sort] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, 'language'); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pause(900);
    const names = await headings();
    check('one heading per language, each in its own name', JSON.stringify([...names].sort()) === JSON.stringify(['English', 'Français', 'العربية'].sort()), names);
    check('no AR / EN / ENG heading', !names.some(name => /^(ar|ara|en|eng)$/iu.test(name)), names);
    await shot('language-groups');
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { await shot('failure'); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
