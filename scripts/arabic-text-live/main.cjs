// See run.mjs.
const { app, dialog, shell, Menu, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY510_DIR);
const evidence = process.env.BAGLIB_KEY510_EVIDENCE;
const lang = process.env.BAGLIB_KEY510_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const files = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8'));
// Nothing leaves this window: no file dialogs, no browser, no system menus.
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
shell.openExternal = async () => {}; shell.openPath = async () => ''; shell.showItemInFolder = () => {};
Menu.prototype.popup = () => {};
void ipcMain;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** In the page: words in Latin letters without any Arabic beside them. */
const AUDIT = String.raw`(() => {
  const out = new Map();
  const shown = e => { const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2 && getComputedStyle(e).visibility !== 'hidden'; };
  const add = (text, e, kind) => {
    const value = String(text || '').replace(/\s+/g, ' ').trim();
    if (value.length > 160 || !/[A-Za-z]{3,}/.test(value) || /[\u0600-\u06ff]/.test(value)) return;
    if (/^(https?:|[A-Z]:\\|[\w.-]+@)/.test(value) || e.closest('nextjs-portal, script, style, kbd, code, pre, iframe, [data-quran-translation], [data-study-word-meaning], [data-verse-window] bdi, [data-word-meaning], [data-epub-page], [data-study-epub-page], .textLayer, li[id^=fn]')) return;
    if (!out.has(value)) out.set(value, kind + ' ' + e.tagName.toLowerCase() + [...e.attributes].filter(a => a.name.startsWith('data-')).slice(0, 1).map(a => '[' + a.name + ']').join(''));
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (e && (e.tagName === 'OPTION' || shown(e))) add(walk.currentNode.textContent, e, 'text'); }
  for (const e of document.querySelectorAll('[title], [aria-label], [placeholder], [alt]')) if (shown(e)) for (const n of ['title', 'aria-label', 'placeholder', 'alt']) add(e.getAttribute(n), e, n);
  return { count: document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]').length, found: [...out].map(([popup, kind]) => ({ popup, over: [kind], cut: [] })) };
})()`;

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  win.webContents.session.setPermissionRequestHandler((_c, _p, done) => done(false));
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 120) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const report = new Map();
  let popups = 0;
  const audit = async where => {
    const result = await evaluate(AUDIT);
    popups += result.count;
    for (const item of result.found) {
      const key = item.popup;
      if (report.has(key)) { report.get(key).where.add(where); continue; }
      report.set(key, { ...item, where: new Set([where]) });
      console.log('LATIN', where, '|', item.popup, '|', item.over[0]);
    }
    return result.count;
  };
  const closeAll = async () => {
    for (let i = 0; i < 6; i++) {
      const open = await evaluate("[...document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]')].filter(e => e.getBoundingClientRect().width > 4).length");
      if (!open) return true;
      await evaluate("(() => { const t = document.activeElement || document.body; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); })()");
      await pause(120);
      if (i > 2) await evaluate("(() => { const d = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter(e => e.getBoundingClientRect().width > 4).at(-1); const b = d && [...d.querySelectorAll('button')].find(b => /close|إغلاق|cancel|إلغاء/i.test((b.getAttribute('aria-label') || '') + b.textContent)); b?.click(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); })()");
      await pause(120);
    }
    return false;
  };
  /** Every control of the page that could open something, by a path that finds it again. */
  const controls = scope => evaluate(`(() => {
    document.querySelectorAll('[data-audit]').forEach(e => e.removeAttribute('data-audit'));
    const root = [...document.querySelectorAll(${JSON.stringify(scope)})].find(e => e.getClientRects().length) || document.body;
    const bad = /delete|remove|reset|erase|clear|sign ?out|quit|download|install|uninstall|sync|export all|حذف|إزالة|مسح|تصفير|خروج|تنزيل|تثبيت|مزامنة|استعادة|restore|close|إغلاق|minimi|maximi|lock|قفل|play|تشغيل|record|تسجيل|start|ابدأ|import|استيراد|run|save|حفظ|language|اللغة|^ar$|^en$/i;
    const seen = new Set(); const out = [];
    for (const e of root.querySelectorAll('button, summary, [role=button], [aria-haspopup]')) {
      const box = e.getBoundingClientRect();
      if (box.width < 6 || box.height < 6 || box.bottom < 0 || box.top > innerHeight * 3 || e.disabled || e.closest('[hidden], [inert], [aria-hidden=true], [role=dialog], [role=menu]')) continue;
      const label = ((e.getAttribute('aria-label') || '') + ' ' + (e.title || '') + ' ' + e.textContent).replace(/\\s+/g, ' ').trim();
      const popup = e.getAttribute('aria-haspopup');
      if (bad.test(label) && !popup) continue;
      if (e.matches('[data-nav-item], [role=tab], [data-tab-id]') ) continue;
      const key = e.tagName + '|' + label.slice(0, 60) + '|' + (e.dataset ? Object.keys(e.dataset).join(',') : '');
      if (seen.has(key)) continue; seen.add(key);
      out.push(label.slice(0, 60) || e.outerHTML.slice(0, 60));
      e.setAttribute('data-audit', String(out.length - 1) + ${JSON.stringify(scope)}.length);
      if (out.length >= 70) break;
    }
    return out;
  })()`);
  const crawl = async (view, reopen, scope = 'main') => {
    await reopen();
    await audit(view);
    const labels = await controls(scope); console.log('  controls', labels.length);
    for (let i = 0; i < labels.length; i++) {
      const mark = String(i) + String(scope.length);
      if (!(await evaluate(`!!document.querySelector('[data-audit="${mark}"]')?.getClientRects().length`))) {
        await reopen(); await controls(scope);
        if (!(await evaluate(`!!document.querySelector('[data-audit="${mark}"]')?.getClientRects().length`))) continue;
      }
      await evaluate(`document.querySelector('[data-audit="${mark}"]').scrollIntoView({ block: 'center' })`);
      await evaluate("window.__auditBefore = new WeakSet([...document.querySelectorAll('body *')].filter(e => /^(fixed|absolute)$/.test(getComputedStyle(e).position))); 0");
      await evaluate(`document.querySelector('[data-audit="${mark}"]').click()`).catch(() => {});
      await pause(350);
      const count = await audit(`${view} > ${labels[i]}`);
      if (count) {
        // One level further: the menus and dialogs a popup opens itself.
        const inner = await evaluate(`[...document.querySelectorAll('[role=dialog] [aria-haspopup], [role=menu] [aria-haspopup]')].filter(e => e.getBoundingClientRect().width > 4 && !e.disabled).slice(0, 5).map((e, n) => { e.setAttribute('data-audit-inner', n); return (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 40); })`);
        for (let n = 0; n < inner.length; n++) { await evaluate(`document.querySelector('[data-audit-inner="${n}"]')?.click()`).catch(() => {}); await pause(300); await audit(`${view} > ${labels[i]} > ${inner[n]}`); await evaluate("document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"); await pause(150); }
        if (!(await closeAll())) await reopen();
      }
      await evaluate('window.__auditBefore = null; 0');
    }
    // The right button on what can have a menu.
    for (const target of await evaluate(`[...document.querySelectorAll('${scope} [data-context-surface], ${scope} [data-study-note], ${scope} [data-book-id], ${scope} li, ${scope} article')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 20 && b.top > 0 && b.bottom < innerHeight; }).slice(0, 4).map((e, n) => { e.setAttribute('data-audit-context', n); return n; })`)) {
      await evaluate(`(() => { const e = document.querySelector('[data-audit-context="${target}"]'); if (!e) return; const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.right - 10, clientY: b.bottom - 6, button: 2 })); })()`);
      await pause(250); await audit(`${view} > right button ${target}`); await closeAll();
    }
  };
  (async () => {
    win.setContentSize(1360, 860);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    for (const [id, file] of [['pdf', files.pdf], ['epub', files.epub]]) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'audit-' + id, title: id === 'pdf' ? 'كتاب التدقيق' : 'Audit book', author: 'مؤلف', workType: 'book', bookType: 'digital', digitalFormat: id.toUpperCase(), filePath: file })})`).catch(() => {});
    for (let i = 0; i < 4; i++) await evaluate(`window.electronAPI.studyNotes.save({ title: 'ملاحظة ${i}', content: 'نص #وسم', aliases: [], tags: ['وسم'] })`);
    const load = async (width, height) => { await evaluate(`localStorage.clear(); localStorage.setItem('baglib-lang', '${lang}'); window.electronAPI?.settings.set('shell.navPinned.v1', true)`).catch(() => {}); win.setMinimumSize(320, 400); win.setContentSize(width, height); await win.loadURL('http://localhost:3000'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`); await pause(1500); await closeAll(); };
    const only = (process.env.BAGLIB_KEY510_VIEWS || '').split(',').filter(Boolean);
    const sizes = (process.env.BAGLIB_KEY510_SIZES || '1360x860').split(',').map(size => size.split('x').map(Number));
    for (const [width, height] of sizes) {
      await load(width, height);
      const views = await evaluate("[...new Set([...document.querySelectorAll('[data-nav-item]')].map(e => e.dataset.navItem))]");
      const names = views.length ? views : ['dashboard', 'library', 'notes'];
      for (const view of names.filter(view => !only.length || only.includes(view))) {
        const open = async () => { if (!(await closeAll())) await load(width, height); const nav = () => evaluate(`(() => { const e = document.querySelector('[data-nav-item="${view}"]'); if (!e?.getClientRects().length) return false; e.click(); return true; })()`);
          if (!(await nav())) { await load(width, height); if (!(await nav())) { await evaluate(`document.querySelector('[data-nav-item="${view}"]')?.click()`); } } await pause(1300); await closeAll(); };
        console.log('VIEW', lang, width, view);
        try { await crawl(`${view}@${width}`, open); } catch (error) { console.log('SKIPPED', view, String(error).slice(0, 200)); await load(width, height); }
        if (/^(library)$/u.test(view) && (!only.length || only.includes('reader'))) {
          await load(width, height);
          for (const title of ['كتاب التدقيق', 'Audit book']) {
            const read = lang === 'ar' ? 'قراءة' : 'Read';
            const reader = async () => {
              if (!(await closeAll())) await load(width, height);
              if (await evaluate("!!document.querySelector('[data-reader-shared-header]')")) return;
              await open();
              await evaluate(`(() => { let e = [...document.querySelectorAll('h3,h4,td,a,span,p,div,button')].find(e => e.textContent.trim() === ${JSON.stringify(title)}); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${read}' || b.textContent.trim() === '${read}'); if (b) { b.click(); return; } e = e.parentElement; } })()`);
              await until("!!document.querySelector('[data-reader-shared-header]')", 'reader', 100).catch(async error => { await shot('reader-not-open-' + lang); throw error; }); await pause(2500);
            };
            console.log('VIEW', lang, width, 'reader', title);
            try { await crawl(`reader ${title}@${width}`, reader, 'body'); } catch (error) { console.log('SKIPPED reader', String(error).slice(0, 200)); await load(width, height); }
            await load(width, height);
          }
        }
      }
      // The bars themselves.
      if (!only.length || only.includes('shell')) for (const scope of ['[data-workspace-tab-row]', 'header', 'footer']) { console.log('VIEW', lang, width, scope); try { await crawl(`shell ${scope}@${width}`, async () => { await closeAll(); }, scope); } catch (error) { console.log('SKIPPED', scope, String(error).slice(0, 160)); await load(width, height); } }
    }
    if (!only.length || only.includes('extra')) {
      await load(1360, 860);
      await evaluate("document.querySelector('[data-nav-item=quran], [data-nav-item=islamic]').click()"); await pause(3000);
      await evaluate("document.querySelector('[data-quran-view=resources]')?.click()"); await pause(2500);
      const tabs = await evaluate("document.querySelectorAll('[data-quran-resources] [role=tab]').length");
      for (let i = 0; i < Math.max(1, tabs); i++) {
        await evaluate(`document.querySelectorAll('[data-quran-resources] [role=tab]')[${i}]?.click()`); await pause(1500); await audit('resources tab ' + i);
        const options = await evaluate("[...(document.querySelector('[data-quran-resources] select')?.options ?? [])].map(o => o.value)");
        for (const value of options) { await evaluate(`(() => { const s = document.querySelector('[data-quran-resources] select'); if (!s) return; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await pause(900); await audit('resources ' + value); }
      }
      await shot('resources');
      const pack = path.join(directory, 'pack');
      if (fs.existsSync(path.join(directory, 'dictionaries/arabic-lexicons'))) { fs.cpSync(path.join(directory, 'dictionaries/arabic-lexicons'), pack, { recursive: true }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(pack, 'db.sqlite')] }); console.log('IMPORT', JSON.stringify(await evaluate("window.electronAPI.dictionaryImportArabicLexicons({ lang: 'en' }).catch(e => String(e))")).slice(0, 200)); }
      await until('window.electronAPI.dictionaryList("ar").then(x => x.length)', 'dictionaries', 60).catch(() => {});
      console.log('DICTIONARIES', JSON.stringify((await evaluate('window.electronAPI.dictionaryList("ar")')).map(d => d.title)));
      for (const word of ['كتاب', 'علم', 'book']) { await evaluate(`window.dispatchEvent(new CustomEvent('baglib:open-dictionary', { detail: ${JSON.stringify(word)} }))`); await pause(5000); await shot('dictionary-' + (word === 'book' ? 'book' : 'ar')); console.log('TITLES', JSON.stringify(await evaluate("[...document.querySelectorAll('[role=dialog] h3, [role=dialog] h4, [role=dialog] [data-dictionary-source]')].map(e => e.textContent.trim()).slice(0, 20)"))); await closeAll(); }
    }
    const list = [...report.values()].map(item => ({ ...item, where: [...item.where] }));
    fs.writeFileSync(path.join(evidence, `text-${lang}.json`), JSON.stringify({ popups, list }, null, 1));
    console.log('DONE', lang, 'popups seen', popups, 'faults', list.length);
    app.exit(0);
  })().catch(async error => { console.error(error); try { await shot('failure-' + lang); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
