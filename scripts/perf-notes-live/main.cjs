// Perf wave 2 live check: Notes screen — measures:
// 1) rows returned by knowledge:get-all (notes only vs highlights/quotes/bookmarks/questions),
// 2) DOM rows rendered for 200 notes (windowing),
// 3) full reloads (study-notes:list / knowledge:get-all) triggered when saving a note,
// 4) scrolling + keyboard navigation + visual verification in ar/dark and en/light.
const { app, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF2_PROFILE;
const evidence = process.env.BAGLIB_PERF2_EVIDENCE;
const lang = process.env.BAGLIB_PERF2_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF2_THEME === 'light' ? 'light' : 'dark';
const phase = process.env.BAGLIB_PERF2_PHASE || 'after';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const stats = {
  knowledgeGetAllCalls: 0,
  knowledgeGetAllMaxRows: 0,
  studyNotesListCalls: 0,
  saveCalls: 0,
  getAllCallsAfterSaveStart: 0,
  listCallsAfterSaveStart: 0,
};
let counting = false;
let savingPhase = false;

const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
  if (channel === 'knowledge:get-all') {
    return origHandle(channel, async (...args) => {
      const res = await listener(...args);
      if (counting) {
        stats.knowledgeGetAllCalls += 1;
        if (Array.isArray(res)) stats.knowledgeGetAllMaxRows = Math.max(stats.knowledgeGetAllMaxRows, res.length);
        if (savingPhase) stats.getAllCallsAfterSaveStart += 1;
      }
      return res;
    });
  }
  if (channel === 'study-notes:list') {
    return origHandle(channel, async (...args) => {
      const res = await listener(...args);
      if (counting) {
        stats.studyNotesListCalls += 1;
        if (savingPhase) stats.listCallsAfterSaveStart += 1;
      }
      return res;
    });
  }
  if (channel === 'study-notes:save') {
    return origHandle(channel, async (...args) => {
      if (counting) {
        stats.saveCalls += 1;
        savingPhase = true;
      }
      return listener(...args);
    });
  }
  return origHandle(channel, listener);
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(message.slice(0, 400));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (code, label, tries = 180, every = 200) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluate(code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${phase}-${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.studyNotes', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

    // Seed 200 study notes + 600 non-note knowledge items (highlights, quotes, bookmarks, questions) in SQLite.
    const Database = require('better-sqlite3');
    const dbPath = path.join(profile, 'data', 'baglib.db');
    const db = new Database(dbPath);
    const baseMs = Date.UTC(2026, 11, 1, 10, 0, 0);

    const insKnowledge = db.prepare(
      'INSERT INTO knowledge (id, work_id, knowledge_type, location, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, ?)'
    );
    const insStudyNote = db.prepare('INSERT INTO study_note_detail (knowledge_id, title, content) VALUES (?, ?, ?)');
    const insHighlight = db.prepare('INSERT INTO highlight_detail (knowledge_id, quoted_text, color) VALUES (?, ?, ?)');
    const insQuote = db.prepare('INSERT INTO quote_detail (knowledge_id, quoted_text, context_note) VALUES (?, ?, ?)');
    const insBookmark = db.prepare('INSERT INTO bookmark_detail (knowledge_id, label) VALUES (?, ?)');
    const insQuestion = db.prepare('INSERT INTO question_detail (knowledge_id, question_text) VALUES (?, ?)');

    const seedAll = db.transaction(() => {
      for (let i = 0; i < 200; i += 1) {
        const id = `perf2-note-${String(i).padStart(3, '0')}`;
        const ts = new Date(baseMs + i * 60_000).toISOString();
        const isAr = i % 2 === 0;
        const title = isAr ? `ملاحظة بحثية رقم ${i + 1}` : `Research Note #${i + 1}`;
        const content = isAr
          ? `نص الملاحظة رقم ${i + 1} حول أصول الفقه والبحث العلمي المنظم.`
          : `Detailed study note body #${i + 1} covering methodology and references.`;
        insKnowledge.run(id, 'study_note', null, ts, ts);
        insStudyNote.run(id, title, content);
      }
      for (let i = 0; i < 300; i += 1) {
        const id = `perf2-hl-${i}`;
        const ts = new Date(baseMs + i * 1000).toISOString();
        insKnowledge.run(id, 'highlight', `p:${i}`, ts, ts);
        insHighlight.run(id, `Highlighted text ${i}`, 'amber');
      }
      for (let i = 0; i < 100; i += 1) {
        const id = `perf2-qt-${i}`;
        const ts = new Date(baseMs + i * 1000).toISOString();
        insKnowledge.run(id, 'quote', `p:${i}`, ts, ts);
        insQuote.run(id, `Quoted passage ${i}`, `Context ${i}`);
      }
      for (let i = 0; i < 100; i += 1) {
        const id = `perf2-bm-${i}`;
        const ts = new Date(baseMs + i * 1000).toISOString();
        insKnowledge.run(id, 'bookmark', `p:${i}`, ts, ts);
        insBookmark.run(id, `Bookmark ${i}`);
      }
      for (let i = 0; i < 100; i += 1) {
        const id = `perf2-qn-${i}`;
        const ts = new Date(baseMs + i * 1000).toISOString();
        insKnowledge.run(id, 'question', `p:${i}`, ts, ts);
        insQuestion.run(id, `Open question ${i}?`);
      }
    });
    seedAll();
    db.close();

    // Load renderer and navigate to Notes screen.
    counting = true;
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    const tNav = Date.now();
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"notes\"]')");
    if (directNav) await evaluate("document.querySelector('[data-nav-item=\"notes\"]').click()");
    else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"notes\"]')", 'launcher-notes');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"notes\"]').click()");
    }

    await until("document.querySelectorAll('[data-notes-list-pane] [data-study-note]').length >= 5", 'notes-rendered', 150, 100);
    const notesRenderMs = Date.now() - tNav;
    await pause(500);

    const domRowsInitial = await evaluate("document.querySelectorAll('[data-notes-list-pane] [data-study-note]').length");
    const totalBadgeText = await evaluate("(document.querySelector('[data-notes-tab=\"notes\"] span:last-child')?.textContent || '').trim()");

    // Capture screenshot of initial Notes screen
    const screenshots = [await shot('notes-initial')];

    // Test saving an existing note in place: click the first visible note, edit its title, trigger save!
    const firstNoteId = await evaluate("document.querySelector('[data-notes-list-pane] [data-study-note]')?.getAttribute('data-study-note')");
    await evaluate(`document.querySelector('[data-study-note="${firstNoteId}"]').click()`);
    await until("!!document.querySelector('[data-note-editor-pane] input[type=\"text\"]')", 'note-title-input', 80, 100);
    await pause(300);

    const updatedTitle = lang === 'ar' ? 'عنوان محدّث في مكانه' : 'Updated In Place Title';
    // Reset save phase counters right before editing and saving
    stats.getAllCallsAfterSaveStart = 0;
    stats.listCallsAfterSaveStart = 0;
    stats.saveCalls = 0;
    savingPhase = false;

    await evaluate(`(() => {
      const input = document.querySelector('[data-note-editor-pane] input[type="text"]');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(updatedTitle)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await pause(150);
    // Trigger save via Ctrl+S (or save button)
    await evaluate(`(() => {
      const btn = document.querySelector('[data-note-save-button]') || [...document.querySelectorAll('[data-note-editor-pane] button')].find(b => /حفظ|Save/u.test(b.textContent || ''));
      if (btn) btn.click();
      else window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    })()`);

    // Wait for save to complete and title to appear in the list row!
    await until(
      `(document.querySelector('[data-study-note="${firstNoteId}"]')?.textContent || '').includes(${JSON.stringify(updatedTitle)})`,
      'updated-title-in-list',
      80,
      150
    );
    await pause(800);

    // Check scrolling to middle of the 200-note list (for after phase / windowing verification)
    const scrollResult = await evaluate(`(() => {
      const pane = document.querySelector('[data-notes-list-pane]');
      const scroller = pane && ([...pane.querySelectorAll('div')].find(el => el.scrollHeight > el.clientHeight + 50));
      if (!scroller) return { ok: false, scrollHeight: 0, afterScrollIds: [] };
      const mid = Math.floor(scroller.scrollHeight * 0.5);
      scroller.scrollTop = mid;
      scroller.dispatchEvent(new Event('scroll'));
      return { ok: true, scrollHeight: scroller.scrollHeight, scrollTop: scroller.scrollTop };
    })()`);
    await pause(400);
    const domRowsAfterScroll = await evaluate("document.querySelectorAll('[data-notes-list-pane] [data-study-note]').length");
    const visibleIdsAfterScroll = await evaluate("[...document.querySelectorAll('[data-notes-list-pane] [data-study-note]')].map(e => e.getAttribute('data-study-note'))");

    // Scroll back to top and test ArrowDown keyboard navigation
    await evaluate(`(() => {
      const pane = document.querySelector('[data-notes-list-pane]');
      const scroller = pane && ([...pane.querySelectorAll('div')].find(el => el.scrollHeight > el.clientHeight + 50));
      if (scroller) { scroller.scrollTop = 0; scroller.dispatchEvent(new Event('scroll')); }
    })()`);
    await pause(300);

    const kbdCheck = await evaluate(`(() => {
      const list = document.querySelector('[data-notes-list-scroller]');
      if (!list) return { supported: false };
      list.focus();
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      return { supported: true };
    })()`);
    await pause(300);
    const activeAfterArrowDown = await evaluate("document.querySelector('[data-notes-list-pane] [data-study-note][aria-selected=\"true\"]')?.getAttribute('data-study-note') || null");

    screenshots.push(await shot('notes-after-save'));

    const result = {
      phase,
      lang,
      theme,
      dir: await evaluate('document.documentElement.dir'),
      totalBadgeText,
      notesRenderMs,
      domRowsInitial,
      domRowsAfterScroll,
      visibleIdsAfterScrollCount: visibleIdsAfterScroll.length,
      firstVisibleAfterScroll: visibleIdsAfterScroll[0] || null,
      scrollResult,
      kbdCheck,
      activeAfterArrowDown,
      firstNoteId,
      ...stats,
      screenshots,
      consoleErrors,
      pageErrors,
    };

    fs.writeFileSync(path.join(evidence, `result-${phase}-${lang}-${theme}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    try { fs.writeFileSync(path.join(evidence, `${phase}-${lang}-${theme}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${phase}-${lang}-${theme}.txt`), String(err?.stack || err) + '\n' + consoleErrors.join('\n'));
    app.exit(1);
  });
});
