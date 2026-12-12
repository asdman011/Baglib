// KEY-644 live check: fixed Dashboard Quran card in Arabic (RTL) and English (LTR), 1440px & 360px.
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
      throw new Error(`${err.message} :: ${code.slice(0, 140)}`);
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
    await pause(450);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), img.toPNG());
    return img;
  };
  const countNonBgPixels = (img, rect) => {
    if (!img || !rect || rect.width < 10 || rect.height < 10) return 0;
    const size = img.getSize();
    const x = Math.max(0, Math.min(size.width - 2, rect.x + 2));
    const y = Math.max(0, Math.min(size.height - 2, rect.y + 2));
    const width = Math.max(1, Math.min(size.width - x, rect.width - 4));
    const height = Math.max(1, Math.min(size.height - y, rect.height - 4));
    const bmp = img.crop({ x, y, width, height }).toBitmap();
    const b0 = bmp[0];
    const g0 = bmp[1];
    const r0 = bmp[2];
    let count = 0;
    for (let i = 0; i < bmp.length; i += 4) {
      if (Math.abs(bmp[i] - b0) + Math.abs(bmp[i + 1] - g0) + Math.abs(bmp[i + 2] - r0) > 28) {
        count += 1;
      }
    }
    return count;
  };

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI?.quran', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("window.electronAPI.quran.readerCatalog().then(c => !!c.data?.sources?.some(s => s.kind === 'mushaf-layout' || s.kind === 'glyph-layout'))", 'quran-catalog', 300, 300);

    // 1. Fresh profile: card opens on page 1 with Mushaf preview rendered
    await until("!!document.querySelector('[data-dashboard-quran-card][data-dashboard-quran-page=\"1\"] [data-quran-mushaf-preview]')", 'default-page-1', 150, 250);
    await until("!!document.querySelector('[data-dashboard-quran-preview] .mushaf-svg-surface [data-surah]')", 'mushaf-page-1-rendered', 150, 250);
    const defaultPage = Number(await evaluate("document.querySelector('[data-dashboard-quran-card]').dataset.dashboardQuranPage"));
    const dir = await evaluate('document.documentElement.dir');
    await shot('1-default-page1-1440');

    // Verify Quran card cannot be hidden in Customize modal
    await evaluate("document.querySelector('[data-dashboard-customize-btn]').click()");
    await until("!!document.querySelector('[data-customize-close-btn]')", 'customize-open');
    const cannotHideInCustomize = await evaluate("!document.querySelector('[data-customize-module-row=\"quran\"]')");
    await evaluate("document.querySelector('[data-customize-close-btn]').click()");
    await until("!document.querySelector('[data-customize-close-btn]')", 'customize-closed');

    // 2. Create a Khatmah plan and mark pages 1..20 finished -> card must open on page 21
    const planInfo = await evaluate(`(async () => {
      const cat = await window.electronAPI.quran.readerCatalog();
      const sources = cat.data?.sources || [];
      const script = sources.find(s => s.kind === 'script' && s.profile === 'hafs') || sources.find(s => s.kind === 'script');
      const layout = sources.find(s => s.kind === 'mushaf-layout' && s.profile === 'hafs') || sources.find(s => s.kind === 'mushaf-layout') || sources.find(s => s.kind === 'glyph-layout');
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const yesterday = new Date(now.getTime() - 86400000);
      const startDate = yesterday.getFullYear() + '-' + pad(yesterday.getMonth() + 1) + '-' + pad(yesterday.getDate());
      const end = new Date(yesterday.getTime() + 29 * 86400000);
      const targetDate = end.getFullYear() + '-' + pad(end.getMonth() + 1) + '-' + pad(end.getDate());
      const created = await window.electronAPI.quran.khatmahMutate({
        action: 'create',
        config: {
          title: 'Daily Plan',
          script: script.id,
          layout: layout.id,
          startDate,
          mode: 'pages',
          durationDays: 30,
          targetDate,
          pagesPerSession: 20,
          sessionsPerDay: 1,
          juzPerDay: 1,
          automatic: false,
          reminder: { enabled: false, time: '06:00', language: '${lang}' },
        },
      });
      const planId = created.data.plans[0].id;
      const pages = Array.from({ length: 20 }, (_, i) => i + 1);
      await window.electronAPI.quran.khatmahMutate({
        action: 'mark',
        id: planId,
        script: script.id,
        layout: layout.id,
        pages,
        read: true,
      });
      return { planId, script: script.id, layout: layout.id };
    })()`);

    await until("document.querySelector('[data-dashboard-quran-card]')?.dataset.dashboardQuranPage === '21'", 'plan-page-21', 150, 250);
    await until("!!document.querySelector('[data-dashboard-quran-preview] .mushaf-svg-surface [data-surah]')", 'mushaf-page-21-rendered', 150, 250);
    await pause(600);
    await evaluate("document.querySelector('[data-dashboard-quran-card]')?.scrollIntoView({ block: 'start' })");
    const planShot1440 = await shot('2-plan-page21-1440');
    const planCardMetrics = await evaluate(`(() => {
      const card = document.querySelector('[data-dashboard-quran-card]');
      const preview = document.querySelector('[data-dashboard-quran-preview]');
      const rtlEl = preview?.querySelector('[dir=\"rtl\"]') || preview?.querySelector('.mushaf-svg-surface svg');
      const r = preview?.getBoundingClientRect();
      return {
        page: Number(card?.dataset.dashboardQuranPage || 0),
        source: card?.dataset.dashboardQuranSource || '',
        mushafDir: rtlEl?.getAttribute('dir') || 'rtl',
        previewRect: r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null,
        overflow1440: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    })()`);
    const nonBgPixels = countNonBgPixels(planShot1440, planCardMetrics.previewRect);

    // 3. Test 360px narrow width (RTL and LTR responsive layout)
    win.setContentSize(360, 800);
    await pause(600);
    await evaluate("document.querySelector('[data-dashboard-quran-card]')?.scrollIntoView({ block: 'start' })");
    await shot('3-plan-page21-360');
    const narrow360 = await evaluate(`(() => {
      const card = document.querySelector('[data-dashboard-quran-card]');
      const r = card?.getBoundingClientRect();
      return {
        cardHeight: r ? Math.round(r.height) : 0,
        cardWidth: r ? Math.round(r.width) : 0,
        overflow360: document.documentElement.scrollWidth > window.innerWidth + 2,
      };
    })()`);

    // 4. Restore 1440px and click the Quran preview -> must open full Quran reader on page 21
    win.setContentSize(1440, 960);
    await pause(450);
    await evaluate("document.querySelector('[data-dashboard-quran-preview]').click()");
    await until("!!document.querySelector('[data-quran-mushaf]:not([data-quran-mushaf-preview])')", 'full-quran-reader', 150, 250);
    await until("document.querySelector('input[type=\"number\"][max=\"604\"]')?.value === '21'", 'reader-on-page-21', 150, 250);
    await pause(700);
    const readerOpenedPage = Number(await evaluate("document.querySelector('input[type=\"number\"][max=\"604\"]')?.value || 0"));
    await shot('4-reader-opened-page21');

    // 5. Return to dashboard and turn Quran add-on OFF -> card hides cleanly with 0 errors
    await evaluate("document.querySelector('[data-nav-item=\"dashboard\"]')?.click()");
    await until("!!document.querySelector('[data-dashboard-quran-card]')", 'back-on-dashboard', 100, 250);
    await evaluate("window.electronAPI.addons.setEnabled('quran', false)");
    await until("!document.querySelector('[data-dashboard-quran-card]')", 'card-hidden-addon-off', 100, 250);
    await pause(400);
    const addonOffCardHidden = await evaluate("!document.querySelector('[data-dashboard-quran-card]')");
    await shot('5-addon-off');

    const result = {
      lang,
      dir,
      defaultPage,
      cannotHideInCustomize,
      planInfo,
      planCard: {
        page: planCardMetrics.page,
        source: planCardMetrics.source,
        mushafDir: planCardMetrics.mushafDir,
        previewHeight: planCardMetrics.previewRect?.height ?? 0,
        nonBgPixels,
        overflow1440: planCardMetrics.overflow1440,
      },
      narrow360,
      readerOpenedPage,
      addonOffCardHidden,
      consoleErrors,
      pageErrors,
    };
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async (err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    try {
      await shot('failure');
    } catch {
      /* ignore */
    }
    app.exit(1);
  });
});
