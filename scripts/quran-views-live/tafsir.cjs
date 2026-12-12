// KEY-488: an installed tafsir (default Al-Jazairi, tafsir/507) is offered and shown in the verse window, in ar and en.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/tafsir.cjs. Network is blocked; the profile is a throwaway.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
const title = process.env.BAGLIB_TAFSIR_TITLE || 'Abu Bakr Jabir Al-Jazairi';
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
  const until = async (code, label = code) => { for (let i = 0; i < 150; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    const catalog = await evaluate('window.electronAPI.quran.readerCatalog()');
    const source = catalog.data.sources.find(item => item.kind === 'tafsir' && item.title === title);
    const wanted = source?.id;
    console.log(JSON.stringify({ source }));
    assert.equal(source?.kind, 'tafsir', 'the reader lists the tafsir');
    const script = catalog.data.sources.find(item => item.kind === 'script' && item.profile === 'hafs').id;
    const sample = {};
    for (const [surah, ayah] of [[1, 1], [1, 7], [2, 255], [18, 60], [36, 12], [112, 1], [114, 6]]) {
      const result = await evaluate(`window.electronAPI.quran.commentary({ script: '${script}', pack: '${wanted}', surah: ${surah}, ayah: ${ayah} })`);
      sample[`${surah}:${ayah}`] = result.ok ? [result.data.from, result.data.to, JSON.stringify(result.data.nodes).length] : result.error;
    }
    console.log(JSON.stringify({ sample }));
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'verse')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      await pause(600);
      await evaluate("document.querySelector('[data-nav-item=quran]').click()");
      await until("!!document.querySelector('[data-verse-tab=tafsir]')", 'verse list');
      await evaluate("document.querySelector('[data-verse-tab=tafsir]').click()");
      await until(`!!document.querySelector('[data-verse-tafsir="${wanted}"]')`, 'tafsir choice');
      await evaluate(`document.querySelector('[data-verse-tafsir="${wanted}"]').click()`);
      await until("(document.querySelector('[data-verse-window-panel=tafsir]')?.textContent.length || 0) > 400", 'tafsir text');
      await pause(700); win.webContents.invalidate(); await pause(250);
      assert.equal(await evaluate("(() => { const p = document.querySelector('[data-verse-window-panel=tafsir]'); const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && p.scrollWidth <= p.clientWidth + 2; })()"), true, 'not clipped');
      fs.writeFileSync(path.join(evidence, `tafsir-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true }));
    app.exit(0);
  })().catch(error => { console.error(error, errors); app.exit(1); });
});
require('../../dist/main/index.js');
