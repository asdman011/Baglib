// Perf wave 5 live check: verifies debounced (~150 ms) and cached Arabic/English search
// in Library and Notes off-screen in ar/dark and en/light.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF5_PROFILE;
const evidence = process.env.BAGLIB_PERF5_EVIDENCE;
const lang = process.env.BAGLIB_PERF5_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF5_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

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
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const snap = async (name) => {
    const img = await win.webContents.capturePage();
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, img.toPNG());
    return out;
  };

  win.webContents.once('did-finish-load', async () => {
    try {
      await until('Boolean(window.electronAPI?.studyNotes && window.electronAPI?.getAllBooks)', 'electronAPI');

      // Seed bilingual diacritized books & notes through real IPC APIs
      await evaluate(`(async () => {
        localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
        localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
        localStorage.setItem('baglib.tour.seen.v1', '1');
        localStorage.setItem('baglib.first-run.seen.v1', '1');
        await window.electronAPI.settings?.set?.('setup.completed.v1', true).catch(() => {});
        await window.electronAPI.settings?.set?.('onboarding.completed.v1', true).catch(() => {});
        await window.electronAPI.settings?.set?.('firstRun.completed.v1', true).catch(() => {});

        await window.electronAPI.addBook({
          id: 'perf5-ar-book',
          title: 'المُوَافَقَاتُ فِي أُصُولِ الشَّرِيعَةِ',
          author: 'أَبُو إِسْحَاقَ الشَّاطِبِيُّ',
          bookType: 'physical',
          readingStatus: 'unread',
          tags: ['#أصول'],
          createdAt: '2026-01-10T00:00:00Z',
        });
        await window.electronAPI.addBook({
          id: 'perf5-en-book',
          title: 'The Venture of Islam: Conscience and History',
          author: 'Marshall Hodgson',
          bookType: 'physical',
          readingStatus: 'unread',
          tags: ['#history'],
          createdAt: '2026-01-11T00:00:00Z',
        });

        await window.electronAPI.studyNotes.save({
          title: 'فَائِدَةٌ فِي أُصُولِ الفِقْهِ',
          content: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ وَشَرْحُ القَوَاعِدِ الكُبْرَى.',
          aliases: ['قواعد فقهية'],
          tags: ['أصول'],
          workId: 'perf5-ar-book',
        });
        await window.electronAPI.studyNotes.save({
          title: 'Epistemology & Method Note',
          content: 'Comparing classical kalam arguments with modern philosophy of science.',
          aliases: ['kalam-method'],
          tags: ['philosophy'],
          workId: 'perf5-en-book',
        });
        return true;
      })()`);

      await win.webContents.reload();
      await until(
        `document.documentElement.lang === ${JSON.stringify(lang)} && Boolean(document.querySelector('[data-app-shell]'))`,
        'app shell ready'
      );
      await until('!document.querySelector("[data-startup-splash]")', 'splash dismissed', 120, 200);
      await pause(400);
      await evaluate(`(() => { const skip = document.querySelector('[data-guide-skip]'); if (skip) skip.click(); return true; })()`);
      await pause(250);

      // 1. Open Library and test debounced Arabic diacritic-insensitive search + English search
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:library-series-open', { detail: {} })); true`);
      await until('Boolean(document.querySelector("[data-simple-search-input]"))', 'library search input');
      await until('document.querySelectorAll("[data-library-book-card]").length >= 2', 'library seeded cards');

      const libBeforeCount = await evaluate('document.querySelectorAll("[data-library-book-card]").length');

      // Type Arabic query without diacritics and verify debounce holds briefly then settles accurately
      const libProbe = await evaluate(`(async () => {
        const input = document.querySelector('[data-simple-search-input]');
        const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setVal.call(input, 'الموافقات اصول الشريعه');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const inputValImmediate = input.value;
        // Wait 30ms (still inside 150ms debounce window)
        await new Promise(r => setTimeout(r, 30));
        const cardsDuringDebounce = document.querySelectorAll('[data-library-book-card]').length;
        // Wait 350ms (after 150ms debounce settles)
        await new Promise(r => setTimeout(r, 350));
        const cardsAfterAr = Array.from(document.querySelectorAll('[data-library-book-card]')).map(el => el.textContent || '');
        return { inputValImmediate, cardsDuringDebounce, arCount: cardsAfterAr.length, arMatched: cardsAfterAr.some(t => t.includes('المُوَافَقَاتُ')) };
      })()`);

      const libArShot = await snap('library-search-ar');

      // Test clear button settles immediately & English query works
      const libEnProbe = await evaluate(`(async () => {
        const input = document.querySelector('[data-simple-search-input]');
        const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setVal.call(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 40));
        const countAfterImmediateClear = document.querySelectorAll('[data-library-book-card]').length;

        setVal.call(input, 'venture hodgson');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 350));
        const cardsAfterEn = Array.from(document.querySelectorAll('[data-library-book-card]')).map(el => el.textContent || '');
        return { countAfterImmediateClear, enCount: cardsAfterEn.length, enMatched: cardsAfterEn.some(t => t.includes('Venture')) };
      })()`);

      // 2. Open Notes and test debounced Arabic diacritic-insensitive search + English search
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:study-note-open', { detail: {} })); true`);
      await until('Boolean(document.querySelector("[data-notes-list-pane] input[type=search]"))', 'notes search input');
      await until('document.querySelectorAll("[data-study-note]").length >= 2', 'notes seeded rows');

      const notesBeforeCount = await evaluate('document.querySelectorAll("[data-study-note]").length');

      const notesProbe = await evaluate(`(async () => {
        const input = document.querySelector('[data-notes-list-pane] input[type="search"]');
        const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setVal.call(input, 'اصول الفقه');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const inputValImmediate = input.value;
        await new Promise(r => setTimeout(r, 30));
        const rowsDuringDebounce = document.querySelectorAll('[data-study-note]').length;
        await new Promise(r => setTimeout(r, 350));
        const rowsAfterAr = Array.from(document.querySelectorAll('[data-study-note]')).map(el => el.textContent || '');
        return { inputValImmediate, rowsDuringDebounce, arCount: rowsAfterAr.length, arMatched: rowsAfterAr.some(t => t.includes('أُصُولِ')) };
      })()`);

      const notesArShot = await snap('notes-search-ar');

      const notesEnProbe = await evaluate(`(async () => {
        const input = document.querySelector('[data-notes-list-pane] input[type="search"]');
        const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setVal.call(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 40));
        const countAfterImmediateClear = document.querySelectorAll('[data-study-note]').length;

        setVal.call(input, 'epistemology');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 350));
        const rowsAfterEn = Array.from(document.querySelectorAll('[data-study-note]')).map(el => el.textContent || '');
        return { countAfterImmediateClear, enCount: rowsAfterEn.length, enMatched: rowsAfterEn.some(t => t.includes('Epistemology')) };
      })()`);

      const result = {
        lang,
        theme,
        libBeforeCount,
        libProbe,
        libEnProbe,
        notesBeforeCount,
        notesProbe,
        notesEnProbe,
        screenshots: [libArShot, notesArShot],
        consoleErrors,
        pageErrors,
      };
      fs.writeFileSync(path.join(evidence, `result-${lang}-${theme}.json`), JSON.stringify(result, null, 2));
      app.exit(0);
    } catch (err) {
      fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
      app.exit(1);
    }
  });
});
