// KEY-533 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_RENDER_DIR), evidence = process.env.BAGLIB_RENDER_EVIDENCE, lang = process.env.BAGLIB_RENDER_LANG;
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
    await until(`document.querySelector('[data-translated-examples] summary') && !document.querySelector('[data-translated-examples][open]')`, 'closed at first ' + word); await pause(500);
    await evaluate("document.querySelector('[data-translated-examples] summary').click()");
    await until("!!document.querySelector('[data-translated-ready]')", 'examples ' + word, 300); await pause(300);
  };
  (async () => {
    win.setContentSize(1200, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")');
    if (lang === 'ar') {
      for (const [text, language, least] of [['الصبر', 'ar', 5], ['صبر', 'ar', 5], ['رحمة', 'ar', 50], ['من', 'ar', 1000], ['patience', 'en', 10], ['prayers', 'en', 20], ['the', 'en', 3000]]) {
        const start = Date.now(); const result = await evaluate(`window.electronAPI.quran.renderings(${JSON.stringify({ text, language })})`);
        check('quran: ' + text, result.ok && result.data?.total >= least && Date.now() - start < 20000 && result.data.groups[0].examples[0].translations.length > 0, { ms: Date.now() - start, total: result.data?.total, top: result.data?.groups.slice(0, 5).map(g => g.label + ':' + g.count), one: result.data?.groups[0]?.examples[0] });
      }
      for (const [text, language] of [['الصبر', 'ar'], ['patience', 'en'], ['من', 'ar']]) {
        const start = Date.now(); const result = await evaluate(`window.electronAPI.sunnah.pairs(${JSON.stringify({ text, language })})`);
        check('hadith: ' + text, result.ok && result.data.pairs.length > 2 && result.data.pairs.every(pair => pair.text && pair.translation) && Date.now() - start < 20000, { ms: Date.now() - start, total: result.data?.total, partial: result.data?.partial, one: result.data?.pairs[0] });
      }
      const phrase = await evaluate("window.electronAPI.quran.phrase({ text: 'the Lord of ?', language: 'en' })");
      check('phrases in the English Quran', phrase.ok && phrase.data?.total >= 50, phrase.data && { total: phrase.data.total, top: phrase.data.groups.slice(0, 4).map(g => g.label + ':' + g.count) });
      const bad = await evaluate("Promise.all([window.electronAPI.quran.renderings({ text: 'a b', language: 'en' }), window.electronAPI.sunnah.pairs(null)])");
      check('what is no word is refused', bad.every(item => !item.ok));
    }
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=dictionary]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
    await open(lang === 'ar' ? 'الصبر' : 'patience');
    const counts = await evaluate("[...document.querySelectorAll('[data-rendering]')].filter(x => x.dataset.rendering).map(x => +x.dataset.renderingCount)");
    check('renderings, the most frequent first', counts.length > 1 && counts.every((x, i) => !i || x <= counts[i - 1]), await evaluate("[...document.querySelectorAll('[data-rendering]')].map(x => x.textContent)"));
    await evaluate("document.querySelector('[data-rendering]').click()"); await until("!!document.querySelector('[data-rendering-quran] [data-rendering-example]')");
    check('an ayah with the word marked, its translations beside it', await evaluate("(e => !!e.querySelector('mark') && e.querySelector('[lang=en]').textContent.length > 10)(document.querySelector('[data-rendering-quran] [data-rendering-example]'))"), await evaluate("document.querySelector('[data-rendering-quran] [data-rendering-example]').textContent"));
    check('hadiths beside their English', await evaluate("document.querySelectorAll('[data-rendering-hadith] [data-rendering-example]').length > 2"));
    await evaluate("document.querySelector('[data-rendering-quran]').scrollIntoView()"); await shot('renderings');
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("(e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('[data-translated-examples]'))"));
    await shot('narrow'); win.setContentSize(1200, 900); await pause(300);
    await open('qqzzxx');
    check('nothing found says so', !(await evaluate("!!document.querySelector('[data-rendering], [data-rendering-example]')")));
    await open(lang === 'ar' ? 'الرحمن' : 'mercy');
    await evaluate("document.querySelector('[data-rendering]').click()"); await until("!!document.querySelector('[data-rendering-quran] [data-rendering-example]')");
    await evaluate("document.querySelector('[data-rendering-quran] [data-rendering-example]').click()");
    await until("!document.querySelector('[data-dictionary-lookup-modal]')", 'place', 60).then(() => check('an example opens its place', true), () => check('an example opens its place', false));
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
