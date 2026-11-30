// KEY-511 live run: each side panel is dragged by its free edge with real pointer events. See run.mjs.
const { app, dialog, shell, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY511_DIR);
const evidence = process.env.BAGLIB_KEY511_EVIDENCE;
const lang = process.env.BAGLIB_KEY511_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const files = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8'));
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
shell.openExternal = async () => {}; shell.openPath = async () => ''; Menu.prototype.popup = () => {};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 120) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const results = [];
  const box = selector => evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; })()`);
  const drag = async (name, selector, edge, by = 60) => {
    const before = await box(selector);
    if (!before) { results.push([name, 'absent']); return; }
    const right = (edge === 'end') !== (lang === 'ar');
    const x = Math.round(right ? before.right + 1 : before.left - 1), y = Math.round(before.top + Math.min(90, (before.bottom - before.top) / 2));
    const send = async (type, at, extra = {}) => { win.webContents.sendInputEvent({ type, x: at, y, button: 'left', clickCount: 1, ...extra }); await pause(110); };
    await send('mouseMove', x);
    await pause(60);
    const edgeSeen = await evaluate('document.documentElement.dataset.panelEdge ?? null');
    await send('mouseDown', x);
    const to = x + by * (right ? 1 : -1);
    await send('mouseMove', Math.round((x + to) / 2), { modifiers: ['leftButtonDown'] });
    await send('mouseMove', to, { modifiers: ['leftButtonDown'] });
    await send('mouseUp', to);
    await pause(250);
    const after = await box(selector);
    const ok = edgeSeen !== null && Math.abs(after.width - before.width - by) <= 4;
    const overflow = await evaluate('document.documentElement.scrollWidth > innerWidth + 1');
    results.push([name, ok && !overflow ? 'ok' : 'FAULT', edgeSeen, Math.round(before.width), Math.round(after.width), overflow ? 'page overflows' : '']);
    if (!ok) await shot('fault-' + name);
    // Two clicks on the edge give back the own width.
    const there = Math.round(right ? after.right + 1 : after.left - 1);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: there, y });
    await pause(80);
    for (const clickCount of [1, 2]) for (const type of ['mouseDown', 'mouseUp']) { win.webContents.sendInputEvent({ type, x: there, y, button: 'left', clickCount }); await pause(40); }
    await pause(350); const widths = await evaluate("localStorage.getItem('baglib.panel-widths.v1')"); const inline = await evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length)?.getAttribute('style')`);
    const reset = await box(selector);
    if (ok && reset && Math.abs(reset.width - before.width) > 4) results.push([name + ' reset', 'FAULT', Math.round(before.width), Math.round(reset.width), widths, inline]);
  };
  const view = async (name, wait = 1500) => { await evaluate(`document.querySelector('[data-nav-item="${name}"]').click()`); await pause(wait); };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
  const byName = pattern => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && ${pattern}.test((b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + b.textContent)); b?.click(); return !!b; })()`);
  (async () => {
    win.setContentSize(1500, 900);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("footer")');
    for (const [id, file] of Object.entries(files)) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'panel-' + id, title: 'Panel ' + id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: id.toUpperCase(), filePath: file })})`).catch(() => {});
    await evaluate("window.electronAPI.studyNotes.save({ title: 'ملاحظة', content: 'نص', aliases: [], tags: [] })");
    await evaluate("window.electronAPI.settings.set('shell.navPinned.v1', true)");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`); await pause(1500);

    if (await evaluate("document.querySelector('[data-sidebar-collapsed]')?.dataset.sidebarCollapsed === 'true'")) { await evaluate("[...document.querySelectorAll('[data-sidebar-collapsed] button')].find(b => /expand|توسيع|فتح|pin/i.test((b.title || '') + (b.getAttribute('aria-label') || '')))?.click()"); await pause(700); }
    await drag('navigation', '[data-sidebar-collapsed="false"]', 'end');
    await view('notes', 2500);
    await drag('notes tree', '[data-notes-tree-pane]', 'end');
    await drag('notes list', '[data-notes-list-pane]', 'end');
    await click('[data-notes-toggle-panel]'); await pause(700);
    await drag('note details', '[data-note-details-pane]', 'start');
    await shot('notes');
    await view('planner', 2000);
    await drag('planner lists', '[data-planner-start]', 'end');
    await evaluate("window.electronAPI.planner.lists().then(() => window.electronAPI.planner.save({ title: 'Task', description: '', status: 'open', startDate: new Date().toISOString().slice(0, 10), dueDate: new Date().toISOString().slice(0, 10), priority: 1, sortOrder: 0, references: [], listId: 'tasks' }))").catch(error => console.log('TASK', String(error).slice(0, 160)));
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:planner-changed'))"); await view('dashboard', 600); await view('planner', 1500);
    await evaluate("[...document.querySelectorAll('[data-planner-start] button')].find(b => /^(Tasks|المهام|All|الكل)/.test(b.textContent.trim()))?.click()"); await pause(700);
    console.log('TASKS', await evaluate("window.electronAPI.planner.list().then(l => l.length)"), await evaluate("document.querySelectorAll('[data-planner-task]').length"));
    await evaluate("[...document.querySelectorAll('[data-planner-task]')].find(e => e.getClientRects().length)?.querySelectorAll('button').forEach((b, i) => { if (b.textContent.includes('Task')) b.click(); })"); await pause(900);
    await drag('planner details', '[data-planner-details-pane]', 'start');
    await view('library', 2000);
    await byName('/Advanced filters|تصفية متقدمة|مرشحات متقدمة|فلاتر متقدمة/i'); await pause(700);
    await drag('library filters', '[data-library-filters-pane]', 'end');
    await view('pathways', 2000);
    await drag('pathway list', '[data-pathway-list]', 'end');
    await drag('pathway end', '[data-pathway-end]', 'start');
    await view('lectures', 1500);
    await drag('lecture list', '[data-lecture-series-list]', 'end');
    await view('sunnah', 2500);
    await byName('/Study panel|لوحة الدراسة/i'); await pause(800);
    await drag('islamic study', '[data-islamic-reader-panel]', 'start');
    await view('dashboard', 1500);
    await click('[data-assistant-fab]'); await pause(700);
    await drag('assistant', '[data-assistant-panel]', 'start');
    await click('[data-assistant-fab]'); await pause(400);
    await view('sunnah', 1500);
    await evaluate("[...document.querySelectorAll('[data-companion-toggle], [data-companion-tab]')].find(e => e.getClientRects().length)?.querySelectorAll('button').forEach((b, i) => { if (b.textContent.includes('Task')) b.click(); })"); await pause(900);
    await pause(2500); await drag('companion', '[data-companion-pane]', 'start');
    for (const id of Object.keys(files)) {
      await view('library', 1500);
      const read = lang === 'ar' ? 'قراءة' : 'Read';
      await evaluate(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === 'Panel ${id}'); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${read}' || b.textContent.trim() === '${read}'); if (b) { b.click(); return; } e = e.parentElement; } })()`);
      await until("!!document.querySelector('[data-reader-shared-header]')", 'reader'); await pause(3500);
      await byName('/^(?=.*(?:Reading panel|reading tools|أدوات القراءة|لوحة القراءة)).*/i'); await pause(700);
      for (const tab of await evaluate("[...document.querySelectorAll('[data-reader-panel-tab]')].map(e => e.dataset.readerPanelTab)")) { await click(`[data-reader-panel-tab="${tab}"]`); await pause(400); }
      const embedded = await evaluate("[...document.querySelectorAll('[data-reader-toc-drawer],[data-reader-annotations],[data-reader-search-drawer]')].filter(e => e.getClientRects().length && e.style.width).length");
      results.push([`reader ${id} embedded panels keep their place`, embedded === 0 ? 'ok' : 'FAULT', embedded]);
      if (id === 'pdf') { await click('[data-reader-tools]'); await pause(1200); await drag('pdf tools', '[data-reader-chrome="tools"]', 'start'); }
      await shot('reader-' + id);
      await win.loadURL('http://localhost:3000'); await until("!!document.querySelector('[data-nav-item=library]')"); await pause(1200);
    }
    // A saved width is used after a start, and a narrow window keeps its own layout.
    await evaluate("localStorage.setItem('baglib.panel-widths.v1', JSON.stringify({ 'notes-tree': 333, 'notes-list': 400 }))");
    await win.loadURL('http://localhost:3000'); await until("!!document.querySelector('[data-nav-item=notes]')"); await view('notes', 2500);
    results.push(['kept after a start', Math.abs((await box('[data-notes-tree-pane]')).width - 333) < 2 ? 'ok' : 'FAULT', (await box('[data-notes-tree-pane]')).width]);
    win.setMinimumSize(320, 400); win.setContentSize(620, 800); await pause(1500);
    const list = await box('[data-notes-list-pane]');
    results.push(['narrow window', list.width > 450 && !(await evaluate('document.documentElement.scrollWidth > innerWidth + 1')) ? 'ok' : 'FAULT', list.width]);
    await shot('narrow');
    for (const row of results) console.log('PANEL', lang, JSON.stringify(row));
    app.exit(results.some(row => row[1] === 'FAULT') ? 2 : 0);
  })().catch(async error => { console.error(error); for (const row of results) console.log('PANEL', lang, JSON.stringify(row)); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
