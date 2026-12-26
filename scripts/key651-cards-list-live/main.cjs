// KEY-651 (22 Dec decision) live check, off-screen, read-only real AR & EN text-layer PDFs:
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
      id: 'key651c-ar-book',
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
      id: 'key651c-en-book',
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

    const h3 = await evaluate(`window.electronAPI.knowledge.save(${JSON.stringify({
      actor: 'reader', workId: BOOK.id, type: 'highlight',
      location: JSON.stringify({ page: BOOK.page, color: 'sky', style: 'highlight', rects: [{ x: 18, y: 44, width: 48, height: 3.5 }] }),
      quotedText: BOOK.highlight3Text, color: 'sky',
    })})`);

    const h2 = await evaluate(`window.electronAPI.knowledge.save(${JSON.stringify({
      actor: 'reader',
      workId: BOOK.id,
      type: 'highlight',
      location: JSON.stringify({
        page: BOOK.page,
        color: 'emerald',
        style: 'highlight',
        rects: [{ x: 18, y: 34, width: 50, height: 3.5 }],
      }),
      quotedText: BOOK.highlight2Text,
      color: 'emerald',
    })})`);


    const checks = {};
    const placeholder = lang === 'ar' ? 'ما الذي يتحدث عنه هذا؟' : 'What is this talking about?';

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(500);
    await until(`!!document.querySelector('[data-today-book-open="${BOOK.id}"]')`, 'today-book-open-btn');
    await evaluate(`document.querySelector('[data-today-book-open="${BOOK.id}"]').click()`);
    await until(`!!document.querySelector('[data-mark-id="${h1.id}"]')`, 'highlight-1-rendered');
    await pause(600);

    const clickHighlight = async (id) => {
      await evaluate(`(() => {
        const el = document.querySelector('[data-mark-id="${id}"]');
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) }));
      })()`);
    };

    // 1. Pressing a highlight shows the small bar (KEY-827): comment, colour, delete. The rest is in its right-click menu.
    await clickHighlight(h1.id);
    await until("!!document.querySelector('[data-highlight-bar]')", 'small-bar');
    checks.smallBar = await evaluate(`(() => { const bar = document.querySelector('[data-highlight-bar]');
      return bar.querySelectorAll('button').length === 3 && !!bar.querySelector('[data-mark-colors]') && !!bar.querySelector('[data-mark-comment]') && !!bar.querySelector('[data-mark-delete]')
        && !bar.querySelector('[data-mark-tab]'); })()`);
    await shot('01-small-bar');
    // Its right-click menu has the details.
    const menuOf = async (id, action) => { await evaluate(`(() => { const el = document.querySelector('[data-mark-id="${id}"]'), r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) })); })()`); await until(`!!document.querySelector('[data-menu-action="${action}"]')`, action); await evaluate(`document.querySelector('[data-menu-action="${action}"]').click()`); };
    await menuOf(h1.id, 'edit');
    await until("!!document.querySelector('[data-mark-tab=\"comments\"]')", 'full-popover');
    checks.moreOpensFull = await evaluate("!document.querySelector('[data-highlight-bar]') && !!document.querySelector('[data-mark-delete]')");
    await shot('02-more-full');
    await evaluate("document.querySelector('[data-mark-popover-close]').click()");
    await pause(300);

    // 2. Make a card: the front starts empty with a grey hint, and a warning shows while it is empty.
    await menuOf(h1.id, 'makeCard');
    await until("!!document.querySelector('[data-highlight-to-card-popover]')", 'card-popover');
    checks.frontEmptyWithHint = await evaluate(`(() => { const el = document.querySelector('[data-htc-front]'); return el.value === '' && el.placeholder === ${JSON.stringify(placeholder)}; })()`);
    checks.noFrontWarning = await evaluate("!!document.querySelector('[data-htc-no-front-warning]')");
    checks.canSaveWithoutFront = await evaluate("!document.querySelector('[data-htc-save]').disabled");
    await shot('03-card-no-front');
    await evaluate("document.querySelector('[data-htc-save]').click()");
    await until("!document.querySelector('[data-highlight-to-card-popover]')", 'card-popover-closed');
    await pause(400);
    let cards = await evaluate(`window.electronAPI.knowledgeCards.forWork(${JSON.stringify(BOOK.id)})`);
    checks.savedWithoutFront = cards.length === 1 && cards[0].front === '' && cards[0].back === BOOK.highlight1Text && cards[0].memorizing === false;

    // 3. The Cards list in the side panel: the card, the count, add all highlights.
    await evaluate(`(() => { const toggle = document.querySelector('[data-reader-panel-toggle]'); if (toggle && toggle.getAttribute('aria-pressed') !== 'true') toggle.click(); })()`);
    await until("!!document.querySelector('[data-reader-panel-tab=\"cards\"]')", 'cards-tab');
    await evaluate("document.querySelector('[data-reader-panel-tab=\"cards\"]').click()");
    await until("document.querySelectorAll('[data-reader-card]').length === 1", 'cards-list-one');
    checks.countOne = await evaluate("document.querySelector('[data-reader-cards-need-front]')?.getAttribute('data-reader-cards-need-front') === '1'");
    await evaluate("document.querySelector('[data-reader-cards-add-highlights]').click()");
    await until("document.querySelectorAll('[data-reader-card]').length === 3", 'cards-list-three');
    checks.addAllHighlights = await evaluate("document.querySelector('[data-reader-cards-need-front]')?.getAttribute('data-reader-cards-need-front') === '3' && document.querySelector('[data-reader-cards-add-highlights]').disabled");
    await shot('04-cards-list');

    // 4. Writing a front puts the card in review.
    const firstId = await evaluate("document.querySelector('[data-reader-card-needs-front]').getAttribute('data-reader-card')");
    await evaluate(`(() => {
      const el = document.querySelector('[data-reader-card="${firstId}"] [data-reader-card-front]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(BOOK.basicQuestion)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await pause(150);
    await evaluate(`document.querySelector('[data-reader-card="${firstId}"] [data-reader-card-front-save]').click()`);
    await until("document.querySelector('[data-reader-cards-need-front]')?.getAttribute('data-reader-cards-need-front') === '2'", 'count-two');
    cards = await evaluate(`window.electronAPI.knowledgeCards.forWork(${JSON.stringify(BOOK.id)})`);
    const withFront = cards.find(card => card.id === firstId);
    checks.frontPutsInReview = !!withFront && withFront.front === BOOK.basicQuestion && withFront.memorizing === true && cards.filter(card => !card.memorizing).length === 2;
    const queue = await evaluate('window.electronAPI.knowledgeCards.reviewQueue()');
    checks.reviewHasNoFrontless = (queue.cards || []).every(card => (card.front || '').trim() !== '') && (queue.cards || []).some(card => card.id === firstId || card.knowledgeId === firstId);
    await shot('05-front-added');

    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify({ lang, checks, cards, consoleErrors, pageErrors }, null, 2));
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
