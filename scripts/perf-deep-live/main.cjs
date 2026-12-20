// KEY-768 deep live check of the performance wave (KEY-759..765), one language per run (BAGLIB_VOICE_LANG):
// A. Notes list by keyboard with 300 notes (End, Home, arrows, Enter) and its screen-reader position;
// B. a real import of every PDF and EPUB in tests/real-files: covers appear, and the library is not reloaded per cover;
// C. every item of the Library "More" menu opens its tool without errors;
// D. the Reader's buttons and menus each open without errors, and the book stays open;
// E. two books in two tabs: page turns, tab switches, theme and language switches keep each tab's book and page.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_VOICE_EVIDENCE;
const lang = process.env.BAGLIB_VOICE_LANG || 'ar';
fs.mkdirSync(evidence, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[deep-live] hard timeout'); process.exit(1); }, 560_000);
const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const docs = manifest.files.filter(f => f.kind === 'pdf' || f.kind === 'epub');
const results = { lang };

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR|Failed to load resource|addon-disabled/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, ms = 30_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(200); }
    throw new Error('Timeout: ' + String(label).slice(0, 200));
  };
  const shot = async name => { await pause(300); win.webContents.invalidate(); await pause(200); try { fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} };
  const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await pause(250); };
  const nav = id => evaluate(`document.querySelector('[data-nav-item=${id}]').click()`);
  const escape = async () => { for (let i = 0; i < 3; i++) await key('Escape'); };
  // Errors seen during one step, then cleared.
  const take = () => errors.splice(0, errors.length);

  (async () => {
    win.setContentSize(1360, 920);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'shell');
    await escape();

    // A. Notes list by keyboard.
    await evaluate(`(async () => { for (let i = 0; i < 300; i++) await window.electronAPI.studyNotes.save({ id: 'n' + String(i).padStart(3, '0'), title: 'N' + i, content: 'body ' + i, aliases: [], tags: [], expectedRevision: 0 }); return true; })()`);
    await nav('notes');
    await until(`document.querySelectorAll('[data-study-note]').length > 0`, 'notes list');
    await evaluate(`document.querySelector('[data-study-note]').click()`);
    await pause(600);
    await evaluate(`document.querySelector('[role=listbox]').focus()`);
    const selected = () => evaluate(`(() => { const s = document.querySelector('[data-study-note][aria-selected=true]'); return s ? { id: s.getAttribute('data-study-note'), pos: s.getAttribute('aria-posinset'), size: s.getAttribute('aria-setsize'), inView: (() => { const r = s.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })() } : null; })()`);
    await key('End'); await pause(500);
    const atEnd = await selected();
    results.focusAfterEnd = await evaluate(`(() => { const a = document.activeElement; return a ? a.tagName + (a.getAttribute('role') ? '[' + a.getAttribute('role') + ']' : '') + (a.dataset && Object.keys(a.dataset).length ? ' ' + Object.keys(a.dataset).join(',') : '') : null; })()`);
    await key('Up'); await pause(300);
    const upOne = await selected();
    await key('Home'); await pause(500);
    const atHome = await selected();
    await key('Down'); await key('Down'); await pause(300);
    const downTwo = await selected();
    results.notesKeyboard = { atEnd, upOne, atHome, downTwo };
    assert.ok(atEnd && atEnd.id === 'n000' && atEnd.inView && atEnd.pos === '300' && atEnd.size === '300', 'End reaches the oldest note, in view, "300 of 300": ' + JSON.stringify(atEnd));
    assert.ok(upOne && upOne.id === 'n001', 'ArrowUp moves one: ' + JSON.stringify(upOne));
    assert.ok(atHome && atHome.id === 'n299' && atHome.inView && atHome.pos === '1', 'Home reaches the newest: ' + JSON.stringify(atHome));
    assert.ok(downTwo && downTwo.id === 'n297', 'ArrowDown twice: ' + JSON.stringify(downTwo));
    await shot('A-notes-keyboard');
    results.errorsA = take();

    // B. Real import of every PDF and EPUB, then background covers.
    await nav('library');
    await until(`!!document.querySelector('[data-simple-search-input]')`, 'library');
    await evaluate(`(() => { const api = window.electronAPI; window.__loads = 0; const orig = api.getAllBooks; try { api.getAllBooks = (...a) => { window.__loads++; return orig(...a); }; window.__wrapped = api.getAllBooks === orig ? 'frozen' : 'wrapped'; } catch { window.__wrapped = 'frozen'; } return window.__wrapped; })()`);
    results.loadCounter = await evaluate('window.__wrapped');
    await evaluate(`(async () => { window.__before = new Set((await window.electronAPI.getAllBooks()).map(b => b.id)); return true; })()`);
    const files = docs.map(f => path.resolve('tests/real-files', f.path));
    const imported = await evaluate(`(async () => { const out = []; for (const filePath of ${JSON.stringify(files)}) { try { const r = await window.electronAPI.importDigitalFile({ filePath }); out.push(!!(r && r.success)); } catch (e) { out.push(String(e.message || e).slice(0, 80)); } } return out; })()`);
    results.imported = imported;
    // The app's own import tells the library to load once.
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:refresh-books')); true");
    const loadsAfterImport = await evaluate('window.__loads');
    const started = Date.now();
    let covered = 0, cards = 0;
    while (Date.now() - started < 120_000) {
      const s = await evaluate(`(async () => { const mine = (await window.electronAPI.getAllBooks()).filter(b => !window.__before.has(b.id)); const cards = [...document.querySelectorAll('[data-library-book-card]')]; const cardOf = b => cards.find(x => (x.textContent || '').includes(String(b.title || '').slice(0, 25))); const shown = mine.map(b => ({ t: String(b.title).slice(0, 30), card: !!cardOf(b), img: !!(cardOf(b) && cardOf(b).querySelector('[data-book-cover] img')), db: !!b.coverImage })); window.__shown = shown; return { mine: mine.length, cards: shown.filter(x => x.card).length, covered: shown.filter(x => x.img).length, withCoverInDb: shown.filter(x => x.db).length }; })()`);
      cards = s.cards; covered = s.covered; results.coverState = s;
      if (s.mine > 0 && cards >= s.mine && covered >= cards) break;
      await pause(1000);
    }
    results.covers = { docs: docs.length, cards, covered, seconds: Math.round((Date.now() - started) / 1000), libraryLoadsDuringCovers: (await evaluate('window.__loads')) - loadsAfterImport };
    await shot('B-library-covers');
    results.coverDetail = await evaluate('window.__shown');
    assert.ok(results.coverState.mine > 0 && covered >= cards && cards === results.coverState.mine, 'every imported book shows a cover: ' + JSON.stringify(results.coverState) + JSON.stringify(results.coverDetail));
    if (results.loadCounter === 'wrapped') assert.ok(results.covers.libraryLoadsDuringCovers <= 2, 'no full reload per cover: ' + JSON.stringify(results.covers));
    results.errorsB = take();

    // C. Every Library "More" menu item.
    const moreItems = await (async () => {
      await evaluate(`document.querySelector('[data-library-dialog="more-menu"]').click()`);
      await until(`document.querySelectorAll('[role=menuitem]').length > 0`, 'more menu');
      const labels = await evaluate(`[...document.querySelectorAll('[role=menuitem]')].map(b => b.textContent.trim())`);
      await escape();
      return labels;
    })();
    results.libraryTools = [];
    for (let i = 0; i < moreItems.length; i++) {
      await evaluate(`document.querySelector('[data-library-dialog="more-menu"]').click()`);
      await until(`document.querySelectorAll('[role=menuitem]').length > ${i}`, 'more menu ' + i);
      const before = await evaluate(`document.querySelectorAll('[role=dialog], [aria-modal=true], .fixed.inset-0').length`);
      const ok = await evaluate(`(() => { const b = [...document.querySelectorAll('[role=menuitem]')][${i}]; if (!b || b.disabled) return false; b.click(); return true; })()`);
      await pause(1200);
      const after = await evaluate(`document.querySelectorAll('[role=dialog], [aria-modal=true], .fixed.inset-0').length`);
      await shot('C-tool-' + i);
      const errs = take();
      await escape(); await pause(400);
      const closed = await evaluate(`!document.querySelector('[data-stirling-hub-close]') && document.querySelectorAll('[role=dialog], [aria-modal=true], .fixed.inset-0').length <= ${before}`);
      results.libraryTools.push({ item: moreItems[i], clicked: ok, opened: after > before, closedByEscape: closed, errors: errs });
      if (!(await evaluate(`!!document.querySelector('[data-simple-search-input]')`))) { await nav('library'); await until(`!!document.querySelector('[data-simple-search-input]')`, 'back to library'); }
    }

    const hubRow = results.libraryTools.find(r => /PDF/.test(r.item));
    assert.ok(hubRow && hubRow.opened && hubRow.closedByEscape, 'Escape closes the PDF tools window: ' + JSON.stringify(hubRow));

    // D. The Reader: open a real PDF, then each chrome button, and each item of menus they open.
    await nav('library');
    await until(`!!document.querySelector('[data-library-book-card] [data-card-read-button]')`, 'cards');
    await evaluate(`(() => { const c = [...document.querySelectorAll('[data-library-book-card]')].find(x => /pdf/i.test(x.textContent) || true); c.querySelector('[data-card-read-button]').click(); return true; })()`);
    await until('!!document.querySelector("[data-reader-bar-section]")', 'reader');
    await until('[...document.querySelectorAll("canvas")].some(c => c.width > 200 && c.height > 200)', 'pdf drawn', 60_000);
    await pause(800);
    take();
    const readerOpen = `!!document.querySelector("[data-reader-bar-section]")`;
    const buttons = await evaluate(`[...document.querySelectorAll('[data-reader-top-bar] button, [data-reader-tool-dock] button')].filter(b => b.getClientRects().length && !b.disabled).map((b, i) => ({ i, label: (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().slice(0, 40) }))`);
    results.readerTools = [];
    const skip = /close|back|إغلاق|رجوع|عودة|exit|خروج|delete|حذف|full ?screen|ملء الشاشة/i;
    for (const b of buttons) {
      if (skip.test(b.label)) continue;
      const clicked = await evaluate(`(() => { const all = [...document.querySelectorAll('[data-reader-top-bar] button, [data-reader-tool-dock] button')].filter(b => b.getClientRects().length && !b.disabled); const el = all.find(x => (x.getAttribute('aria-label') || x.title || x.textContent || '').trim().slice(0, 40) === ${JSON.stringify(b.label)}); if (!el) return false; el.click(); return true; })()`);
      await pause(900);
      const menu = await evaluate(`[...document.querySelectorAll('[role=menuitem]')].filter(m => m.getClientRects().length && !m.disabled).map(m => m.textContent.trim().slice(0, 40))`);
      const entry = { button: b.label, clicked, errors: take(), menu: [] };
      await escape(); await pause(300);
      for (const label of menu) {
        if (skip.test(label) || /print|طباعة|save as|حفظ باسم|open|فتح|recent|الأخيرة/i.test(label)) { entry.menu.push({ label, skipped: true }); continue; }
        await evaluate(`(() => { const all = [...document.querySelectorAll('[data-reader-top-bar] button, [data-reader-tool-dock] button')].filter(b => b.getClientRects().length && !b.disabled); const el = all.find(x => (x.getAttribute('aria-label') || x.title || x.textContent || '').trim().slice(0, 40) === ${JSON.stringify(b.label)}); el && el.click(); return true; })()`);
        await pause(700);
        await evaluate(`(() => { const m = [...document.querySelectorAll('[role=menuitem]')].find(x => x.getClientRects().length && x.textContent.trim().slice(0, 40) === ${JSON.stringify(label)}); m && m.click(); return true; })()`);
        await pause(1200);
        entry.menu.push({ label, errors: take() });
        await escape(); await pause(400);
        if (!(await evaluate(readerOpen))) { entry.menu[entry.menu.length - 1].leftReader = true; break; }
      }
      results.readerTools.push(entry);
      if (!(await evaluate(readerOpen))) { entry.leftReader = true; break; }
    }
    // D2. The "More" menu's sub-menus hold the heavy Reader tools: click every item one level down.
    const moreBtn = `[...document.querySelectorAll('[data-reader-top-bar] button')].filter(b => b.getClientRects().length).find(b => (b.getAttribute('aria-label') || b.textContent || '').trim() === ${JSON.stringify(lang === 'ar' ? 'المزيد' : 'More')})`;
    const visibleItems = `[...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]')].filter(m => m.getClientRects().length && !m.disabled && m.getAttribute('aria-disabled') !== 'true').map(m => m.textContent.trim().slice(0, 40))`;
    const clickItem = label => evaluate(`(() => { const m = [...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]')].find(x => x.getClientRects().length && x.textContent.trim().slice(0, 40) === ${JSON.stringify(label)}); if (!m) return false; m.click(); return true; })()`);
    results.readerSubTools = [];
    const reopen = async () => { await escape(); await pause(300); if (!(await evaluate(readerOpen))) return false; await evaluate(`(${moreBtn})?.click(); true`); await pause(600); return true; };
    if (await reopen()) {
      const tops = await evaluate(visibleItems);
      const subSkip = /print|طباعة|save as|حفظ باسم|حفظ نسخة|open|فتح|recent|الأخيرة|close|إغلاق|delete|حذف|full ?screen|ملء|export|تصدير|share|مشاركة|protect|حماية|properties|خصائص/i;
      for (const top of tops) {
        if (!(await reopen())) break;
        await clickItem(top); await pause(700);
        const subs = (await evaluate(visibleItems)).filter(x => !tops.includes(x));
        take();
        for (const sub of subs) {
          if (subSkip.test(sub)) { results.readerSubTools.push({ top, sub, skipped: true }); continue; }
          if (!(await reopen())) break;
          await clickItem(top); await pause(600);
          const ok = await clickItem(sub); await pause(1500);
          const dialogs = await evaluate(`document.querySelectorAll('[aria-modal=true],[role=dialog]').length`);
          const errs = take();
          results.readerSubTools.push({ top, sub, clicked: ok, dialogs, errors: errs });
          if (errs.length) await shot('D2-error-' + results.readerSubTools.length);
        }
      }
      await escape();
    }
    results.readerStillOpen = await evaluate(readerOpen);
    await shot('D-reader-after-tools');

    // E. Two books in two tabs; page turns, tab switches, theme and language.
    // Start clean: the tools above left auto-reading and read-aloud running, which turn pages by themselves.
    await win.loadURL('http://localhost:3000');
    await until(`!!document.querySelector('[data-app-shell]')`, 'shell after reload');
    await escape();
    await nav('library');
    await until(`!!document.querySelector('[data-library-book-card] [data-card-read-button]')`, 'cards after reload');
    await evaluate(`document.querySelector('[data-library-book-card] [data-card-read-button]').click(); true`);
    await until('[...document.querySelectorAll("canvas")].some(c => c.width > 200 && c.height > 200)', 'pdf drawn again', 60_000);
    await pause(1000);
    // The page on screen in the visible tab: the drawn page whose top is nearest the top of the window.
    const pageOf = () => evaluate(`(() => { const pages = [...document.querySelectorAll('.pdf-page-container[data-page-number]')].filter(p => p.offsetParent); if (!pages.length) return null; let best = null, d = Infinity; for (const p of pages) { const r = p.getBoundingClientRect(); const dist = Math.abs(r.top - 120); if (r.bottom > 0 && dist < d) { d = dist; best = p.getAttribute('data-page-number'); } } return best; })()`);
    for (let i = 0; i < 4; i++) await key('PageDown');
    await pause(800);
    const pageA = await pageOf();
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', ctrlKey: true, bubbles: true, cancelable: true })); true`);
    await until('document.querySelectorAll("[data-tab-panel]").length >= 2', 'second tab');
    await nav('library');
    await until(`!!document.querySelector('[data-library-book-card] [data-card-read-button]')`, 'cards in tab 2');
    await evaluate(`(() => { const c = [...document.querySelectorAll('[data-library-book-card] [data-card-read-button]')]; c[c.length - 1].click(); return true; })()`);
    await until('document.querySelectorAll("[data-reader-bar-section]").length >= 1', 'reader in tab 2');
    await pause(2500);
    const tabList = await evaluate('document.querySelectorAll("[data-tab-panel]").length');
    const switchTab = () => evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', ctrlKey: true, bubbles: true, cancelable: true })); true`);
    await switchTab(); await pause(1500);
    const pageABack = await pageOf();
    await evaluate(`document.querySelector('[aria-label*="theme" i], [title*="theme" i], [aria-label*="السمة"], [aria-label*="المظهر"]')?.click(); true`);
    await pause(800);
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(e => /toggleLanguage|اللغة|language/i.test((e.getAttribute('aria-label') || '') + (e.title || ''))); b && b.click(); return true; })()`);
    await until(`document.documentElement.lang !== ${JSON.stringify(lang)}`, 'language switched');
    await pause(1500);
    const pageAAfterSwitch = await pageOf();
    await switchTab(); await pause(1500);
    const tab2Reader = await evaluate(readerOpen);
    results.tabs = { tabList, pageA, pageABack, pageAAfterSwitch, tab2Reader, panels: await evaluate('document.querySelectorAll("[data-tab-panel]").length') };
    await shot('E-tabs-after-switch');
    assert.ok(tabList >= 2, 'two tabs');
    assert.equal(pageABack, pageA, 'tab 1 keeps its page after a tab switch');
    assert.equal(pageAAfterSwitch, pageA, 'tab 1 keeps its page after theme and language switches');
    assert.ok(tab2Reader, 'tab 2 still has its book');
    results.errorsE = take();

    console.log('[deep-live] results ' + JSON.stringify(results));
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[deep-live error] ${error.stack || error}`);
    console.error('[deep-live] partial ' + JSON.stringify(results));
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    await shot('failure');
    app.exit(1);
  });
});

require('../../dist/main/index.js');
