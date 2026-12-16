// KEY-233 live check: biographies from the user's own Shamela library (read-only), in ar and en. Throwaway profile; network blocked.
// Run through run.mjs with BAGLIB_KEY492_ENTRY=scripts/dictionary-empty-live/shamela.cjs. Needs Shamela 4 with Siyar A'lam al-Nubala.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY492_DIR);
const evidence = process.env.BAGLIB_KEY492_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => callback({ cancel: !['localhost', '127.0.0.1'].includes(new URL(details.url).hostname) }));
  // Since KEY-679 the Dictionaries panel is in the standalone Settings window: `target` is the window being checked.
  let target = win;
  const evaluate = code => target.webContents.executeJavaScript(code, true);
  const until = async (code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + code + '\n' + await evaluate('document.body.innerText.slice(0, 600)')); };
  const shot = async name => { await pause(900); target.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await target.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-nav-item=notes]')");
    const library = path.dirname((await evaluate('window.electronAPI.dictionaryShamela(false)')).folder);
    const stamp = () => fs.readdirSync(path.join(library, 'database', 'store', 'page')).concat(['../../master.db']).map(name => { const s = fs.statSync(path.join(library, 'database', 'store', 'page', name)); return [name, s.size, s.mtimeMs].join(); }).join('|');
    const before = stamp();
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=notes]')`);
      await pause(600);
      const open = async () => {
        target = win;
        await evaluate("window.electronAPI.settingsWindow.open({ panel: 'dictionaries' })");
        for (let i = 0; i < 100 && target === win; i++) { await pause(200); target = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && /widget=settings/.test(w.webContents.getURL())) || win; }
        assert.notEqual(target, win, 'the Settings window opened');
        target.setContentSize(1280, 900);
        await until("!!document.querySelector('details[data-dictionaries]') && (document.querySelector('details[data-dictionaries]').open = true)");
      };
      await open();
      await evaluate("document.querySelector('[data-shamela-find]').click()");
      await until("document.querySelectorAll('[data-shamela-books] li').length > 3");
      const checked = await evaluate("[...document.querySelectorAll('[data-shamela-books] input:checked')].map(e => e.closest('label').innerText)");
      assert.ok(checked.length === 2 && checked.some(text => /سير أعلام النبلاء/.test(text)), JSON.stringify(checked));
      await evaluate("document.querySelector('[data-shamela]').scrollIntoView({ block: 'center' })");
      await shot('shamela-list-' + lang);
      const at = Date.now();
      await evaluate("document.querySelector('[data-shamela-import]').click()");
      await until("!!document.querySelector('[data-shamela-result]')", 600);
      console.log(JSON.stringify({ lang, importMs: Date.now() - at, result: await evaluate("document.querySelector('[data-shamela-result]').innerText") }));
      const dictionaries = await evaluate("window.electronAPI.dictionaryList('ar')");
      // Importing again replaces, never doubles.
      assert.equal(dictionaries.filter(item => /shamela-/.test(item.sourcePath)).length, 2);
      assert.ok(dictionaries.filter(item => /shamela-/.test(item.sourcePath)).every(item => item.science === 'biography'));
      for (const name of ['سعيد بن المسيب', 'سَعِيد بن المُسَيَّب', 'ابن كثير', 'البخاري', 'مالك بن أنس']) {
        const found = (await evaluate(`window.electronAPI.dictionaryLookup(${JSON.stringify(name)}, { lang: 'ar', includeWikipedia: false, science: 'biography' })`)).entries.filter(entry => entry.science === 'biography');
        assert.ok(found.length > 0, name);
        assert.ok(found.every(entry => /— |• /u.test(entry.definitionText)), name + ' names its source');
        if (name === 'سعيد بن المسيب') assert.match(found[0].definitionText, /سير أعلام النبلاء.*، ج \d+، ص \d+/u);
      }
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
      target.setContentSize(480, 900);
      await pause(500);
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
      await evaluate("document.querySelector('[data-shamela]').scrollIntoView({ block: 'center' })");
      await shot('shamela-narrow-' + lang);
      target.close(); target = win;
      // A knowledge card on a scholar's name.
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:knowledge-card-open', { detail: { text: 'سعيد بن المسيب', context: { kind: 'book' }, x: 300, y: 200 } }))`);
      await until("/سير أعلام النبلاء/.test(document.querySelector('[data-knowledge-card]')?.innerText || '')");
      await shot('shamela-card-' + lang);
    }
    assert.equal(stamp(), before, 'Shamela unchanged');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('shamela-failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
