// KEY-512..516 live run: highlights, comments, menus, zooming and the assistant in the reader, with real mouse input. See run.mjs.
const { app, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_COMMENTS_DIR);
const evidence = process.env.BAGLIB_COMMENTS_EVIDENCE;
const lang = process.env.BAGLIB_COMMENTS_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const files = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8'));
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
shell.openExternal = async () => {}; shell.openPath = async () => '';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 200)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 100) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const results = [];
  const check = (name, value, more) => { results.push([name, value ? 'ok' : 'FAULT', more]); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const send = async (type, x, y, extra = {}) => { win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra }); await pause(50); };
  const click = async (x, y, button = 'left') => { await send('mouseMove', x, y, { button: undefined }); await send('mouseDown', x, y, { button }); await send('mouseUp', x, y, { button }); await pause(500); };
  const dragTo = async (from, to) => { await send('mouseMove', from.x, from.y); await send('mouseDown', from.x, from.y); for (const part of [0.25, 0.5, 0.75, 1]) await send('mouseMove', from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part, { modifiers: ['leftButtonDown'] }); await send('mouseUp', to.x, to.y); await pause(700); };
  const box = selector => evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
  const press = async selector => { const at = await box(selector); if (!at) throw Error('absent: ' + selector); await click(at.cx, at.cy); };
  const type = async (selector, text) => { await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`); await win.webContents.insertText(text); await pause(200); };
  const rows = work => evaluate(`window.electronAPI.knowledge.getByWork(${JSON.stringify(work)}).then(rows => rows.map(r => ({ id: r.id, type: r.knowledgeType || r.type, location: r.location, note: r.noteContent, color: r.color })))`);
  const escape = async () => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await pause(300); };
  const view = async name => { await evaluate(`document.querySelector('[data-nav-item="${name}"]').click()`); await pause(1500); };
  const openBook = async id => {
    await win.loadURL(process.env.BAGLIB_RENDERER === 'export' ? 'app://-/' : 'http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`); await pause(1200);
    await view('library');
    const read = lang === 'ar' ? 'قراءة' : 'Read';
    await until(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === 'Book ${id}'); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${read}' || b.textContent.trim() === '${read}'); if (b) { b.click(); return true; } e = e.parentElement; } })()`, 'read ' + id);
    await until("!!document.querySelector('[data-reader-shared-header]')", 'reader'); await pause(3000);
  };
  /** Words of the page that are on screen, away from its edges. */
  const line = skip => evaluate(`(() => { const view = document.querySelector('.pdf-native-viewer-container').getBoundingClientRect(); const spans = [...document.querySelectorAll('.pdf-page-container .textLayer span:not(.markedContent)')].filter(s => s.textContent.trim()).map(s => s.getBoundingClientRect()).filter(r => r.width > 4 && r.top > view.top + 90 && r.bottom < view.bottom - 120); const rows = []; for (const r of spans.sort((a, b) => a.top - b.top)) { const row = rows.find(x => Math.abs(x.y + x.height / 2 - r.top - r.height / 2) < 6); if (row) { const end = Math.max(row.x + row.width, r.right); row.x = Math.min(row.x, r.left); row.width = end - row.x; } else rows.push({ x: r.left, y: r.top, width: r.width, height: r.height, words: spans.length }); } return rows.filter(r => r.width > 240)[${skip}] ?? null; })()`);
  const turn = page => evaluate(`window.dispatchEvent(new CustomEvent('x')), window.electronAPI && 0`).then(() => evaluate(`(() => { const f = document.querySelector('[data-reader-shared-header] input'); return !!f; })()`)).then(() => page);
  void turn;

  (async () => {
    win.setContentSize(1500, 950);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    for (const [id, file] of Object.entries(files)) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'book-' + id, title: 'Book ' + id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: path.extname(file).slice(1).toUpperCase(), filePath: file })})`).catch(() => {});
    await evaluate("window.electronAPI.settings.set('shell.navPinned.v1', true)");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);
    const only = (process.env.BAGLIB_COMMENTS_ONLY || 'pdf,scan,epub,coursera').split(',');

    if (only.includes('pdf')) {
      await openBook('pdf');
      await until("document.querySelectorAll('.pdf-page-container .textLayer span').length > 0 || document.querySelector('.pdf-canvas[data-pdf-painted-at]')", 'page');
      // Go to a page with running text.
      win.webContents.send('study:navigate', 'book:book-pdf#p=24'); await pause(4000);
      for (let turns = 0; turns < 12; turns++) { await pause(900); if (await line(3)) break; win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'PageDown' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'PageDown' }); await pause(900); if (!(await line(3))) await evaluate("[...document.querySelectorAll('button')].find(b => /^(Next page|الصفحة التالية|Next|التالي)/.test((b.getAttribute('aria-label') || b.title || '').trim()) && b.getClientRects().length)?.click()"); }
      let words = await line(1);
      assert.ok(words, 'a page with words');

      // 1. Zooming never shows an empty page.
      await evaluate(`(() => { const frames = window.__frames = []; const look = () => { const page = document.querySelector('.pdf-page-container'); const canvases = [...(page?.querySelectorAll('.pdf-canvas') ?? [])]; const drawn = canvases.some(c => c.width > 0 && (c.dataset.pdfPaintedAt || c.dataset.pdfPreviewPaintedAt)); let ink = false; if (drawn) { const c = canvases.find(c => c.dataset.pdfPaintedAt || c.dataset.pdfPreviewPaintedAt); try { const t = document.createElement('canvas'); t.width = t.height = 40; t.getContext('2d').drawImage(c, 0, 0, 40, 40); const d = t.getContext('2d').getImageData(0, 0, 40, 40).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { ink = true; break; } } catch {} } frames.push({ width: Math.round(page?.getBoundingClientRect().width ?? 0), drawn: drawn && ink, spinner: !!page?.querySelector('.animate-spin'), words: page?.querySelectorAll('.textLayer span').length ?? 0 }); if (!window.__stop) requestAnimationFrame(look); }; window.__stop = false; requestAnimationFrame(look); })()`);
      const viewer = await box('.pdf-native-viewer-container');
      for (const delta of [120, 120, 120, 120, -120, -120, -120, -120, -120, 120]) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(viewer.cx), y: Math.round(viewer.cy), deltaX: 0, deltaY: delta, modifiers: ['control'], canScroll: true, wheelTicksY: delta / 120 }); await pause(140); }
      await pause(1800);
      const frames = await evaluate('window.__stop = true, window.__frames'); check('zoom: the page was enlarged and made smaller', new Set(frames.map(frame => frame.width)).size > 4, [...new Set(frames.map(frame => frame.width))]);
      const scales = await evaluate("[...document.querySelectorAll('.pdf-canvas')].length");
      check('zoom: no empty frame', frames.length > 20 && frames.every(frame => frame.drawn), { frames: frames.length, empty: frames.filter(frame => !frame.drawn).length });
      check('zoom: no spinner, words stay', frames.every(frame => !frame.spinner && frame.words > 0), { spinner: frames.filter(f => f.spinner).length, noWords: frames.filter(f => !f.words).length, scales });

      // 2. Highlight once, choose it with the mouse, remove it once.
      words = await line(1);
      await dragTo({ x: words.x + 4, y: words.y + words.height / 2 }, { x: words.x + words.width - 4, y: words.y + words.height / 2 });
      await until("!!document.querySelector('[data-selection-comment]')", 'selection bar');
      check('bar: study buttons and preview gone', await evaluate("!document.querySelector('[data-reader-study]') && !document.querySelector('[data-selection-menu-anchored] .italic')"));
      await shot('selection-bar');
      await evaluate("document.querySelector('[data-selection-menu-anchored] button[style*=\"rgb(16, 185, 129)\"], [data-selection-menu-anchored] button[style*=\"10b981\"]').click()"); await pause(1200);
      let saved = (await rows('book-pdf')).filter(row => row.type === 'highlight');
      check('pdf: one highlight is saved', saved.length === 1, saved.length);
      check('pdf: it is drawn once', await evaluate(`document.querySelectorAll('.pdf-highlight-rect[data-mark-id="${saved[0]?.id}"]').length >= 1 && !document.querySelector('.textLayer mark') && !CSS.highlights.has('baglib-highlight-emerald')`));
      let mark = await box(`.pdf-highlight-rect[data-mark-id="${saved[0].id}"]`);
      await click(mark.cx, mark.cy);
      check('pdf: a click opens the highlight', await evaluate("!!document.querySelector('[data-pdf-mark-popover=highlight]')"));
      await shot('pdf-highlight');
      await press('[data-mark-colors]'); await press('[data-mark-color="rose"]'); await pause(600);
      check('pdf: its colour changes', (await rows('book-pdf')).some(row => row.type === 'highlight' && row.color === 'rose'));
      await press('[data-mark-delete]'); await pause(900);
      check('pdf: one delete removes it', (await rows('book-pdf')).filter(row => row.type === 'highlight').length === 0 && await evaluate("!document.querySelector('.pdf-highlight-rect')"));

      // 3. A comment on words.
      words = await line(2);
      await dragTo({ x: words.x + 4, y: words.y + words.height / 2 }, { x: words.x + words.width * 0.6, y: words.y + words.height / 2 });
      await until("!!document.querySelector('[data-selection-comment]')");
      await press('[data-selection-comment]');
      await until("!!document.querySelector('[data-comment-window=comment-draft]')", 'comment window');
      check('comment: words are purple with a sign at once', await evaluate("!!document.querySelector('.pdf-highlight-rect[data-mark-id=comment-draft]') && !!document.querySelector('[data-comment-icon][data-mark-id=comment-draft]')"));
      check('comment: nothing is saved yet', (await rows('book-pdf')).length === 0);
      await type('[data-comment-window] .cm-content', lang === 'ar' ? 'تعليق أول' : 'First comment');
      await shot('comment-draft');
      await until("document.querySelector('[data-note-state]')?.dataset.noteState === 'saved'", 'the words are kept');
      check('comment: it is kept while the box stays, with the cursor in it', await evaluate("document.activeElement.matches('[data-comment-window] .cm-content') && !document.querySelector('[data-comment-window=comment-draft]')"));
      await escape(); await pause(400);
      const comment = (await rows('book-pdf'))[0];
      const place = JSON.parse(comment.location);
      check('comment: saved on its words', comment.type === 'note' && place.rects.length > 0 && place.color === 'violet' && place.comment === true && /تعليق أول|First comment/.test(comment.note), place.color);
      check('comment: Esc closes the box', await evaluate("!document.querySelector('[data-comment-window]')"));
      mark = await box(`.pdf-highlight-rect[data-mark-id="${comment.id}"]`);
      await send('mouseMove', mark.cx, mark.cy + 1, { button: undefined }); await send('mouseMove', mark.cx + 2, mark.cy, { button: undefined }); await pause(500);
      check('comment: seen on hover only', await evaluate("!!document.querySelector('[data-comment-hover]')"));
      await shot('comment-hover');
      await send('mouseMove', mark.cx, mark.cy + 260, { button: undefined }); await pause(400);
      check('comment: gone when the pointer leaves', await evaluate("!document.querySelector('[data-comment-hover]')"));
      const sign = await box('[data-comment-icon]');
      await click(sign.cx, sign.cy);
      await until(`!!document.querySelector('[data-comment-window="${comment.id}"]')`, 'opened comment');
      await press('[data-note-more]'); await press('[data-menu-action="comment-window-reply"]'); await until("!!document.querySelector('[data-note-reply] .cm-content')");
      await type('[data-note-reply] .cm-content', lang === 'ar' ? 'رد' : 'A reply'); for (const kind of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode: 'Return' }); await pause(700);
      check('comment: a reply', await evaluate("document.querySelectorAll('[data-comment-entry]').length === 1"));
      await shot('comment-thread');
      const before = await box('[data-comment-window]'), bar = await box('[data-comment-window] [data-note-drag]');
      await dragTo({ x: bar.cx, y: bar.y + 10 }, { x: bar.cx + 100, y: bar.y + 70 });
      const after = await box('[data-comment-window]');
      check('comment: the window moves', Math.abs(after.x - before.x - 100) < 6 && Math.abs(after.y - before.y - 60) < 6, [before.x, before.y, after.x, after.y]);
      await press('[data-comment-window] [data-note-tone=sky]'); await pause(700);
      check('comment: its colour is changed in the box', JSON.parse((await rows('book-pdf'))[0].location).color === 'sky');
      await press('[data-note-more]'); await press('[data-menu-action="comment-window-status"]'); await press('[data-menu-action="comment-status-completed"]'); await pause(700);
      check('comment: status', await evaluate("!!document.querySelector('[data-comment-status=completed]')"));
      await press('[data-note-side]'); const sideBox = await box('[data-comment-window]');
      check('comment: it is kept at the side', lang === 'ar' ? sideBox.x < 20 : sideBox.x + sideBox.width > 1480, [sideBox.x, sideBox.width]);
      await click(700, 900); check('comment: at the side it stays open', await evaluate("!!document.querySelector('[data-comment-window]')"));
      await shot('comment-side');
      check('comment: no heavy editor is loaded for it', await evaluate("!document.querySelector('iframe')"));
      // The words are the same in the Notes screen, whichever of the two they are written in.
      await evaluate(`window.electronAPI.knowledge.getByWork('book-pdf').then(all => { const n = all.find(n => n.id === ${JSON.stringify(comment.id)}); return window.electronAPI.studyNotes.save({ id: n.id, title: 'Edited', content: '${lang === 'ar' ? 'تعليق معدّل' : 'Edited comment'}', aliases: [], tags: [], workId: 'book-pdf' }); })`);
      await evaluate("window.dispatchEvent(new Event('baglib:notes-changed'))"); await pause(1500);
      check('comment: the open box takes the words over', /تعليق معدّل|Edited comment/.test(await evaluate("document.querySelector('[data-comment-window] .cm-content').innerText")));
      await press('[data-note-close]'); await pause(400);
      check('comment: edited in Notes, it is still on the page', await evaluate(`!!document.querySelector('.pdf-highlight-rect[data-mark-id="${comment.id}"]')`));
      { const back = await box('[data-comment-icon]'); await click(back.cx, back.cy); }
      await until("!!document.querySelector('[data-comment-window] .cm-content')");
      check('comment: with the words written there', /تعليق معدّل|Edited comment/.test(await evaluate("document.querySelector('[data-comment-window] .cm-content').innerText")));
      await press('[data-note-close]');

      // 4. Right button on the page: the page's menu, comment first.
      const free = await evaluate("(() => { const p = [...document.querySelectorAll('.pdf-page-container')].find(p => p.getClientRects().length).getBoundingClientRect(); const v = document.querySelector('.pdf-native-viewer-container').getBoundingClientRect(); return { x: p.left + 25, y: Math.max(p.top, v.top) + 260 }; })()");
      await click(free.x, free.y, 'right');
      const actions = await evaluate("[...document.querySelectorAll('[data-baglib-menu] [data-menu-action]')].map(e => e.dataset.menuAction)");
      check('page menu', actions[0] === 'page-comment' && ['page-bookmark', 'page-snapshot', 'page-edit', 'page-text', 'page-image', 'page-delete', 'page-combine', 'page-export', 'page-find', 'page-properties'].every(id => actions.includes(id)), actions);
      check('page menu: tools', await evaluate("['crop','rotate','print','select','hand','zoom'].every(id => document.querySelector(`[data-page-tool=${id}]`))"));
      await shot('page-menu');
      await press('[data-menu-action="page-comment"]');
      await until("!!document.querySelector('[data-comment-window=comment-draft]') && !!document.querySelector('[data-pdf-mark=pin][data-mark-id=comment-draft]')", 'pin draft');
      await press('[data-note-close]'); await pause(400);
      check('pin: closed without words it leaves nothing', (await rows('book-pdf')).length === 1 && await evaluate("!document.querySelector('[data-pdf-mark=pin]')"));
      await click(free.x, free.y, 'right'); await press('[data-menu-action="page-comment"]'); await until("!!document.querySelector('[data-comment-window] .cm-content')");
      await type('[data-comment-window] .cm-content', 'pin'); await press('[data-note-close]'); await pause(900);
      const pin = await box('[data-pdf-mark=pin]');
      check('pin: saved', !!pin && (await rows('book-pdf')).length === 2);
      await click(pin.cx, pin.cy, 'right');
      const pinMenu = await evaluate("[...document.querySelectorAll('[data-baglib-menu] [data-menu-action]')].map(e => e.dataset.menuAction)");
      check('comment menu', ['comment-reply', 'comment-delete', 'comment-status', 'comment-panel', 'comment-open-all', 'comment-close-all', 'comment-default', 'comment-properties'].every(id => pinMenu.includes(id)), pinMenu);
      await shot('comment-menu');
      await press('[data-menu-action="comment-open-all"]');
      check('comment: all windows open', await evaluate("document.querySelectorAll('[data-comment-window]').length === 2"));
      await shot('comments-open');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '7', modifiers: ['control'] }); await pause(400);
      check('comment: Ctrl+7 closes them', await evaluate("!document.querySelector('[data-comment-window]')"));
      const again = await box('[data-pdf-mark=pin]');
      await click(again.cx, again.cy, 'right'); await press('[data-menu-action="comment-delete"]'); await pause(800);
      check('comment: delete', (await rows('book-pdf')).length === 1);

      // 5. The page's tools.
      await click(free.x, free.y, 'right'); await press('[data-page-tool=hand]');
      for (const delta of [120, 120, 120, 120]) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(viewer.cx), y: Math.round(viewer.cy), deltaX: 0, deltaY: delta, modifiers: ['control'], wheelTicksY: 1 }); await pause(140); }
      await pause(800);
      const top = await evaluate("document.querySelector('.pdf-native-viewer-container').scrollTop");
      await dragTo({ x: viewer.cx, y: viewer.cy + 60 }, { x: viewer.cx, y: viewer.cy - 40 });
      check('hand: the page moves', Math.abs(await evaluate("document.querySelector('.pdf-native-viewer-container').scrollTop") - top) > 50);
      await escape();
      check('hand: Escape gives the arrow back', await evaluate("!document.querySelector('[data-page-pointer]')"));
      await click(viewer.cx, viewer.cy + 10, 'right'); await press('[data-page-tool=zoom]');
      const width = (await box('.pdf-page-container')).width;
      await click(viewer.cx, viewer.cy); await pause(700);
      check('zoom tool: a click enlarges', (await box('.pdf-page-container')).width > width * 1.1, [width, (await box('.pdf-page-container')).width]);
      await escape();
      await evaluate("navigator.clipboard.write = async items => { window.__copied = await items[0].getType('image/png').then(b => b.size); }; 0");
      await click(viewer.cx, viewer.cy + 10, 'right'); await press('[data-menu-action="page-snapshot"]');
      await dragTo({ x: viewer.cx - 100, y: viewer.cy - 60 }, { x: viewer.cx + 100, y: viewer.cy + 60 }); await pause(1500);
      check('snapshot: a picture is copied', (await evaluate('window.__copied')) > 500, await evaluate('window.__copied'));
      await click(viewer.cx, viewer.cy + 10, 'right'); await press('[data-page-tool=print]');
      await until("!!document.querySelector('[data-print-pages]')", 'print');
      await evaluate("(() => { const make = document.createElement.bind(document); document.createElement = (name, options) => { const e = make(name, options); if (name === 'iframe') setTimeout(() => { const w = e.contentWindow; if (w) w.print = () => { window.__printed = e.contentDocument.images.length; }; }, 0); return e; }; const append = document.body.appendChild.bind(document.body); document.body.appendChild = e => { const r = append(e); if (e.tagName === 'IFRAME' && e.contentWindow) e.contentWindow.print = () => { window.__printed = e.contentDocument.images.length; }; return r; }; return 0; })()");
      await press('[data-print-start]');
      check('print: the page goes to the print window', await until('window.__printed', 'printed', 60) === 1);
      await pause(500);
      await click(viewer.cx, viewer.cy + 10, 'right'); await press('[data-menu-action="page-properties"]');
      check('document properties', await evaluate("document.querySelectorAll('[data-document-properties] dd').length >= 5"));
      await shot('properties'); await escape();

      // 6. The assistant.
      const fab = await box('[data-assistant-fab]');
      check('assistant: its button is over the reader', !!fab && await evaluate(`!!document.elementFromPoint(${fab?.cx ?? 0}, ${fab?.cy ?? 0})?.closest('[data-assistant-fab]')`), fab);
      await press('[data-assistant-fab]');
      await until("!!document.querySelector('[data-assistant-panel=compact]')");
      check('assistant: reading tools in its window', await evaluate("document.querySelectorAll('[data-assistant-reader-tool]').length === 5 && !!document.querySelector('[data-assistant-reader]')"));
      await shot('assistant');
      const small = await box('[data-assistant-panel]');
      await press('[data-assistant-expand]');
      const big = await box('[data-assistant-panel]');
      check('assistant: expanded view', big.height > small.height + 80 && big.width > small.width, [small.width, small.height, big.width, big.height]);
      await shot('assistant-expanded');
      await press('[data-assistant-expand]'); await press('[data-assistant-fab]');
      for (let turns = 0; turns < 8; turns++) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(viewer.cx), y: Math.round(viewer.cy), deltaX: 0, deltaY: -120, modifiers: ['control'], wheelTicksY: -1 }); await pause(140); }
      await pause(900);
      words = await line(1) ?? await line(0);
      await dragTo({ x: words.x + 4, y: words.y + words.height / 2 }, { x: words.x + Math.min(words.width - 4, 160), y: words.y + words.height / 2 });
      if (await evaluate("!!document.querySelector('[data-selection-comment]')")) {
        await evaluate(`[...document.querySelectorAll('[data-selection-menu-anchored] button')].find(b => /AI Scholar|الباحث الذكي/.test(b.title)).click()`); await pause(700);
        check('assistant: the reader button opens the window with the words', await evaluate("!!document.querySelector('[data-assistant-panel=compact] [data-assistant-reader-text]')"));
        await shot('assistant-words');
      } else check('assistant: the reader button opens the window with the words', false, 'no selection');
      await evaluate("document.querySelector('[data-assistant-button-toggle]').click()"); await pause(400);
      check('assistant: the button can be hidden', await evaluate("!document.querySelector('[data-assistant-fab]')"));
      await evaluate("document.querySelector('[data-assistant-button-toggle]').click()"); await pause(300);
      check('assistant: and shown', await evaluate("!!document.querySelector('[data-assistant-fab]')"));
    }

    if (only.includes('scan')) {
      await openBook('scan');
      await until("!!document.querySelector('.pdf-canvas[data-pdf-painted-at]')", 'scan', 200); await pause(2500);
      const page = await evaluate("(() => { const p = [...document.querySelectorAll('.pdf-page-container')].find(p => p.getClientRects().length).getBoundingClientRect(); return { x: p.left + p.width / 2, y: Math.max(p.top, 160) + 160 }; })()");
      await send('mouseMove', page.x, page.y, { button: undefined }); await pause(1500);
      await click(page.x, page.y, 'right');
      check('scan: the right button is for the page', await evaluate("!!document.querySelector('[data-menu-action=page-comment]') && !document.querySelector('[data-pdf-picture-selected]') && !document.querySelector('[data-menu-action=picture-copy]')"));
      await escape();
      await click(page.x, page.y);
      check('scan: the left button chooses the picture', await until("!!document.querySelector('[data-pdf-picture-selected]')", 'chosen', 20).catch(() => false));
      await click(page.x, page.y, 'right');
      const menu = await evaluate("[...document.querySelectorAll('[data-baglib-menu] [data-menu-action]')].map(e => e.dataset.menuAction)");
      check('scan: then its menu, with a comment', menu.includes('picture-copy') && menu.includes('picture-comment') && !menu.includes('picture-note'), menu);
      await shot('scan-picture-menu');
      await escape();
    }

    if (only.includes('epub')) {
      await openBook('epub');
      await until("!!document.querySelector('[data-study-epub-page]')", 'epub', 200); win.webContents.send('study:navigate', 'book:book-epub#p=30'); await pause(3500);
      const wordAt = skip => evaluate(`(() => { const root = document.querySelector('[data-study-epub-page]'); const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const found = []; const sheet = document.querySelector('[data-reader-text]'); while (walker.nextNode()) { const n = walker.currentNode; const m = /[A-Za-z]{6,}/g; let hit; while ((hit = m.exec(n.data))) { const r = document.createRange(); r.setStart(n, hit.index); r.setEnd(n, hit.index + hit[0].length); const b = r.getBoundingClientRect(); if (b.top > 170 && b.bottom < innerHeight - 200 && b.width > 20) found.push({ word: hit[0], x: b.left, y: b.top + b.height / 2, width: b.width }); } } return found[${skip}] ?? null; })()`);
      for (let turns = 0; turns < 25 && !(await wordAt(14)); turns++) { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'PageDown' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'PageDown' }); await pause(700); }
      let word = await wordAt(6);
      assert.ok(word, 'a page of words');
      const chosenAt = word;
      await dragTo({ x: word.x - 1, y: word.y }, { x: word.x + word.width + 1, y: word.y });
      await until("!!document.querySelector('[data-selection-comment]')", 'epub bar');
      const page = await evaluate("document.querySelector('[data-reader-page]').dataset.readerPage");
      await evaluate("document.querySelector('[data-selection-menu-anchored] button[style*=\"rgb(16, 185, 129)\"], [data-selection-menu-anchored] button[style*=\"10b981\"]').click()");
      const seen = [];
      for (let i = 0; i < 12; i++) { await pause(120); seen.push(await evaluate("document.querySelectorAll('mark.baglib-highlight').length")); }
      check('epub: the highlight is seen at once and stays', seen.slice(-6).every(count => count === 1) && await evaluate("document.querySelector('[data-reader-page]').dataset.readerPage") === page, seen);
      const place = await box('mark.baglib-highlight');
      check('epub: on the chosen word', Math.abs(place.x - chosenAt.x) < 4 && Math.abs(place.cy - chosenAt.y) < 8, [place.x, chosenAt.x, place.cy, chosenAt.y]);
      check('epub: drawn once', await evaluate("!document.querySelector('mark mark') && !CSS.highlights.has('baglib-highlight-emerald')"));
      check('epub: saved once', (await rows('book-epub')).filter(row => row.type === 'highlight').length === 1);
      await shot('epub-highlight');
      await click(place.cx, place.cy);
      await until("!!document.querySelector('[data-pdf-mark-popover]')", 'epub mark');
      await press('[data-mark-delete]');
      const gone = [];
      for (let i = 0; i < 10; i++) { await pause(120); gone.push(await evaluate("document.querySelectorAll('mark.baglib-highlight').length")); }
      check('epub: one delete removes it for good', gone.slice(-5).every(count => count === 0) && (await rows('book-epub')).filter(row => row.type === 'highlight').length === 0, gone);

      word = await wordAt(9);
      await dragTo({ x: word.x - 1, y: word.y }, { x: word.x + word.width + 1, y: word.y });
      await until("!!document.querySelector('[data-selection-comment]')");
      await press('[data-selection-comment]');
      await until("!!document.querySelector('[data-comment-window=comment-draft]') && !!document.querySelector('mark.baglib-comment')", 'epub draft');
      await until("!!document.querySelector('[data-comment-window] .cm-content')"); await type('[data-comment-window] .cm-content', 'epub comment'); await press('[data-note-close]'); await pause(900);
      check('epub: a comment on words', (await rows('book-epub')).some(row => row.type === 'note' && JSON.parse(row.location).comment === true) && await evaluate("document.querySelectorAll('mark.baglib-comment').length === 1"));
      const note = await box('mark.baglib-comment');
      await send('mouseMove', note.cx, note.cy, { button: undefined }); await send('mouseMove', note.cx + 1, note.cy, { button: undefined }); await pause(500);
      check('epub: seen on hover', await evaluate("!!document.querySelector('[data-comment-hover]')"));
      await shot('epub-comment');
      word = await wordAt(12);
      await click(word.x + word.width / 2, word.y, 'right');
      const menu = await evaluate("[...document.querySelectorAll('[data-baglib-menu] [data-menu-action]')].map(e => e.dataset.menuAction)");
      check('epub: the menu of the page', menu[0] === 'page-comment' && menu.includes('page-properties') && !menu.includes('page-edit'), menu);
      await shot('epub-menu');
      await press('[data-menu-action="page-comment"]');
      check('epub: a comment on the word under the pointer', await until("!!document.querySelector('[data-comment-window=comment-draft]')", 'word comment', 20).catch(() => false));
      await press('[data-note-close]');
      await click(note.cx, note.cy, 'right'); await press('[data-menu-action="comment-delete"]'); await pause(800);
      check('epub: the comment is deleted', (await rows('book-epub')).length === 0 && await evaluate("!document.querySelector('mark.baglib-highlight')"));
    }

    for (const row of results) console.log('RESULT', lang, JSON.stringify(row));
    console.log('ERRORS', JSON.stringify([...new Set(errors)].slice(0, 8)));
    app.exit(results.some(row => row[1] === 'FAULT') ? 2 : 0);
  })().catch(async error => { console.error(error); for (const row of results) if (row[1] === 'FAULT') console.log('RESULT', lang, JSON.stringify(row)); console.log('ERRORS', JSON.stringify([...new Set(errors)].slice(0, 8))); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
