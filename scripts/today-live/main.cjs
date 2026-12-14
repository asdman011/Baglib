// KEY-646 / KEY-645 / KEY-671 live check: the calm Today focus area in Arabic (RTL) and English (LTR).
// Day one (empty library) then two real books (one Arabic, one English PDF from tests/real-files) and one card.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_DASHQ_PROFILE;
const evidence = process.env.BAGLIB_DASHQ_EVIDENCE;
const lang = process.env.BAGLIB_DASHQ_LANG === 'en' ? 'en' : 'ar';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

require('../../dist/main/index.js');

const REAL = [
  { id: 'today-live-ar', title: 'الدفاع عن أراضي المسلمين أهم فروض الأعيان', author: 'عبد الله عزام', file: 'tests/real-files/pdf/ar/text-layer/الدفاع عن اراضي المسلمين اهم فروض الاعيان للشيخ عبدالله عزام.pdf', page: 5 },
  { id: 'today-live-en', title: 'Why lyrics last', author: 'Brian Boyd', file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf', page: 3 },
];

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) consoleErrors.push(message.slice(0, 400));
  });
  win.webContents.on('render-process-gone', (_e, details) => pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`));

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });
  const until = async (code, label, tries = 200, every = 250) => {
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
    await pause(500);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  const reload = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(1200);
  };
  const overflow = () => evaluate("(() => { const v = document.querySelector('[data-dashboard-view]'); return !!v && v.scrollWidth > v.clientWidth + 1; })()");

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await reload();

    // Day one
    const empty = await evaluate(`(() => {
      const view = document.querySelector('[data-dashboard-view]');
      const quran = document.querySelector('[data-dashboard-quran-card]');
      const focus = document.querySelector('[data-today-focus]');
      const header = view.firstElementChild?.nextElementSibling;
      return {
        emptyLibrary: !!document.querySelector('[data-today-empty-library]'),
        cardsPanel: !!document.querySelector('[data-today-cards]'),
        quranBeforeFocus: !quran || !!document.querySelector('[data-today-grid]')?.firstElementChild?.matches('[data-today-quran-slot]'),
        prayer: !!document.querySelector('[data-today-prayer]'),
        headerButtons: [...(header?.querySelectorAll(':scope > div:last-child > button') || [])].length,
        hadith: !!document.querySelector('[data-today-hadith]'),
      };
    })()`);
    await shot('1-day-one-1440');

    // Two real books in progress and one card due
    for (const book of REAL) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: book.id, title: book.title, author: book.author, bookType: 'digital', digitalFormat: 'PDF',
        filePath: path.resolve(book.file), readingStatus: 'reading', readingProgress: 8, lastReadLocation: JSON.stringify({ page: book.page }),
      })})`);
    }
    const card = await evaluate(`window.electronAPI.knowledgeCards.save({ workId: 'today-live-ar', sourceKind: 'book', sourceRef: 'book:today-live-ar:p5', front: 'ما أهم فروض الأعيان؟', back: 'الدفاع عن أراضي المسلمين', questionKind: 'recall' })`).catch(() => null);
    if (card?.id) await evaluate(`window.electronAPI.knowledgeCards.setMemorizing(${JSON.stringify(card.id)}, true)`).catch(() => undefined);
    await reload();
    await until("document.querySelectorAll('[data-today-book]').length === 2", 'two books');
    const before = await evaluate("[...document.querySelectorAll('[data-today-book]')].map(el => el.getAttribute('data-today-book'))");
    await evaluate(`document.querySelector('[data-today-book-up="${before[1]}"]').click()`);
    await pause(600);
    await reload();
    const after = await evaluate("[...document.querySelectorAll('[data-today-book]')].map(el => el.getAttribute('data-today-book'))");
    const filled = {
      books: after,
      reordered: after[0] === before[1],
      cardsPanel: !!(await evaluate("!!document.querySelector('[data-today-cards]')")),
      hadith: await evaluate("!!document.querySelector('[data-today-hadith]')"),
      prayer: await evaluate("!!document.querySelector('[data-today-prayer]')"),
      quranRight: await evaluate("(() => { const q = document.querySelector('[data-today-quran-slot]')?.getBoundingClientRect(); const h = document.querySelector('[data-today-hadith]')?.getBoundingClientRect(); return !!q && !!h && q.left > h.left; })()"),
      secondaryHidden: await evaluate("!document.querySelector('[data-dashboard-secondary]') && !document.querySelector('[data-essential-tile]')"),
      sharh: await evaluate("(document.querySelector('[data-today-hadith-sharh]')?.textContent || '').slice(0, 600)"),
      quranTall: await evaluate("(() => { const q = document.querySelector('[data-today-quran-slot]'); const h = document.querySelector('[data-today-hadith]'); return !!q && !!h && q.getBoundingClientRect().height > h.getBoundingClientRect().height * 1.5; })()"),
      overflow1440: await overflow(),
    };
    await shot('2-filled-1440');
    await evaluate("document.querySelector('[data-dashboard-more-menu]').setAttribute('open', '')");
    await shot('3-more-menu-1440');
    await evaluate("document.querySelector('[data-dashboard-more-menu]').removeAttribute('open')");

    win.setContentSize(360, 800);
    await pause(900);
    filled.overflow360 = await overflow();
    await shot('4-filled-360');
    win.setContentSize(1440, 960);
    await pause(600);

    await evaluate(`document.querySelector('[data-today-book-open="${after[0]}"]').click()`);
    const title = REAL.find((b) => b.id === after[0]).title.slice(0, 12);
    await until(`[...document.querySelectorAll('[data-tab-id][aria-selected="true"]')].some((e) => e.textContent.includes(${JSON.stringify(title)}))`, 'reader tab', 60).catch(() => {});
    filled.readerOpened = await evaluate(`[...document.querySelectorAll('[data-tab-id][aria-selected="true"]')].some((e) => e.textContent.includes(${JSON.stringify(title)}))`);
    await pause(2500);
    await shot('5-reader-opened');

    const dir = await evaluate('document.documentElement.dir');
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify({ dir, empty, filled, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
