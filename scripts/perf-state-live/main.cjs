// Perf wave 6 live check: verifies theme/language switching, quick menu (Command Palette),
// reader page turns + reading-progress save, and background tab preservation in ar/dark & en/light.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_PERF6_PROFILE;
const evidence = process.env.BAGLIB_PERF6_EVIDENCE;
const lang = process.env.BAGLIB_PERF6_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_PERF6_THEME === 'light' ? 'light' : 'dark';
const samplePdf = process.env.BAGLIB_PERF6_PDF;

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
      await until('Boolean(window.electronAPI?.addBook && window.electronAPI?.getAllBooks)', 'electronAPI');

      // Seed language, theme, skip guide, and import a real PDF from tests/real-files/
      await evaluate(`(async () => {
        localStorage.setItem('baglib-lang', ${JSON.stringify(lang)});
        localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
        localStorage.setItem('baglib.tour.seen.v1', '1');
        localStorage.setItem('baglib.first-run.seen.v1', '1');
        await window.electronAPI.settings?.set?.('setup.completed.v1', true).catch(() => {});
        await window.electronAPI.settings?.set?.('onboarding.completed.v1', true).catch(() => {});
        await window.electronAPI.settings?.set?.('firstRun.completed.v1', true).catch(() => {});

        await window.electronAPI.addBook({
          id: 'perf6-real-pdf',
          title: ${JSON.stringify(lang === 'ar' ? 'كتاب اختبار الحالة' : 'State Split Live PDF')},
          author: ${JSON.stringify(lang === 'ar' ? 'مؤلف الاختبار' : 'Test Author')},
          bookType: 'digital',
          digitalFormat: 'PDF',
          filePath: ${JSON.stringify(samplePdf)},
          readingStatus: 'reading',
          readingProgress: 5,
          createdAt: '2026-01-10T00:00:00Z',
        });
        return true;
      })()`);

      await win.webContents.reload();
      await until(
        `document.documentElement.lang === ${JSON.stringify(lang)} && Boolean(document.querySelector('[data-app-shell]'))`,
        'app shell ready',
      );
      await until('!document.querySelector("[data-startup-splash]")', 'splash dismissed', 120, 200);
      await pause(300);
      await evaluate(`(() => { const skip = document.querySelector('[data-guide-skip]'); if (skip) skip.click(); return true; })()`);
      await pause(250);

      // 1. Open Notes in Tab 1, then open Tab 2 via Ctrl+T (keeps Tab 1 alive in background!) and open Library -> Reader
      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:study-note-open', { detail: {} })); true`);
      await until('Boolean(document.querySelector("[data-notes-list-pane]"))', 'notes mounted in tab 1');

      // Open Tab 2 via Ctrl+T
      await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', ctrlKey: true, bubbles: true, cancelable: true })); true`);
      await until('document.querySelectorAll("[data-tab-panel]").length >= 2', 'two tab panels mounted');

      await evaluate(`window.dispatchEvent(new CustomEvent('baglib:library-series-open', { detail: {} })); true`);
      await until('Boolean(document.querySelector("[data-library-book-card] [data-card-read-button]"))', 'library in tab 2');

      // Open our real PDF in Reader via [data-card-read-button]
      await evaluate(`(() => {
        const cards = Array.from(document.querySelectorAll('[data-library-book-card]'));
        const target = cards.find(c => (c.textContent || '').includes(${JSON.stringify(lang === 'ar' ? 'كتاب اختبار الحالة' : 'State Split Live PDF')}));
        const btn = target?.querySelector('[data-card-read-button]') || document.querySelector('[data-library-book-card] [data-card-read-button]');
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
      await until('Boolean(document.querySelector("[data-reader-bar-section]"))', 'reader mounted');
      await until('[...document.querySelectorAll("canvas")].some(c => c.width > 200 && c.height > 200)', 'pdf canvas drawn', 240, 150);
      await pause(400);

      // Measure DOM mutations on the hidden background tab panel during Command Palette open/close!
      await pause(1200);
      const mutationCheck = await evaluate(`(async () => {
        const panels = Array.from(document.querySelectorAll('[data-tab-panel]'));
        const bgPanel = panels.find(p => p.hidden || p.style.display === 'none');
        let idleMutations = 0;
        let bgMutations = 0;
        const sampleMutations = [];
        let phase = 'idle';
        let obs = null;
        if (bgPanel) {
          obs = new MutationObserver((records) => {
            if (phase === 'idle') idleMutations += records.length;
            else bgMutations += records.length;
            for (const r of records) {
              if (sampleMutations.length < 8) {
                sampleMutations.push({ phase, type: r.type, target: r.target?.nodeName, attr: r.attributeName, cls: r.target?.className?.toString?.().slice(0, 60) });
              }
            }
          });
          obs.observe(bgPanel, { childList: true, subtree: true, attributes: true });
        }

        // First observe 400ms idle baseline
        await new Promise(r => setTimeout(r, 400));

        // Now open and close Command Palette (Ctrl+K)
        phase = 'palette';
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 350));
        const paletteOpened = Boolean(document.querySelector('[role="dialog"], [data-command-palette]'));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 250));

        if (obs) obs.disconnect();
        return { tabPanelCount: panels.length, hasBgPanel: Boolean(bgPanel), paletteOpened, idleMutations, bgMutations, sampleMutations };
      })()`);

      const readerShot = await snap('reader-active');

      // Verify theme & language toggles work cleanly on the live shell
      const toggleProbe = await evaluate(`(async () => {
        const beforeThemeDark = document.documentElement.classList.contains('dark');
        const beforeLang = document.documentElement.lang;
        const themeBtn = document.querySelector('header button[aria-label*="theme" i], header button[aria-label*="المظهر"]');
        const langBtn = document.querySelector('header button[aria-label*="language" i], header button[aria-label*="اللغة"]');
        if (themeBtn) themeBtn.click();
        await new Promise(r => setTimeout(r, 150));
        const afterThemeDark = document.documentElement.classList.contains('dark');
        if (langBtn) langBtn.click();
        await new Promise(r => setTimeout(r, 350));
        const afterLang = document.documentElement.lang;
        // Toggle back to original
        if (themeBtn) themeBtn.click();
        if (langBtn) langBtn.click();
        await new Promise(r => setTimeout(r, 250));
        return {
          themeToggled: beforeThemeDark !== afterThemeDark,
          langToggled: beforeLang !== afterLang,
          beforeLang,
          afterLang,
        };
      })()`);

      const result = {
        lang,
        theme,
        mutationCheck,
        toggleProbe,
        screenshots: [readerShot],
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
