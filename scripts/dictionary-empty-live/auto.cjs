// KEY-494 live check: the supplied lexicons install themselves after the start, an open lookup notices, and lookups in ar and
// en find entries. Throwaway profile; the network is blocked. Run through run.mjs with BAGLIB_LEXICON_AUTO=1.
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
  const until = async (code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + code); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.show();
    await until("!!document.querySelector('[data-app-launcher]')");
    const at = Date.now();
    await evaluate("document.querySelector('[data-app-launcher]').click()"); await until("!!document.querySelector('[data-titlebar-dictionary]')"); await evaluate("document.querySelector('[data-titlebar-dictionary]').click()");
    await until("(async () => (await window.electronAPI.dictionaryList('ar')).length === 11)()");
    await until("(async () => !document.querySelector('[data-no-dictionaries]') && (await window.electronAPI.settings.get('dictionary.lexiconPack.v1')) === 'installed')()");
    console.log(JSON.stringify({ installedAfterMs: Date.now() - at }));
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`);
      await pause(800);
      const counts = {};
      for (const word of ['كتاب', 'رحمة', 'استغفر', 'وبالكتاب', 'mercy']) counts[word] = (await evaluate(`window.electronAPI.dictionaryLookup('${word}', { lang: '${/[a-z]/.test(word) ? 'en' : 'ar'}', uiLang: '${lang}', includeWikipedia: false })`)).entries.length;
      console.log(JSON.stringify({ lang, counts }));
      for (const [word, count] of Object.entries(counts)) assert.ok(count > 0, word);
      await evaluate("window.dispatchEvent(new CustomEvent('baglib:open-dictionary', { detail: 'رحمة' }))");
      await until("/رحم/.test(document.querySelector('[data-dictionary-lookup-modal]')?.innerText || '')");
      await pause(900); win.webContents.invalidate(); await pause(250);
      fs.writeFileSync(path.join(evidence, `auto-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    }
    await evaluate('window.electronAPI.dictionaryRemoveArabicLexicons()');
    assert.equal(await evaluate("window.electronAPI.settings.get('dictionary.lexiconPack.v1')"), 'removed');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true }));
    app.exit(0);
  })().catch(error => { console.error(error, errors); app.exit(1); });
});
require('../../dist/main/index.js');
