// KEY-684 freeze profiler harness (off-screen).
// Measures main-process stalls, renderer rAF freezes, per-IPC handler timings/payloads,
// and captures a Chromium contentTracing trace across book opens from Today and Library.
const { app, contentTracing } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_LIVE_PROFILE;
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG === 'en' ? 'en' : 'ar';
const phaseTag = process.env.BAGLIB_TRACE_TAG || 'before';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;
let currentPhase = 'boot';
const mainLags = [];

// High-resolution 20 ms event-loop lag monitor in main process
{
  let last = performance.now();
  let lastWall = Date.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const wall = Date.now();
    const lag = Math.round(now - last - 20);
    if (lag >= 100) {
      const entry = { wallStart: lastWall + 20, wallEnd: wall, lagMs: lag, phase: currentPhase };
      mainLags.push(entry);
      console.log(`[baglib:probe-lag] ${JSON.stringify(entry)}`);
    }
    last = now;
    lastWall = wall;
  }, 20);
  timer.unref();
}

const setPhase = (name) => {
  currentPhase = name;
  console.log(`[baglib:probe-phase] ${JSON.stringify({ ts: Date.now(), phase: name })}`);
};

require('../../dist/main/index.js');

const REAL_BOOKS = [
  {
    id: 'prof-ar-7mb',
    title: 'مآلات الخطاب المدني',
    author: 'إبراهيم السكران',
    language: 'ar',
    file: 'tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf',
    lastReadLocation: '12',
  },
  {
    id: 'prof-en-lyrics',
    title: 'Why Lyrics Last',
    author: 'Brian Boyd',
    language: 'en',
    file: 'tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf',
    lastReadLocation: '7',
  },
  {
    id: 'prof-en-mag',
    title: 'New Scientist International Edition',
    author: 'New Scientist',
    language: 'en',
    file: 'tests/real-files/pdf/en/text-layer/New Scientist International Edition - 19_November_2016.pdf',
    lastReadLocation: '5',
  },
];

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 140)}`);
    });

  const until = async (code, label, tries = 200, every = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return;
      } catch {
        /* loading */
      }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };

  const installRendererRafProbe = () =>
    evaluate(`(() => {
      if (window.__baglibRafInstalled) return;
      window.__baglibRafInstalled = true;
      window.__baglibRafStalls = [];
      window.__baglibRendererLags = [];
      let prev = performance.now();
      const tick = (now) => {
        const dt = Math.round(now - prev);
        if (dt >= 150) window.__baglibRafStalls.push({ ts: Date.now(), dtMs: dt });
        prev = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      let lastI = performance.now();
      setInterval(() => {
        const now = performance.now();
        const lag = Math.round(now - lastI - 50);
        if (lag >= 100) window.__baglibRendererLags.push({ ts: Date.now(), lagMs: lag });
        lastI = now;
      }, 50);
      try {
        const po = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration >= 100) {
              window.__baglibRendererLags.push({ ts: Date.now(), longtaskMs: Math.round(entry.duration), name: entry.name });
            }
          }
        });
        po.observe({ entryTypes: ['longtask'] });
      } catch {}
    })()`);

  const drainRafStalls = () =>
    evaluate(`(() => {
      const raf = window.__baglibRafStalls || [];
      const lags = window.__baglibRendererLags || [];
      window.__baglibRafStalls = [];
      window.__baglibRendererLags = [];
      return { raf, lags };
    })()`).catch(() => ({ raf: [], lags: [] }));

  const waitForPdfPainted = async (label) => {
    await until(`(() => {
      const canvases = [...document.querySelectorAll('canvas')];
      return canvases.some(c => c.width > 100 && c.height > 100);
    })()`, `pdf-canvas-${label}`, 120, 150);
  };

  (async () => {
    win.setContentSize(1440, 960);
    setPhase('setup-wait-api');
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);

    for (const book of REAL_BOOKS) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({
        id: book.id,
        title: book.title,
        author: book.author,
        language: book.language,
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: path.resolve(book.file),
        readingStatus: 'reading',
        readingProgress: 10,
        lastReadLocation: book.lastReadLocation,
      })})`);
      await evaluate(`window.electronAPI.reader.updateLastLocation(${JSON.stringify(book.id)}, ${JSON.stringify(book.lastReadLocation)})`);
    }

    // Reload cleanly to Today and let startup settle
    setPhase('reload-to-today');
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("document.querySelectorAll('[data-today-book]').length >= 3", 'three books on Today');
    await pause(2500);
    await installRendererRafProbe();
    await drainRafStalls();

    // Start explicit Chromium trace for all open scenarios
    const traceFile = path.join(evidence, `${phaseTag}-trace-${lang}.json`);
    let tracing = false;
    try {
      await contentTracing.stopRecording().catch(() => {});
      await contentTracing.startRecording({
        included_categories: [
          'toplevel', 'toplevel.flow', 'ipc', 'mojo', 'electron', 'browser',
          'navigation', 'loading', 'v8', 'v8.execute', 'node', 'file', 'disk_cache',
          'extensions', 'disabled-by-default-toplevel.flow',
        ],
      });
      tracing = true;
    } catch (err) {
      console.warn('[baglib:probe] contentTracing start failed:', err?.message || err);
    }

    const scenarios = [];
    try {
      const runScenario = async (name, triggerFn) => {
        await drainRafStalls();
        const lagStartIdx = mainLags.length;
        setPhase(name);
        const t0 = Date.now();
        await triggerFn();
        await waitForPdfPainted(name);
        const paintedMs = Date.now() - t0;
        // Stay open for 4.5 s to catch deferred tasks (PDF_TEXT_DELAY_MS=2500ms, memory save, etc.)
        await pause(4500);
        const { raf: rafStalls, lags: rendererLags } = await drainRafStalls();
        const lags = mainLags.slice(lagStartIdx);
        const maxMainLagMs = lags.reduce((m, l) => Math.max(m, l.lagMs), 0);
        const maxRafMs = rafStalls.reduce((m, r) => Math.max(m, r.dtMs), 0);
        const maxRendererLagMs = rendererLags.reduce((m, r) => Math.max(m, r.lagMs || r.longtaskMs || 0), 0);
        scenarios.push({ name, paintedMs, maxMainLagMs, mainLags: lags, maxRendererLagMs, rendererLags, maxRafMs, rafStalls });
      };

      // Scenario 1: Open 7 MB Arabic PDF from Today
      await runScenario('today-open-ar-7mb', async () => {
        await until(`!!document.querySelector('[data-today-book-open="prof-ar-7mb"]')`, 'btn prof-ar-7mb');
        await evaluate(`document.querySelector('[data-today-book-open="prof-ar-7mb"]').click()`);
      });

      // Return to Today via nav button
      setPhase('nav-back-today-1');
      await evaluate(`(() => {
        const btn = document.querySelector('[data-nav-id="dashboard"], [data-nav-item="dashboard"], button[title*="Today"], button[title*="اليوم"]');
        if (btn) btn.click();
      })()`);
      await until("!!document.querySelector('[data-today-focus]')", 'today-focus-1').catch(async () => {
        await win.loadURL('http://localhost:3000');
        await until("!!document.querySelector('[data-today-focus]')", 'today-focus-reload-1');
        await installRendererRafProbe();
      });
      await pause(800);

      // Scenario 2: Open English PDF from Today
      await runScenario('today-open-en-lyrics', async () => {
        await until(`!!document.querySelector('[data-today-book-open="prof-en-lyrics"]')`, 'btn prof-en-lyrics');
        await evaluate(`document.querySelector('[data-today-book-open="prof-en-lyrics"]').click()`);
      });

      const navigateToLibrary = async (label) => {
        setPhase(`nav-to-library-${label}`);
        await evaluate(`(() => {
          const btn = document.querySelector('[data-nav-id="library"], [data-nav-item="library"], button[title*="Library"], button[title*="المكتبة"]');
          if (btn) btn.click();
        })()`);
        await until("!!document.querySelector('[data-library-book-card], [data-featured-book-card]')", `library-view-${label}`);
        await pause(800);
      };

      const clickLibraryCard = async (titleSubstring) => {
        const clicked = await evaluate(`(() => {
          const cards = [...document.querySelectorAll('[data-library-book-card], [data-featured-book-card], [data-library-book-row]')];
          const target = cards.find(el => (el.textContent || '').includes(${JSON.stringify(titleSubstring)}));
          if (!target) return false;
          const readBtn = target.querySelector('[data-card-read-button]') || target.querySelector('button:not([data-card-menu-button])') || target;
          readBtn.click();
          return true;
        })()`);
        if (!clicked) throw new Error(`Could not find card in Library for ${titleSubstring}`);
      };

      // Scenario 3: Open 7 MB Arabic PDF from Library
      await navigateToLibrary('ar-7mb');
      await runScenario('library-open-ar-7mb', () => clickLibraryCard('مآلات الخطاب المدني'));

      // Scenario 4: Open 14.6 MB English PDF from Library
      await navigateToLibrary('en-mag');
      await runScenario('library-open-en-mag', () => clickLibraryCard('New Scientist'));
    } finally {
      setPhase('done');
      if (tracing) {
        try {
          await contentTracing.stopRecording(traceFile);
        } catch (err) {
          console.warn('[baglib:probe] contentTracing stop failed:', err?.message || err);
        }
      }
    }

    fs.writeFileSync(
      path.join(evidence, `${phaseTag}-result-${lang}.json`),
      JSON.stringify({ lang, phaseTag, scenarios, allMainLags: mainLags }, null, 2),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `${phaseTag}-error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
