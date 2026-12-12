// KEY-531 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_PHRASE_DIR), evidence = process.env.BAGLIB_PHRASE_EVIDENCE, lang = process.env.BAGLIB_PHRASE_LANG;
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
  const ask = async (source, text, language) => {
    const start = Date.now();
    const result = await evaluate(`window.electronAPI.${source}.phrase(${JSON.stringify({ text, language })})`);
    return { ms: Date.now() - start, ok: result.ok, ...(result.data ?? { total: null }), top: result.data?.groups.slice(0, 4).map(group => `${group.label}:${group.count}`) };
  };
  const show = result => ({ ms: result.ms, total: result.total, partial: result.partial, top: result.top, first: result.groups?.[0]?.examples[0]?.target });
  const type = async text => { await evaluate(`(() => { const e = document.querySelector('[data-phrase-search]').closest('[role=dialog]').querySelector('input[type=text]'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); };
  (async () => {
    win.setContentSize(1200, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")');
    if (lang === 'ar') {
      for (const [source, text, language, least] of [['quran', 'إن الله ?', 'ar', 100], ['quran', 'رب العالمين', 'ar', 20], ['quran', 'يا أيها الذين ?', 'ar', 80], ['quran', 'الحمد ... العالمين', 'ar', 4], ['sunnah', 'الصبر ?', 'ar', 5], ['sunnah', 'إنما الأعمال [بالنيات بالنية]', 'ar', 3], ['sunnah', 'قال ?', 'ar', 100], ['sunnah', 'the best of ?', 'en', 10], ['poetry', 'يا ليل ?', 'ar', 50], ['poetry', 'على قدر ?', 'ar', 20], ['poetry', 'من ?', 'ar', 100]]) {
        const result = await ask(source, text, language);
        check(`${source}: ${text}`, result.ok && result.total >= least && result.ms < 20000, show(result));
      }
      const mercy = await ask('quran', 'الرحمن الرحيم', 'ar');
      check('Uthmani spelling is found by ordinary spelling', mercy.total >= 5, show(mercy));
      const bad = await evaluate("Promise.all([window.electronAPI.quran.phrase({ text: '?', language: 'ar' }), window.electronAPI.poetry.phrase({ text: 'x', language: 'zz' }), window.electronAPI.sunnah.phrase(null)])");
      check('what is no phrase is refused', bad.every(item => !item.ok));
      const english = await ask('quran', 'the Lord of ?', 'en');
      check('the Quran in English, or said not to be installed', english.ok, show(english));
    }
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }))"); await pause(600);
    if (!await evaluate("!!document.querySelector('[data-search-scope=phrase]')")) { await evaluate("window.dispatchEvent(new CustomEvent('baglib:search-selection', { detail: 'الصبر' }))"); }
    await until("!!document.querySelector('[data-search-scope=phrase]')", 'search hub');
    await evaluate("document.querySelector('[data-search-scope=phrase]').click()");
    await until("!!document.querySelector('[data-phrase-search]')");
    await evaluate("document.querySelector('[data-phrase-sample]').click()");
    await until("document.querySelectorAll('[data-phrase-source][data-phrase-ready]').length === 3", 'three answers', 400); await pause(500);
    check('a sample is asked of the three sources', await evaluate("document.querySelectorAll('[data-phrase-group]').length > 3"), await evaluate("[...document.querySelectorAll('[data-phrase-source]')].map(e => e.dataset.phraseSource + ' ' + (e.querySelector('[data-phrase-total]')?.textContent ?? e.textContent.slice(0, 60)))"));
    const counts = await evaluate("[...document.querySelector('[data-phrase-source]:has([data-phrase-group])').querySelectorAll('[data-phrase-group]')].map(e => +e.dataset.phraseCount)");
    check('the most frequent first', counts.every((count, i) => !i || count <= counts[i - 1]), counts.slice(0, 6));
    await shot('phrases');
    await evaluate("document.querySelector('[data-phrase-group]').click()"); await until("!!document.querySelector('[data-phrase-example]')");
    check('its examples have the phrase marked', await evaluate("!!document.querySelector('[data-phrase-example] mark').textContent.trim()"), await evaluate("document.querySelector('[data-phrase-example]').textContent.slice(0, 200)"));
    await shot('examples');
    await type(lang === 'ar' ? '؟ ...' : '? ...'); await until("!!document.querySelector('[data-phrase-invalid]')");
    check('signs without a word are explained', true);
    await type(lang === 'ar' ? 'عبارةلاوجودلهاأبدا ?' : 'qqzzxx ?'); await until("document.querySelectorAll('[data-phrase-source][data-phrase-ready]').length === 3", 'ready', 400);
    check('nothing found says so', !(await evaluate("!!document.querySelector('[data-phrase-group]')")));
    await type(lang === 'ar' ? 'الصبر [ضياء نور]' : 'patience ... [prayer light]'); await until("document.querySelectorAll('[data-phrase-source][data-phrase-ready]').length === 3", 'ready', 400);
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("document.documentElement.scrollWidth <= innerWidth && (e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('[data-phrase-search]'))"));
    await shot('narrow');
    win.setContentSize(1200, 900);
    await type(lang === 'ar' ? 'إن الله ?' : 'the best of ?'); await until("document.querySelectorAll('[data-phrase-source][data-phrase-ready]').length === 3", 'ready', 400);
    const group = lang === 'ar' ? "[data-phrase-source=quran]" : "[data-phrase-source=sunnah]";
    await until(`!!document.querySelector('${group} [data-phrase-group]')`);
    await evaluate(`document.querySelector('${group} [data-phrase-group]').click()`); await until("!!document.querySelector('[data-phrase-example]')");
    await evaluate("document.querySelector('[data-phrase-example]').click()");
    await until("!document.querySelector('[data-phrase-search]')", 'the place opened', 100).then(() => check('an example opens its place', true), () => check('an example opens its place', false));
    await pause(2500); await shot('opened');
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
