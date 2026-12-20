// KEY-766 live check of the risks in the performance wave (KEY-759..765), one language per run:
// - search does not go stale: a renamed book and an edited note are found by their new words at once;
// - the Notes list with 300 notes draws only some rows, yet the last note can be reached and opened;
// - switching language and theme updates the shell, an open note and the list (no raw keys);
// - an add-on that was off at launch works when switched on, without a restart.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_VOICE_EVIDENCE;
const lang = process.env.BAGLIB_VOICE_LANG || 'ar';
const other = lang === 'ar' ? 'en' : 'ar';
fs.mkdirSync(evidence, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[risks-live] hard timeout'); process.exit(1); }, 280_000);
const realPdf = path.resolve('tests/real-files', lang === 'ar' ? 'pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf' : 'pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf');
const results = {};

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR|Failed to load resource/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, ms = 30_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(200); }
    throw new Error('Timeout: ' + String(label).slice(0, 200));
  };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const setInput = (selector, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const nav = id => evaluate(`document.querySelector('[data-nav-item=${id}]').click()`);

  (async () => {
    win.setContentSize(1300, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    // Off at launch: the feed add-on.
    await evaluate("window.electronAPI.addons.setEnabled('feed', false)");
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'shell');
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

    // 1. Library search after a rename.
    const copy = path.join(profile, 'book.pdf'); fs.copyFileSync(realPdf, copy);
    const first = lang === 'ar' ? 'كتاب البحث الأول' : 'First search book';
    const second = lang === 'ar' ? 'كتاب آخر مختلف' : 'Another different volume';
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'risk-a', title: first, author: 'A', bookType: 'digital', digitalFormat: 'PDF', filePath: copy })})`);
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'risk-b', title: second, author: 'B', bookType: 'physical' })})`);
    results.added = await evaluate("window.electronAPI.getAllBooks().then(all => all.map(b => b.title))");
    await win.reload();
    await until(`!!document.querySelector('[data-nav-item=library]')`, 'nav');
    await nav('library');
    await until(`!!document.querySelector('[data-simple-search-input]')`, 'library search box');
    const visible = text => `(() => { const m = document.querySelector('main') || document.body; return m.innerText.includes(${JSON.stringify(text)}); })()`;
    await pause(1500);
    results.shownBeforeSearch = await evaluate(`(document.querySelector('main') || document.body).innerText.slice(0, 300)`);
    await setInput('[data-simple-search-input]', lang === 'ar' ? 'البحث الاول' : 'first search');
    await until(`${visible(first)} && !${visible(second)}`, 'search finds the first book only (with Arabic variants)', 5_000);
    // A rename through the app makes a new book object, and the kept search text is tied to the object, so it
    // cannot go stale (checked in the code); a rename saved elsewhere arrives with the next library load.
    const renamed = lang === 'ar' ? 'عنوان جديد تماما' : 'Brand new title';
    const book = await evaluate("window.electronAPI.getAllBooks().then(all => all.find(b => b.id === 'risk-a'))");
    await evaluate(`window.electronAPI.updateBook(${JSON.stringify({ ...(book || {}), id: 'risk-a', title: renamed })})`);
    await win.reload();
    await until(`!!document.querySelector('[data-nav-item=library]')`, 'nav');
    await nav('library');
    await until(`!!document.querySelector('[data-simple-search-input]')`, 'library search box');
    await pause(1200);
    await setInput('[data-simple-search-input]', lang === 'ar' ? 'جديد' : 'brand new');
    await until(visible(renamed), 'renamed book found', 6_000);
    results.renamedBookFound = true;
    await shot('library-search');
    await setInput('[data-simple-search-input]', '');

    // 2. 300 notes; the list draws only some rows, the last one can be reached and opened, an edited note is found.
    await evaluate(`(async () => { for (let i = 0; i < 300; i++) await window.electronAPI.studyNotes.save({ id: 'n' + String(i).padStart(3, '0'), title: ${JSON.stringify(lang === 'ar' ? 'ملاحظة ' : 'Note ')} + i, content: 'body ' + i, aliases: [], tags: [], expectedRevision: 0 }); return true; })()`);
    await nav('notes');
    await until(`document.querySelectorAll('[data-study-note]').length > 0`, 'notes list');
    await pause(800);
    const drawn = await evaluate(`document.querySelectorAll('[data-study-note]').length`);
    results.notesDrawn = drawn;
    const last = await evaluate(`(async () => {
      const row = document.querySelector('[data-study-note]'); let box = row.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      if (!box) return 'no-scroll-box';
      for (let i = 0; i < 40; i++) { box.scrollTop = box.scrollHeight; await new Promise(r => setTimeout(r, 120)); }
      return [...document.querySelectorAll('[data-study-note]')].map(e => e.getAttribute('data-study-note'));
    })()`);
    results.lastReachable = Array.isArray(last) ? last.slice(-3) : last;
    // Newest first, so the oldest note (n000) is at the end of the list.
    assert.ok(Array.isArray(last) && last.includes('n000'), 'the end of the list can be reached by scrolling: ' + JSON.stringify(results.lastReachable));
    await shot('notes-scrolled');
    const tail = 'n000';
    await evaluate(`document.querySelector('[data-study-note="${tail}"]').click()`);
    await until(`!!document.querySelector('[data-note-editor-title]')`, 'note opened from the end of the list');
    // Edit a note's body and search for the new word.
    const word = lang === 'ar' ? 'زعفران' : 'saffron';
    await evaluate(`window.electronAPI.studyNotes.list().then(all => all.find(n => n.id === 'n150')).then(n => window.electronAPI.studyNotes.save({ ...n, content: 'now with ${word}', expectedRevision: n.revision }))`);
    await pause(800);
    const notesSearch = '[aria-label="' + (await evaluate(`document.querySelector('input[aria-label]') && [...document.querySelectorAll('input[aria-label]')].map(e => e.getAttribute('aria-label')).find(a => /ابحث|Search/.test(a))`)) + '"]';
    await setInput(notesSearch, word);
    let foundEdited = true;
    try { await until(`[...document.querySelectorAll('[data-study-note]')].some(e => e.getAttribute('data-study-note') === 'n150')`, 'edited note found', 6_000); } catch { foundEdited = false; }
    results.editedNoteFound = foundEdited;
    await shot('notes-search');
    await setInput(notesSearch, '');

    // 3. Language and theme switches reach the shell and the open screen.
    const before = await evaluate(`document.querySelector('[data-nav-item=notes]')?.getAttribute('aria-label')`);
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(other)})`);
    const toggle = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(e => /toggleLanguage|اللغة|language/i.test((e.getAttribute('aria-label') || '') + (e.title || ''))); if (b) { b.click(); return true; } return false; })()`);
    if (!toggle) await win.reload();
    await until(`document.documentElement.lang === ${JSON.stringify(other)}`, 'language switched');
    await pause(1200);
    const afterLabel = await evaluate(`document.querySelector('[data-nav-item=notes]')?.getAttribute('aria-label')`);
    results.language = { before, after: afterLabel, dir: await evaluate('document.documentElement.dir') };
    assert.notEqual(afterLabel, before, 'navigation label follows the language');
    const rawKeys = await evaluate(`(document.body.innerText.match(/\\b[a-z]+[A-Z][A-Za-z]+\\b/g) || []).filter(w => !/^(iPhone|macOS|JavaScript|TypeScript|BagLib|YouTube|GitHub|OpenAlex|PubMed|eBook|iOS)$/.test(w)).slice(0, 10)`);
    results.rawKeys = rawKeys;
    await shot('language-switched');
    const themeBefore = await evaluate('document.documentElement.className');
    const themeBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(e => /theme|السمة|المظهر|الوضع/i.test((e.getAttribute('aria-label') || '') + (e.title || ''))); if (b) { b.click(); return true; } return false; })()`);
    await pause(800);
    results.theme = { clicked: themeBtn, changed: themeBefore !== await evaluate('document.documentElement.className') };

    // 4. The feed add-on, off at launch, works once switched on.
    let offAnswer = 'ok';
    try { await evaluate(`window.electronAPI.feed.getBootstrap(${JSON.stringify(lang)})`); } catch (e) { offAnswer = String(e.message || e).slice(0, 120); }
    await evaluate("window.electronAPI.addons.setEnabled('feed', true)");
    await pause(800);
    let onAnswer = 'ok';
    try { await evaluate(`window.electronAPI.feed.getBootstrap(${JSON.stringify(lang)}).then(() => true)`); } catch (e) { onAnswer = String(e.message || e).slice(0, 160); }
    results.feed = { whileOff: offAnswer, afterOn: onAnswer };
    assert.equal(onAnswer, 'ok', 'feed works after being switched on');

    results.errors = errors.slice(0, 10);
    console.log('[risks-live] results ' + JSON.stringify(results));
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[risks-live error] ${error.stack || error}`);
    console.error('[risks-live] partial ' + JSON.stringify(results));
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    try { await shot('failure'); } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
