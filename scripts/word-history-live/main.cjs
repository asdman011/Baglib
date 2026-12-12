// KEY-534 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_HISTORY_DIR), evidence = process.env.BAGLIB_HISTORY_EVIDENCE, lang = process.env.BAGLIB_HISTORY_LANG;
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
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const open = async word => {
    if (!await evaluate("!!document.querySelector('[data-dictionary-lookup-modal]')")) { await evaluate("document.querySelector('[data-nav-item=dictionary]').click()"); await until("!!document.querySelector('[data-dictionary-lookup-modal]')", 'dictionary'); }
    await evaluate(`(() => { const e = document.querySelector('[data-dictionary-search-input]'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(word)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await pause(200);
    await evaluate("document.querySelector('[data-dictionary-search-btn]').click()");
    await until(`document.querySelector('[data-word-history] summary') && !document.querySelector('[data-word-history][open]')`, 'closed at first ' + word); await pause(500);
    await evaluate("document.querySelector('[data-word-history] summary').click()");
    await until("!!document.querySelector('[data-word-history-ready]')", 'examples ' + word, 300); await pause(300);
  };
  (async () => {
    win.setContentSize(1200, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")');
    if (lang === 'ar') {
      for (const [text, root] of [['الصبر', 'صبر'], ['كتاب', 'كتب'], ['رحمة', 'رحم']]) {
        const start = Date.now(); const result = await evaluate(`window.electronAPI.quran.wordFamily(${JSON.stringify(text)})`);
        check('family: ' + text, result.ok && result.data?.root.replace(/\s/g, '') === root && result.data.words.length > 2, { ms: Date.now() - start, root: result.data?.root, total: result.data?.total, words: result.data?.words.slice(0, 4) });
      }
      for (const text of ['الصبر', 'من', 'هاتف']) {
        const start = Date.now(); const result = await evaluate(`window.electronAPI.poetry.word(${JSON.stringify(text)})`);
        check('poetry: ' + text, result.ok && result.data.eras.length > 2 && Date.now() - start < 25000, { ms: Date.now() - start, eras: result.data?.eras, undated: result.data?.undated, verse: result.data?.earliest?.verses[0] });
      }
      const bad = await evaluate("Promise.all([window.electronAPI.quran.wordFamily('two words'), window.electronAPI.poetry.word('abc')])");
      check('what is no Arabic word is refused', bad.every(item => !item.ok));
      // Headwords of a small dictionary made here: the rhymes come from the installed dictionaries.
      const Database = require('better-sqlite3');
      const db = new Database(path.join(directory, 'data', 'baglib.db'));
      db.prepare("INSERT INTO dictionaries(id,title,format,source_path,source_lang,target_lang,entry_count,is_enabled,created_at) VALUES('live','Live','stardict','x','ar','ar',5,1,'2026-01-01')").run();
      const insert = db.prepare('INSERT INTO headword_index(dict_id,headword,normalized_headword,offset,size) VALUES(?,?,?,0,0)');
      for (const [word, plain] of [['جَمِيل', 'جميل'], ['قَتِيل', 'قتيل'], ['خَلِيل', 'خليل'], ['وَمِيل', 'وميل'], ['كِتَاب', 'كتاب']]) insert.run('live', word, plain);
      db.close();
    }
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=dictionary]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
    await open('جميل');
    check('the family in the Quran', await evaluate("document.querySelectorAll('[data-word-family] button').length > 1"), await evaluate("document.querySelector('[data-word-family]')?.textContent.slice(0, 120)"));
    check('poems by era, oldest first', await evaluate("document.querySelectorAll('[data-word-era]').length > 5"), await evaluate("[...document.querySelectorAll('[data-word-era]')].map(e => e.dataset.wordEra)"));
    check('verses of the earliest, marked', await evaluate("document.querySelectorAll('[data-word-verse] mark').length > 0"), await evaluate("document.querySelector('[data-word-verse]')?.textContent"));
    check('rhymes of the same measure', (await evaluate("[...document.querySelectorAll('[data-rhyme=same]')].map(e => e.textContent).sort().join()")) === 'خَلِيل,قَتِيل' && (await evaluate("document.querySelectorAll('[data-rhyme=other]').length")) === 1, await evaluate("document.querySelector('[data-word-rhymes]').textContent.slice(0, 200)"));
    await evaluate("document.querySelector('[data-word-history]').scrollIntoView()"); await shot('history');
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("(e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('[data-word-history]'))"));
    await shot('narrow'); win.setContentSize(1200, 900); await pause(300);
    await evaluate("document.querySelector('[data-word-family] button').click()"); await pause(1200);
    check('a word of the family opens in a tab of its own', await evaluate("document.querySelectorAll('[data-dictionary-tab]').length === 2"));
    await open('قلب');
    await evaluate("document.querySelector('[data-word-verse]').click()");
    await until("!document.querySelector('[data-dictionary-lookup-modal]')", 'place', 60).then(() => check('a verse opens its poem', true), () => check('a verse opens its poem', false));
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
