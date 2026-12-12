// KEY-465 live check: no chime, 12-hour clock by default, Hijri adjustment in settings, on-demand athan recordings.
// Downloads one real recording (~200 KB) from praytimes.org into the throwaway profile, uses it, then deletes it.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_ATHANDL_MODE || 'en';
const profile = process.env.BAGLIB_ATHANDL_PROFILE;
const evidence = process.env.BAGLIB_ATHANDL_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_ATHANDL_PROFILE or BAGLIB_ATHANDL_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`athan-downloads hard timeout (${language})`); process.exit(1); }, 150_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration/iu.test(message)) errors.push(message); });
      win.webContents.on('render-process-gone', (_e, details) => errors.push(`render-process-gone:${details.reason}`));
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000, label = expr) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 250)); }
        throw new Error(`Timeout waiting for: ${label}`);
      };
      const shot = async name => { win.webContents.invalidate(); await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
      const click = sel => evalPage(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="dashboard"]')`);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      await click('[data-nav-item="dashboard"]');
      await until("!!document.querySelector('[data-dashboard-module=\"athan-prayer-times\"] [data-prayer-time=\"fajr\"]')", 30_000, 'prayer card');

      // 12-hour by default.
      const fajr = await evalPage("document.querySelector('[data-prayer-time=\"fajr\"]').textContent.trim()");
      const isha = await evalPage("document.querySelector('[data-prayer-time=\"isha\"]').textContent.trim()");
      result.defaultTimes = { fajr, isha };
      assert.match(fajr, language === 'ar' ? /^\d{1,2}:\d{2} ص$/ : /^\d{1,2}:\d{2} AM$/);
      assert.match(isha, language === 'ar' ? /^\d{1,2}:\d{2} م$/ : /^\d{1,2}:\d{2} PM$/);

      // No chime in the sound list; the Hijri card has no +/- any more.
      const options = await evalPage("[...document.querySelectorAll('[data-athan-sound] option')].map(o => o.value)");
      result.soundOptions = options;
      assert.ok(!options.includes('makkah-short'), 'no chime option');
      assert.equal(await evalPage("!!document.querySelector('[data-athan-hijri-card] [data-hijri-adjust-plus]')"), false);
      await evalPage("document.querySelector('[data-dashboard-module=\"athan-prayer-times\"]').scrollIntoView({ block: 'start' }); true"); await shot('1-card');

      // Settings: time format, Hijri adjustment and the recordings list.
      await click('[data-athan-settings-toggle]');
      await until("!!document.querySelector('[data-athan-settings-panel] [data-athan-time-format]') && document.querySelectorAll('[data-athan-recording]').length === 17");
      assert.equal(await evalPage("!!document.querySelector('[data-athan-settings-panel] [data-hijri-adjust-plus]')"), true);
      const before = await evalPage("document.querySelector('[data-hijri-adjust-value]').textContent.trim()");
      await click('[data-athan-settings-panel] [data-hijri-adjust-plus]');
      await until(`document.querySelector('[data-hijri-adjust-value]').textContent.trim() !== ${JSON.stringify(before)}`);
      await click('[data-athan-settings-panel] [data-hijri-adjust-minus]');
      await until(`document.querySelector('[data-hijri-adjust-value]').textContent.trim() === ${JSON.stringify(before)}`);
      result.hijriAdjust = true;

      // Switch to 24-hour and back.
      await evalPage(`(() => { const s = document.querySelector('[data-athan-time-format]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '24h'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await until("/^\\d{2}:\\d{2}$/.test(document.querySelector('[data-prayer-time=\"isha\"]').textContent.trim())");
      result.time24 = await evalPage("document.querySelector('[data-prayer-time=\"isha\"]').textContent.trim()");

      // Download a real recording, use it, check the picker, then delete it.
      const id = language === 'ar' ? 'yusuf-islam' : 'hafiz-murad';
      await click(`[data-athan-recording="${id}"] [data-athan-recording-download]`);
      await until(`document.querySelector('[data-athan-recording="${id}"]').dataset.downloaded === 'true'`, 60_000, 'download finished');
      const file = path.join(profile, 'athan-recordings', `${id}.mp3`);
      result.downloadedBytes = fs.statSync(file).size;
      assert.ok(result.downloadedBytes > 50_000);
      await evalPage("document.querySelector('[data-athan-recordings]').scrollIntoView({ block: 'center' }); true"); await shot('2-downloaded');
      await click(`[data-athan-recording="${id}"] [data-athan-recording-use]`);
      await until(`document.querySelector('[data-athan-sound]').value === 'dl:${id}'`, 15_000, 'picker shows the recording');
      const state = await evalPage('window.electronAPI.athan.getState()');
      assert.equal(state.settings.audio.soundPreset, 'downloaded');
      assert.match(state.settings.audio.downloadedAudioPath, new RegExp(`${id}\\.mp3$`));
      result.inUse = true;
      await evalPage("document.querySelector('[data-athan-settings-panel]').scrollIntoView({ block: 'start' }); true"); await shot('3-in-use');
      await click(`[data-athan-recording="${id}"] [data-athan-recording-delete]`);
      await until(`document.querySelector('[data-athan-recording="${id}"]').dataset.downloaded === 'false'`);
      assert.equal(fs.existsSync(file), false);
      const after = await evalPage('window.electronAPI.athan.getState()');
      assert.equal(after.settings.audio.soundPreset, 'madinah-recorded', 'deleting the one in use falls back to Madinah');
      result.deleted = true;

      // Restore 12-hour so the profile ends in the default.
      await evalPage(`(() => { const s = document.querySelector('[data-athan-time-format]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '12h'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      assert.deepEqual(errors, []);
      result.errors = errors;
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      clearTimeout(hardTimeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      try { win.webContents.invalidate(); fs.writeFileSync(path.join(evidence, `${language}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch {}
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      clearTimeout(hardTimeout);
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
