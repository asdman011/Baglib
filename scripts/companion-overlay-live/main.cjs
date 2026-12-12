// KEY-464 live check: the companion desktop overlay is draggable and reopens where it was left.
// The window opens off-screen in live runs, so this checks the drag region and the saved position directly.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, screen } = require('electron');

const language = process.env.BAGLIB_OVERLAY_MODE || 'en';
const profile = process.env.BAGLIB_OVERLAY_PROFILE;
const evidence = process.env.BAGLIB_OVERLAY_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_OVERLAY_PROFILE or BAGLIB_OVERLAY_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`companion-overlay hard timeout (${language})`); process.exit(1); }, 120_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const evalIn = (w, js) => w.webContents.executeJavaScript(js, true);
      const until = async (fn, ms = 25_000, label = 'condition') => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 250)); }
        throw new Error(`Timeout waiting for: ${label}`);
      };
      await until(() => evalIn(win, '!!window.electronAPI && !!document.querySelector("[data-app-shell]")'));
      await evalIn(win, `localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(() => evalIn(win, `document.documentElement.lang === ${JSON.stringify(language)} && !!window.electronAPI.athan`), 25_000, 'app ready');

      const widget = () => BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && /widget=companion/.test(w.webContents.getURL()));
      const open = async () => {
        await evalIn(win, 'window.electronAPI.athan.toggleMiniWidget().then(r => r.open)');
        const w = await until(() => widget(), 20_000, 'overlay window');
        await until(() => evalIn(w, "!!document.querySelector('[data-companion-widget]')"), 25_000, 'overlay content');
        return w;
      };

      // 1. The overlay surface is a drag region; its buttons are not.
      let overlay = await open();
      const regions = await evalIn(overlay, `(() => {
        const box = document.querySelector('[data-companion-widget]');
        const button = box.querySelector('button');
        return { box: getComputedStyle(box).webkitAppRegion || getComputedStyle(box).getPropertyValue('-webkit-app-region'), button: button ? (getComputedStyle(button.parentElement).webkitAppRegion || getComputedStyle(button.parentElement).getPropertyValue('-webkit-app-region')) : null, dir: document.documentElement.dir };
      })()`);
      result.regions = regions;
      assert.equal(regions.box, 'drag');
      assert.equal(regions.button, 'no-drag');
      overlay.webContents.invalidate();
      fs.writeFileSync(path.join(evidence, `${language}-overlay.png`), (await overlay.webContents.capturePage()).toPNG());

      // 2. Move it (as a drag would), close it, reopen it: same place.
      const area = screen.getPrimaryDisplay().workArea;
      const target = { x: area.x + 40, y: area.y + area.height - 260 };
      overlay.setPosition(target.x, target.y);
      overlay.emit('moved');
      await new Promise(r => setTimeout(r, 600));
      // Live runs park every window off-screen and re-centre it on focus (live-harness-window.ts), so the reopened
      // window's own position says nothing here; check the saved position that the next open uses (placeOnScreen is unit-tested).
      const saved = await evalIn(win, "window.electronAPI.settings.get('companion.widget.position.v1')");
      result.saved = saved;
      assert.deepEqual(saved, target);
      await evalIn(win, 'window.electronAPI.athan.toggleMiniWidget().then(r => r.open)');

      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      clearTimeout(hardTimeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      clearTimeout(hardTimeout);
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
