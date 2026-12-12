// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY504_DIR);
const evidence = process.env.BAGLIB_KEY504_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const size = () => ['baglib.db', 'baglib.db-wal'].reduce((sum, name) => sum + (fs.existsSync(path.join(directory, 'data', name)) ? fs.statSync(path.join(directory, 'data', name)).size : 0), 0);
let lag = 0, measuring = false, last = Date.now();
setInterval(() => { const now = Date.now(); if (measuring) lag = Math.max(lag, now - last - 50); last = now; }, 50);
const queries = JSON.parse(fs.readFileSync(path.join(directory, 'queries.json'), 'utf8'));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-400)')); };
  const shot = async name => { await pause(500); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const report = {};
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
    await pause(1500);
  };
  const ask = async query => { const begun = Date.now(); const rows = await evaluate(`window.electronAPI.searchLibraryFullText(${JSON.stringify(query)})`); return { ms: Date.now() - begun, n: rows.length, books: [...new Set(rows.map(r => r.bookTitle))].length, first: rows[0] && `${rows[0].bookTitle.slice(0, 30)} p${rows[0].pageNumber}: ${rows[0].parts.filter(p => p.hit).map(p => p.text).slice(0, 4).join(' | ')}` }; };
  const hub = async (query, lang) => {
    win.webContents.focus();
    await evaluate("dispatchEvent(new CustomEvent('baglib:search-selection', { detail: '' }))");
    await until("!!document.querySelector('[data-search-scope=fulltext]')", 'hub', 60);

    await evaluate("document.querySelector('[data-search-scope=fulltext]').click()");
    await evaluate(`(() => { const e = document.querySelector('[data-search-hub] input'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(query)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until("document.querySelectorAll('[data-fts-snippet] mark').length > 0", 'results ' + query + ' ' + lang, 100);
  };
  (async () => {
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.searchIndex && !!document.querySelector("[data-app-shell]")');
    await load('ar');
    const status = () => evaluate('window.electronAPI.searchIndex.status()');
    report.before = { status: await status(), mb: Math.round(size() / 1e6), queries: {} };
    for (const query of queries) report.before.queries[query] = (await ask(query)).n;
    // Repair: only what is in the index already.
    measuring = true; lag = 0;
    let begun = Date.now();
    await evaluate(`window.electronAPI.searchIndex.request(${JSON.stringify(process.env.BAGLIB_KEY504_OPENED || 'none')})`);
    for (;;) { await pause(1000); if (!(await status()).running) break; if (Date.now() - begun > 400000) throw Error('repair'); }
    report.repair = { s: Math.round((Date.now() - begun) / 1000), longestPauseMs: lag, status: await status(), mb: Math.round(size() / 1e6) };
    console.log('repair', JSON.stringify(report.repair));
    lag = 0; begun = Date.now();
    if (!process.env.BAGLIB_KEY504_QUICK) await evaluate('window.electronAPI.searchIndex.setAll(true)');
    for (;;) { await pause(1500); if (!(await status()).running) break; if (Date.now() - begun > 900000) throw Error('all'); }
    report.all = { s: Math.round((Date.now() - begun) / 1000), longestPauseMs: lag, status: await status(), mb: Math.round(size() / 1e6) };
    console.log('all', JSON.stringify(report.all));
    lag = 0;
    report.queries = {};
    for (const query of queries) { report.queries[query] = { before: report.before.queries[query], ...await ask(query) }; console.log(query, JSON.stringify(report.queries[query])); }
    report.queryPauseMs = lag; measuring = false;
    for (const [lang, query, width] of [['ar', 'التأمين الإسلامي', 1280], ['en', "Qur'an hadith", 1280], ['ar', 'الجهاد', 480], ['en', 'صحيح البخاري', 480]]) {
      win.setContentSize(width, 900);
      await load(lang);
      await hub(query, lang);
      await shot(`hub-${lang}-${width}`);
    }
    // A result opens the page it names.
    win.setContentSize(1280, 900);
    const page = (await evaluate(`window.electronAPI.searchLibraryFullText('Shakespeare sonnets', { bookId: 'opened' })`))[0]?.pageNumber;
    assert.ok(page > 1);
    win.webContents.send('study:navigate', `book:opened#p=${page}`);
    await until(`Number(document.querySelector('[data-reader-page]')?.dataset.readerPage) === ${page}`, 'page ' + page, 300);
    report.opened = page;
    report.errors = errors;
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 1));
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
