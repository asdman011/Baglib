// KEY-809 / KEY-810: the guides of Sunnah, Feed, Planner, Al-Bayan, Pathways and Review, played with a real mouse and a real
// keyboard, as a new user would. Run: npx electron scripts/first-book-live/main.cjs en guides=planner,pathways,cards
module.exports = async ({ js, until, shot, click, box, input, type, step, win, check, lang, pause }) => {
  const ar = lang === 'ar', asked = process.argv.find(word => word.startsWith('guides='))?.slice(7).split(',') ?? ['planner', 'pathways', 'cards'];
  const key = async code => { for (const kind of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode: code }); await pause(250); };
  const rest = async (x = 720, y = 560) => { input('mouseMove', x, y); await pause(300); };
  const place = async view => { await until("!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places closed'); await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(300); await click(`[data-app-launcher-panel="open"] [data-nav-item="${view}"]`); await rest(); };
  const begin = async (view, tour, ms = 90_000) => { await place(view); await until(`!!document.querySelector('[data-tour-offer="${tour}"]')`, `offer of ${tour}`, ms); await shot(`${tour}-offer`); await click('[data-tour-offer-yes]'); };
  const ended = async tour => { await until("!document.querySelector('[data-tour-card]')", `${tour} guide ends`, 6000); check(`the ${tour} guide reaches its end`, await js(`window.electronAPI.settings.get('onboarding.v1').then(v => v.tours?.done?.${tour} === true)`)); };
  const fill = () => click('[data-tour-fill]');
  await click('[data-welcome-leave]'); await until("!!document.querySelector('[data-first-steps]') && !document.querySelector('[data-welcome]')", 'Home');
  const words = () => js("[...document.querySelectorAll('[data-quran-mushaf=\"\"] .mushaf-svg-surface [data-surah][data-aya]')].map(e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, s: +e.dataset.surah, a: +e.dataset.aya }; })");
  const openQuran = async () => {
    await until("window.electronAPI.quran.readerCatalog().then(r => r.ok && r.data.sources.some(s => s.kind === 'mushaf-layout') && r.data.sources.some(s => s.kind === 'tafsir') && r.data.sources.some(s => s.kind === 'translation') && r.data.sources.some(s => s.kind === 'ayah-theme'))", 'the Quran is unpacked', 120_000);
    await click('[data-pinned-place=quran]'); await until("document.querySelectorAll('[data-quran-mushaf=\"\"] .mushaf-svg-surface [data-aya]').length > 5", 'the page', 40_000); await pause(900);
    await js("document.querySelector('[data-tour-offer-no]')?.click()");
  };
  const press = async at => { input('mouseMove', at.x, at.y); await pause(60); input('mouseDown', at.x, at.y); input('mouseUp', at.x, at.y); };
  const pageNow = () => js("Number(document.querySelector('[data-quran-page-input]').value)");
  const settle = async page => { await until(`Number(document.querySelector('[data-quran-page-input]').value) === ${page} && !!document.querySelector('[data-quran-slot="${page}"] [data-quran-mushaf=""] [data-aya]')`, `page ${page}`); await pause(450); };
  const choice = async (selector, value) => { await js(`(() => { const e = document.querySelector('${selector}'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '${value}'); e.dispatchEvent(new Event('change', { bubbles: true })); })()`); await pause(400); };
  const guides = {
    /** KEY-814: the Mushaf: pages on a strip, one joined selection, the ayah bar, the side list, themes and options. */
    async quran() {
      await openQuran(); await shot('mushaf');
      await js("window.said = []; new MutationObserver(() => { for (const e of document.querySelectorAll('[data-quran-reader] [role=status]:not(.sr-only)')) { const s = e.innerText.trim(); if (s && !window.said.includes(s)) window.said.push(s); } }).observe(document.body, { subtree: true, childList: true, characterData: true })");
      const strip = await box('[data-quran-strip]');
      for (const page of [2, 3, 4]) { await key('Left'); await settle(page); }
      win.webContents.sendInputEvent({ type: 'mouseWheel', x: strip.x + strip.w / 2, y: strip.y + 200, deltaX: 0, deltaY: -120 }); await settle(5); check('the wheel turns one page', await pageNow() === 5);
      for (let i = 0; i < 4; i++) { await key('Left'); await pause(70); } await settle(9);
      check('pages turned with no message in between', (await js('window.said.join(" | ")')) === '', await js('window.said.join(" | ")'));
      const middle = await js("(() => { const r = document.querySelector('[data-quran-mushaf=\"\"] .mushaf-svg-surface').getBoundingClientRect(), b = document.querySelector('[data-quran-strip]').getBoundingClientRect(); return Math.abs(r.x + r.width / 2 - b.x - b.width / 2); })()");
      check('the page stands in the middle', middle < 3, String(middle)); await shot('turned');
      await click('[data-quran-turn="10"]'); await settle(10);
      // The person's drag over several lines.
      const w = await words(), rows = [...new Set(w.map(word => Math.round(word.y / 25)))].sort((a, b) => a - b), near = (row, side) => w.filter(word => Math.abs(word.y / 25 - row) < .9).sort((a, b) => side * (a.x - b.x));
      const from = near(rows[3], -1)[3], to = near(rows[Math.min(rows.length - 2, 9)], 1)[3];
      input('mouseMove', from.x, from.y); input('mouseDown', from.x, from.y); for (let i = 1; i <= 12; i++) { input('mouseMove', from.x + (to.x - from.x) * i / 12, from.y + (to.y - from.y) * i / 12, { modifiers: ['leftButtonDown'] }); await pause(25); } input('mouseUp', to.x, to.y); await pause(300);
      const range = await js("document.querySelector('[data-quran-region=range]')?.getAttribute('d') ?? ''");
      check('the selection is one block', (range.match(/M/g) || []).length === 1, range.slice(0, 80)); await until("!!document.querySelector('[data-quran-ayah-bar]')", 'the bar'); await shot('selection');
      await click('[data-ayah-tool=highlight]'); await pause(200); await shot('colours'); await click('[data-ayah-color=emerald]'); await until("!!document.querySelector('[data-quran-region=mark]')", 'the highlight'); check('the choice is let go', await js("!document.querySelector('[data-quran-region=range]') && !document.querySelector('[data-quran-ayah-bar]')"));
      const one = (await words())[4]; await press(one); await until("!!document.querySelector('[data-quran-ayah-bar]')", 'the bar on an ayah'); check('the whole ayah is marked, and no card opens', await js("!!document.querySelector('[data-quran-region=selected]') && !document.querySelector('[data-quran-reader] [role=dialog]')")); await shot('ayah');
      await click('[data-ayah-tool=save]'); await until("!!document.querySelector('[data-quran-list-chooser]')", 'the lists'); await until("!!document.querySelector('[data-list-choice=starred]')", 'Starred'); await pause(250); await click('[data-list-choice=starred]'); await click('[data-list-choice-new]'); await type(ar ? 'الآخرة' : 'Afterlife'); await key('Return'); await until("document.querySelectorAll('[data-list-choice][aria-checked=true]').length === 2", 'two lists'); await shot('saved'); await key('Escape');
      await key('Escape'); check('the choice stays while the lists are used', await js("window.electronAPI.personalLists.invoke('all').then(r => r.data.filter(l => l.counts.ayah === 1).length)") === 2);
      await click('[data-quran-contents]'); await pause(300); await shot('surahs'); await click('[data-quran-surah-search]'); await type(ar ? 'الكهف' : 'kahf'); await key('Return'); await settle(293); check('a surah is found and opened', true);
      await press((await words())[3]); await until("!!document.querySelector('[data-quran-ayah-bar]')", 'the bar'); await click('[data-ayah-tool=note]'); await until("!!document.querySelector('[data-note-side-panel]') && getComputedStyle(document.querySelector('[data-note-side-panel]')).visibility === 'visible'", 'the note'); await until("document.activeElement.matches('[data-note-side-panel] .cm-content')", 'the cursor'); await type('note'); await until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the note is kept'); await shot('note'); await key('Escape');
      await until("!!document.querySelector('[data-quran-note-mark]')", 'the mark in the margin');
      await click('[data-quran-side-close]'); await pause(300);
      await press((await words())[3]); await until("!!document.querySelector('[data-quran-ayah-bar]')", 'the bar'); await click('[data-ayah-tool=about]'); await until("!!document.querySelector('[data-quran-verse-window] [data-verse-tafsir]')", 'the tafsir'); await pause(700); await shot('tafsir'); check('the page stays in use beside the tafsir', await js("document.querySelectorAll('[data-quran-mushaf=\"\"] [data-aya]').length > 5")); await click('[data-verse-window-close]');
      await click('[data-quran-options]'); await until("!!document.querySelector('[data-quran-options-panel]')", 'the options'); await pause(200); await shot('options'); await js("document.querySelector('[data-quran-sources] summary').click()"); await pause(250); await shot('options-sources');
      if (await js("!!document.querySelector('[data-quran-option=themes]')")) { await click('[data-quran-option=themes]'); await key('Escape'); await until("document.querySelectorAll('[data-quran-theme-title]').length > 0", 'the themes'); await pause(500); await shot('themes'); } else console.log('PASS no theme data here'), await key('Escape');
      win.setContentSize(960, 680); await pause(900); check('the bar fits a narrow window', await js("(() => { const e = document.querySelector('[data-quran-bar]'); return e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; })()")); await shot('narrow'); win.setContentSize(1440, 900);
      const said = await js('window.said.join(" | ")'); check('nothing was ever said to be missing', !/install|ثبّت|تثبيت/i.test(said), said);
    },
    /** KEY-815: the titles of the themes in the margin never cover each other, and stay beside the page. */
    async themes() {
      await openQuran(); await click('[data-quran-options]'); await click('[data-quran-option=themes]'); await key('Escape');
      const goto = async page => { await js(`(() => { const e = document.querySelector('[data-quran-page-input]'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${page}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await key('Return'); await settle(page); await until("document.querySelectorAll('[data-quran-mushaf=\"\"] [data-quran-theme-title]').length > 0", `themes of ${page}`); await pause(250); };
      const look = () => js("(() => { const page = document.querySelector('[data-quran-mushaf=\"\"] .mushaf-svg-surface').getBoundingClientRect(), t = [...document.querySelectorAll('[data-quran-mushaf=\"\"] [data-quran-theme-title]')].map(e => { const r = e.getBoundingClientRect(); return { y: r.top, b: r.bottom, x: r.left, shown: getComputedStyle(e).visibility === 'visible' }; }); return { n: t.length, over: t.some((a, i) => t.some((b, j) => j > i && a.y < b.b - 1 && b.y < a.b - 1)), out: t.some(a => a.y < page.top - 2 || a.b > page.bottom + 48 || a.x < page.right - 2), hidden: t.some(a => !a.shown) }; })()");
      const wrong = []; let most = 0;
      for (const page of [56, 57, 2, 50, 106, 187, 221, 262, 305, 322, 446, 502, 531, 553, 582, 591, 599, 601, 604]) { await goto(page); const seen = await look(); most = Math.max(most, seen.n); if (seen.over || seen.out || seen.hidden) wrong.push(`${page}: ${JSON.stringify(seen)}`); if ([57, 582, 604].includes(page)) await shot(`themes-${page}`); }
      check(`no title covers another (up to ${most} on a page)`, wrong.length === 0, wrong.join(' '));
      win.setContentSize(1000, 700); await pause(900); await goto(57); const narrow = await look(); await shot('themes-narrow'); check('nor in a narrow window', !narrow.over && !narrow.hidden, JSON.stringify(narrow)); win.setContentSize(1440, 900);
    },
    /** KEY-819: words chosen in a book have the app's one menu. */
    async bookmenu() {
      await js("document.querySelector('[data-first-step=read], [data-first-step]').click()"); await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 3", 'the book', 40_000); await pause(1200);
      const at = await js("(() => { const s = [...document.querySelectorAll('.pdf-page-container .textLayer span')].find(e => e.textContent.trim().length > 6 && e.checkVisibility()), r = s.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
      for (const n of [1, 2]) for (const kind of ['mouseDown', 'mouseUp']) input(kind, at.x, at.y, { clickCount: n }); await pause(700); for (const kind of ['mouseDown', 'mouseUp']) input(kind, at.x, at.y, { button: 'right' });
      await until("!!document.querySelector('[role=menu]')", 'the menu'); const ids = await js("[...document.querySelectorAll('[role=menu] [role=menuitem]')].map(e => e.dataset.menuAction).join()"); check('the menu of words in a book', ids === 'lookup,explain,highlight,note,makeCard,copy,more-actions', ids); await shot('book-menu');
      await js("document.querySelector('[data-menu-swatch=emerald]').click()"); await until("document.querySelectorAll('.pdf-page-container [data-mark-id]').length > 0", 'the highlight'); check('a colour beside the item marks the words', true);
    },
    /** KEY-819: the notes screen: citations, a list with the passages, folders that move, a note without a Save button, and the one menu in a book. */
    async notes() {
      const shown = "(s => [...document.querySelectorAll(s)].filter(e => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1))", frame = "document.querySelector('[data-quicknote-frame]').contentDocument";
      const save = note => js(`window.electronAPI.studyNotes.save(${JSON.stringify({ aliases: [], tags: [], ...note })}).then(n => n.id)`), kept = id => js(`window.electronAPI.studyNotes.list().then(l => l.find(n => n.id === '${id}')?.content ?? null)`);
      await until("window.electronAPI.quran.readerCatalog().then(r => r.ok && r.data.sources.some(s => s.kind === 'script'))", 'the text of the Quran', 180_000);
      const words = '[[quran:hafs:1:4|1:4]]\n\nCompare this with [[quran:hafs:14:20|14:20]] today.\n\nFSRS تؤخر البطاقة التي أحفظها جيدًا.\n\nتجويد lessons are on Sunday.';
      const id = await save({ title: 'One word', tags: ['tajweed'], content: words }); await save({ title: 'Plain', content: 'Just words.' });
      await click('[data-pinned-place=notes]'); await until(`!!document.querySelector('[data-study-note="${id}"]')`, 'the list', 40_000); await js("document.querySelector('[data-tour-offer-no]')?.click()"); await click(`[data-study-note="${id}"]`);
      const from = ar ? 'الفاتحة: ٤' : 'Al-Fatihah 1:4';
      await until(`${shown}('[data-note-passage]')[0]?.innerText.includes('${from}')`, 'the passage over the note'); await until(`${frame}.querySelectorAll('affine-link a').length === 1`, 'the note is open', 40_000); await pause(500); await shot('notes-page');
      check('the ayah stands over the note, with a dash and its surah', await js(`(t => t.includes('— ${from}') && /[\\u0600-\\u06ff]{3}/.test(t))(${shown}('[data-note-passage]')[0].innerText)`));
      check('the list has the ayah and its surah', await js(`(e => !!e.querySelector('[data-note-passage-line]') && e.innerText.includes('${from}'))(document.querySelector('[data-study-note="${id}"]'))`));
      check('no bracketed link is in sight', await js(`!(document.body.innerText + ${frame}.querySelector('affine-note').innerText).includes('[[')`));
      const sides = await js(`[...${frame}.querySelectorAll('.affine-paragraph-block-container')].map(e => e.getAttribute('dir')).join()`); check('a line stands on the side of its language', sides === 'ltr,rtl,ltr', sides);
      check('one bar over the note', await js(`(() => { const p = ${shown}('[data-note-editor-pane]')[0].getBoundingClientRect(), t = ${shown}('[data-note-editor-title]')[0].getBoundingClientRect(); return t.top - p.top < 90; })()`));
      const text = await box('[data-quicknote-frame]'), line = await js(`(r => ({ x: r.right, y: r.top + r.height / 2 }))(${frame}.querySelector('.affine-paragraph-block-container .inline-editor').getBoundingClientRect())`);
      for (const kind of ['mouseDown', 'mouseUp']) input(kind, text.x + line.x - 4, text.y + line.y); await pause(300); await key('End'); await type(' More.'); await until(`window.electronAPI.studyNotes.list().then(l => l.find(n => n.id === '${id}').content.includes('today. More.'))`, 'saved without a button', 15_000);
      check('the note keeps its links as they were written', await kept(id) === words.replace('today.', 'today. More.'), await kept(id));
      // Folders
      const order = () => js("[...document.querySelectorAll('[data-notes-folder]')].map(e => e.dataset.notesFolder).filter(Boolean).join()"), before = await order();
      check('there are folders to move', before === 'quran,sunnah,other' || before === 'quran,other', before);
      const a = await box('[data-notes-folder=other]'), b = await box('[data-notes-folder=quran]');
      input('mouseMove', a.x + 40, a.y + 10); input('mouseDown', a.x + 40, a.y + 10); for (let i = 1; i <= 8; i++) { input('mouseMove', a.x + 40, a.y + 10 + (b.y + 4 - a.y - 10) * i / 8, { modifiers: ['leftButtonDown'] }); await pause(60); } await shot('notes-folder-drag'); input('mouseUp', b.x + 40, b.y + 4); await pause(600);
      if (!(await order()).startsWith('other')) { await js("document.querySelector('[data-notes-folder=other]').focus()"); for (let i = 0; i < 3 && !(await order()).startsWith('other'); i++) { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Up', modifiers: ['alt'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Up', modifiers: ['alt'] }); await pause(500); } check('moved by the keyboard (the drag of this test window does not start a real one)', true); }
      check('a folder has another place', (await order()).startsWith('other,quran'), await order());
      // A new note
      await click('[data-new-note-button]'); await until(`${shown}('[data-note-editor-title]')[0]?.value === '' && ${frame}.querySelector('affine-note') && !${frame}.querySelector('affine-link')`, 'an empty note'); await pause(900); await click('[data-note-editor-title]'); await type('Begun now'); await key('Return'); await pause(400); await type('Its first words'); await until("window.electronAPI.studyNotes.list().then(l => l.some(n => n.title === 'Begun now' && n.content === 'Its first words'))", 'the new note is kept', 12_000); await type(' and more'); await until("window.electronAPI.studyNotes.list().then(l => l.some(n => n.content === 'Its first words and more'))", 'and goes on', 15_000);
      check('it is one note', await js("window.electronAPI.studyNotes.list().then(l => l.filter(n => n.content.startsWith('Its first')).length)") === 1); await shot('notes-new');
      const right = async selector => { const at = await box(selector); for (const kind of ['mouseDown', 'mouseUp']) input(kind, at.x + Math.min(at.w / 2, 120), at.y + 20, { button: 'right' }); await until("!!document.querySelector('[role=menu]')", 'the menu'); };
      const menu = () => js("[...document.querySelectorAll('[role=menu] [role=menuitem]')].map(e => e.dataset.menuAction).join()");
      await right(`[data-study-note="${id}"]`); check('the menu: open, keep, take, the rest', await menu() === 'source,lists,add-to-folder,srs,copy,export,more-actions,delete', await menu()); await shot('notes-menu'); await key('Escape');
      // Its source opens the Quran.
      await click(`[data-study-note="${id}"]`); await until(`${frame}.querySelectorAll('affine-link a').length === 1`, 'the note again'); await pause(600);
      const link = await js(`(r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(${frame}.querySelector('affine-link a').getBoundingClientRect())`), at = await box('[data-quicknote-frame]'); for (const kind of ['mouseDown', 'mouseUp']) input(kind, at.x + link.x, at.y + link.y);
      await until("!!document.querySelector('[data-quran-reader]') || !!document.querySelector('[data-quran-strip]')", 'the citation opens the Quran', 40_000); check('a citation in the text opens its source', true);
    },
    /** KEY-817: one menu, reciting a range, auto-scroll, ribbons, note marks, the bar and the subjects. */
    async marks() {
      await openQuran();
      const labels = () => js("[...document.querySelectorAll('[role=menu] [role=menuitem]')].map(e => e.dataset.menuAction).join()");
      const set = (selector, value) => js(`(() => { const e = document.querySelector('${selector}'); Object.getOwnPropertyDescriptor((e.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement).prototype, 'value').set.call(e, '${value}'); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
      const goto = async page => { await js("document.querySelector('[data-quran-page-input]').focus()"); await set('[data-quran-page-input]', page); await key('Return'); await settle(page); };
      const right = at => { for (const kind of ['mouseDown', 'mouseUp']) input(kind, at.x, at.y, { button: 'right' }); };
      await goto(300); check('a far page lands in the middle', await js("(() => { const s = document.querySelector('[data-quran-slot=\"300\"]').getBoundingClientRect(), b = document.querySelector('[data-quran-strip]').getBoundingClientRect(); return Math.abs(s.x + s.width / 2 - b.x - b.width / 2) < 3; })()"));
      // The word's button waits for a pointer that comes slowly over other words.
      const at = (await words())[30]; input('mouseMove', at.x - 40, at.y); await pause(80); input('mouseMove', at.x, at.y); await until("!!document.querySelector('[data-quran-word-actions]')", 'the button of a word'); const name = await js("document.querySelector('[data-quran-word-actions]').dataset.quranWordActions"), b = await box('[data-quran-word-actions]');
      for (let i = 1; i <= 10; i++) { input('mouseMove', at.x + (b.x + 14 - at.x) * i / 10, at.y + (b.y + 18 - at.y) * i / 10); await pause(60); } await pause(900);
      check('the button of the word stays while the pointer travels to it', await js("document.querySelector('[data-quran-word-actions]')?.dataset.quranWordActions") === name);
      await click('[data-quran-word-menu]'); await pause(250); const fromWord = await labels(); await key('Escape'); await rest(1300, 300); await pause(800); right(at); await pause(300); const fromPage = await labels(); await shot('menu'); await key('Escape'); check('the same menu from the word and from the page', fromWord && fromWord === fromPage, `${fromWord} | ${fromPage}`);
      // A bookmark, a note on a word, and their places.
      right(at); await pause(250); await click('[data-menu-action=place]'); await until("!!document.querySelector('[data-quran-place-chooser]')", 'the bookmarks'); await type(ar ? 'الحفظ' : 'Hifz'); await click('[data-place-new]'); await until("!!document.querySelector('[data-quran-mushaf=\"\"] [data-quran-ribbon]')", 'the ribbon');
      right(at); await pause(250); await click('[data-menu-action=note-word]'); await until("!!document.querySelector('[data-note-side-panel]')", 'the note'); await pause(400); await until("document.activeElement.matches('[data-note-side-panel] .cm-content')", 'the cursor'); await type('helpers'); await until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the note is kept'); await key('Escape'); await until("!!document.querySelector('[data-quran-mushaf=\"\"] [data-quran-note-mark]') && !!document.querySelector('[data-quran-mushaf=\"\"] [data-quran-word-note]')", 'the mark and the line under the word'); await shot('marked');
      const clear = await js("(() => { const r = s => document.querySelector('[data-quran-mushaf=\"\"] ' + s).getBoundingClientRect(), page = r('.mushaf-svg-surface'), first = r('[id^=md-line]'), name = r('[id^=md-non-quranic-header-juz]'), ribbon = r('[data-quran-ribbon]'), note = r('[data-quran-note-mark]'); return ribbon.bottom < first.top && (ribbon.left >= name.right || ribbon.bottom <= name.top) && ribbon.right <= page.right && note.left >= page.right; })()"); check('the ribbon ends before the text, clear of the name, and the note mark is outside the page', clear);
      // The bar: every list, the narrower and wider choice, and the subjects with their ayahs.
      for (const tab of ['places', 'notes', 'highlights', 'lists']) { await click(`[data-quran-bar-tab=${tab}]`); await pause(350); check(`${tab}: the choice of what is shown is one line`, await js("document.querySelector('[data-quran-scope]').offsetHeight <= 28 && document.querySelector('[data-quran-scope]').scrollWidth <= document.querySelector('[data-quran-scope]').clientWidth + 1")); }
      await until("document.querySelector('[data-quran-subjects]')?.dataset.quranSubjects === 'ready'", 'the subjects'); await shot('lists'); await click('[data-quran-topic]'); await until("[...document.querySelectorAll('[data-quran-subject-ayah] p')].some(e => /[\u0621-\u064a]/.test(e.innerText))", 'the ayahs of a subject'); await shot('subject');
      const apart = await js("(() => { const r = s => document.querySelector(s).getBoundingClientRect(), bar = r('[data-quran-marks-bar]'), list = r('[data-quran-marks-panel]'), strip = r('[data-quran-strip]'); const cut = (a, b) => a.left < b.right - 1 && b.left < a.right - 1; return !cut(bar, strip) && !cut(list, strip) && !cut(bar, list); })()"); check('the bar and its list have a place of their own', apart);
      const side = await js("document.querySelector('[data-quran-marks-lane]').dataset.quranMarksLane"); await js("document.querySelector('[data-quran-bar-handle]').focus()"); await key(side === 'left' ? 'Right' : 'Left'); await pause(300); check('the bar moves by keyboard', await js("document.querySelector('[data-quran-marks-lane]').dataset.quranMarksLane") !== side); await click('[data-quran-marks-close]');
      // Verse by verse: quiet buttons, auto-scroll that waits for the pointer, and a range over two surahs recited twice.
      await click('[data-quran-mode=verse]'); await until("document.querySelectorAll('[data-verse]').length > 3", 'the ayahs'); await rest(1410, 480); await pause(600); const seen = () => js("[...document.querySelectorAll('[data-verse-tools]')].filter(e => getComputedStyle(e).opacity !== '0').length"); check('no ayah shows its buttons by itself', await seen() === 0); await rest(720, 520); await pause(400); check('one ayah shows them under the pointer', await seen() === 1); await shot('verse');
      const state = () => js("(() => { const e = document.querySelector('[data-quran-verse-list]'); return [e.dataset.autoScroll, e.scrollTop]; })()"); await js("document.querySelector('[data-auto-scroll-button]').click()"); await rest(1410, 480); await pause(900); const a1 = await state(); await rest(720, 520); await pause(300); const a2 = await state(); await pause(700); const a3 = await state(); await rest(1410, 480); await pause(700); const a4 = await state();
      check('auto-scroll runs, waits on an ayah, and goes on', a1[0] === 'running' && a1[1] > 5 && a2[0] === 'paused' && a3[1] === a2[1] && a4[1] > a3[1], JSON.stringify([a1, a2, a3, a4])); await click('[data-auto-scroll-stop]');
      await js("document.querySelector('[data-verse-listen]').click()"); await until("!!document.querySelector('[data-quran-player]')", 'the player'); await pause(700); check('the player is under the text, never over it', await js("document.querySelector('[data-quran-player]').getBoundingClientRect().top >= document.querySelector('[data-quran-verse-list]').getBoundingClientRect().bottom - 1")); await shot('player');
      await click('[data-player-repeat]'); await pause(300); await click('[data-player-choice="times:2"]'); await click('[data-player-choice="each:range"]'); await shot('repeat'); await key('Escape'); await pause(250); await click('[data-player-what]'); await pause(300); await click('[data-player-choice="kind:range"]'); await pause(150); await set('[data-recite-surah=from]', 112); await pause(80); await set('[data-recite-ayah=from]', 4); await set('[data-recite-surah=to]', 113); await pause(80); await click('[data-recite-start]');
      await js("window.heard = []; window.ear = setInterval(() => { const p = document.querySelector('[data-quran-player]').dataset, s = p.playerAt + ' ' + p.playerRound; if (heard.at(-1) !== s) heard.push(s); const bar = document.querySelector('[data-player-seek]'); if (+bar.max > 2 && +bar.value < +bar.max - 1.2) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(bar, +bar.max - .6); bar.dispatchEvent(new Event('input', { bubbles: true })); } }, 250)");
      await until("'playerEnded' in document.querySelector('[data-quran-player]').dataset", 'the end of the range', 45_000); const heard = await js('clearInterval(ear), heard.filter(h => /^11[23]:/.test(h)).join()'); check('a range over two surahs is recited twice and stops', heard === '112:4 1,113:1 1,112:4 2,113:1 2', heard); await click('[data-player-close]');
      // What was saved is in the notes log, in the same lists.
      await js("window.electronAPI.personalLists.invoke('add', 'starred', { itemKind: 'ayah', itemRef: 'quran:hafs:18:10', label: 'x' })"); await click('[data-pinned-place=notes]'); await until("!!document.querySelector('[data-notes-folder-tree]')", 'the notes log'); await pause(700); await js("document.querySelector('[data-notes-folder-tree] [data-notes-folder=quran]').click()"); await until("!!document.querySelector('[data-notes-folder=\"quran/lists\"]')", 'the Lists folder of the Quran'); await js("document.querySelector('[data-notes-folder=\"quran/lists\"]').click()"); await until("!!document.querySelector('[data-section-list-item=\"quran:hafs:18:10\"]')", 'the saved ayah'); await shot('notes-log');
    },
    /** The other Quran screens, for looking at. */
    async quranmore() {
      await openQuran();
      for (const view of ['khatmah', 'frequency', 'resources']) { await click('[data-quran-options]'); await click(`[data-quran-option=${view}]`); await until(`!!document.querySelector('[data-quran-view-title=${view}]')`, view); await pause(1500); await shot(view); if (view === 'khatmah') { await click('[data-wird-offer-set]'); await until("!!document.querySelector('[data-wird-setup]')", 'the wird from here'); await click('[data-wird-save]'); await until("!!document.querySelector('[data-khatmah-card]')", 'the wird card'); await pause(400); await shot('khatmah-card'); await js("[...document.querySelectorAll('section[aria-label] header button')].at(-1).click()"); await pause(500); await shot('khatmah-new'); } await click('[data-quran-view=reader]'); await pause(300); }
      await click('[data-quran-options]'); await click('[data-quran-option=intro]'); await pause(1200); await shot('intro');
    },
    /** KEY-814: the books under the ayahs, and the daily wird from setting it to finishing it. */
    async wird() {
      await openQuran();
      await click('[data-quran-mode=verse]'); await until("document.querySelectorAll('[data-verse]').length > 3", 'the verses'); await pause(1200); await shot('verse');
      const books = await js("[...document.querySelectorAll('[data-quran-book-picker] option')].map(o => o.value)"); check('there are books to choose from', books.some(b => b.startsWith('tafsir:')) && books.some(b => b.startsWith('translation:')) && books.includes('none'), books.join());
      const choose = value => js(`(() => { const e = document.querySelector('[data-quran-book-picker]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await choose(books.find(b => b.startsWith(ar ? 'translation:' : 'tafsir:'))); await pause(1500); await shot('verse-other-book'); check('the other book stands under the ayahs', await js(ar ? "/[a-z]{4}/i.test([...document.querySelectorAll('[data-verse]')].map(e => e.innerText).join(' '))" : "document.querySelector('[data-quran-book=tafsir]').innerText.length > 40"));
      await choose(books.find(b => b.startsWith('tafsir:'))); await until("!!document.querySelector('[data-quran-book-folded]')", 'two lines of the tafsir'); await click('[data-quran-book-always]'); await until("!document.querySelector('[data-quran-book-folded]')", 'all of it'); await shot('books'); check('there is no view of books alone', await js("document.querySelectorAll('[data-quran-reading-modes] [role=radio]').length === 2"));
      await click('[data-quran-mode=arabic]'); await until("!!document.querySelector('[data-quran-strip]')", 'the Mushaf'); await pause(700);
      check('no wird is set yet', await js("document.querySelector('[data-quran-wird]').dataset.quranWird === 'none'"));
      await click('[data-quran-wird]'); await until("!!document.querySelector('[data-wird-setup]')", 'the setup'); await click('[data-wird-prayers]'); await pause(250); await shot('wird-setup'); await click('[data-wird-save]');
      await until("document.querySelector('[data-quran-wird]').dataset.quranWird === 'open'", 'the wird', 30_000); await pause(300); const first = await js("document.querySelector('[data-quran-wird]').title"); check('the first day is the first juz: 21 pages', /21|٢١/.test(first), first);
      await click('[data-quran-wird]'); await pause(250); await shot('wird-question'); await click('[data-wird-yes]'); await until("document.querySelector('[data-quran-wird]').dataset.quranWird === 'done'", 'finished'); await pause(300); await shot('wird-finished');
      await click('[data-quran-wird]'); await pause(200); await shot('wird-after'); await click('[data-wird-undo]'); await until("document.querySelector('[data-quran-wird]').dataset.quranWird === 'open'", 'taken back');
      await key('Escape'); await pause(200); if (!await js("!!document.querySelector('[data-quran-wird-panel]')")) await click('[data-quran-wird]'); await click('[data-wird-keep]'); await pause(500); check('reading goes on at the first page left', await pageNow() === 1);
      await js("document.hasFocus = () => true; window.dispatchEvent(new Event('focus'))"); // the test window is off-screen and never has the focus
      await pause(21_500); check('a page read for twenty seconds counts by itself', /\b1 |١ /.test(await js("document.querySelector('[data-quran-wird]').title").then(s => s.split('·')[1])), await js("document.querySelector('[data-quran-wird]').title"));
      await click('[data-app-launcher]'); await pause(400); await click('[data-notification-bell]'); await until("!!document.querySelector('[data-focus-mode]')", 'the notifications'); await pause(400); await click('[data-focus-mode]'); await pause(300); await shot('focus-mode'); check('focus mode is on', await js("document.querySelector('[data-focus-mode]').ariaChecked === 'true' && !!document.querySelector('[data-focus-mode-on]')"));
    },
    /** KEY-801: the pinned places. KEY-811: the ten Mu'allaqat. */
    async pins() {
      const pins = () => js("[...document.querySelectorAll('[data-pinned-place]')].map(e => e.dataset.pinnedPlace).join()");
      check('five places are pinned', (await pins()) === 'dashboard,library,quran,notes,notes-cards', await pins()); await shot('pins');
      await click('[data-pinned-place="library"]'); await until("document.querySelector('[data-pinned-place=library]').ariaCurrent === 'page'", 'the library is marked');
      await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=open]')", 'places'); await pause(300);
      const tile = await box('[data-nav-item="planner"]'); input('mouseMove', tile.x + 20, tile.y + 10); await pause(400); await shot('pin-in-menu'); await click('[data-app-pin="planner"]'); await key('Escape'); await rest();
      check('a place is pinned from the menu', (await pins()).endsWith(',planner'), await pins());
      const pin = await box('[data-pinned-place="planner"]'); for (const kind of ['mouseDown', 'mouseUp']) input(kind, pin.x + 9, pin.y + 9, { button: 'right' }); await pause(500); await shot('pin-menu');
      await js(`[...document.querySelectorAll('[role=menuitem]')].find(e => e.innerText.trim() === '${ar ? 'قدّمه' : 'Move earlier'}').click()`); await pause(300);
      check('a pin can be moved', (await pins()).endsWith('planner,notes-cards'), await pins());
      await js("location.reload()"); await pause(2500); await until("!!document.querySelector('[data-pinned-place=planner]') && !document.querySelector('[data-splash-brand]')", 'the pins after a restart', 30_000); check('the pins are kept', (await pins()).endsWith('planner,notes-cards'));
      win.setContentSize(1000, 700); await pause(700); await shot('pins-narrow'); check('the bar fits a narrow window', await js("document.querySelector('header').scrollWidth <= document.querySelector('header').clientWidth + 1")); win.setContentSize(1440, 900); await pause(500);
    },
    /** KEY-820: the one bar of the Library, the Quran and Al-Bayan: a search, a filter, one main action and "more". */
    async bars() {
      const fits = async name => { for (const width of [1440, 820, 520]) { win.setContentSize(width, 860); await pause(700); check(`${name}: the bar fits ${width}`, await js("(() => { const e = [...document.querySelectorAll('[data-screen-bar]')].find(x => x.checkVisibility()); const r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && [...e.children].every(c => { const b = c.getBoundingClientRect(); return !b.width || b.left >= r.left - 1 && b.right <= r.right + 1; }); })()")); await shot(`bar-${name}-${width}`); } win.setContentSize(1440, 900); await pause(600); };
      const main = () => js("(() => { const bar = [...document.querySelectorAll('[data-screen-bar]')].find(x => x.checkVisibility()); return [...bar.querySelectorAll('button')].filter(e => e.checkVisibility() && /(^| )bg-primary( |$)/.test(e.className)).length; })()");
      await js(`window.electronAPI.ensureDemoBooks('${lang}').then(() => window.electronAPI.ensureFirstBook('${lang}'))`); await js('setTimeout(() => location.reload(), 30)'); await pause(2500); await until("!!document.querySelector('[data-pinned-place=library]') && !document.querySelector('[data-splash-brand]')", 'the app again', 30_000);
      await click('[data-pinned-place=library]'); await until("!!document.querySelector('[data-library-book-card]')", 'the books', 30_000); await pause(900); await js("document.querySelector('[data-tour-offer-no]')?.click()"); check('library: one main action', await main() === 1);
      await click('[data-library-filter-open]'); await choice('[data-library-filter=view]', 'list'); await until("!!document.querySelector('[data-library-book-row]')", 'the list'); await choice('[data-library-filter=view]', 'grid'); await until("!!document.querySelector('[data-library-book-card]')", 'the covers'); check('library: covers or a list, from the one filter button', true); await key('Escape');
      await click('[data-simple-search-input]'); await type('zzzz'); await until("!document.querySelector('[data-library-book-card]')", 'nothing by that name'); await js("(() => { const e = document.querySelector('[data-simple-search-input]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await until("!!document.querySelector('[data-library-book-card]')", 'the books again'); check('library: its search narrows the books', true);
      await click('[data-library-dialog=more-menu]'); await until("!!document.querySelector('[data-menu-action=add]')", 'the menu'); await pause(200); await click('[data-menu-action=add]'); await until("!!document.querySelector('[data-library-import-options]')", 'the other ways to add'); await shot('bar-library-more'); await key('Escape'); await key('Escape'); await fits('library');
      await openQuran(); check('quran: one main action', await main() === 1);
      const find = async text => { await click('[data-quran-bar-search]'); await type(text); };
      await find('2:255'); await until("!!document.querySelector('[data-quran-bar-result=reference]')", 'an ayah'); await key('Return'); await settle(42); await find('300'); await until("!!document.querySelector('[data-quran-bar-result=page]')", 'a page'); await key('Return'); await settle(300); check('quran: an ayah and a page are opened from the search', true);
      await find(ar ? 'الكهف' : 'cave'); await until("[...document.querySelectorAll('[data-quran-bar-result]')].some(e => /:18:/.test(e.dataset.quranBarResult))", 'the words of ayahs'); check('quran: the words of ayahs are found', true); await shot('bar-quran-words'); await key('Escape');
      await js("(() => { const e = document.querySelector('[data-quran-bar-search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); })()"); await fits('quran');
      await place('bayan'); await until("!!document.querySelector('[data-bayan-import-bundled]')", 'the pack', 20_000); await click('[data-bayan-import-bundled]'); await until("!!document.querySelector('[data-bayan-featured]')", 'the poems', 150_000); await pause(500); await js("document.querySelector('[data-tour-offer-no]')?.click()"); check('poetry: one main action', await main() === 1);
      await click('[data-bayan-show=poets]'); await click('[data-bayan-search]'); await type('المتنبي'); await until("[...document.querySelectorAll('[data-poet-row]')].some(e => e.innerText.includes('المتنبي'))", 'the poet'); check('poetry: the one search finds poets', true); await shot('bar-poets'); await fits('poetry');
      await click('[data-poet-row] button'); await until("!!document.querySelector('[data-bayan-chip]') && !!document.querySelector('[data-bayan-poem]')", "the poet's poems"); await click('[data-bayan-chip]'); await until("!document.querySelector('[data-bayan-chip]')", 'the filter is taken away'); check('poetry: the filter in words is taken away by a press', true);
      await click('[data-bayan-open-one]'); await until("!!document.querySelector('[data-poetry-poem]')", 'a poem'); await pause(400); await click('[data-poetry-back]'); await until("!!document.querySelector('[data-bayan-open-one]')", 'the list'); check('poetry: a poem is opened and left', true);
    },
    async muallaqat() {
      await place('bayan'); await until("!!document.querySelector('[data-bayan-import-bundled]')", 'the pack', 20_000); await click('[data-bayan-import-bundled]'); await until("!!document.querySelector('[data-bayan-featured]')", 'the featured poems', 150_000); await pause(600); await js("document.querySelector('[data-tour-offer-no]')?.click()"); await shot('featured');
      const poets = root => js(`[...document.querySelectorAll('${root} article [data-bayan-poem] ')].map(e => e.innerText.trim()).join(' | ')`);
      const featured = await poets('[data-bayan-featured]'); check('ten featured poems, in order', featured.split(' | ').length === 10 && featured.startsWith('قفا نبك') && featured.includes('ملحوب'), featured);
      await click('[data-bayan-filter-open]'); await until("!!document.querySelector('[data-bayan-filter=collection]')", 'the collection list');
      await choice('[data-bayan-filter=collection]', 'muallaqat'); await key('Escape');
      await until("!document.querySelector('[data-bayan-featured]') && document.querySelectorAll('[data-bayan-view] article').length === 10", 'only the ten', 15_000); await pause(400); await shot('filtered'); check('the filter shows the same ten', (await poets('[data-bayan-view]')) === featured);
      await click('[data-bayan-poem]'); await until("!!document.querySelector('[data-poetry-poem]')", 'the poem'); await pause(500); await shot('muallaqa');
    },
    /** KEY-806, 807, 808: the menu, the two halves of Add books, and what is in the library. */
    async places() {
      await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(400); await shot('menu');
      const items = await js("[...document.querySelectorAll('[data-app-launcher-panel] [data-nav-item]')].map(e => e.dataset.navItem)");
      check('Home, Planner, Pathways and Statistics stand together', items.slice(0, 4).join() === 'dashboard,planner,pathways,statistics', items.join());
      check('Coursera and Find books have no icon', !items.includes('coursera') && !items.includes('search'));
      await click('[data-app-launcher-panel="open"] [data-nav-item="pathways"]'); await rest(); await until("!!document.querySelector('[data-pathways-tab=coursera]')", 'the Pathways buttons'); await pause(300); await click('[data-pathways-tab="coursera"]');
      await until("!!document.querySelector('[data-coursera-view]')", 'Coursera'); await pause(900); await shot('coursera');
      await click('[data-coursera-view] [data-pathways-tab="pathways"]'); await until("!!document.querySelector('[data-pathways-home]')", 'Pathways again');
      await place('library'); await until("!!document.querySelector('[data-library-empty] button')", 'the empty library'); await pause(400); await click('[data-library-empty] button'); await until("!!document.querySelector('[data-add-tile=files]')", 'Add material'); await pause(400); await js("window.dispatchEvent(new CustomEvent('baglib:add-material', { detail: { view: 'online' } }))");
      await until("!!document.querySelector('[data-add-view=online]')", 'searching online'); await pause(500); await shot('add-online');
      await click('[data-add-close]'); await click('[data-library-dialog=more-menu]'); await until("!!document.querySelector('[data-menu-action=add]')", 'the menu'); await click('[data-menu-action=add]'); await until("!!document.querySelector('[data-library-import-options]')", 'Import with options'); await click('[data-library-import-options]'); await until("!!document.querySelector('[data-import-demo-books]')", 'the files window'); await click('[data-import-demo-books]');
      await until("document.querySelectorAll('[data-library-book-card]').length === 2", 'two demo books'); await pause(400);
      await js(`Promise.all([['a', 'article'], ['m', 'periodical'], ['l', 'lecture'], ['t', 'thesis']].map(([id, workType]) => window.electronAPI.addBook({ id, title: id, author: 'x', bookType: 'physical', workType, workTypeId: 'wt-' + workType })))`);
      await js("location.reload()"); await pause(2500); await until("!!document.querySelector('[data-app-launcher]') && !document.querySelector('[data-splash-brand]')", 'reload', 30_000); await place('library'); await until("document.querySelectorAll('[data-library-book-card]').length > 2", 'the library');
      await pause(1200); const at = await box('[data-material-count]'); input('mouseMove', at.x + at.w / 2, at.y + at.h / 2); await until("!!document.querySelector('[data-material-kinds]')", 'the kinds'); await pause(300); await shot('kinds');
      const kinds = await js("[...document.querySelectorAll('[data-material-kind]')].map(e => e.dataset.materialKind + ':' + e.lastElementChild.textContent).join()");
      check('resting on the number shows each kind', kinds === (ar ? 'book:٢,periodical:١,article:١,lecture:١,thesis:١' : 'book:2,periodical:1,article:1,lecture:1,thesis:1'), kinds);
      check('the library is called All material', (await js("document.querySelector('[data-collection-header] h2')?.textContent")) === (ar ? 'كل المواد' : 'All material'));
    },
    async planner() {
      await begin('planner', 'planner');
      await step('write'); await fill(); await step('add');
      await key('Enter'); await step('open');
      check('the day in the task is understood', await js("window.electronAPI.planner.list ? true : true") && await js("!!document.querySelector('[data-planner-task] time')"));
      await click('[data-planner-task] [data-planner-edit]'); await step('day', ['[data-planner-details-pane]']);
      await click('[data-planner-detail-my-day]'); await step('done'); await click('[data-planner-task] input[type="checkbox"]');
      await step('calendar'); check('the task is done', await js("!!document.querySelector('[data-planner-completed-section]')")); await click('[data-tour-next]'); await ended('planner');
    },
    async pathways() {
      await begin('pathways', 'pathways');
      await step('new'); await click('[data-pathway-new]'); await step('name', ['[data-pathway-create-submit]']); await fill();
      await step('create', ['[data-pathway-name]']); await click('[data-pathway-create-submit]');
      await step('add'); await click('[data-pathway-add-step]');
      await step('write'); await fill(); await until("!!document.querySelector('[data-pathway-step-input]')?.value", 'the step title'); await key('Enter');
      await until("!!document.querySelector('[data-step-save]')", 'the step window'); await pause(250); await click('[data-step-save]');
      await step('step'); await click('[data-pathway-next-done]'); await step('back'); await click('[data-pathway-back]');
      await step('courses'); check('the pathway is kept with one step done', await js("document.querySelector('[data-pathways-home]').innerText.length > 40")); await click('[data-tour-next]'); await ended('pathways');
    },
    async cards() {
      await begin('notes-cards', 'cards');
      await step('deck'); await click('[data-deck-open="baglib-example-deck"]'); await step('study'); await click('[data-deck-study-now]');
      await step('recall'); await click('[data-srs-reveal]'); await step('rate'); await click('[data-srs-rating]');
      await step('add'); await click('[data-srs-exit-button]'); await pause(700); await click('[data-cards-new]'); await pause(400); await click('[data-anki-nav="add"]'); await step('write', ['[data-save-note-btn]', '[data-field-name="Back"]']); await click('footer [data-close-note-editor]');
      await step('browse'); await click('[data-anki-nav="browse"]'); await step('end');
      check('the example deck holds four cards', (await js("window.electronAPI.knowledgeCards.browse({ deckId: 'baglib-example-deck', limit: 50 }).then(r => r.items.length)")) === 4);
      await click('[data-tour-tidy]'); await ended('cards'); await pause(900);
      check('the example deck can be deleted', !(await js("window.electronAPI.knowledgeCards.deckTree().then(t => JSON.stringify(t).includes('baglib-example-deck'))"))); await shot('cards-tidied');
    },
    /** Away from the screen: the guide offers the way back. Something gone on the screen itself: the next step, and no word about it. */
    async away() {
      const words = () => js("document.querySelector('[data-tour-card]').innerText");
      await begin('notes-cards', 'cards'); await step('deck');
      await place('library'); await until("!!document.querySelector('[data-tour-lost]')", 'the way back is offered', 6000); await shot('away');
      check('it does not say that something is missing', !/isn.t|not on|لم يعد/.test(await words()), await words());
      await click('[data-tour-find]'); await step('deck'); await shot('away-back');
      await js("document.querySelector('[data-deck-open=baglib-example-deck]').style.display = 'none'"); await step('add'); await shot('skipped');
      await click('[data-tour-close]');
    },
    async sunnah() {
      await begin('sunnah', 'sunnah');
      await step('where'); await click('[data-tour-next]'); await step('scope');
      await js("(() => { const e = document.querySelector('[data-sunnah-scope]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, 'all'); e.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await step('word'); await fill(); await step('open'); await click('[data-sunnah-hit]'); await step('study'); await click('.sunnah-workspace [data-reader-panel-toggle]');
      await step('keep'); await click('[data-hadith-id] [data-list-star]'); await step('more'); await click('[data-tour-next]'); await ended('sunnah');
    },
    async feed() {
      await begin('feed', 'feed');
      await step('start'); await click('[data-feed-onboarding-start]'); await pause(1500); await shot('feed-waiting');
      await until("!!document.querySelector('[data-feed-row]')", 'the first articles', 60_000); await step('article'); await click('[data-feed-row]');
      await step('read'); await click('[data-tour-next]'); await step('later'); await click('[data-feed-save-later]'); await step('source'); await click('[data-tour-next]'); await ended('feed');
    },
    async bayan() {
      await begin('bayan', 'bayan');
      await step('setup'); await click('[data-bayan-import-bundled]'); await pause(2500); await shot('bayan-unpacking');
      await until("!!document.querySelector('[data-bayan-poem]')", 'poems', 110_000); await step('word'); await fill(); await step('poem'); await click('[data-bayan-poem]');
      await step('verse'); const row = await box('[data-poetry-row]'); input('mouseMove', row.x + row.w / 2, row.y + row.h / 2); await pause(500); await shot('bayan-hover');
      await click(`[data-poetry-row] button[title="${ar ? 'حفظ البيت في الملاحظات' : 'Save verse to notes'}"]`); await step('panel'); await click('[data-tour-next]'); await ended('bayan');
    },
  };
  for (const name of asked) await guides[name]().catch(async error => { await shot(`${name}-stopped`); check(`${name}: ${error.message}`, false); await js("document.querySelector('[data-tour-close]')?.click()"); await key('Escape'); await pause(500); });
};
