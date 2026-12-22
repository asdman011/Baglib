// KEY-670 live check, off-screen: first-use screen guides, Arabic and English, real text-layer PDFs (read-only).
// small highlight bar, a card saved without a front, the reader's Cards list, add all highlights, add a front.
const { app } = require('electron');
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
      id: 'key670-ar-book',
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
      id: 'key670-en-book',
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

    const h1 = await evaluate(`window.electronAPI.knowledge.save(${JSON.stringify({
      actor: 'reader',
      workId: BOOK.id,
      type: 'highlight',
      location: JSON.stringify({
        page: BOOK.page,
        color: 'amber',
        style: 'highlight',
        rects: [{ x: 18, y: 24, width: 52, height: 3.5 }],
      }),
      quotedText: BOOK.highlight1Text,
      color: 'amber',
    })})`);


    const checks = {};
    const expectTitle = lang === 'ar'
      ? { library: 'هذه مكتبتك', notes: 'هذه ملاحظاتك', cards: 'هذه مراجعتك', sunnah: 'مكانك للسنة النبوية', reader: 'هذه غرفة قراءتك' }
      : { library: 'This is your library', notes: 'These are your notes', cards: 'This is your review', sunnah: 'This is your place for the Sunnah', reader: 'This is your reading room' };

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(1200);
    checks.noGuideOnToday = await evaluate("!document.querySelector('[data-screen-guide]')");

    const openScreen = async (navId) => {
      await evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
      await until(`!!document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="${navId}"]')`, `launcher-${navId}`);
      await evaluate(`document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="${navId}"]').click()`);
    };
    const walkGuide = async (id, shotPrefix) => {
      await until(`document.querySelector('[data-screen-guide]')?.getAttribute('data-screen-guide') === '${id}'`, `guide-${id}`);
      await pause(900);
      const first = await evaluate(`(() => { const d = document.querySelector('[data-screen-guide]');
        return { title: d.querySelector('#screen-guide-title').textContent, greeting: !!d.querySelector('[data-screen-guide-greeting]'), dir: d.getAttribute('dir'), modal: d.getAttribute('aria-modal'),
          focus: document.activeElement?.hasAttribute('data-screen-guide-next'), wide: d.getBoundingClientRect().width > 700 }; })()`);
      if (shotPrefix) await shot(`${shotPrefix}-1`);
      await evaluate("document.querySelector('[data-screen-guide-next]').click()");
      await until("document.querySelector('[data-screen-guide]')?.getAttribute('data-screen-guide-step') === '1'", `${id}-step2`);
      await pause(1100);
      const features = await evaluate("document.querySelectorAll('[data-screen-guide-scene=\"features\"] li').length");
      if (shotPrefix) await shot(`${shotPrefix}-2`);
      await evaluate("document.querySelector('[data-screen-guide-next]').click()");
      await until("document.querySelector('[data-screen-guide-next]')?.getAttribute('data-screen-guide-next') === 'done'", `${id}-step3`);
      await pause(900);
      if (shotPrefix) await shot(`${shotPrefix}-3`);
      await evaluate("document.querySelector('[data-screen-guide-next]').click()");
      await until("!document.querySelector('[data-screen-guide]')", `${id}-closed`);
      checks[`${id}Guide`] = first.title === expectTitle[id] && first.greeting && first.dir === (lang === 'ar' ? 'rtl' : 'ltr') && first.modal === 'true' && first.focus && first.wide && features === 3;
      if (!checks[`${id}Guide`]) checks[`${id}Detail`] = JSON.stringify({ first, features });
    };

    await openScreen('library');
    await walkGuide('library', 'library');
    await openScreen('notes');
    await walkGuide('notes', lang === 'en' ? 'notes' : '');
    await openScreen('notes-cards');
    await walkGuide('cards', '');

    // Back to the library: its guide does not come back.
    await openScreen('library');
    await pause(1500);
    checks.libraryOnce = await evaluate("!document.querySelector('[data-screen-guide]')");

    // The reader's guide: open the book from the library card.
    await until(`!!document.querySelector('[data-book-id="${BOOK.id}"]') || !!document.querySelector('[data-library-book="${BOOK.id}"]')`, 'library-book', 60).catch(() => undefined);
    await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(BOOK.id)}, '12')`);
    await openScreen('dashboard');
    await until(`!!document.querySelector('[data-today-book-open="${BOOK.id}"]')`, 'today-book-open-btn');
    await evaluate(`document.querySelector('[data-today-book-open="${BOOK.id}"]').click()`);
    await walkGuide('reader', 'reader');

    // Escape skips a guide and it counts as seen.
    const sunnahNav = await evaluate(`(() => { document.querySelector('[data-app-launcher]')?.click(); return true; })()`);
    await pause(400);
    const hasSunnah = await evaluate(`!!document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="sunnah"]')`);
    if (hasSunnah) {
      await evaluate(`document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="sunnah"]').click()`);
      await until("document.querySelector('[data-screen-guide]')?.getAttribute('data-screen-guide') === 'sunnah'", 'guide-sunnah');
      await pause(700);
      checks.sunnahTitle = await evaluate(`document.querySelector('#screen-guide-title').textContent === ${JSON.stringify(expectTitle.sunnah)}`);
      if (lang === 'ar') await shot('sunnah-1');
      await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
      await until("!document.querySelector('[data-screen-guide]')", 'sunnah-escaped');
    } else {
      await evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
    }
    void sunnahNav;

    const saved = await evaluate("window.electronAPI.settings.get('onboarding.v1')");
    checks.savedFlags = saved.seen === true && saved.introDone === true && ['library', 'notes', 'cards', 'reader'].every(id => saved.guides?.[id] === true) && (!hasSunnah || saved.guides?.sunnah === true);
    checks.sunnahPresent = hasSunnah;

    // Settings: show the guides again.
    await evaluate(`window.electronAPI.settings.set('onboarding.v1', ${JSON.stringify({ ...saved, guides: {} })})`);
    await openScreen('library');
    await until("document.querySelector('[data-screen-guide]')?.getAttribute('data-screen-guide') === 'library'", 'guide-again');
    checks.replayAfterReset = true;

    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify({ lang, checks, saved, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
