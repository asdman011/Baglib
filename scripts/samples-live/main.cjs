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
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`, selector); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(350); };
  const data = async code => { const value = await evaluate(code); return value && typeof value === 'object' && 'ok' in value ? (value.ok ? value.data : { error: value.error }) : value; };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.sunnah && !!document.querySelector("[data-app-shell]")', 'app');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!window.electronAPI?.sunnah`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1500);

    const features = await evaluate(`window.electronAPI.features.list('${lang}')`);
    const state = Object.fromEntries((features.data ?? features).map(f => [f.id, f.installed ?? f.status ?? f.phase]));
    check('Quran, Sunnah and poetry are found', ['quran', 'sunnah', 'poetry'].every(id => state[id] === true || state[id] === 'installed'), state);

    // Sunnah: an-Nawawi's Forty only.
    const catalog = await data('window.electronAPI.sunnah.catalog()');
    check('Sunnah sample: an-Nawawi\'s Forty', JSON.stringify(catalog).includes('Nawawi40'), JSON.stringify(catalog).slice(0, 300));
    const found = await data(`window.electronAPI.sunnah.search({ text: 'الأعمال بالنيات' })`);
    check('Sunnah search finds the hadith on intentions', JSON.stringify(found).includes('"Nawawi40:1:1"'), JSON.stringify(found).slice(0, 200));

    // Poetry: install the Mu'allaqat pack, then search.
    await evaluate('window.electronAPI.poetry.importBundled()').catch(() => null);
    const poetry = await until(`window.electronAPI.poetry.status().then(s => { const v = s.data ?? s; return v && (v.ready || v.installed || v.phase === 'ready' || v.state === 'ready') ? v : null; })`, 'poetry ready', 300).catch(async () => evaluate('window.electronAPI.poetry.status()'));
    const poems = await data(`window.electronAPI.poetry.search({ language: 'ar', limit: 20 })`);
    const list = poems?.items ?? poems?.results ?? poems?.poems ?? poems;
    check('poetry sample: the ten Mu\'allaqat', Array.isArray(list) && list.length === 10, { status: poetry, count: Array.isArray(list) ? list.length : JSON.stringify(poems).slice(0, 200) });

    // Quran: the Hafs packs install on first run; Al-Fatihah reads.
    const read = await until(`window.electronAPI.quran.readerCatalog().then(c => { const s = c.data?.sources?.find(x => x.kind === 'script' && x.profile === 'hafs'); return s ? window.electronAPI.quran.read({ script: s.id, surah: 1, from: 1 }) : null; }).then(r => r && r.ok && r.data.ayahs.length ? r.data.ayahs.length : null)`, 'Quran Hafs script', 400);
    check('Quran sample: Al-Fatihah has 7 verses', read === 7, read);
    const sources = await data('window.electronAPI.quran.readerCatalog()');
    const kinds = [...new Set((sources?.sources ?? []).map(s => s.kind + ':' + s.profile))];
    check('no Warsh and no recitations', !kinds.some(k => k.endsWith(':warsh') || k.startsWith('recitation')), kinds);
    await evaluate("document.querySelector('[data-nav-item=quran]').click()"); await pause(6000);
    await shot('quran');

    // Books: a fresh profile seeds the four sample books with their files.
    const folder = path.resolve('samples/books');
    const books = await evaluate('window.electronAPI.getAllBooks().then(b => (b.data ?? b).map(x => ({ title: x.title, path: x.filePath ?? x.sources?.[0]?.filePath ?? null, cover: x.coverImage ?? null })))');
    const wanted = JSON.parse(fs.readFileSync(path.join(folder, 'books.json'), 'utf8')).map(b => b.title);
    check('the four sample books are in the library', wanted.every(title => books.some(b => b.title === title)), books.map(b => b.title));
    check('each sample book has its cover', wanted.every(title => books.find(b => b.title === title)?.cover), books.map(b => [b.title, b.cover]));
    await evaluate("document.querySelector('[data-nav-item=library]').click()"); await pause(3000);
    await shot('library');
    // The Forty is a Sunnah dataset, not a book.
    check('the Forty is not in the library', !books.some(b => /Forty|الأربعون/u.test(b.title)), books.map(b => b.title));
    // Open each sample book in the reader.
    for (const [title, name] of [['تفسير المعوذتين', 'muawwidhatayn'], ['تهافت الفلاسفة', 'tahafut']]) {
      // Click the card's own title, which opens that book (the first Read button belongs to the featured banner).
      const opened = await evaluate(`(() => { const card = [...document.querySelectorAll('[data-library-book-card]')].find(el => el.querySelector('h3')?.textContent.includes(${JSON.stringify(title)})); if (!card) return false; card.querySelector('h3').click(); return true; })()`);
      await pause(7000);
      const reading = await evaluate(`document.querySelectorAll('[data-library-book-card]').length === 0 && document.body.innerText.includes(${JSON.stringify(title)})`);
      check(`opens the sample ${name}`, opened && reading, { opened, reading });
      await shot(`reader-${name}`);
      await evaluate("document.querySelector('[data-nav-item=library]').click()"); await pause(2500);
    }
    await evaluate("document.querySelector('[data-nav-item=sunnah]').click()"); await pause(4000);
    const sunnahText = await evaluate('document.body.innerText');
    check('the Sunnah screen shows the Forty', /النووية|Nawawi/u.test(sunnahText), sunnahText.slice(0, 200));
    await shot('sunnah');
    await evaluate("document.querySelector('[data-nav-item=bayan]').click()"); await pause(4000);
    await shot('poetry');

    check('no console errors', errors.length === 0, errors.slice(0, 5));
    const ok = results.every(Boolean);
    console.log('RESULT', lang, ok ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(ok ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { await shot('failure'); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
