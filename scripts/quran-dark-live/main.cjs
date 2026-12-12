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
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")', 'app');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}'`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1500);
    await until(`window.electronAPI.quran.readerCatalog().then(c => !!c.data?.sources?.length)`, 'Quran installed', 400);
    await evaluate("document.querySelector('[data-nav-item=quran]').click()"); await pause(7000);
    const results = [];
    const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
    await until("!!document.querySelector('.mushaf-svg-surface [data-quran-unicode-line], .mushaf-svg-surface [data-mushaf-line]')", 'mushaf page', 200).catch(() => null);
    const state = await evaluate(`(() => { const surface = document.querySelector('.mushaf-svg-surface'); return { dark: document.documentElement.classList.contains('dark'), family: [...document.fonts].map(f => f.family).find(f => /QuranPagev4/.test(f)) ?? null, palette: surface ? getComputedStyle(surface).fontPalette : null }; })()`);
    check('the V4 page font is in use', Boolean(state.family), state);
    check('the dark theme uses its own dark palette', state.dark && state.palette === '--baglib-quran-dark', state);
    await shot('dark');
    // The light theme keeps the font's first palette (black letters).
    await evaluate("document.documentElement.classList.remove('dark')"); await pause(800);
    const light = await evaluate("getComputedStyle(document.querySelector('.mushaf-svg-surface')).fontPalette");
    check('the light theme keeps the first palette', light === 'normal', light);
    await shot('light');
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
    return;
    app.exit(0);
  })().catch(error => { console.error(error); app.exit(1); });
});
require('../../dist/main/index.js');
