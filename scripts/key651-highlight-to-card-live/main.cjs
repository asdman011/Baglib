// KEY-651 live verification harness (off-screen, read-only real AR & EN text-layer PDFs).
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
      id: 'key651-ar-book',
      title: 'مآلات الخطاب المدني',
      author: 'إبراهيم السكران',
      language: 'ar',
      file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
      page: 12,
      highlight1Text: 'العِلْمُ نُورٌ يُذْهِبُ الجَهْلَ في الخِطابِ المَدَني المعاصر',
      highlight2Text: 'التَّجديدُ المنهجيُّ يبدأُ بفهمِ الأصولِ وضبطِ المفاهيم',
      basicQuestion: 'ما أثر العلم في الخطاب المدني المعاصر؟',
      listQuestion: 'بم يبدأ التجديد المنهجي؟',
    }
  : {
      id: 'key651-en-book',
      title: 'Why lyrics last',
      author: 'Brian Boyd',
      language: 'en',
      file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
      page: 12,
      highlight1Text: 'Poetic patterns hold attention and make verse memorable across generations',
      highlight2Text: 'Rhythm and rhyme compress complex emotion into durable verbal form',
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

    // Verify NO card was auto-created from highlights
    const cardsBefore = await evaluate('window.electronAPI.knowledgeCards.list({ search: "" })');
    if (cardsBefore.length !== 0) {
      throw new Error(`Expected 0 auto-created cards from highlights, got ${cardsBefore.length}`);
    }

    // 2. Reload app in target language and open book in reader
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await pause(500);

    // Click Resume on Today to open the real PDF at page 12
    await until(`!!document.querySelector('[data-today-book-open="${BOOK.id}"]')`, 'today-book-open-btn');
    await evaluate(`document.querySelector('[data-today-book-open="${BOOK.id}"]').click()`);

    await until(`!!document.querySelector('[data-mark-id="${h1.id}"]')`, 'highlight-1-rendered');
    await pause(600);

    const clickHighlight = async (id) => {
      await evaluate(`(() => {
        const el = document.querySelector('[data-mark-id="${id}"]');
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          clientX: Math.round(r.left + r.width / 2),
          clientY: Math.round(r.top + r.height / 2),
        }));
      })()`);
    };

    // 3. Click highlight #1 -> popover -> click "Make a card" -> Basic card
    await clickHighlight(h1.id);
    await until("!!document.querySelector('[data-mark-make-card]')", 'mark-popover-make-card');
    await evaluate("document.querySelector('[data-mark-make-card]').click()");
    await until("!!document.querySelector('[data-highlight-to-card-popover]')", 'htc-basic-popover');

    // Fill Front question in Basic mode
    await evaluate(`(() => {
      const el = document.querySelector('[data-htc-front]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(BOOK.basicQuestion)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await pause(200);
    await shot('01-basic-popover');

    // Save Basic card
    await evaluate("document.querySelector('[data-htc-save]').click()");
    await until("!document.querySelector('[data-highlight-to-card-popover]')", 'htc-basic-closed');
    await until(`!!document.querySelector('[data-highlight-card-mark="${h1.id}"]')`, 'h1-card-mark-visible');
    await pause(300);

    // 4. Open highlight #1 again -> "Make a card" -> switch to Cloze -> drag across 3 neighbouring words -> Preview -> Save
    await clickHighlight(h1.id);
    await until("!!document.querySelector('[data-mark-make-card]')", 'mark-popover-again');
    await evaluate("document.querySelector('[data-mark-make-card]').click()");
    await until("!!document.querySelector('[data-htc-mode=\"cloze\"]')", 'htc-cloze-toggle');
    await evaluate("document.querySelector('[data-htc-mode=\"cloze\"]').click()");
    await until("document.querySelectorAll('[data-htc-token-index]').length >= 3", 'cloze-tokens');

    // Drag across words 0..2 to make ONE phrase blank
    await evaluate(`(() => {
      const tokens = Array.from(document.querySelectorAll('[data-htc-token-index]'));
      tokens[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      tokens[1].dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      tokens[2].dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    })()`);
    await pause(200);
    await shot('02-cloze-popover');

    // Open Preview and verify <bdi> blank
    await evaluate("document.querySelector('[data-htc-preview-toggle]').click()");
    await until("!!document.querySelector('[data-htc-bdi=\"blank\"]')", 'cloze-preview-bdi');
    await pause(200);
    await shot('03-cloze-preview');

    // Save Cloze card
    await evaluate("document.querySelector('[data-htc-save]').click()");
    await until("!document.querySelector('[data-highlight-to-card-popover]')", 'htc-cloze-closed');
    await pause(300);

    // 5. Open the book's highlights list and make a card from highlight #2
    await evaluate(`(() => {
      const toggle = document.querySelector('[data-reader-panel-toggle]');
      if (toggle && toggle.getAttribute('aria-pressed') !== 'true') toggle.click();
    })()`);
    await until("!!document.querySelector('[data-reader-panel-tab=\"knowledge\"]')", 'panel-tab-knowledge');
    await evaluate("document.querySelector('[data-reader-panel-tab=\"knowledge\"]').click()");
    await until(`!!document.querySelector('[data-marks-row-make-card="${h2.id}"]')`, 'marks-list-h2-make-card');
    const h1ListHasCard = await evaluate(`!!document.querySelector('[data-marks-row-has-card="${h1.id}"]')`);
    await evaluate(`document.querySelector('[data-marks-row-make-card="${h2.id}"]').click()`);
    await until("!!document.querySelector('[data-highlight-to-card-popover][data-htc-anchored=\"false\"]')", 'htc-list-centered-dialog');
    await evaluate(`(() => {
      const el = document.querySelector('[data-htc-front]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(BOOK.listQuestion)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await pause(200);
    await shot('04-list-dialog');
    await evaluate("document.querySelector('[data-htc-save]').click()");
    await until("!document.querySelector('[data-highlight-to-card-popover]')", 'htc-list-closed');
    await until(`!!document.querySelector('[data-marks-row-has-card="${h2.id}"]')`, 'h2-list-card-mark');
    await pause(300);

    // 6. Verify all 3 cards in storage & in the Cards screen
    const savedCards = await evaluate(`window.electronAPI.knowledgeCards.list({ search: ${JSON.stringify(BOOK.title)} })`);
    const browseResult = await evaluate('window.electronAPI.knowledgeCards.browse({})');

    // Navigate to Cards screen -> Browse and verify all 3 cards appear
    await evaluate(`document.querySelector('[data-app-launcher]')?.click()`);
    await until(`!!document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="notes-cards"]')`, 'launcher-cards');
    await evaluate(`document.querySelector('[data-app-launcher-panel="open"] [data-nav-item="notes-cards"]').click()`);
    await until(`!!document.querySelector('[data-anki-nav="browse"]')`, 'anki-browse-btn');
    await evaluate(`document.querySelector('[data-anki-nav="browse"]').click()`);
    await until(`document.querySelectorAll('[data-revision-row]').length >= 3`, 'cards-browse-3-rows');
    await pause(500);
    await shot('05-cards-screen');

    const result = {
      lang,
      bookId: BOOK.id,
      page: BOOK.page,
      cardsBefore: cardsBefore.length,
      h1ListHasCard,
      savedCardsCount: savedCards.length,
      savedCards: savedCards.map(c => ({
        id: c.id,
        front: c.front,
        back: c.back,
        sourceKind: c.sourceKind,
        sourceRef: c.sourceRef,
        sourceLabel: c.sourceLabel,
        workId: c.workId,
        memorizing: c.memorizing,
        noteId: c.noteId,
      })),
      browseTotal: browseResult?.total ?? 0,
      consoleErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
