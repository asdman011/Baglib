// KEY-488: QUL packs downloaded in BagLib (Shakir, Syllables, Surah Info - Italian, Yasser Al-Dosari, Uthmani simple, KFGQPC V1 layout,
// Ayah Root), in ar and en, on a throwaway copy of the installed packs. Needs those packs installed and the dev server on port 3000.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/packs.cjs. Only Tarteel's audio host is reachable, for one ayah.
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
dialog.showErrorBox = () => {};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  const audioHosts = [];
  win.webContents.setAudioMuted(true);
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const host = new URL(details.url).hostname;
    if (host === 'audio-cdn.tarteel.ai') { audioHosts.push(details.url); callback({}); return; }
    callback({ cancel: !['localhost', '127.0.0.1'].includes(host) });
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code) => { for (let i = 0; i < 150; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 900)')); };
  const shot = async name => { await pause(700); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const choose = (selector, value) => evaluate(`(() => { const s = ${selector}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const selectWith = title => `[...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent.trim() === ${JSON.stringify(title)}))`;
  const fits = async label => assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, label + ' fits');
  const button = label => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && b.offsetParent); if (!b) throw Error('no button ' + ${JSON.stringify(label)}); b.click(); })()`);
  const settings = async () => { if (await evaluate("document.querySelector('[data-reader-settings-popover]').hidden")) await evaluate("document.querySelector('[data-reader-settings]').click()"); await pause(300); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const words = {
    ar: { verses: 'آية بآية', arabic: 'النص القرآني', intro: 'التعريف بالسورة', missing: 'لا يتضمن هذا المصدر تعريفًا بهذه السورة.', resources: 'موارد القرآن', installed: 'الموارد المثبتة', ready: 'يعمل في القارئ', play: 'تشغيل التلاوة' },
    en: { verses: 'Verse by verse', arabic: 'Arabic', intro: 'Surah Information', missing: 'This source has no entry for this surah.', resources: 'Quran resources', installed: 'Installed', ready: 'Works in the reader', play: 'Play Recitation' },
  };
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    const result = {};
    for (const lang of ['ar', 'en']) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'arabic')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      await evaluate("(() => { const Native = window.Audio; window.Audio = function (...args) { const a = new Native(...args); window.__audio = a; return a; }; })()");
      await pause(500);
      const catalog = (await evaluate('window.electronAPI.quran.readerCatalog()')).data;
      const find = (kind, title) => catalog.sources.find(source => source.kind === kind && source.title === title);
      const of = kind => catalog.sources.filter(source => source.kind === kind);
      const shakir = find('translation', 'Shakir'), syllables = find('ayah-transliteration', 'Syllables Transliteration'), italian = find('surah-info', 'Surah Info - Italian'), dosari = find('recitation', 'Yasser Al-Dosari');
      if (!(shakir && syllables && italian && dosari)) console.error(JSON.stringify(catalog.sources.map(source => [source.kind, source.title])));
      assert.ok(shakir && syllables && italian && dosari, 'downloaded packs readable');
      assert.ok(!catalog.sources.some(source => /Uthmani simple|V1 layout|Ayah Root/.test(source.title)), 'other kinds are stored only');
      // Curated sources stay the default.
      assert.notEqual(of('recitation')[0].id, dosari.id);
      assert.notEqual(of('surah-info').find(source => !source.language).id, italian.id);
      const script = of('script').find(source => source.profile === 'hafs').id;
      const read = (await evaluate(`window.electronAPI.quran.read(${JSON.stringify({ script, surah: 2, from: 255, translation: shakir.id, ayahTransliteration: syllables.id })})`)).data.ayahs[0];
      assert.match(read.translation.text, /Allah is He besides Whom there is no god/u);
      assert.match(JSON.stringify(read.transliteration), /laa/iu);
      await evaluate("document.querySelector('[data-nav-item=quran]').click()");
      await until("!!document.querySelector('[data-reader-settings]')", 'reader');
      await until("!!document.querySelector('[data-quran-reader] svg')", 'page');
      await pause(1500);
      await settings();
      for (const title of ['Shakir', 'Syllables Transliteration']) {
        await until(`!!${selectWith(title)}`, title + ' offered');
        await choose(selectWith(title), title === 'Shakir' ? shakir.id : syllables.id);
      }
      await shot(`packs-settings-${lang}`);
      // Surah information in another language, and a surah it does not have.
      await button(words[lang].intro);
      await until("!!document.querySelector('[data-quran-intro-source]')", 'source choice');
      assert.equal(await evaluate("document.querySelector('[data-quran-intro-source]').selectedOptions[0].textContent"), of('surah-info').find(source => lang === 'ar' ? source.language === 'ar' : !source.language).title);
      await choose("document.querySelector('[data-quran-intro-source]')", italian.id);
      const surah = Number(await evaluate("document.querySelector('[data-quran-reader] select').value"));
      await pause(800);
      await fits(lang + ' intro');
      await shot(`packs-intro-${lang}`);
      const has = [];
      for (let number = 1; number <= 114; number++) if ((await evaluate(`window.electronAPI.quran.surahIntro({ surah: ${number}, pack: ${JSON.stringify(italian.id)} })`)).data) has.push(number);
      assert.equal(has.length, 112);
      const missing = Array.from({ length: 114 }, (_, i) => i + 1).filter(number => !has.includes(number));
      // A Mushaf page shows the information of the surah it opens with, so the verse list is used here.
      await button(words[lang].verses);
      await until("!!document.querySelector('[data-verse-tab]')", 'verse list');
      await choose("document.querySelector('[data-quran-reader] select')", String(missing[0]));
      await until(`document.body.innerText.includes(${JSON.stringify(words[lang].missing)})`, 'missing surah message');
      win.setContentSize(480, 900);
      await pause(600);
      await fits(lang + ' narrow intro');
      await shot(`packs-missing-${lang}`);
      win.setContentSize(1280, 900);
      await choose("document.querySelector('[data-quran-intro-source]')", of('surah-info')[0].id);
      await until("!document.body.innerText.includes(" + JSON.stringify(words[lang].missing) + ")", 'other source shows again');
      await evaluate("document.querySelector('[data-quran-intro-source]').closest('aside').querySelector('section button').click()");
      // The reciter, with real audio.
      await button(words[lang].arabic);
      await until("!!document.querySelector('[data-quran-reader] svg')", 'page again');
      await choose("document.querySelector('[data-quran-reader] select')", '112');
      await pause(1500);
      await settings();
      await button(words[lang].play);
      await until(`!!${selectWith('Yasser Al-Dosari')}`, 'reciter offered');
      const before = audioHosts.length;
      await choose(selectWith('Yasser Al-Dosari'), dosari.id);
      await until(`window.electronAPI.quran.recitationAudio({ pack: ${JSON.stringify(dosari.id)}, surah: 112, ayah: 1 }).then(r => r.data.audioUrl.includes('yasserAlDosari/112001'))`);
      await until("window.__audio && /yasserAlDosari\\/\\d{6}|_/.test(window.__audio.src) && window.__audio.duration > 0", 'audio loads');
      await evaluate('window.__audio.play().catch(e => String(e))');
      await until('window.__audio.currentTime > 0.5', 'audio plays');
      result[lang] = { opened: surah, missing, audio: await evaluate('({ src: window.__audio.src, duration: window.__audio.duration })'), requests: audioHosts.slice(before) };
      await shot(`packs-audio-${lang}`);
      await evaluate('window.__audio.pause()');
      // The resource screen says which installed packs the reader can use.
      await settings();
      await button(words[lang].resources);
      await button(words[lang].installed);
      await until("document.querySelectorAll('article').length > 30", 'installed list');
      const label = title => evaluate(`(() => { const a = [...document.querySelectorAll('article')].find(a => a.querySelector('h3')?.textContent.trim() === ${JSON.stringify(title)}); return a && a.innerText.includes(${JSON.stringify(words[lang].ready)}); })()`);
      for (const title of ['Shakir', 'Syllables Transliteration', 'Surah Info - Italian', 'Yasser Al-Dosari']) assert.equal(await label(title), true, title + ' ready');
      for (const title of ['Uthmani simple', 'KFGQPC V1 layout (1405H print)', 'Ayah Root']) assert.equal(await label(title), false, title + ' stored');
      await evaluate("[...document.querySelectorAll('article')].find(a => a.querySelector('h3')?.textContent.trim() === 'Uthmani simple').scrollIntoView({ block: 'center' })");
      await fits(lang + ' resources');
      await shot(`packs-resources-${lang}`);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(result));
    app.exit(0);
  })().catch(async error => { console.error(error); console.error(JSON.stringify({ errors })); try { await shot('packs-failure'); } catch {} app.exit(1); });
});
require(path.resolve(__dirname, '../../dist/main/index.js'));
