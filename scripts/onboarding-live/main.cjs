// KEY-669 live check: verifies Welcome + Setup + 3 animated intro screens in EN and AR,
// reduced-motion emulation, Skip mid-animation, persistence across restart, and Settings -> Replay the tour.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = path.resolve(process.env.BAGLIB_LIVE_EVIDENCE);
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
const phase = process.env.BAGLIB_LIVE_PHASE || 'first-run';
assert.equal(path.dirname(profile), fs.realpathSync('.baglib-data'));

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let started = false;
app.on('browser-window-created', (_ev, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(message);
  });

  const evaluate = (code) =>
    win.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message}: ${code.slice(0, 140)}`);
    });
  const until = async (code, label, tries = 240) => {
    for (let i = 0; i < tries; i++) {
      try {
        if (await evaluate(code)) return true;
      } catch {}
      await pause(200);
    }
    throw new Error(`Timeout waiting for ${label}`);
  };
  const shot = async (name) => {
    fs.writeFileSync(path.join(evidence, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };

  (async () => {
    await until('!!window.electronAPI?.settings?.get && !!document.querySelector("[data-app-shell]")', 'boot');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');

    if (phase === 'first-run') {
      // Set desired UI language before capturing screens without touching onboarding.v1.
      const currentLang = await evaluate("document.documentElement.lang || localStorage.getItem('baglib-lang') || 'ar'");
      if (currentLang !== lang) {
        await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
        await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
        await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'app lang');
        await until("!document.querySelector('[data-splash-brand]')", 'splash after lang');
      }

      // 1. Fresh profile opens full onboarding at Welcome with 8 dots.
      await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id') === 'welcome'", 'welcome step');
      const mode = await evaluate("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-mode')");
      const dotCount = await evaluate("document.querySelectorAll('[data-onboarding-dot]').length");
      assert.equal(mode, 'full', 'expected full onboarding mode on fresh profile');
      assert.equal(dotCount, 8, 'expected 8 step dots in full mode');
      await pause(450);
      await shot(`${lang}-01-welcome`);

      const stepsToWalk = [
        { id: 'language', shotName: `${lang}-02-language`, waitMs: 350 },
        { id: 'folder', shotName: `${lang}-03-folder`, waitMs: 350 },
        { id: 'packs', shotName: `${lang}-04-packs`, waitMs: 450 },
        { id: 'import', shotName: `${lang}-05-import`, waitMs: 350 },
        { id: 'intro-day', shotName: `${lang}-06-intro-day`, waitMs: 1850 },
        { id: 'intro-read', shotName: `${lang}-07-intro-read`, waitMs: 1550 },
        { id: 'intro-remember', shotName: `${lang}-08-intro-remember`, waitMs: 1650 },
      ];

      for (const step of stepsToWalk) {
        await evaluate("document.querySelector('[data-guide-next]')?.click()");
        await until(
          `document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id') === ${JSON.stringify(step.id)}`,
          `step ${step.id}`,
        );
        await pause(step.waitMs);
        await shot(step.shotName);
      }

      // Click Open Today on final intro screen.
      const hasOpenToday = await evaluate("!!document.querySelector('[data-guide-open-today=\"true\"]')");
      assert.ok(hasOpenToday, 'expected Open Today button on final intro screen');
      await evaluate("document.querySelector('[data-guide-open-today=\"true\"]')?.click()");
      await until("!document.querySelector('[data-first-run]')", 'close after Open Today');
      await pause(400);
      await shot(`${lang}-09-today`);

      const saved = await evaluate("window.electronAPI.settings.get('onboarding.v1')");
      assert.equal(saved?.seen, true, 'onboarding seen must be true');
      assert.equal(saved?.introDone, true, 'onboarding introDone must be true');

      // Test Skip mid-animation: open tour, immediately click Skip at 180ms while animation is mid-flight.
      await evaluate("window.dispatchEvent(new Event('baglib:replay-tour'))");
      await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-mode') === 'tour'", 'tour open for mid-animation skip');
      await pause(180);
      await evaluate("document.querySelector('[data-guide-skip]')?.click()");
      await until("!document.querySelector('[data-first-run]')", 'mid-animation skip closed dialog cleanly');

      // On English run, also capture a reduced-motion screenshot via CDP Emulation.setEmulatedMedia.
      if (lang === 'en') {
        win.webContents.debugger.attach('1.3');
        await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        await evaluate("window.dispatchEvent(new Event('baglib:replay-tour'))");
        await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id') === 'intro-day'", 'reduced-motion tour open');
        await pause(250);
        await shot('reduced-motion-intro-day');
        await evaluate("document.querySelector('[data-guide-next]')?.click()");
        await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id') === 'intro-read'", 'reduced-motion intro-read');
        await pause(250);
        await evaluate("document.querySelector('[data-guide-next]')?.click()");
        await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id') === 'intro-remember'", 'reduced-motion intro-remember');
        await pause(250);
        await shot('reduced-motion-intro-remember');
        await evaluate("document.querySelector('[data-guide-skip]')?.click()");
        await until("!document.querySelector('[data-first-run]')", 'close reduced-motion tour');
        win.webContents.debugger.detach();
      }
    } else if (phase === 'restart') {
      // 2. Restart on same profile: onboarding must NOT reappear.
      await pause(1200);
      const reopened = await evaluate("!!document.querySelector('[data-first-run]')");
      assert.equal(reopened, false, 'onboarding must NOT return after restart');

      // 3. Open Settings and click "Replay the tour".
      await evaluate("document.querySelector('[data-nav-item=\"settings\"]')?.click()");
      await until("!!document.querySelector('[data-settings-entry=\"tour\"]')", 'Settings Replay the tour entry');
      await evaluate("document.querySelector('[data-settings-entry=\"tour\"]')?.click()");
      await until("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-mode') === 'tour'", 'Settings Replay the tour opened');
      const tourDots = await evaluate("document.querySelectorAll('[data-onboarding-dot]').length");
      const tourFirstStep = await evaluate("document.querySelector('[data-first-run]')?.getAttribute('data-first-run-step-id')");
      assert.equal(tourDots, 3, 'Replay the tour must show only 3 dots');
      assert.equal(tourFirstStep, 'intro-day', 'Replay the tour must start on intro-day');
      await pause(500);
      await evaluate("document.querySelector('[data-guide-skip]')?.click()");
      await until("!document.querySelector('[data-first-run]')", 'Replay the tour closed cleanly');
    }

    assert.equal(errors.length, 0, `unexpected console errors: ${errors.join(' | ')}`);
    console.log(`PASS key669-live phase=${phase} lang=${lang}`);
    app.exit(0);
  })().catch((err) => {
    console.error(`FAIL key669-live phase=${phase} lang=${lang}:`, err);
    app.exit(1);
  });
});

require('../../dist/main/index.js');
