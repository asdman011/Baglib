// KEY-519 and KEY-520 live run: spreading of due dates and true retention. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const directory = path.resolve(process.env.BAGLIB_BALANCE_DIR), evidence = process.env.BAGLIB_BALANCE_EVIDENCE, lang = process.env.BAGLIB_BALANCE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 120) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const start = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=notes]')`); await pause(1500);
  };
  const options = async () => {
    await evaluate("document.querySelector('[data-nav-item=notes]').click()");
    await until("!!document.querySelector('button[data-notes-tab=cards]')");
    await evaluate("document.querySelector('button[data-notes-tab=cards]').click()");
    await until("!!document.querySelector('[data-revision-subtab]')");
    for (const id of await evaluate("[...document.querySelectorAll('[data-revision-subtab]')].map(b => b.dataset.revisionSubtab)")) {
      if (await evaluate("!!document.querySelector('[data-deck-options]')")) break;
      await evaluate(`document.querySelector('[data-revision-subtab="${id}"]').click()`); await pause(1200);
    }
    await until("!!document.querySelector('[data-deck-options]')", 'deck options');
    await evaluate("document.querySelector('[data-deck-options]').click()");
    await until("!!document.querySelector('[data-srs-balance]')", 'balance'); await pause(500);
  };
  const grade = async count => evaluate(`(async () => { let queue = await window.electronAPI.knowledgeCards.reviewQueue(); for (let i = 0; i < ${count}; i++) { const c = queue.cards[0]; queue = await window.electronAPI.knowledgeCards.gradeReview({ id: c.id, revision: c.revision, rating: 3, durationMs: 1 }); } })()`);
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.knowledgeCards && !!document.querySelector("footer")');
    await evaluate("window.electronAPI.knowledgeCards.createDeck({ name: 'Live' })");
    await evaluate(`(async () => { for (let i = 0; i < 14; i++) { const c = await window.electronAPI.knowledgeCards.save({ front: 'q' + i, back: 'a', sourceKind: 'note', sourceRef: 'note:t' }); await window.electronAPI.knowledgeCards.setMemorizing(c.id, true); } })()`);
    const db = new Database(path.join(directory, 'data', 'baglib.db'));
    const day = days => new Date(Date.now() + days * 86_400_000).toISOString();
    db.prepare("UPDATE srs_state SET due_at = ?, state = 'review', stability = 12, difficulty = 5, reps = 3, last_review = ?").run(day(-0.2), day(-12.2));
    const later = () => db.prepare("SELECT substr(due_at, 1, 10) d, COUNT(*) n FROM srs_state WHERE due_at > ? GROUP BY d ORDER BY d").all(day(1)).map(row => ({ ...row, weekday: new Date(row.d + 'T12:00:00Z').getUTCDay() }));
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await start();
    check('off: the reviewed cards return together', (await grade(4), later().length <= 2), later());
    await options();
    check('options: off at first, with no days shown', await evaluate("!document.querySelector('[data-srs-spread]').checked && !document.querySelector('[data-srs-day]')"));
    await evaluate("document.querySelector('[data-srs-spread]').click()");
    await until("document.querySelectorAll('[data-srs-day]').length === 7");
    const easy = later()[0].weekday;
    await evaluate(`(() => { const s = document.querySelector('[data-srs-day="${easy}"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'minimum'); s.dispatchEvent(new Event('change', { bubbles: true })); s.scrollIntoView({ block: 'center' }); })()`);
    await pause(400);
    check('options: the weekdays are named in the language', /[؀-ۿ]/.test(await evaluate("document.querySelector('[data-srs-day]').closest('label').querySelector('span').textContent")) === (lang === 'ar'));
    await shot('options');
    const before = later();
    await evaluate("document.querySelector('[data-srs-balance]').closest('form').requestSubmit()"); await pause(1500);
    check('options: kept', JSON.stringify(await evaluate('window.electronAPI.knowledgeCards.getBalance()')) === JSON.stringify({ spread: true, days: [0, 1, 2, 3, 4, 5, 6].map(d => d === easy ? 'minimum' : 'normal') }));
    await grade(10);
    const after = later();
    check('on: spread over days, none to the easy day', after.length >= 5 && after.filter(row => row.weekday === easy).reduce((sum, row) => sum + row.n, 0) === before.filter(row => row.weekday === easy).reduce((sum, row) => sum + row.n, 0), after);

    db.exec("UPDATE srs_review_log SET rating = 1 WHERE rowid IN (SELECT rowid FROM srs_review_log LIMIT 2)");
    db.close();
    await start();
    await evaluate("document.querySelector('[data-nav-item=statistics]').click()");
    await until("!!document.querySelector('[data-true-retention-row=all]')", 'true retention');
    const row = await evaluate("[...document.querySelectorAll('[data-true-retention-row=all] td')].map(td => td.textContent)");
    check('statistics: true retention', JSON.stringify(row) === JSON.stringify(lang === 'ar' ? ['١٢', '٢', '٨٥٫٧٪؜'] : ['12', '2', '85.7%']) || (lang === 'ar' && row[0] === '١٢' && row[2].startsWith('٨٥٫٧')), row);
    await evaluate("document.querySelector('[data-true-retention]').scrollIntoView({ block: 'center' })"); await shot('retention');
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
