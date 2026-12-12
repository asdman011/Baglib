// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const stage = process.env.BAGLIB_STAGE || 'runtime';
const launchMs = Number(process.env.BAGLIB_LAUNCH_MS || Date.now());
const measureMode = process.env.BAGLIB_MEASURE_MODE || '';
const measureRun = Number(process.env.BAGLIB_MEASURE_RUN || 0);

assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const consoleErrors = [];
let started = false;
let readyToShowMs = null;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;

  win.once('ready-to-show', () => {
    readyToShowMs = Date.now() - launchMs;
  });

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(String(message).slice(0, 300));
  });

  const evaluate = code =>
    win.webContents.executeJavaScript(code, true).catch(error => {
      throw Error(error.message + ': ' + code.slice(0, 180));
    });

  const until = async (code, label = code, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(200);
    }
    throw Error('Timeout: ' + label);
  };

  const results = [];
  const check = (name, value, more) => {
    results.push(Boolean(value));
    console.log('CHECK', stage, lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more));
  };

  const shot = async name => {
    await pause(350);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), png);
  };

  const getHostSnapshot = () => {
    const host = globalThis.__baglibAddonHost;
    if (!host) return null;
    return host.getJobSnapshot();
  };

  (async () => {
    win.setContentSize(1300, 900);
    win.show();

    if (stage === 'measure') {
      await until('!!window.electronAPI?.addons?.list && !!document.querySelector("[data-app-shell]")', 'measure-boot');
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
      const firstPaintMs = Date.now() - launchMs;
      if (readyToShowMs === null) readyToShowMs = firstPaintMs;

      const elapsed = Date.now() - launchMs;
      const waitRemaining = Math.max(0, 20_000 - elapsed);
      await pause(waitRemaining);

      const metrics = app.getAppMetrics();
      const browserMetric = metrics.find(m => m.type === 'Browser');
      const mainMemoryKB = browserMetric?.memory?.workingSetSize ?? 0;
      const totalMemoryKB = metrics.reduce((sum, m) => sum + (m.memory?.workingSetSize ?? 0), 0);
      const jobs = getHostSnapshot() || [];
      const runningAddonJobs = jobs.filter(j => j.running).length;
      const enabledCount = (await evaluate('window.electronAPI.addons.list()')).filter(a => a.enabled).length;

      const record = {
        mode: measureMode,
        run: measureRun,
        enabledAddons: enabledCount,
        readyToShowMs,
        firstPaintMs,
        elapsedAtSampleMs: Date.now() - launchMs,
        mainMemoryMB: Number((mainMemoryKB / 1024).toFixed(2)),
        totalMemoryMB: Number((totalMemoryKB / 1024).toFixed(2)),
        processCount: metrics.length,
        runningAddonJobs,
        consoleErrors: consoleErrors.length,
        byType: metrics.map(m => ({ type: m.type, workingSetMB: Number(((m.memory?.workingSetSize ?? 0) / 1024).toFixed(2)) })),
      };
      console.log('MEASURE_JSON ' + JSON.stringify(record));
      app.exit(0);
      return;
    }

    await until('!!window.electronAPI?.addons?.list && !!document.querySelector("[data-app-shell]")', 'boot');

    if (stage === 'seed-all-on' || stage === 'seed-all-off') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
      await evaluate("localStorage.setItem('baglib-lang', 'en')");
      const targetEnabled = stage === 'seed-all-on';
      const list = await evaluate('window.electronAPI.addons.list()');
      for (const item of list) {
        await evaluate(`window.electronAPI.addons.setEnabled(${JSON.stringify(item.id)}, ${JSON.stringify(targetEnabled)})`);
      }
      const after = await evaluate('window.electronAPI.addons.list()');
      assert.ok(after.every(a => a.enabled === targetEnabled), `Seed ${stage} failed`);
      await pause(300);
      app.exit(0);
      return;
    }

    if (stage === 'runtime') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);

      // Import real AR and EN PDF books (read-only)
      const inputs = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
      for (const item of inputs) {
        await evaluate(
          `window.electronAPI.addBook({ id: ${JSON.stringify(item.id)}, title: ${JSON.stringify(item.title)}, author: ${JSON.stringify(item.author)}, filePath: ${JSON.stringify(item.filename)}, format: 'pdf' })`
        );
      }

      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
      await until("!document.querySelector('[data-splash-brand]')", 'splash-clear');
      await pause(500);

      const expectedDir = lang === 'ar' ? 'rtl' : 'ltr';
      const actualDir = await evaluate('document.documentElement.dir');
      check('UI direction matches language', actualDir === expectedDir, { actualDir, expectedDir });

      // Arm Feed idle sync via feed:get-bootstrap while Feed is enabled
      const feedBootstrapOk = await evaluate(`window.electronAPI.feed.getBootstrap('${lang}').then(b => !!b && Array.isArray(b.sources))`);
      const beforeJobs = getHostSnapshot();
      const rssBefore = beforeJobs?.find(j => j.jobId === 'feed:rss-watcher');
      const feedServicesBefore = beforeJobs?.find(j => j.jobId === 'feed:services');
      check('Feed bootstrap succeeds and feed timers are running before turning Feed off', feedBootstrapOk && rssBefore?.running === true && feedServicesBefore?.running === true, {
        feedBootstrapOk,
        rssBefore,
        feedServicesBefore,
      });

      // Open Settings -> Add-ons and turn Feed OFF
      await evaluate("document.querySelector('[data-nav-item=\"settings\"]').click()");
      await until("!!document.querySelector('[data-settings-entry=\"features\"]')", 'settings-directory');
      await evaluate("document.querySelector('[data-settings-entry=\"features\"]').click()");
      await until("!!document.querySelector('[data-addon-toggle=\"feed\"]')", 'addons-settings');

      await evaluate("document.querySelector('[data-addon-toggle=\"feed\"]').click()");
      await until("document.querySelector('[data-addon-toggle=\"feed\"]')?.getAttribute('aria-checked') === 'false'", 'feed-off');
      await shot('runtime-feed-off');

      // (a) Direct feed: and rss: IPC calls from the page return addon-disabled
      const feedCallWhileOff = await evaluate(`
        window.electronAPI.feed.getCounts()
          .then(data => ({ ok: true, data }))
          .catch(err => ({ ok: false, message: String(err?.message || err) }))
      `);
      const rssCallWhileOff = await evaluate(`
        window.electronAPI.rss.list()
          .then(data => ({ ok: true, data }))
          .catch(err => ({ ok: false, message: String(err?.message || err) }))
      `);
      check(
        '(a) direct feed: and rss: IPC calls reject with addon-disabled when Feed is off',
        feedCallWhileOff.ok === false &&
          feedCallWhileOff.message.includes('addon-disabled') &&
          rssCallWhileOff.ok === false &&
          rssCallWhileOff.message.includes('addon-disabled'),
        { feedCallWhileOff, rssCallWhileOff }
      );

      // (a) Feed refresh / RSS timers are stopped immediately
      const jobsWhileOff = getHostSnapshot();
      const rssOff = jobsWhileOff?.find(j => j.jobId === 'feed:rss-watcher');
      const feedServicesOff = jobsWhileOff?.find(j => j.jobId === 'feed:services');
      check(
        '(a) Feed refresh timer and RSS watcher are stopped immediately when Feed is off',
        rssOff?.running === false &&
          rssOff?.stoppedCount >= 1 &&
          feedServicesOff?.running === false &&
          feedServicesOff?.stoppedCount >= 1,
        { rssOff, feedServicesOff }
      );

      // (b) Turn Feed back ON: same IPC call works immediately with no restart
      await evaluate("document.querySelector('[data-addon-toggle=\"feed\"]').click()");
      await until("document.querySelector('[data-addon-toggle=\"feed\"]')?.getAttribute('aria-checked') === 'true'", 'feed-on');
      await shot('runtime-feed-on');

      const feedCallBackOn = await evaluate(`
        window.electronAPI.feed.getCounts()
          .then(data => ({ ok: true, data }))
          .catch(err => ({ ok: false, message: String(err?.message || err) }))
      `);
      const jobsBackOn = getHostSnapshot();
      const rssBackOn = jobsBackOn?.find(j => j.jobId === 'feed:rss-watcher');
      check(
        '(b) turning Feed back on restores feed: IPC and restarts RSS watcher with no restart',
        feedCallBackOn.ok === true && typeof feedCallBackOn.data?.totalUnread === 'number' && rssBackOn?.running === true && rssBackOn?.startedCount >= 2,
        { feedCallBackOn, rssBackOn }
      );

      // Close Add-ons modal
      await evaluate("document.querySelector('[data-ui-dialog=\"modal\"] button[aria-label]')?.click()");
      await until("!document.querySelector('[data-addons-settings]')", 'modal-closed');

      // (d) Core Library, Reader (real AR & EN PDFs), and Notes work
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
      await until('document.body.innerText.includes("الدفاع عن أراضي المسلمين") && document.body.innerText.includes("Why lyrics last")', 'real-books-in-library');
      check('(d) core Library lists both real AR and EN PDFs', true);

      // Open real Arabic PDF in core Reader
      await evaluate(`(() => {
        const el = [...document.querySelectorAll('h3, h4, button, [role="button"], article')].find(n => (n.textContent || '').includes('الدفاع عن أراضي المسلمين'));
        const card = el?.closest('article, [data-book-card], [role="button"]') || el;
        card?.click();
      })()`);
      await until("document.querySelectorAll('canvas').length > 0", 'ar-book-reader-canvas', 150);
      await shot('runtime-reader-arbook');
      check('(d) real Arabic PDF opens and renders in core Reader', true);

      // Open real English PDF in core Reader
      await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
      await until('document.body.innerText.includes("Why lyrics last")', 'library-again');
      await evaluate(`(() => {
        const el = [...document.querySelectorAll('h3, h4, button, [role="button"], article')].find(n => (n.textContent || '').includes('Why lyrics last'));
        const card = el?.closest('article, [data-book-card], [role="button"]') || el;
        card?.click();
      })()`);
      await until("document.querySelectorAll('canvas').length > 0", 'en-book-reader-canvas', 150);
      check('(d) real English PDF opens and renders in core Reader', true);

      // Open core Notes
      await evaluate("document.querySelector('[data-nav-item=\"notes\"]').click()");
      await pause(400);
      const notesClean = await evaluate("!document.querySelector('[data-addon-required-card]')");
      check('(d) core Notes view works normally', notesClean);

      // Prepare for Stage 2: turn Athan OFF and persist before quitting
      const afterAthanOff = await evaluate("window.electronAPI.addons.setEnabled('athan', false)");
      const athanState = afterAthanOff.find(a => a.id === 'athan');
      const athanJobAfterOff = getHostSnapshot()?.find(j => j.jobId === 'athan:scheduler');
      check('Athan turned off and scheduler stopped cleanly before relaunch', athanState?.enabled === false && athanJobAfterOff?.running === false, {
        athanState,
        athanJobAfterOff,
      });

      check('zero renderer console errors in runtime stage', consoleErrors.length === 0, consoleErrors);
      console.log('RESULT', stage, lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
      app.exit(results.every(Boolean) ? 0 : 1);
      return;
    }

    // Stage 2: Launch with Athan already turned off
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'stage2-boot');
    await until("!document.querySelector('[data-splash-brand]')", 'stage2-splash-clear');
    await pause(500);

    const jobsAtLaunch = getHostSnapshot();
    const athanJob = jobsAtLaunch?.find(j => j.jobId === 'athan:scheduler');
    check(
      '(c) launching with Athan off never starts the athan scheduler',
      athanJob?.enabled === false && athanJob?.active === false && athanJob?.running === false && athanJob?.startedCount === 0,
      athanJob
    );

    const athanCall = await evaluate(`
      window.electronAPI.athan.getState()
        .then(data => ({ ok: true, data }))
        .catch(err => ({ ok: false, message: String(err?.message || err) }))
    `);
    check('(c) direct athan:get-state IPC rejects with addon-disabled', athanCall.ok === false && athanCall.message.includes('addon-disabled'), athanCall);

    // Core notifications IPC remains available even when Athan is off
    const notifHistory = await evaluate(`
      window.electronAPI.athan.notificationHistory()
        .then(data => ({ ok: true, isArray: Array.isArray(data) }))
        .catch(err => ({ ok: false, message: String(err?.message || err) }))
    `);
    check('core notifications IPC stays available when Athan is off', notifHistory.ok === true && notifHistory.isArray === true, notifHistory);

    // Core Library + Reader still work with Athan off
    await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    await until('document.body.innerText.includes("الدفاع عن أراضي المسلمين")', 'stage2-library');
    await shot('runtime-athan-off');
    check('(d) core Library works on launch with Athan off', true);

    check('zero renderer console errors in athan-off-launch stage', consoleErrors.length === 0, consoleErrors);
    console.log('RESULT', stage, lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => {
    console.log('RESULT', stage, lang, 'ERROR', error.message);
    try {
      fs.writeFileSync(path.join(evidence, `failure-${stage}-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    } catch {}
    app.exit(2);
  });
});

require('../../dist/main/index.js');
