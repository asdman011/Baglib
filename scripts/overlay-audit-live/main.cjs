// See run.mjs.
const { app, dialog, shell, Menu, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY509_DIR);
const evidence = process.env.BAGLIB_KEY509_EVIDENCE;
const lang = process.env.BAGLIB_KEY509_LANG;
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

/** In the page: what stands over the popups that are open, or cuts them off. */
const AUDIT = `(() => {
  const shown = element => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 4 && box.height > 4 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05; };
  const name = element => { const own = [...element.attributes].filter(a => a.name.startsWith('data-') && a.name !== 'data-state').slice(0, 2).map(a => a.name + (a.value && a.value.length < 24 ? '=' + a.value : '')).join(' '); return element.tagName.toLowerCase() + (own ? '[' + own + ']' : '') + (element.getAttribute('aria-label') ? '"' + element.getAttribute('aria-label').slice(0, 30) + '"' : '') + '.' + String(element.className?.baseVal ?? element.className).split(' ').filter(c => /^(fixed|absolute|sticky|relative|z-)/.test(c)).join('.'); };
  // Messages, the development badge and drag images may stand over anything.
  const allowed = element => Boolean(element.closest('[data-toast], [role=status], [role=alert], nextjs-portal, [data-toast-viewport]')) || (element.closest('.pointer-events-none') !== null && getComputedStyle(element).pointerEvents === 'none');
  const floating = window.__auditBefore ? [...document.querySelectorAll('[data-nav-peek-overlay]'), ...document.querySelectorAll('body *')].filter(e => /^(fixed|absolute)$/.test(getComputedStyle(e).position) && !window.__auditBefore.has(e) && !allowed(e) && (b => b.width > 90 && b.height > 40)(e.getBoundingClientRect()) && e.querySelector('button, input, a, [tabindex]') && !e.closest('nextjs-portal')) : [];
  const popups = [...new Set([...document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]'), ...floating])].filter(shown).filter(p => !p.closest('[hidden], [aria-hidden=true]'));
  const found = [];
  for (const popup of popups) {
    if (popups.some(other => other !== popup && other.contains(popup))) continue;
    const box = popup.getBoundingClientRect();
    const modal = popup.getAttribute('aria-modal') === 'true';
    // A panel that is part of the page is not over it.
    let floats = false;
    for (let node = popup; node && node !== document.body; node = node.parentElement) if (/^(fixed|absolute)$/.test(getComputedStyle(node).position)) { floats = true; break; }
    if (!floats) continue;
    // The layer is the popup with its backdrop.
    let layer = popup;
    for (let node = popup.parentElement; node && node !== document.body; node = node.parentElement) if (getComputedStyle(node).position === 'fixed') layer = node;
    const over = new Map();
    const test = (x, y, where) => {
      if (x < 1 || y < 1 || x > innerWidth - 2 || y > innerHeight - 2) return;
      const top = document.elementFromPoint(x, y);
      if (!top || popup.contains(top) || top.contains(popup) || allowed(top)) return;
      if (layer.contains(top) && where === 'around') return;
      // The assistant's button may stand over the empty foot of a side panel.
      if (top.closest('[data-assistant-fab]') && popup.matches('[data-islamic-reader-panel]')) return;
      // The note editor's frame is one for the app, laid over the place of the panel that shows it.
      if (top.hasAttribute('data-quicknote-frame') && popup.closest('[data-companion-pane]')) return;
      // A popup that was opened from this one, or over it, has its own turn.
      if (popups.some(other => other !== popup && other.contains(top))) return;
      if (where === 'inside' && layer.contains(top) && layer !== popup && !popup.contains(top)) { /* something in the same layer over the popup */ }
      let bar = top;
      for (let node = top; node && node !== document.body; node = node.parentElement) if (/^(fixed|sticky|absolute|relative)$/.test(getComputedStyle(node).position)) { bar = node; if (/fixed|sticky/.test(getComputedStyle(node).position)) break; }
      const key = where + ': ' + name(bar);
      over.set(key, (over.get(key) ?? 0) + 1);
    };
    for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) test(box.left + box.width * i / 12, box.top + box.height * j / 12, 'inside');
    if (modal) for (let i = 0; i <= 16; i++) for (let j = 0; j <= 12; j++) { const x = 3 + (innerWidth - 6) * i / 16, y = 3 + (innerHeight - 6) * j / 12; if (x < box.left || x > box.right || y < box.top || y > box.bottom) test(x, y, 'around'); }
    const cut = [box.left < -2 && 'left', box.top < -2 && 'top', box.right > innerWidth + 2 && 'right', box.bottom > innerHeight + 2 && 'bottom'].filter(Boolean);
    // Cut by an ancestor that clips.
    for (let node = popup.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.position === 'fixed' ) break;
      if (/(hidden|clip|auto|scroll)/.test(style.overflow + style.overflowX + style.overflowY) && getComputedStyle(popup).position !== 'fixed') { const limit = node.getBoundingClientRect(); if (box.right > limit.right + 3 || box.left < limit.left - 3 || box.bottom > limit.bottom + 3) { cut.push('by ' + name(node)); break; } }
    }
    if (over.size || cut.length) found.push({ popup: (popup.getAttribute('aria-label') || popup.querySelector('h1,h2,h3')?.textContent || popup.getAttribute('role') || '').trim().slice(0, 50) + ' <' + name(popup) + '>', over: [...over].map(([key, count]) => key + ' x' + count), cut });
  }
  return { count: popups.length, found };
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
  let popups = 0, shots = 0;
  const audit = async where => {
    let result = await evaluate(AUDIT);
    // A popup that is still opening is looked at again.
    if (result.found.length) { await pause(600); result = await evaluate(AUDIT); }
    popups += result.count;
    for (const item of result.found) {
      const key = item.popup + ' | ' + [...item.over.map(o => o.replace(/ x\d+$/u, '')), ...item.cut].join(' ; ');
      if (report.has(key)) { report.get(key).where.add(where); continue; }
      report.set(key, { ...item, where: new Set([where]) });
      console.log('OVERLAY', lang, where, '|', item.popup, '|', item.over.join(' ; '), item.cut.length ? 'CUT ' + item.cut.join(',') : '');
      if (shots++ < 60) await shot(`${lang}-${String(shots).padStart(2, '0')}-${where.replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 50)}`);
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
    const only = (process.env.BAGLIB_KEY509_VIEWS || '').split(',').filter(Boolean);
    const sizes = (process.env.BAGLIB_KEY509_SIZES || '1360x860,760x700').split(',').map(size => size.split('x').map(Number));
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
    const list = [...report.values()].map(item => ({ ...item, where: [...item.where] }));
    fs.writeFileSync(path.join(evidence, `report-${lang}.json`), JSON.stringify({ popups, list }, null, 1));
    console.log('DONE', lang, 'popups seen', popups, 'faults', list.length);
    app.exit(list.length ? 2 : 0);
  })().catch(async error => { console.error(error); try { await shot('failure-' + lang); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
