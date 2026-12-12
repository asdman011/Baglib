// KEY-473 live check: the back/forward arrows sit in the tab row (left in English, right in Arabic); no extra row.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_ARROWS_MODE || 'en';
const profile = process.env.BAGLIB_ARROWS_PROFILE;
const evidence = process.env.BAGLIB_ARROWS_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_ARROWS_PROFILE or BAGLIB_ARROWS_EVIDENCE'); process.exit(1); }
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`tab-arrows hard timeout (${language})`); process.exit(1); }, 120_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 820);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-workspace-tab-row] [data-tab-history-strip]')`);
      await new Promise(r => setTimeout(r, 1500));
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      // Go somewhere so Back has something to do.
      await evalPage(`document.querySelector('[data-nav-item="library"]').click(); true`);
      await new Promise(r => setTimeout(r, 800));
      const layout = await evalPage(`(() => {
        const row = document.querySelector('[data-workspace-tab-row]').getBoundingClientRect();
        const strip = document.querySelector('[data-tab-history-strip]').getBoundingClientRect();
        const tabs = document.querySelector('[data-workspace-tabbar]').getBoundingClientRect();
        return { rowTop: row.top, rowBottom: row.bottom, stripTop: strip.top, stripLeft: strip.left, stripRight: strip.right, tabsLeft: tabs.left, tabsRight: tabs.right, rows: document.querySelectorAll('[data-workspace-history-row]').length, readerTop: getComputedStyle(document.querySelector('[data-workspace-tab-row]').parentElement).getPropertyValue('--workspace-reader-top') };
      })()`);
      result.layout = layout;
      assert.ok(layout.stripTop >= layout.rowTop && layout.stripTop < layout.rowBottom, 'arrows are inside the tab row');
      if (language === 'ar') assert.ok(layout.stripLeft >= layout.tabsRight - 2, 'Arabic: arrows to the right of the tabs');
      else assert.ok(layout.stripRight <= layout.tabsLeft + 2, 'English: arrows to the left of the tabs');
      // Back works from the new place.
      await evalPage(`document.querySelector('[data-tab-history-strip] button').click(); true`);
      await until(`!!document.querySelector('[data-dashboard-module]')`, 10000);
      result.backWorks = true;
      win.webContents.invalidate(); await new Promise(r => setTimeout(r, 250));
      fs.writeFileSync(path.join(evidence, `${language}-tab-row.png`), (await win.webContents.capturePage()).toPNG());
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      clearTimeout(hardTimeout); app.exit(0);
    } catch (error) {
      console.error(error);
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      clearTimeout(hardTimeout); app.exit(1);
    }
  })();
});
require(path.resolve('dist/main/index.js'));
