// KEY-695 live check: the Courses card on Today in Arabic (RTL) or English (LTR).
// Day one shows the calm empty state; then a lecture series made from copies of the real Arabic and English
// videos in tests/real-files (first lecture finished, second stopped at 1:15) and a pathway (one step of three
// done). Each row must open where the user stopped: the lecture at its saved second, the pathway at its next step.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_CC_PROFILE;
const evidence = process.env.BAGLIB_CC_EVIDENCE;
const lang = process.env.BAGLIB_CC_LANG === 'en' ? 'en' : 'ar';
const videos = JSON.parse(process.env.BAGLIB_CC_VIDEOS || '[]');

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
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_|MEDIA_ERR|PIPELINE_ERROR|play\(\) request/u.test(message)) consoleErrors.push(message.slice(0, 400));
  });
  win.webContents.on('render-process-gone', (_e, details) => pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`));

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 160)}`);
    });
  const until = async (code, label, tries = 160, every = 250) => {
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
  const goToday = async () => {
    await evaluate("document.querySelector('[data-app-launcher]')?.click()");
    await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"dashboard\"]')", 'launcher open');
    await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"dashboard\"]').click()");
    await until("!!document.querySelector('[data-today-courses]')", 'courses card again');
    await pause(500);
  };
  const reload = async () => {
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await until("!!document.querySelector('[data-today-focus]')", 'today-focus');
    await until("!!document.querySelector('[data-today-courses]')", 'courses card');
    await pause(800);
  };
  const cardInfo = () => evaluate(`(() => {
    const card = document.querySelector('[data-today-courses]');
    const rows = [...card.querySelectorAll('[data-today-course]')].map(row => ({
      id: row.getAttribute('data-today-course'),
      kind: row.getAttribute('data-today-course-kind'),
      name: row.querySelector('p')?.textContent || '',
      next: (row.querySelector('[data-today-course-next-box]') || row.querySelector('[data-today-course-next]'))?.textContent || '',
      amount: row.querySelector('[data-today-course-amount]')?.textContent || '',
      bar: row.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'),
      barWidth: row.querySelector('[role="progressbar"] > :first-child')?.style.width || '',
      fillStartsAtStart: (() => {
        const track = row.querySelector('[role="progressbar"]')?.getBoundingClientRect();
        const fill = row.querySelector('[role="progressbar"] > :first-child')?.getBoundingClientRect();
        if (!track || !fill) return null;
        return document.documentElement.dir === 'rtl' ? Math.abs(track.right - fill.right) < 1.5 : Math.abs(track.left - fill.left) < 1.5;
      })(),
    }));
    const rect = card.getBoundingClientRect();
    return {
      dir: card.getAttribute('dir'),
      title: card.querySelector('h2')?.textContent || '',
      empty: !!card.querySelector('[data-today-courses-empty]'),
      addButton: !!card.querySelector('[data-today-courses-add]'),
      rows,
      width: Math.round(rect.width),
      overflow: (() => { const v = document.querySelector('[data-dashboard-view]'); return !!v && v.scrollWidth > v.clientWidth + 1; })(),
    };
  })()`);

  (async () => {
    win.setContentSize(1280, 900);
    await until('!!window.electronAPI?.settings', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await reload();

    // 1. Day one: calm empty state with one button.
    const dayOne = await cardInfo();
    await shot('1-day-one-1280');

    // 2. Seed a lecture series and a pathway.
    const added = await evaluate(`window.electronAPI.lectures.addPaths(${JSON.stringify(videos)})`);
    const lectures = await evaluate('window.electronAPI.lectures.list()');
    const byPath = (p) => lectures.find((l) => path.normalize(l.path) === path.normalize(p));
    const first = byPath(videos[0]);
    const second = byPath(videos[1]);
    if (!first || !second) throw new Error(`lectures not added: ${JSON.stringify({ added, lectures: lectures.map((l) => l.path) })}`);
    const seriesName = lang === 'ar' ? 'سلسلة التربية والتوازن' : 'Upbringing and balance series';
    const series = await evaluate(`window.electronAPI.lectures.series.create(${JSON.stringify(seriesName)})`);
    await evaluate(`window.electronAPI.lectures.series.assign(${JSON.stringify(first.id)}, ${JSON.stringify(series.id)})`);
    await evaluate(`window.electronAPI.lectures.series.assign(${JSON.stringify(second.id)}, ${JSON.stringify(series.id)})`);
    await evaluate(`window.electronAPI.lectures.series.reorder(${JSON.stringify(series.id)}, ${JSON.stringify([first.id, second.id])})`);
    await evaluate(`window.electronAPI.lectures.saveProgress(${JSON.stringify(first.id)}, { position: 30, rate: 1, completed: true })`);
    await evaluate(`window.electronAPI.lectures.saveProgress(${JSON.stringify(second.id)}, { position: 75, rate: 1, completed: false })`);

    const pathwayName = lang === 'ar' ? 'مقرر النحو للمبتدئين' : 'Intro to Arabic grammar';
    const outline = lang === 'ar' ? '# الجزء الأول\nالكلمة وأقسامها\nالإعراب والبناء\nالمرفوعات' : '# Part one\nThe word and its kinds\nDeclension\nThe nominative';
    const created = await evaluate(`window.electronAPI.pathways.save(${JSON.stringify({ name: pathwayName, description: '', kind: 'curriculum', outline })})`);
    const detail = await evaluate(`window.electronAPI.pathways.get(${JSON.stringify(created.id)})`);
    const steps = detail.items.filter((i) => i.kind === 'step').sort((a, b) => a.sortOrder - b.sortOrder);
    await evaluate(`window.electronAPI.pathways.setDone(${JSON.stringify(steps[0].id)}, true)`);
    const expectedStep = steps[1];

    await reload();
    // KEY-720: the card shows the latest course up front; "show more" lists them all.
    await evaluate("document.querySelector('[data-today-courses-more][aria-expanded=false]')?.click()");
    await pause(400);
    const filled = await cardInfo();
    await shot('2-filled-1280');
    win.setContentSize(480, 900);
    await pause(900);
    const narrow = await cardInfo();
    await evaluate("document.querySelector('[data-today-courses]').scrollIntoView({ block: 'center' })");
    await pause(400);
    await shot('3-filled-480');
    win.setContentSize(1280, 900);
    await pause(600);

    // 2b. Light theme: same card, readable text and a visible bar.
    const setTheme = (theme) => evaluate(`(() => {
      localStorage.setItem('baglib-theme', ${JSON.stringify(theme)});
      document.documentElement.classList.toggle('dark', ${JSON.stringify(theme === 'dark')});
    })()`);
    await setTheme('light');
    await pause(500);
    await evaluate("document.querySelector('[data-today-courses]').scrollIntoView({ block: 'center' })");
    const light = await evaluate(`(() => {
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (el) => { while (el) { const c = rgba(getComputedStyle(el).backgroundColor); if (c[3] === 255) return c; el = el.parentElement; } return [255, 255, 255, 255]; };
      const ratio = (el) => { const a = lum(rgba(getComputedStyle(el).color)), b = lum(bgOf(el)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
      const card = document.querySelector('[data-today-courses]');
      const texts = [card.querySelector('h2'), ...card.querySelectorAll('[data-today-course] p'), ...card.querySelectorAll('[data-today-course-amount]'), ...card.querySelectorAll('[data-today-course-open]')];
      return {
        dark: document.documentElement.classList.contains('dark'),
        minContrast: Math.min(...texts.map(ratio)),
        faintest: (() => { const el = texts.reduce((a, b) => (ratio(b) < ratio(a) ? b : a)); return [el.tagName, el.className.slice(0, 90), el.textContent.slice(0, 40), getComputedStyle(el).color].join(' | '); })(),
        rows: card.querySelectorAll('[data-today-course]').length,
      };
    })()`);
    await shot('2b-light-1280');
    win.setContentSize(480, 900);
    await pause(700);
    await evaluate("document.querySelector('[data-today-courses]').scrollIntoView({ block: 'center' })");
    await pause(300);
    await shot('3b-light-480');
    win.setContentSize(1280, 900);
    await setTheme('dark');
    await pause(500);

    // 3. The pathway row opens the pathway at its next step.
    await evaluate(`document.querySelector('[data-today-course-open="pathway:${created.id}"]').click()`);
    await until('!!document.querySelector(\'[data-pathways-space]\')', 'pathways view');
    await until(`!!document.querySelector('[data-pathway-item="${expectedStep.id}"][data-pathway-item-focus]')`, 'next step focused', 40).catch(() => {});
    const pathwayOpen = await evaluate(`(() => ({
      // KEY-754: the pathway opens on its own page.
      selected: document.querySelector('[data-pathway-title-id]')?.getAttribute('data-pathway-title-id') === ${JSON.stringify(created.id)},
      stepFocused: !!document.querySelector('[data-pathway-item="${expectedStep.id}"][data-pathway-item-focus]'),
      stepVisible: (() => { const r = document.querySelector('[data-pathway-item="${expectedStep.id}"]')?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight; })(),
    }))()`);
    await shot('4-pathway-opened');

    // 4. The lecture row opens the next lecture at its saved second.
    await goToday();
    // KEY-720: only the most recent course is shown up front; the pathway just opened is now that one.
    await evaluate(`(() => { const more = document.querySelector('[data-today-courses-more][aria-expanded=false]'); if (more && !document.querySelector('[data-today-course-open="series:${series.id}"]')) more.click(); })()`);
    await until(`!!document.querySelector('[data-today-course-open="series:${series.id}"]')`, 'lecture row again');
    await evaluate(`document.querySelector('[data-today-course-open="series:${series.id}"]').click()`);
    await until('!!document.querySelector(\'[data-lecture-player]\')', 'lecture player');
    await until("(() => { const m = document.querySelector('[data-lecture-player]'); return !!m && m.readyState >= 1 && m.currentTime > 1; })()", 'seeked', 60).catch(() => {});
    const lectureOpen = await evaluate(`(() => { const m = document.querySelector('[data-lecture-player]'); if (m) m.pause(); return { src: decodeURIComponent(m?.currentSrc || m?.src || ''), time: m ? m.currentTime : -1 }; })()`);
    lectureOpen.expectedFile = path.basename(second.path);
    await shot('5-lecture-opened');

    const dir = await evaluate('document.documentElement.dir');
    fs.writeFileSync(
      path.join(evidence, `result-${lang}.json`),
      JSON.stringify({ dir, dayOne, filled, narrow, light, pathwayOpen, lectureOpen, seriesId: series.id, pathwayId: created.id, consoleErrors, pageErrors }, null, 2),
    );
    app.exit(0);
  })().catch(async (err) => {
    try { await shot('failure'); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
