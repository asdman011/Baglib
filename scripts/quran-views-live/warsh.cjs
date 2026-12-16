// KEY-487 (criterion 6): Warsh in the reading views and the verse window. Its own numbering, and nothing that belongs to Hafs.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/warsh.cjs. The network is blocked.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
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
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 220)); });
  const until = async (code, label = code) => { for (let i = 0; i < 150; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 700)')); };
  const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const choose = (selector, value) => evaluate(`(() => { const s = ${selector}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const shot = async name => { await pause(600); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const TABS = ['tafsir', 'translations', 'meanings', 'grammar', 'topics', 'similar', 'hadith', 'notes'];
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until(has('[data-nav-item="quran"]'));
    const report = {};
    for (const lang of ['ar', 'en']) for (const width of [1280, 480]) {
      const tag = `warsh-${lang}-${width}`;
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'arabic')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && ${has('[data-nav-item="quran"]')}`);
      const catalog = (await evaluate('window.electronAPI.quran.readerCatalog()')).data;
      const scripts = catalog.sources.filter(source => source.kind === 'script');
      const hafs = scripts.find(source => source.profile === 'hafs').id, warsh = scripts.find(source => source.profile === 'warsh')?.id;
      assert.ok(warsh, 'a Warsh script is installed');
      await click('[data-nav-item="quran"]');
      await until(has('[data-quran-reader]'), 'reader');
      await pause(2500);
      await evaluate("(() => { const p = document.querySelector('[data-reader-settings-popover]'); if (p.hidden) document.querySelector('[data-reader-settings]').click(); })()");
      await pause(400);
      await choose("document.querySelector('[data-reader-profile]')", warsh);
      await pause(2500);
      await evaluate("(() => { const p = document.querySelector('[data-reader-settings-popover]'); if (!p.hidden) document.querySelector('[data-reader-settings]').click(); })()");
      // What Warsh has, straight from the data.
      const passage = async (script, surah, from) => (await evaluate(`window.electronAPI.quran.read(${JSON.stringify({ script, surah, from })})`)).data;
      const inWarsh = await passage(warsh, 2, 270), inHafs = await passage(hafs, 2, 270);
      const counts = script => script.surahs.map(surah => surah.count);
      assert.deepEqual([counts(inWarsh)[1], counts(inHafs)[1]], [285, 286], 'al-Baqarah');
      assert.deepEqual([counts(inWarsh).reduce((sum, value) => sum + value), counts(inHafs).reduce((sum, value) => sum + value)], [6214, 6236]);
      assert.ok(inWarsh.surahs[1].arabic && inWarsh.surahs[1].name, 'surah names');
      // A Hafs resource is refused for a Warsh script, not only hidden.
      const foreign = catalog.sources.find(source => source.kind === 'translation' && source.profile === 'hafs');
      if (foreign) assert.equal((await evaluate(`window.electronAPI.quran.read(${JSON.stringify({ script: warsh, surah: 1, from: 1, translation: foreign.id })})`)).ok, false);
      win.setContentSize(width, 900);
      await pause(700);
      await evaluate("(() => { const e = document.querySelector('[data-reader-picker] select'); e.value = '2'; e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await pause(1500);
      await shot(tag + '-1-page');
      report[`${tag} page`] = await evaluate("({ svg: !!document.querySelector('.mushaf-svg-surface [data-surah]'), text: document.querySelector('[data-mushaf-text-page]')?.dataset.mushafTextPage ?? null, words: document.querySelectorAll('[data-surah][data-aya]').length, alerts: [...document.querySelectorAll('[data-quran-reader] [role=alert], [data-quran-reader] [role=status]')].map(e => e.textContent.slice(0, 120)) })");
      await click('[data-quran-mode="verse"]');
      await until("document.querySelectorAll('[data-quran-verse-list=verse] article[data-verse]').length >= 20", 'Warsh verses');
      await evaluate("(() => { const e = document.querySelector('[data-reader-picker] select'); e.value = '1'; e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until("document.querySelector('[data-reader-picker] select').value === '1' && document.querySelectorAll('[data-quran-verse-list=verse] article[data-verse]').length === 7", 'al-Fatihah in Warsh');
      const shown = await evaluate("[...document.querySelectorAll('[data-quran-verse-list=verse] article[data-verse]')].map(e => e.querySelector('[data-quran-word]') ? [...e.querySelectorAll('[data-quran-word]')].map(w => w.textContent.trim()).join(' ') : e.textContent.slice(0, 120))");
      const data = await passage(warsh, 1, 1);
      assert.deepEqual(shown, data.ayahs.map(ayah => ayah.words.filter(word => !word.marker).map(word => word.text).join(' ')), 'the verses are the Warsh text');
      assert.match(shown[0], /حَمْد/u);
      report[`${tag} fatihah`] = shown.length;
      const names = await evaluate("document.querySelector('[data-reader-picker] select').options[1].textContent");
      assert.match(names, lang === 'ar' ? /البقرة/u : /Baqarah/u);
      await shot(tag + '-2-verses');
      // Every panel of the verse window, and what it says.
      await evaluate("document.querySelector('[data-verse-menu=\"2\"]').click()");
      await until(has('[data-menu-action="verse-more"]'), 'menu');
      await click('[data-menu-action="verse-more"]');
      await until(has('[data-quran-verse-window]'), 'verse window');
      report[`${tag} window`] = await evaluate("document.querySelector('[data-quran-verse-window]').dataset.quranVerseWindow");
      const tabs = {};
      for (const tab of TABS) {
        if (!await evaluate(has(`[data-verse-window-tab="${tab}"]`))) { tabs[tab] = 'absent'; continue; }
        await click(`[data-verse-window-tab="${tab}"]`);
        await pause(1500);
        tabs[tab] = (await evaluate(`document.querySelector('[data-verse-window-panel="${tab}"]')?.innerText ?? ''`)).slice(0, 260);
        if (!tabs[tab]) console.log('EMPTY-PANEL', tag, tab, JSON.stringify(await evaluate(`({ win: !!document.querySelector('[data-quran-verse-window]'), panels: [...document.querySelectorAll('[data-verse-window-panel]')].map(e => e.dataset.verseWindowPanel), nav: document.querySelector('[aria-current=page][data-nav-item]')?.dataset.navItem, text: document.body.innerText.slice(0, 120) })`)));
        assert.equal(await evaluate(`!!document.querySelector('[data-verse-window-panel="${tab}"] [role=alert]')`), false, tab + ' error');
      }
      for (const tab of ['tafsir', 'translations', 'meanings', 'grammar', 'topics', 'similar']) assert.match(tabs[tab], lang === 'ar' ? /لم تُطبَّق بيانات حفص/u : /Hafs annotations have not been applied/u, tab);
      assert.ok(tabs.hadith.length > 250, 'hadiths are found from the Warsh text: ' + tabs.hadith);
      assert.equal(await evaluate("document.querySelector('[data-verse-window-ayah]').options.length"), 7);
      await evaluate("(() => { const e = document.querySelector('[data-verse-window-surah]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '2'); e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until(has('[data-quran-verse-window="2:1"]'), 'al-Baqarah in the window');
      assert.equal(await evaluate("document.querySelector('[data-verse-window-ayah]').options.length"), 285);
      report[`${tag} tabs`] = Object.fromEntries(Object.entries(tabs).map(([tab, text]) => [tab, text.length]));
      await shot(tag + '-3-window');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await until(`!${has('[data-quran-verse-window]')}`, 'closed');
      await click('[data-quran-mode="translation"]');
      await pause(2000);
      assert.match(await evaluate("document.querySelector('[data-quran-verse-list]').innerText"), lang === 'ar' ? /لم تُطبَّق بيانات حفص/u : /Hafs annotations have not been applied/u);
      await shot(tag + '-4-translation');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, tag + ' width');
      // Back to Hafs for the next run.
      win.setContentSize(1280, 900);
      await evaluate("(() => { const p = document.querySelector('[data-reader-settings-popover]'); if (p.hidden) document.querySelector('[data-reader-settings]').click(); })()");
      await pause(400);
      await choose("document.querySelector('[data-reader-profile]')", hafs);
      await pause(1500);
    }
    report.errors = errors;
    fs.writeFileSync(path.join(evidence, 'warsh.json'), JSON.stringify(report, null, 1));
    console.log(JSON.stringify(report, null, 1).slice(0, 9000));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('warsh-failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
