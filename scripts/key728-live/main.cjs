// KEY-728 live check: Lectures folder sidebar, no header, Import in ⋯ menu, calm timeline, and 30x fast seek.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K728_PROFILE;
const evidence = process.env.BAGLIB_K728_EVIDENCE;
const lang = process.env.BAGLIB_K728_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K728_THEME === 'light' ? 'light' : 'dark';
const videoPath = process.env.BAGLIB_K728_VIDEO;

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
  let indexSizeErrors = 0;

  win.webContents.on('console-message', (_e, level, message) => {
    if (/IndexSizeError|TimeRanges/u.test(message)) {
      indexSizeErrors += 1;
      consoleErrors.push(message.slice(0, 400));
      return;
    }
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_|MEDIA_ERR|PIPELINE_ERROR|play\(\) request/u.test(message)) {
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

  const until = async (code, label, tries = 160, every = 200) => {
    for (let i = 0; i < tries; i += 1) {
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
    await pause(350);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
    return out;
  };

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.lectures', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}'); localStorage.setItem('baglib.lectures.layout', 'study');`);
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Seed the real Arabic video in place, put it in a series, and create an empty second series.
    const added = await evaluate(`window.electronAPI.lectures.addPaths(${JSON.stringify([videoPath])})`);
    const lectures = await evaluate('window.electronAPI.lectures.list()');
    const target = lectures.find((l) => path.normalize(l.path) === path.normalize(videoPath)) || added[0];
    if (!target) throw new Error('Failed to add real video lecture');

    const seriesName1 = lang === 'ar' ? 'سلسلة تربية الطفل وبناء الوعي الأسري' : 'Child Upbringing & Family Awareness Series';
    const seriesName2 = lang === 'ar' ? 'سلسلة التزكية (فارغة)' : 'Empty Study Series';
    const s1 = await evaluate(`window.electronAPI.lectures.series.create(${JSON.stringify(seriesName1)})`);
    const s2 = await evaluate(`window.electronAPI.lectures.series.create(${JSON.stringify(seriesName2)})`);
    await evaluate(`window.electronAPI.lectures.series.assign(${JSON.stringify(target.id)}, ${JSON.stringify(s1.id)})`);

    // Reload with lang + theme applied and navigate to Lectures.
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Open Lectures via launcher or nav item.
    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"lectures\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"lectures\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"lectures\"]')", 'launcher-lectures');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"lectures\"]').click()");
    }

    await until("!!document.querySelector('[data-lecture-folder-pane]')", 'folder-pane');
    await until(`!!document.querySelector('[data-lecture-folder="${s1.id}"]')`, 'series1-folder');
    await until(`!!document.querySelector('[data-lecture-folder="${s2.id}"]')`, 'series2-folder');

    // Select series 1 and open its lecture.
    await evaluate(`document.querySelector('[data-lecture-folder="${s1.id}"]').click()`);
    await until(`!!document.querySelector('[data-lecture-row="${target.id}"] [data-lecture-select]')`, 'lecture-row');
    await evaluate(`document.querySelector('[data-lecture-row="${target.id}"] [data-lecture-select]').click()`);
    await until("(() => { const v = document.querySelector('[data-lecture-player]'); return !!v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 0; })()", 'video-ready', 160, 250);
    await pause(300);

    // 1. Main view at 1400x900
    const shots = {};
    shots.main1400 = await shot('1400-main');

    const checks1400 = await evaluate(`(() => {
      const h1 = document.querySelector('h1');
      const addFolder = document.querySelector('[data-lecture-add-folder]');
      const addFile = document.querySelector('[data-lecture-add-file]');
      const folderPane = document.querySelector('[data-lecture-folder-pane]');
      const listPane = document.querySelector('[data-lecture-series-list]');
      const folders = [...document.querySelectorAll('[data-lecture-folder]')].map(el => el.getAttribute('data-lecture-folder'));
      const timeline = document.querySelector('[data-lecture-timeline]');
      const wrapper = document.querySelector('[data-lecture-timeline-wrapper]');
      return {
        dir: document.documentElement.dir,
        dark: document.documentElement.classList.contains('dark'),
        hasH1: !!h1,
        hasOldButtons: !!(addFolder || addFile),
        folderPaneWidth: folderPane ? Math.round(folderPane.getBoundingClientRect().width) : 0,
        listPaneWidth: listPane ? Math.round(listPane.getBoundingClientRect().width) : 0,
        folders,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        timelineOpacity: timeline ? getComputedStyle(timeline).opacity : null,
        hasBufferedWhiteBar: wrapper ? wrapper.querySelectorAll('.bg-white\\\\/35').length : -1,
      };
    })()`);

    // 2. Open the screen ⋯ menu
    await evaluate("document.querySelector('[data-screen-more-menu=\"lectures\"] summary').click()");
    await until("!!document.querySelector('[data-screen-menu-item=\"import-lectures\"]')", 'screen-menu-open');
    const menuCheck = await evaluate(`(() => {
      const menu = document.querySelector('[data-screen-more-menu="lectures"] [role="menu"]');
      const rect = menu.getBoundingClientRect();
      const items = [...menu.querySelectorAll('[role="menuitem"]')].map(el => ({
        id: el.getAttribute('data-screen-menu-item') || el.getAttribute('data-screen-settings-entry'),
        text: el.textContent?.trim(),
      }));
      return { items, inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 1 && rect.top >= 0 && rect.bottom <= window.innerHeight + 1 };
    })()`);
    shots.menu1400 = await shot('1400-menu');
    await evaluate("document.querySelector('[data-screen-more-menu=\"lectures\"] summary').click()");
    await pause(150);

    // 3. Open the selected series ⋯ popover
    await evaluate(`document.querySelector('[data-series-more-menu="${s1.id}"]').click()`);
    await until(`!!document.querySelector('[data-series-actions-popover="${s1.id}"]')`, 'series-popover');
    const seriesMenuCheck = await evaluate(`(() => {
      const pop = document.querySelector('[data-series-actions-popover="${s1.id}"]');
      const rect = pop.getBoundingClientRect();
      return {
        hasRename: !!pop.querySelector('[data-series-rename]'),
        hasAutoplay: !!pop.querySelector('[data-series-autoplay]'),
        hasPicture: !!pop.querySelector('[data-course-picture-choose]'),
        hasDelete: !!pop.querySelector('[data-series-delete]'),
        inViewport: rect.left >= 0 && rect.right <= window.innerWidth + 1 && rect.top >= 0 && rect.bottom <= window.innerHeight + 1,
      };
    })()`);
    shots.seriesMenu1400 = await shot('1400-series-menu');
    await evaluate(`document.querySelector('[data-series-more-menu="${s1.id}"]').click()`);
    await pause(150);

    // 4. Click, drag, and arrow-key the timeline, then capture screenshot.
    const timelineRect = await evaluate(`(() => {
      const r = document.querySelector('[data-lecture-timeline]').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`);
    const clickX = Math.round(timelineRect.x + timelineRect.width * 0.35);
    const clickY = Math.round(timelineRect.y + timelineRect.height * 0.5);
    const dragX = Math.round(timelineRect.x + timelineRect.width * 0.55);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: clickX, y: clickY, button: 'left', clickCount: 1 });
    await pause(80);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: dragX, y: clickY, button: 'left' });
    await pause(80);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: dragX, y: clickY, button: 'left', clickCount: 1 });
    await pause(120);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
    await pause(250);
    const timelineAfterInteract = await evaluate(`(() => {
      const input = document.querySelector('[data-lecture-timeline]');
      const video = document.querySelector('[data-lecture-player]');
      return {
        inputOpacity: getComputedStyle(input).opacity,
        currentTime: video ? Number(video.currentTime.toFixed(2)) : 0,
        duration: video ? Number(video.duration.toFixed(2)) : 0,
      };
    })()`);
    shots.timeline1400 = await shot('1400-timeline');

    // 5. Fast-seek 30 times in a row to confirm zero IndexSizeError.
    const fastSeekResult = await evaluate(`(async () => {
      const video = document.querySelector('[data-lecture-player]');
      const dur = video.duration || 60;
      for (let i = 0; i < 30; i += 1) {
        video.currentTime = ((i * 7) % 29) / 30 * dur;
        video.dispatchEvent(new Event('timeupdate'));
        video.dispatchEvent(new Event('seeked'));
        await new Promise(r => setTimeout(r, 15));
      }
      return { seeks: 30, finalTime: Number(video.currentTime.toFixed(2)) };
    })()`);
    await pause(250);

    // 6. Resize to 1000x800 and capture.
    win.setContentSize(1000, 800);
    await pause(350);
    const checks1000 = await evaluate(`(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      folderVisible: !!document.querySelector('[data-lecture-folder-pane]') && document.querySelector('[data-lecture-folder-pane]').getBoundingClientRect().width > 100,
      listVisible: !!document.querySelector('[data-lecture-series-list]') && document.querySelector('[data-lecture-series-list]').getBoundingClientRect().width > 100,
    }))()`);
    shots.main1000 = await shot('1000-main');

    fs.writeFileSync(
      path.join(evidence, `result-${lang}-${theme}.json`),
      JSON.stringify({
        lang,
        theme,
        checks1400,
        menuCheck,
        seriesMenuCheck,
        timelineAfterInteract,
        fastSeekResult,
        checks1000,
        shots,
        indexSizeErrors,
        consoleErrors,
        pageErrors,
      }, null, 2),
    );
    app.exit(0);
    process.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
    process.exit(1);
  });
});
