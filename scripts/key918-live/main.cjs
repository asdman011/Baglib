// KEY-918 & KEY-919 live verification harness (hidden off-screen window, throwaway profile).
// Run via: node scripts/key918-live/run.cjs
const { app, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '../..');
const lang = process.argv.includes('ar') ? 'ar' : 'en';
const theme = lang === 'ar' ? 'dark' : 'light';
const buildMain = process.env.BAGLIB_KEY918_MAIN || path.join(root, 'dist', 'main', 'index.js');
const profile = process.env.BAGLIB_KEY918_PROFILE || path.join(root, '.baglib-data', `key918-live-${lang}-${process.pid}`);
const evidence = path.join(root, '.baglib-data', 'key918-evidence');

fs.mkdirSync(profile, { recursive: true });
fs.mkdirSync(evidence, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);

app.setPath('userData', profile);
app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, {
  BAGLIB_RENDERER: 'export',
  BAGLIB_REGISTER_PROTOCOL: '0',
  BAGLIB_DATA_DIR: profile,
});

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} [${lang}/${theme}] ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  if (!ok) failures.push(name);
};

let failNextBrowse = false;
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
  if (channel === 'knowledge-cards:browse') {
    return origHandle(channel, async (...args) => {
      if (failNextBrowse) {
        failNextBrowse = false;
        throw new Error('SQLITE_CORRUPT_INTERNAL_SECRET_DIAGNOSTIC');
      }
      return listener(...args);
    });
  }
  return origHandle(channel, listener);
};

const hardTimeout = setTimeout(() => {
  console.error(`TIMEOUT [${lang}/${theme}]`);
  app.exit(2);
}, 180_000);
hardTimeout.unref();

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  win.webContents.setAudioMuted(true);
  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) consoleErrors.push(msg);
  });

  win.webContents.once('did-finish-load', () => {
    run(win, consoleErrors)
      .catch(async err => {
        console.error(`ERROR [${lang}/${theme}]:`, err);
        failures.push('uncaught-error');
        try {
          fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.png`), (await win.webContents.capturePage()).toPNG());
        } catch {}
      })
      .finally(() => {
        clearTimeout(hardTimeout);
        console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`);
        app.exit(failures.length ? 1 : 0);
      });
  });
});

async function run(win, consoleErrors) {
  const js = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label, ms = 30_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try {
        const val = await js(code);
        if (val) return val;
      } catch {}
      await pause(120);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };
  const shot = async filename => {
    win.webContents.invalidate();
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${filename}.png`), png);
  };
  const findCardFrame = async (expectedSide, ms = 15_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const frames = win.webContents.mainFrame.frames;
      for (const frame of frames) {
        try {
          const info = await frame.executeJavaScript(`(() => {
            const card = document.getElementById('card-content');
            if (!card) return null;
            return {
              hasInput: !!document.querySelector('.type-answer-input'),
              hasComp: !!document.querySelector('.type-answer-comparison'),
              text: card.innerText
            };
          })()`, true);
          if (info && ((expectedSide === 'front' && info.hasInput) || (expectedSide === 'back' && info.hasComp))) {
            return frame;
          }
        } catch {}
      }
      await pause(100);
    }
    throw new Error(`Timed out waiting for card iframe (${expectedSide})`);
  };

  win.setContentSize(1360, 880);
  win.show();

  await until('!!window.electronAPI?.cardNotes && !!document.querySelector("[data-app-shell]")', 'app shell');
  await js(`(async () => {
    window.__baglibDisableTabsPersist = true;
    await window.electronAPI.settings.set('onboarding.v1', { seen: true });
    await window.electronAPI.settings.set('shell.navPinned.v1', true);
    localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
    localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
  })()`);
  await win.loadURL('app://-/');
  await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!window.electronAPI?.cardNotes`, 'reloaded app in target lang');
  await pause(500);

  // Create a dedicated deck for typing cards + a deck for browse cards
  const typingDeck = await js(`window.electronAPI.knowledgeCards.createDeck({ name: ${JSON.stringify(lang === 'ar' ? 'اختبار الكتابة' : 'Typing Check')} })`);
  const browseDeck = await js(`window.electronAPI.knowledgeCards.createDeck({ name: ${JSON.stringify(lang === 'ar' ? 'تصفح البطاقات' : 'Browse Check')} })`);
  const typingDeckId = typingDeck.id;
  const browseDeckId = browseDeck.id;

  // Seed 3 type-in-the-answer cards (for wrong, right, empty)
  const typingCards = lang === 'ar'
    ? [
        { front: 'أكمل الحديث (إجابة خاطئة)', back: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', typed: 'انما الاقوال بالنيات', kind: 'wrong' },
        { front: 'أكمل الحديث (بلا تشكيل)', back: 'قَالَ رَسُولُ اللَّهِ', typed: 'قال رسول الله', kind: 'right' },
        { front: 'عاصمة مصر (إجابة فارغة)', back: 'القَاهِرَة', typed: '', kind: 'empty' },
      ]
    : [
        { front: 'Capital of France (wrong answer)', back: 'Paris', typed: 'Pariz', kind: 'wrong' },
        { front: 'Capital of Egypt (right answer)', back: 'Cairo', typed: 'Cairo', kind: 'right' },
        { front: 'Capital of Morocco (empty answer)', back: 'Rabat', typed: '', kind: 'empty' },
      ];

  for (const c of typingCards) {
    await js(`window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-basic-typing',
      fields: { Front: ${JSON.stringify(c.front)}, Back: ${JSON.stringify(c.back)} },
      deckId: ${JSON.stringify(typingDeckId)},
    })`);
  }

  // Seed Browse cards: Quran, Hadith, Poetry, Cloze, and Image Occlusion (picture-only)
  await js(`(async () => {
    const deckId = ${JSON.stringify(browseDeckId)};
    await window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-quran',
      fields: { Surah: 'الفاتحة ٥', Ayah: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', Translation: 'You alone we worship', Notes: '' },
      deckId,
    });
    await window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-hadith',
      fields: { Bab: 'باب بدء الوحي', Hadith: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', Sharh: '' },
      deckId,
    });
    await window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-poetry',
      fields: { Poet: 'امرؤ القيس', Poem: 'قفا نبك من ذكرى حبيب ومنزل', Sharh: '' },
      deckId,
    });
    await window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-cloze',
      fields: { Text: ${JSON.stringify(lang === 'ar' ? 'عاصمة {{c1::المغرب}} هي الرباط' : 'The capital of {{c1::Morocco}} is Rabat')}, 'Back Extra': '' },
      deckId,
    });
    await window.electronAPI.cardNotes.saveNote({
      noteTypeId: 'stock-image-occlusion',
      fields: {
        Occlusion: '{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2:oi=1}}',
        Image: '<img src="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png">',
        Header: '',
        'Back Extra': '',
        Comments: '',
      },
      deckId,
    });
  })()`);

  // Navigate to Review (notes-cards)
  await js(`(() => {
    const direct = document.querySelector('[data-nav-item="notes-cards"]');
    if (direct) { direct.click(); return; }
    const launcher = document.querySelector('[data-app-launcher-btn], [data-launcher-toggle]');
    if (launcher) launcher.click();
  })()`);
  await until('!!document.querySelector("[data-nav-item=notes-cards]") || !!document.querySelector("[data-deck-manager]")', 'review nav');
  await js('document.querySelector("[data-nav-item=notes-cards]")?.click()');
  await until(`!!document.querySelector('[data-deck-open="${typingDeckId}"]')`, 'typing deck row');

  // Open typing deck and start study
  await js(`document.querySelector('[data-deck-open="${typingDeckId}"]').click()`);
  await until(`!!document.querySelector('[data-deck-study-now="${typingDeckId}"]') || !!document.querySelector('[data-srs-review-screen]')`, 'deck overview or review screen');
  await js(`document.querySelector('[data-deck-study-now="${typingDeckId}"]')?.click()`);
  await until('!!document.querySelector("[data-srs-review-screen]") && !!document.querySelector("[data-srs-reveal]")', 'review screen ready');

  // Review all 3 typing cards in order
  for (const c of typingCards) {
    const frontFrame = await findCardFrame('front');
    if (c.typed) {
      await frontFrame.executeJavaScript(`(() => {
        const input = document.querySelector('.type-answer-input');
        input.focus();
        input.value = ${JSON.stringify(c.typed)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`, true);
      await pause(200);
    }

    // Check sr-only has no HTML code on front
    const srFront = await js(`[...document.querySelectorAll('[data-srs-review-screen] .sr-only')].map(e => e.textContent).join(' ')`);
    check(`sr-only front clean (${c.kind})`, !/<[a-z]/iu.test(srFront), srFront.slice(0, 80));

    // Reveal answer
    await js('document.querySelector("[data-srs-reveal]").click()');
    const backFrame = await findCardFrame('back');
    await pause(300);

    const backState = await backFrame.executeJavaScript(`(() => {
      const comp = document.querySelector('.type-answer-comparison');
      const diff = document.querySelector('.type-diff');
      const good = [...document.querySelectorAll('.type-good')].map(e => e.textContent);
      const bad = [...document.querySelectorAll('.type-bad')].map(e => e.textContent);
      const missed = [...document.querySelectorAll('.type-missed')].map(e => e.textContent);
      const expectedLabel = document.querySelector('.type-expected-label')?.textContent ?? null;
      return {
        correct: comp?.dataset.correct ?? null,
        isEmpty: comp?.classList.contains('type-answer-empty') ?? false,
        dir: diff?.getAttribute('dir') ?? comp?.getAttribute('dir') ?? null,
        text: comp?.textContent ?? '',
        good,
        bad,
        missed,
        expectedLabel,
      };
    })()`, true);

    if (c.kind === 'wrong') {
      check('wrong answer compares and shows good/bad/missed + expected',
        backState.correct === '0' && backState.good.length > 0 && backState.bad.length > 0 && backState.missed.length > 0 && backState.expectedLabel === c.back,
        backState);
      check('wrong answer direction matches script', backState.dir === (lang === 'ar' ? 'rtl' : 'ltr'), backState.dir);
    } else if (c.kind === 'right') {
      check('right answer matches completely in one green span',
        backState.correct === '1' && backState.good.length === 1 && backState.good[0] === c.back && backState.bad.length === 0 && backState.missed.length === 0,
        backState);
      check('right answer direction matches script', backState.dir === (lang === 'ar' ? 'rtl' : 'ltr'), backState.dir);
    } else {
      check('empty answer shows only right answer without diff mess',
        backState.isEmpty && backState.text.includes(c.back) && backState.bad.length === 0 && backState.missed.length === 0,
        backState);
    }

    const srBack = await js(`[...document.querySelectorAll('[data-srs-review-screen] .sr-only')].map(e => e.textContent).join(' ')`);
    check(`sr-only back clean (${c.kind})`, !/<[a-z]/iu.test(srBack), srBack.slice(0, 80));

    await shot(`${lang}-${theme}-typing-${c.kind}`);

    // Grade Good to advance to next card
    await js('document.querySelector("[data-srs-rating=\\"3\\"]").click()');
    await pause(400);
  }

  // Switch to Browse view
  await js('document.querySelector("[data-anki-nav=\\"browse\\"]").click()');
  await until('!!document.querySelector("[data-revision-browser]") && document.querySelectorAll("[data-revision-row]").length >= 8', 'browse table loaded');
  await pause(400);

  const browseRows = await js(`(() => [...document.querySelectorAll('[data-revision-row]')].map(tr => {
    const tds = [...tr.querySelectorAll('td')];
    const span = tds[1]?.querySelector('span');
    return {
      front: span?.textContent?.trim() ?? tds[1]?.textContent?.trim() ?? '',
      title: span?.getAttribute('title') ?? '',
      dir: span?.getAttribute('dir') ?? '',
      hasArabicFont: tds[1]?.className.includes('font-reading') ?? false,
      source: tds[2]?.textContent?.trim() ?? '',
      due: tds[4]?.textContent?.trim() ?? '',
      state: tds[7]?.textContent?.trim() ?? '',
    };
  }))()`);

  const anyHtml = browseRows.some(r => /<div|<span|<script|class=/iu.test(r.front));
  check('Browse Front column shows no HTML tags', !anyHtml, browseRows.map(r => r.front));

  const hasQuran = browseRows.some(r => r.front.includes('الفاتحة ٥') && r.front.includes('إِيَّاكَ نَعْبُدُ') && r.hasArabicFont);
  const hasHadith = browseRows.some(r => r.front.includes('باب بدء الوحي') && r.hasArabicFont);
  const hasPoetry = browseRows.some(r => r.front.includes('امرؤ القيس') && r.front.includes('قفا نبك') && r.hasArabicFont);
  const hasCloze = browseRows.some(r => r.front.includes('[...]'));
  const expectedPic = lang === 'ar' ? 'صورة' : 'Picture';
  const hasPic = browseRows.some(r => r.front === expectedPic);
  check('Browse shows Quran, Hadith, Poetry, Cloze [...], and Picture card cleanly',
    hasQuran && hasHadith && hasPoetry && hasCloze && hasPic,
    { hasQuran, hasHadith, hasPoetry, hasCloze, hasPic });

  const anyIsoDate = browseRows.some(r => /^\d{4}-\d{2}-\d{2}$/.test(r.due));
  check('Browse due dates use Intl format, not YYYY-MM-DD', !anyIsoDate, browseRows.map(r => r.due));

  if (lang === 'ar') {
    const anyEnglishStateOrSource = browseRows.some(r => /^(new|review|learning|relearning|suspended|note|hadith|quran|poetry)$/i.test(r.state) || /^(note|hadith|quran|poetry|book|term|person)$/i.test(r.source));
    check('Arabic Browse translates source and state labels', !anyEnglishStateOrSource, browseRows.map(r => `${r.source}|${r.state}`));
  }

  await shot(`${lang}-${theme}-browse`);

  // Search "class" -> must find 0 cards!
  await js(`(() => {
    const input = document.querySelector('[data-revision-search]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'class');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until('document.querySelectorAll("[data-revision-row]").length === 0', 'class search empty');
  check('Browse search for "class" finds 0 cards', await js('document.querySelectorAll("[data-revision-row]").length === 0'));

  // Test error state + Try again recovery
  failNextBrowse = true;
  await js(`(() => {
    const input = document.querySelector('[data-revision-search]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until('!!document.querySelector("[data-revision-error]") && !!document.querySelector("[data-revision-retry]")', 'error banner + retry button');
  const errorText = await js('document.querySelector("[data-revision-error]").textContent');
  check('Browse error hides technical message and shows Try again button',
    !errorText.includes('SQLITE_CORRUPT') && errorText.length > 0,
    errorText);
  await js('document.querySelector("[data-revision-retry]").click()');
  await until('!document.querySelector("[data-revision-error]") && document.querySelectorAll("[data-revision-row]").length >= 8', 'retry recovered list');
  check('Browse Try again recovers the list', true);

  check('zero console errors', consoleErrors.length === 0, consoleErrors);
}

require(buildMain);
