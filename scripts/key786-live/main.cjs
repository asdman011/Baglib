// KEY-786 live check: marking a line on a zoomed, scrolled PDF page leaves the page where it was.
// Runs the built app off-screen on a throwaway profile, with a copy of the real Arabic or English PDF. Exit code 0 = passed.
// Run: npx electron scripts/key786-live/main.cjs en   (and ar; after npm run build). Add "comments" to check comments instead of marks.
// Add "delete" to also delete the reply and the comment and undo that: on words, or with "spot" on a spot of the page.
// Add "marks delete" to delete a highlight and an underline and undo that.
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const deleting = process.argv.includes('delete'), spot = process.argv.includes('spot');
const deletingMarks = deleting && process.argv.includes('marks');
const comments = deleting && !deletingMarks || process.argv.includes('comments');
const profile = path.join(root, '.baglib-data', `key786-live-${lang}-${deleting ? 'delete-' : comments ? 'comments-' : ''}${process.pid}`);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
process.env.BAGLIB_REGISTER_PROTOCOL = '0';
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang}: ${name} ${detail}`); if (!ok) failures.push(name); };
const folder = path.join(root, 'tests/real-files/pdf', lang, 'text-layer');
const source = path.join(folder, fs.readdirSync(folder).filter(name => name.endsWith('.pdf')).find(name => lang === 'ar' ? name.includes('الخطاب المدني') : name.startsWith('Why lyrics last')));
const book = path.join(profile, 'book.pdf');
fs.copyFileSync(source, book);
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(error => { console.log('FAIL', error); failures.push('error'); }).finally(() => app.exit(failures.length ? 1 : 0)));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 160)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(150); } throw new Error(`timed out: ${label}`); };
  const shot = async name => fs.writeFileSync(path.join(profile, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
  win.setContentSize(1500, 900);
  await until('!!window.electronAPI?.settings', 'api');
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
  await js(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
  await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'key786', title: 'KEY-786', author: 'x', language: lang, bookType: 'digital', digitalFormat: 'PDF', filePath: book, readingStatus: 'reading', readingProgress: 10, lastReadLocation: '24' })})`);
  await js("window.electronAPI.reader.updateLastLocation('key786', '24')");
  await js(`localStorage.setItem('baglib-lang', '${lang}'); setTimeout(() => location.reload(), 50)`);
  await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-today-book-open="key786"]')`, 'today');
  await js(`document.querySelector('[data-today-book-open="key786"]').click()`);
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 10", 'page text');
  await pause(1500);
  for (let i = 0; i < 4; i++) { await js("document.querySelector('[data-reader-zoom-in]').click()"); await pause(700); }
  await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 10", 'page text after zoom');
  await pause(1500);
  // The box that scrolls the page, and the drawing of the page under its middle.
  await js(`(() => {
    window.box = () => { let e = document.querySelector('.pdf-page-container'); while (e && !(e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; };
    window.drawing = () => { const v = box()?.getBoundingClientRect(); return v && document.elementsFromPoint(v.x + v.width / 2, v.y + v.height / 2).map(e => e.closest('.pdf-page-container')).find(Boolean)?.querySelector('.pdf-canvas'); };
    window.lines = () => { const v = box().getBoundingClientRect(); return [...document.querySelectorAll('.pdf-page-container .textLayer span')].filter(s => !s.children.length && s.textContent.trim().length > 6).map(s => s.getBoundingClientRect()).filter(r => r.top > v.top + 100 && r.bottom < v.bottom - 100 && r.width > 60 && r.left > v.left && r.right < v.right).sort((a, b) => a.y - b.y); };
    window.place = () => { const e = box(); return { top: Math.round(e.scrollTop), left: Math.round(e.scrollLeft), page: Math.round(drawing()?.closest('.pdf-page-container').getBoundingClientRect().top ?? -1) }; };
  })()`);
  const select = async at => {
    const line = await js(`(() => { const all = lines(); const r = all[Math.floor(all.length * ${at})]; return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; })()`);
    if (!line) throw new Error('no line of words in view');
    const y = line.y + line.h / 2;
    mouse('mouseMove', line.x + 3, y); mouse('mouseDown', line.x + 3, y);
    for (let i = 1; i <= 8; i++) { mouse('mouseMove', line.x + 3 + (line.w - 6) * i / 8, y); await pause(20); }
    mouse('mouseUp', line.x + line.w - 3, y);
    await until("!!document.querySelector('[data-selection-comment]') && getSelection().toString().trim().length > 3", 'selection bar');
  };
  const scrollBy = async distance => { await js(`box().scrollTop += ${distance}`); await pause(1200); await until('lines().length > 3', 'words in view'); };
  const watch = () => js(`window.old = drawing(); window.gone = 0; window.far = 0; window.watching = true; (() => { const start = place(); const step = () => { if (!watching) return; if (!drawing()) gone++; else far = Math.max(far, Math.abs(place().page - start.page), Math.abs(place().left - start.left)); requestAnimationFrame(step); }; step(); })()`);
  // Marks a line, selects the next one before the mark is saved into the file, and waits for the refreshed file to be drawn.
  const markAndWait = async (name, kind) => {
    await select(0.35); await pause(300);
    const before = await js('place()'), marks = await js("document.querySelectorAll('[data-mark-id]').length");
    await watch();
    await js(`document.querySelector('[data-dock-tool=${kind}]').click()`);
    await until(`document.querySelectorAll('[data-mark-id]').length > ${marks}`, `${name} saved`, 8000);
    await select(0.7);
    const chosen = await js('getSelection().toString()');
    await until('drawing() && drawing() !== old', `${name}: the file was refreshed`, 15_000);
    await pause(1200);
    const after = await js('watching = false; ({ ...place(), gone, far })');
    check(`${name}: the page stays where it was`, after.far < 2 && Math.abs(after.page - before.page) < 2, JSON.stringify({ before, after }));
    check(`${name}: the page never disappears`, after.gone === 0, `${after.gone} frames`);
    check(`${name}: the next selection is kept`, await js('getSelection().toString()') === chosen && await js("!!document.querySelector('[data-selection-comment]')"), JSON.stringify(chosen.slice(0, 40)));
    check(`${name}: the words are still there`, await js('lines().length > 3'));
    await shot(name.replaceAll(' ', '-'));
    await js("getSelection().removeAllRanges(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(500);
  };
  const words = lang === 'ar' ? { note: 'تعليق للتجربة', reply: 'رد لم يُرسل بعد' } : { note: 'A test comment', reply: 'a reply not sent yet' };
  const refreshed = async (name, before, act, mustRefresh = true) => {
    await watch(); await act();
    if (mustRefresh) await until('drawing() && drawing() !== old', `${name}: the file was refreshed`, 15_000);
    else { const end = Date.now() + 6000; while (Date.now() < end && !await js('drawing() && drawing() !== old')) await pause(150); console.log(`NOTE ${lang}: ${name}: file refreshed: ${await js('drawing() !== old')}`); }
    await pause(1200);
    const after = await js('watching = false; ({ ...place(), gone, far })');
    check(`${name}: the page stays where it was`, after.far < 2 && Math.abs(after.page - before.page) < 2, JSON.stringify({ before, after }));
    check(`${name}: the page never disappears`, after.gone === 0, `${after.gone} frames`);
  };
  // Posts a comment on words or on a spot of the page, and starts typing a reply before it is saved into the file.
  const commentAndWait = async (name, onWords) => {
    const before = await js("window.known = [...document.querySelectorAll('[data-mark-id]')].map(e => e.dataset.markId); place()");
    if (onWords) { await select(0.35); await js("document.querySelector('[data-selection-comment]').click()"); }
    else {
      const spot = await js('(() => { const r = lines()[2]; return { x: r.x + 20, y: r.bottom + 2 }; })()');
      for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(spot.x), y: Math.round(spot.y), button: 'right', clickCount: 1 });
      await until("!!document.querySelector('[role=menu]')", `${name}: page menu`, 5000);
      await js("[...document.querySelectorAll('[role=menu] [role=menuitem]')].find(e => /comment|تعليق/i.test(e.textContent)).click()");
    }
    await until("!!document.querySelector('[data-comment-window] .cm-content')", `${name}: comment window`, 5000);
    await pause(400);
    const typing = await js("document.activeElement?.matches('[data-comment-window] .cm-content') || (document.activeElement?.outerHTML ?? 'nothing').slice(0, 120)");
    check(`${name}: the comment is ready to type in`, typing === true, String(typing));
    await js('window.heldFrom = drawing(); 0'); await win.webContents.insertText(words.note);
    await until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", `${name}: words kept`, 5000);
    await pause(2500);
    check(`${name}: the file is not written while the comment is being written`, await js('heldFrom === drawing()'));
    await refreshed(name, before, async () => {
      await js("document.querySelector('[data-note-close]').click()");
      const sign = "[...document.querySelectorAll('[data-comment-icon], [data-pdf-mark=pin], .pdf-page-container [data-mark-id]')].find(e => !known.includes(e.dataset.markId) && e.dataset.markId !== 'comment-draft')";
      await until(`!!${sign}`, `${name}: posted`, 5000);
      await js(`${sign}.click()`);
      await until("(e => !!e && getComputedStyle(e).visibility === 'visible')(document.querySelector('[data-comment-window]'))", `${name}: opened again`, 5000);
      await js('document.activeElement?.blur()');
    });
    await js("document.querySelector('[data-note-more]').click()"); await until("!!document.querySelector('[data-menu-action=comment-window-reply]')", `${name}: menu`, 5000);
    await js("document.querySelector('[data-menu-action=comment-window-reply]').click()"); await until("!!document.querySelector('[data-note-reply] .cm-content')", `${name}: reply`, 5000); await pause(300);
    await js("document.querySelector('[data-note-reply] .cm-content').focus()"); await win.webContents.insertText(words.reply); await pause(200);
    const left = await js("({ reply: document.querySelector('[data-note-reply] .cm-content')?.innerText.trim() ?? null, focused: document.activeElement?.matches('[data-note-reply] .cm-content') ?? false, windows: document.querySelectorAll('[data-comment-window]').length })");
    check(`${name}: the comment stays open with the reply being typed`, left.reply === words.reply && left.focused, JSON.stringify(left));
    check(`${name}: the comment is on the page`, await js("document.querySelectorAll('.pdf-page-container [data-mark-id]').length > 0"));
    await shot(name.replaceAll(' ', '-'));
    await refreshed(`${name}, reply`, await js('place()'), async () => {
      for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Return' });
      await until(`[...document.querySelectorAll('[data-comment-window] [data-comment-entry]')].some(e => e.textContent.includes(${JSON.stringify(words.reply)}))`, `${name}: reply posted`, 5000);
    }, false);
    const posted = await js("({ entries: document.querySelectorAll('[data-comment-window] [data-comment-entry]').length, reply: document.querySelector('[data-note-reply] .cm-content .cm-placeholder') ? '' : document.querySelector('[data-note-reply] .cm-content')?.innerText ?? null })");
    check(`${name}, reply: the comment stays open with the reply in it`, posted.entries === 1 && posted.reply === '', JSON.stringify(posted));
    await shot(`${name} reply`.replaceAll(' ', '-'));
    if (deleting) await deleteAndUndo(name);
    await js("document.querySelector('[data-note-close]')?.click()"); await pause(500);
  };
  const deleteAndUndo = async name => {
    const id = await js("document.querySelector('[data-comment-window]').dataset.commentWindow");
    const marks = `document.querySelectorAll('.pdf-page-container [data-mark-id="${id}"]').length`;
    await refreshed(`${name}, reply deleted`, await js('place()'), async () => {
      await js("document.querySelector('[data-comment-reply-delete]').click()");
      await until("!document.querySelector('[data-comment-reply-delete]')", `${name}: reply deleted`, 5000);
    }, false);
    await refreshed(`${name}, comment deleted`, await js('place()'), async () => {
      await js("document.querySelector('[data-note-more]').click()");
      await until("!!document.querySelector('[data-menu-action=comment-window-delete]')", `${name}: comment menu`, 5000);
      await js("document.querySelector('[data-menu-action=comment-window-delete]').click()");
      await until(`${marks} === 0 && !document.querySelector('[data-comment-window]')`, `${name}: comment deleted`, 5000);
    }, false);
    check(`${name}, comment deleted: it is gone from the page and the words are still there`, await js(`${marks} === 0 && lines().length > 3`));
    await shot(`${name} deleted`.replaceAll(' ', '-'));
    await refreshed(`${name}, delete undone`, await js('place()'), async () => {
      await js("[...document.querySelectorAll('button')].filter(e => /^(Undo|تراجع)$/.test(e.textContent.trim())).at(-1).click()");
      await until(`${marks} > 0`, `${name}: comment restored`, 5000);
    }, false);
    check(`${name}, delete undone: the comment is back on the page`, await js(`${marks} > 0`));
  };
  // Opens a saved highlight or underline by a click, deletes it from its box, and takes that back.
  const markDeleteAndUndo = async (name, kind) => {
    const known = await js("[...document.querySelectorAll('[data-mark-id]')].map(e => e.dataset.markId)");
    await select(kind === 'underline' ? 0.6 : 0.35);
    await js(`document.querySelector('[data-dock-tool=${kind}]').click()`);
    await until(`[...document.querySelectorAll('[data-mark-id]')].some(e => !${JSON.stringify(known)}.includes(e.dataset.markId))`, `${name}: saved`, 8000);
    await js("getSelection().removeAllRanges()");
    await pause(5000);
    const id = await js(`[...document.querySelectorAll('[data-mark-id]')].map(e => e.dataset.markId).find(id => !${JSON.stringify(known)}.includes(id))`);
    const marks = `document.querySelectorAll('.pdf-page-container [data-mark-id="${id}"]').length`;
    const spot = await js(`(() => { const r = document.querySelector('.pdf-page-container [data-mark-id="${id}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await refreshed(`${name} deleted`, await js('place()'), async () => {
      for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(spot.x), y: Math.round(spot.y), button: 'left', clickCount: 1 });
      await until("!!document.querySelector('[data-mark-delete], [data-pdf-mark-popover]')", `${name}: its box`, 5000);
      if (await js("!document.querySelector('[data-mark-delete]')")) { await js("document.querySelector('[data-highlight-bar-more]')?.click()"); await pause(300); }
      if (await js("!document.querySelector('[data-mark-delete]')")) { await shot(`${name} box`.replaceAll(' ', '-')); throw new Error(`${name}: no delete button in ${await js("document.querySelector('[data-pdf-mark-popover]').outerHTML.slice(0, 1500)")}`); }
      await js("document.querySelector('[data-mark-delete]').click()");
      await until(`${marks} === 0`, `${name}: deleted`, 5000);
    });
    check(`${name} deleted: it is gone from the page and the words are still there`, await js(`${marks} === 0 && lines().length > 3`));
    await shot(`${name} deleted`.replaceAll(' ', '-'));
    await refreshed(`${name} delete undone`, await js('place()'), async () => {
      await js("[...document.querySelectorAll('button')].filter(e => /^(Undo|تراجع)$/.test(e.textContent.trim())).at(-1).click()");
      await until(`${marks} > 0`, `${name}: restored`, 5000);
    });
    check(`${name} delete undone: it is back on the page`, await js(`${marks} > 0`));
  };
  const markOrComment = async name => deletingMarks ? (await markDeleteAndUndo(`${name} highlight`, 'highlight'), await markDeleteAndUndo(`${name} underline`, 'underline')) : deleting ? commentAndWait(`${name} comment on ${spot ? 'the page' : 'words'}`, !spot) : comments ? (await commentAndWait(`${name} comment on words`, true), await commentAndWait(`${name} comment on the page`, false)) : markAndWait(`${name} highlight`, 'highlight');
  await scrollBy(260); await markOrComment('one page');
  if (!comments) { await scrollBy(120); await markAndWait('one page underline', 'underline'); }
  for (const mode of ['two-column', 'scrolled']) {
    await js(`(() => { const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => o.value === '${mode}')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${mode}'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pause(2500);
    if (await js('!box()')) await js("document.querySelector('[data-reader-zoom-in]').click()");
    await pause(800); await scrollBy(200); await markOrComment(mode);
  }
  console.log('pictures in', profile);
}
require(path.join(root, 'dist/main/index.js'));
