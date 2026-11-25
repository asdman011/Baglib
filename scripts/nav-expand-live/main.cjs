// KEY-463 live check: expanding the sidebar in a narrow window shows the full labelled menu, with nothing clipped.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_NAVX_MODE || 'en';
const profile = process.env.BAGLIB_NAVX_PROFILE;
const evidence = process.env.BAGLIB_NAVX_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_NAVX_PROFILE or BAGLIB_NAVX_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`nav-expand hard timeout (${language})`); process.exit(1); }, 120_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language, widths: {} };
    try {
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 250)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      await until('!!window.electronAPI && !!document.querySelector("footer")');
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-testid="expand-sidebar-btn"]')`);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

      for (const width of [900, 1000, 1280]) {
        win.setContentSize(width, 820);
        await new Promise(r => setTimeout(r, 500));
        if (await evalPage("document.querySelector('aside[data-sidebar-collapsed]').dataset.sidebarCollapsed === 'true'")) {
          await evalPage("document.querySelector('[data-testid=\"expand-sidebar-btn\"]').click(); true");
        }
        await until("document.querySelector('aside[data-sidebar-collapsed]').dataset.sidebarCollapsed === 'false'");
        // Let the 200 ms width transition finish (or time out, and the assertion below reports the width).
        await until("document.querySelector('aside[data-sidebar-collapsed]').getBoundingClientRect().width >= 220", 3000).catch(() => {});
        await new Promise(r => setTimeout(r, 200));
        const check = await evalPage(`(() => {
          const aside = document.querySelector('aside[data-sidebar-collapsed]');
          const clipped = [...aside.querySelectorAll('h2, [data-nav-item] > span > span.truncate')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent.trim());
          const labels = [...aside.querySelectorAll('[data-nav-item] > span')].filter(el => el.getClientRects().length > 0).length;
          const overflow = aside.scrollWidth > aside.clientWidth + 1;
          return { width: Math.round(aside.getBoundingClientRect().width), labels, clipped, overflow, collapseVisible: !!document.querySelector('[data-testid="collapse-sidebar-btn"]')?.getClientRects().length };
        })()`);
        result.widths[width] = check;
        assert.ok(check.width >= 220, `menu is full width at ${width}px (${check.width})`);
        assert.ok(check.labels >= 10, `labels visible at ${width}px`);
        assert.deepEqual(check.clipped, [], `nothing clipped at ${width}px`);
        assert.equal(check.overflow, false, `no overflow at ${width}px`);
        assert.equal(check.collapseVisible, true, `collapse button visible at ${width}px`);
        win.webContents.invalidate();
        await new Promise(r => setTimeout(r, 250));
        fs.writeFileSync(path.join(evidence, `${language}-expanded-${width}.png`), (await win.webContents.capturePage()).toPNG());
        // Collapse again with the visible button, so each width starts collapsed.
        await evalPage("document.querySelector('[data-testid=\"collapse-sidebar-btn\"]').click(); true");
        await until("document.querySelector('aside[data-sidebar-collapsed]').dataset.sidebarCollapsed === 'true'");
      }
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
