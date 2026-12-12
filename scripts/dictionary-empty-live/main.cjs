// KEY-492 live check (ar and en): with no dictionary installed the lookup says so and offers the import; after importing
// the Arabic lexicons pack the same lookup finds entries. Throwaway profile; the network is blocked.
const { app } = require('electron');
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
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, tries = 150) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + code + '\n' + await evaluate('document.body.innerText.slice(-800)')); };
  const shot = async name => { await pause(500); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    const load = async lang => {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`);
      await pause(800);
    };
    for (const lang of ['ar', 'en']) {
      await load(lang);
      assert.deepEqual(await evaluate(`window.electronAPI.dictionaryList('${lang}')`), []);
      await evaluate("document.querySelector('[data-app-launcher]').click()"); await until("!!document.querySelector('[data-titlebar-dictionary]')"); await evaluate("document.querySelector('[data-titlebar-dictionary]').click()");
      await until("!!document.querySelector('[data-no-dictionaries] [data-dictionary-import-pack]')");
      const box = await evaluate("(() => { const r = document.querySelector('[data-no-dictionaries]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()");
      assert.equal(box, true, 'message inside the window');
      await shot(`empty-${lang}`);
    }
    const pack = await evaluate(`window.electronAPI.dictionaryImportArabicLexicons({ sourcePath: ${JSON.stringify(path.resolve('repos/arabic_lexicons-main.zip'))}, lang: 'ar' })`);
    assert.ok(pack, 'pack imported');
    for (const lang of ['ar', 'en']) {
      await load(lang);
      assert.ok((await evaluate(`window.electronAPI.dictionaryList('${lang}')`)).length >= 10);
      await evaluate("window.dispatchEvent(new CustomEvent('baglib:open-dictionary', { detail: 'كتاب' }))");
      await until("!!document.querySelector('[role=dialog]') && document.querySelectorAll('[data-dictionary-quick-add], [data-entry-root-family]').length > 0 || /كتب/.test(document.querySelector('[role=dialog]')?.innerText || '')");
      assert.equal(await evaluate("!!document.querySelector('[data-no-dictionaries]')"), false);
      assert.equal(await evaluate("(() => { const d = document.querySelector('[data-dictionary-lookup-modal]').getBoundingClientRect(); const top = document.elementFromPoint(d.left + d.width / 2, d.top + 12); return !!top && !!top.closest('[data-dictionary-lookup-modal]'); })()"), true, 'nothing covers the window title');
      await shot(`found-${lang}`);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, errors: errors.length }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
