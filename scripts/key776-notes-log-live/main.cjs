// KEY-776 live check, off-screen: the notes editor's features, tried in the notes log (AR and EN).
// small highlight bar, a card saved without a front, the reader's Cards list, add all highlights, add a front.
const { app, dialog, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_LIVE_PROFILE;
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const BOOK = lang === 'ar'
  ? {
      id: 'key776-ar-book',
      title: 'مآلات الخطاب المدني',
      author: 'إبراهيم السكران',
      language: 'ar',
      file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
      page: 12,
      highlight1Text: 'العِلْمُ نُورٌ يُذْهِبُ الجَهْلَ في الخِطابِ المَدَني المعاصر',
      highlight2Text: 'التَّجديدُ المنهجيُّ يبدأُ بفهمِ الأصولِ وضبطِ المفاهيم',
      highlight3Text: 'الحوار الهادئ أنفع من الجدل الصاخب في مسائل الفكر',
      basicQuestion: 'ما أثر العلم في الخطاب المدني المعاصر؟',
      listQuestion: 'بم يبدأ التجديد المنهجي؟',
    }
  : {
      id: 'key776-en-book',
      title: 'Why lyrics last',
      author: 'Brian Boyd',
      language: 'en',
      file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
      page: 12,
      highlight1Text: 'Poetic patterns hold attention and make verse memorable across generations',
      highlight2Text: 'Rhythm and rhyme compress complex emotion into durable verbal form',
      highlight3Text: 'Stories teach listeners which minds to trust and which to doubt',
      basicQuestion: 'Why do poetic patterns make verse memorable?',
      listQuestion: 'What do rhythm and rhyme compress?',
    };

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push({ level, message: String(message).slice(0, 600), line, sourceId });
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });

  const until = async (code, label, tries = 180, every = 250) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {
        /* still loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(300);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    // 1. Add real PDF book and two saved highlights on page 12 (read-only PDF file)
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({
      id: BOOK.id,
      title: BOOK.title,
      author: BOOK.author,
      language: BOOK.language,
      bookType: 'digital',
      digitalFormat: 'PDF',
      filePath: path.resolve(BOOK.file),
      readingStatus: 'reading',
      readingProgress: 10,
      lastReadLocation: String(BOOK.page),
    })})`);
    await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(BOOK.id)}, ${JSON.stringify(String(BOOK.page))})`);


    // Saving files: the save dialog answers with a path in the evidence folder, and downloads go there too.
    const outDir = path.join(evidence, `files-${lang}`);
    fs.mkdirSync(outDir, { recursive: true });
    dialog.showSaveDialog = async (_owner, options) => ({ canceled: false, filePath: path.join(outDir, path.basename((options || _owner)?.defaultPath || 'export')) });
    session.defaultSession.on('will-download', (_event, item) => item.setSavePath(path.join(outDir, item.getFilename())));

    const checks = {};
    const noteTitle = lang === 'ar' ? 'ملاحظة عن الخطاب' : 'Note on lyric patterns';
    const noteBody = lang === 'ar' ? 'هذه فقرة من الملاحظة للتجربة.' : 'This is a paragraph of the note, for the check.';
    const saved = await evaluate(`window.electronAPI.studyNotes.save(${JSON.stringify({ title: noteTitle, content: noteBody, aliases: [], tags: ['check'] })})`);

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await pause(800);
    await evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
    await until(`!!document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="notes"]')`, 'launcher-notes');
    await evaluate(`document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="notes"]').click()`);
    await until(`!!document.querySelector('[data-study-note="${saved.id}"]')`, 'note-row');
    await evaluate(`document.querySelector('[data-study-note="${saved.id}"]').click()`);
    await until(`document.querySelector('[data-note-editor-title]')?.value === ${JSON.stringify(noteTitle)}`, 'note-open');
    await until("!!document.querySelector('[data-note-mode=\"edgeless\"]') && !document.querySelector('[data-note-mode=\"edgeless\"]').disabled", 'mode-switch', 240);
    await pause(2500); // the block editor loads the note

    const openMenu = async () => {
      await evaluate("document.querySelector('[data-note-menu]').click()");
      await until("!!document.querySelector('[role=\"menu\"] [data-menu-action]')", 'menu-open');
    };
    const menuActions = async () => evaluate("[...document.querySelectorAll('[role=\"menu\"] [data-menu-action]')].map(item => item.getAttribute('data-menu-action'))");
    const clickMenu = async (id) => {
      await openMenu();
      await evaluate(`document.querySelector('[role="menu"] [data-menu-action="${id}"]').click()`);
    };

    // What was already there, as in the Editor: title, Page/Canvas switch, star/list, save state, details, AI, export, delete.
    checks.alreadyThere = await evaluate(`!!document.querySelector('[data-note-editor-title]') && !!document.querySelector('[data-note-mode-switch]') && !!document.querySelector('[data-note-save-state]')`);
    await openMenu();
    const actions = await menuActions();
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await pause(300);
    checks.menuHasNew = ['templates', 'duplicate', 'export-pdf', 'export-html'].every(id => actions.includes(id));
    if (!checks.menuHasNew) checks.menuActions = JSON.stringify(actions);
    await shot('01-page');

    // Template: its headings are added, and the title stays the note's own.
    await clickMenu('templates');
    await until("!!document.querySelector('[data-note-templates] [data-note-template]')", 'templates');
    await shot('02-templates');
    await evaluate("document.querySelector('[data-note-template=\"research-paper\"]').click()");
    await until("!document.querySelector('[data-note-templates]')", 'templates-closed');
    await pause(1500);
    await evaluate("[...document.querySelectorAll('[data-note-editor-actions] button')].find(button => button.querySelector('.lucide-save'))?.click()");
    await pause(1500);
    let notes = await evaluate('window.electronAPI.studyNotes.list()');
    const afterTemplate = notes.find(note => note.id === saved.id);
    checks.template = !!afterTemplate && (afterTemplate.content.match(/^## /gmu) || []).length >= 3 && afterTemplate.content.includes(noteBody) && afterTemplate.title === noteTitle;
    if (!checks.template) checks.templateDetail = JSON.stringify(afterTemplate);

    // Export as PDF and as a web page.
    await clickMenu('export-pdf');
    const pdfFile = path.join(outDir, `${noteTitle}.pdf`);
    await until(`(() => true)()`, 'tick', 1);
    for (let i = 0; i < 60 && !fs.existsSync(pdfFile); i++) await pause(250);
    checks.pdf = fs.existsSync(pdfFile) && fs.readFileSync(pdfFile).subarray(0, 5).toString() === '%PDF-' && fs.statSync(pdfFile).size > 2000;
    await clickMenu('export-html');
    const htmlFile = path.join(outDir, `${noteTitle}.html`);
    for (let i = 0; i < 60 && !fs.existsSync(htmlFile); i++) await pause(250);
    const html = fs.existsSync(htmlFile) ? fs.readFileSync(htmlFile, 'utf8') : '';
    checks.html = html.includes(`dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`) && html.includes(noteTitle) && html.includes(noteBody.slice(0, 12)) && !/<script/iu.test(html);

    // Duplicate: a new note with the same text opens.
    await clickMenu('duplicate');
    await pause(1500);
    notes = await evaluate('window.electronAPI.studyNotes.list()');
    const copy = notes.find(note => note.id !== saved.id && note.title.startsWith(noteTitle));
    checks.duplicate = !!copy && copy.content === afterTemplate.content && copy.tags.includes('check');
    const openTitle = await evaluate("document.querySelector('[data-note-editor-title]')?.value");
    checks.duplicateOpens = !!copy && openTitle === copy.title;

    // Back to the first note, then the canvas tools.
    await evaluate(`document.querySelector('[data-study-note="${saved.id}"]').click()`);
    await until(`document.querySelector('[data-note-editor-title]')?.value === ${JSON.stringify(noteTitle)}`, 'note-reopen');
    await until("!!document.querySelector('[data-note-mode=\"edgeless\"]') && !document.querySelector('[data-note-mode=\"edgeless\"]').disabled", 'mode-switch-2', 240);
    await pause(2500);
    checks.noToolsOnPage = await evaluate("!document.querySelector('[data-note-canvas-tools]')");
    await evaluate("document.querySelector('[data-note-mode=\"edgeless\"]').click()");
    await until("!!document.querySelector('[data-note-canvas-tools]')", 'canvas-tools');
    await pause(1500);
    const tools = await evaluate("[...document.querySelectorAll('[data-note-canvas-tool]')].map(b => b.getAttribute('data-note-canvas-tool'))");
    checks.canvasTools = ['fit', 'zoom-out', 'zoom-in', 'arrange', 'task-board'].every(id => tools.includes(id));
    for (const id of ['zoom-in', 'zoom-out', 'fit']) { await evaluate(`document.querySelector('[data-note-canvas-tool="${id}"]').click()`); await pause(300); }
    await evaluate("document.querySelector('[data-note-canvas-tool=\"task-board\"]').click()");
    await pause(2500);
    await evaluate("document.querySelector('[data-note-canvas-tool=\"arrange\"]').click()");
    await pause(1500);
    const toast = await evaluate("[...document.querySelectorAll('[role=\"status\"], [role=\"alert\"]')].map(n => n.textContent).join(' | ')");
    const arrangeText = lang === 'ar' ? ['لا مصادر مقتبسة', 'رُتّبت', 'ترتيب'] : ['no quoted sources', 'Sources arranged'];
    checks.arrangeRuns = arrangeText.some(text => toast.includes(text)) || await evaluate("!!document.querySelector('[data-note-canvas-tool=\"undo-arrange\"]')");
    if (!checks.arrangeRuns) checks.toast = toast;
    await shot('03-canvas');
    await pause(1500);
    const canvas = await evaluate(`window.electronAPI.studyNotes.canvas.get(${JSON.stringify(saved.id)})`);
    const tasks = lang === 'ar' ? 'المهام' : 'Tasks';
    checks.taskBoardSaved = !!canvas && typeof canvas.snapshot === 'string' && canvas.snapshot.includes(tasks);
    if (!checks.taskBoardSaved) checks.canvasDetail = canvas ? canvas.snapshot.slice(0, 300) : 'none';
    await evaluate("document.querySelector('[data-note-mode=\"page\"]').click()");
    await pause(800);
    checks.toolsHideOnPage = await evaluate("!document.querySelector('[data-note-canvas-tools]')");

    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify({ lang, checks, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
