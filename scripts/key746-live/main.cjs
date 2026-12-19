// KEY-746 live check: 96-book library with real cover photos, scroll frame-time & long-task measurement, thumbnail cache check.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K746_PROFILE;
const evidence = process.env.BAGLIB_K746_EVIDENCE;
const lang = process.env.BAGLIB_K746_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K746_THEME === 'light' ? 'light' : 'dark';
const phase = process.env.BAGLIB_K746_PHASE || 'after';
const warm = process.env.BAGLIB_K746_WARM === '1';
const runTag = `${phase}-${warm ? 'warm' : 'cold'}`;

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
    throw new Error(`timed out: ${label}`);
  };

  const shot = async (name) => {
    win.webContents.invalidate();
    await pause(250);
    const out = path.join(evidence, `${runTag}-${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.addBook', 'api');

    if (!warm) {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);

      const repoRoot = path.resolve(__dirname, '../..');
      const realCovers = [
        path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-alrisala-shafii.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-sharh-ibn-aqil-vol1.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-ilm-alijtima-alraqmi.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-aljallad-taht-jildi.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/ar/ar-mumtali-bilfaragh.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/en/en-guns-germs-steel.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/en/en-1984-orwell.jpg'),
        path.join(repoRoot, 'tests/real-files/cover-photos/en/en-sonnets-blurry.jpg'),
      ];

      const coversDir = path.join(profile, 'covers');
      fs.mkdirSync(coversDir, { recursive: true });

      // Create 96 distinct cover files in profile/covers (so Chromium cannot deduplicate 1 URL across 96 cards)
      const bookPayload = [];
      for (let i = 0; i < 96; i += 1) {
        const src = realCovers[i % realCovers.length];
        const dest = path.join(coversDir, `book-cover-${String(i + 1).padStart(3, '0')}.jpg`);
        fs.copyFileSync(src, dest);
        bookPayload.push({
          id: `k746-book-${i + 1}`,
          title: i % 2 === 0 ? `كتاب المكتبة رقم ${i + 1}` : `Library Volume #${i + 1}`,
          author: i % 2 === 0 ? 'مؤلف عربي' : 'Sample Author',
          bookType: 'digital',
          digitalFormat: 'PDF',
          coverImage: dest,
          readingStatus: 'unread',
          readingProgress: 0,
          categories: [],
          tags: [],
          lendingHistory: [],
        });
      }

      await evaluate(`(async () => {
        const items = ${JSON.stringify(bookPayload)};
        for (const item of items) {
          await window.electronAPI.addBook(item);
        }
      })()`);
    }

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Navigate to Library
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"library\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]')", 'launcher-library');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"library\"]').click()");
    }
    await until("document.querySelectorAll('[data-library-book-card]').length >= 24", 'library-24');

    // Switch page size to 96
    await until("[...document.querySelectorAll('select')].some(s => [...s.options].some(o => o.value === '96'))", 'page-size-select');
    await evaluate(`(() => {
      const sel = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === '96'));
      if (!sel) throw new Error('page-size-select-not-found');
      const prev = sel.value;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '96');
      if (sel._valueTracker) sel._valueTracker.setValue(prev);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until("document.querySelectorAll('[data-library-book-card]').length >= 96", 'library-96');
    await pause(300);

    // Measure scroll top-to-bottom across 40 animation frames
    const scroll = await evaluate(`(async () => {
      const scroller = document.querySelector('[data-library-scroll]') || [...document.querySelectorAll('[data-library-view] div')].find(el => el.scrollHeight > el.clientHeight + 200);
      if (!scroller) throw new Error('library-scroller-not-found');
      scroller.scrollTop = 0;

      const longTasks = [];
      let observer;
      try {
        observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) longTasks.push(entry.duration);
        });
        observer.observe({ entryTypes: ['longtask'] });
      } catch {}

      const frames = [];
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const steps = 40;
      let prev = performance.now();
      const start = prev;
      for (let i = 1; i <= steps; i += 1) {
        scroller.scrollTop = Math.round((maxScroll * i) / steps);
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - prev);
        prev = now;
      }
      // Wait for trailing image decodes/frames
      for (let i = 0; i < 6; i += 1) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - prev);
        prev = now;
      }
      const totalMs = performance.now() - start;
      observer?.disconnect();

      const sorted = [...frames].sort((a, b) => a - b);
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      const max = sorted[sorted.length - 1];
      return {
        scrollHeight: scroller.scrollHeight,
        totalMs: Math.round(totalMs),
        frameCount: frames.length,
        avgFrameMs: Number(avg.toFixed(1)),
        p95FrameMs: Number(p95.toFixed(1)),
        maxFrameMs: Number(max.toFixed(1)),
        framesOver33ms: frames.filter((f) => f > 33.3).length,
        framesOver50ms: frames.filter((f) => f > 50).length,
        longTaskCount: longTasks.length,
        longTaskTotalMs: Math.round(longTasks.reduce((a, b) => a + b, 0)),
        maxLongTaskMs: longTasks.length ? Math.round(Math.max(...longTasks)) : 0,
      };
    })()`);

    await pause(500);
    const imgStats = await evaluate(`(() => {
      const imgs = [...document.querySelectorAll('[data-library-book-card] [data-book-cover] img')];
      const loaded = imgs.filter(img => img.complete && img.naturalWidth > 0);
      const widths = loaded.map(img => img.naturalWidth);
      const withThumbQuery = loaded.filter(img => img.src.includes('thumb=1')).length;
      return {
        totalImgs: imgs.length,
        loadedCount: loaded.length,
        withThumbQuery,
        maxLoadedImgWidth: widths.length ? Math.max(...widths) : 0,
        minLoadedImgWidth: widths.length ? Math.min(...widths) : 0,
      };
    })()`);

    const screenshots = [];
    if (!warm) {
      screenshots.push(await shot('grid-scrolled'));
    }

    // Check BookDetailOverview keeps full-resolution cover (no thumb=1)
    let detailCoverUsesThumb = false;
    let detailCoverNaturalWidth = 0;
    if (!warm && phase === 'after') {
      await evaluate("document.querySelector('[data-library-book-card] [data-card-menu-button]')?.click()");
      await until("!!document.querySelector('[data-baglib-menu] [data-menu-action=\"details\"]')", 'details-menu');
      await evaluate("document.querySelector('[data-baglib-menu] [data-menu-action=\"details\"]').click()");
      await until("!!document.querySelector('[data-book-detail-overview] img')", 'overview-img');
      await until("document.querySelector('[data-book-detail-overview] img')?.naturalWidth > 0", 'overview-img-loaded');
      const detailInfo = await evaluate(`(() => {
        const img = document.querySelector('[data-book-detail-overview] img');
        return { src: img?.src || '', w: img?.naturalWidth || 0 };
      })()`);
      detailCoverUsesThumb = detailInfo.src.includes('thumb=1');
      detailCoverNaturalWidth = detailInfo.w;
      screenshots.push(await shot('detail-full-res'));
    }

    const thumbsDir = path.join(profile, 'covers', 'thumbs');
    const thumbFileCount = fs.existsSync(thumbsDir) ? fs.readdirSync(thumbsDir).filter(f => f.endsWith('.jpg')).length : 0;

    fs.writeFileSync(
      path.join(evidence, `result-${runTag}-${lang}-${theme}.json`),
      JSON.stringify({
        phase,
        warm,
        scroll,
        ...imgStats,
        thumbFileCount,
        detailCoverUsesThumb,
        detailCoverNaturalWidth,
        screenshots,
        consoleErrors,
        pageErrors,
      }, null, 2)
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${runTag}-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
