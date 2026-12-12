// KEY-468 live check with real mouse input: dragging a tab slides the others aside (browser-style) and dropping a tab
// on the middle of another creates a "New group" / "مجموعة جديدة".
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_TABDRAG_MODE || 'en';
const profile = process.env.BAGLIB_TABDRAG_PROFILE;
const evidence = process.env.BAGLIB_TABDRAG_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_TABDRAG_PROFILE or BAGLIB_TABDRAG_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`tab-drag hard timeout (${language})`); process.exit(1); }, 150_000);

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
      const pause = ms => new Promise(r => setTimeout(r, ms));
      const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
      const rects = () => evalPage(`[...document.querySelectorAll('[data-workspace-tabbar] [data-tab-id]')].map(el => { const r = el.getBoundingClientRect(); return { id: el.dataset.tabId, left: r.left, width: r.width, top: r.top, height: r.height, transform: el.style.transform }; })`);
      const shot = async name => { win.webContents.invalidate(); await pause(200); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 820);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-tab-new]') && !!document.querySelector('[data-nav-item="dashboard"]')`);
      await pause(1500);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

      // Three tabs: the first one plus two new ones, each pointed at a different view.
      for (const view of ['library', 'planner']) {
        await evalPage("document.querySelector('[data-tab-new]').click(); true");
        await pause(400);
        await evalPage(`document.querySelector('[data-nav-item="${view}"]')?.click(); true`);
        await pause(600);
      }
      await until("document.querySelectorAll('[data-workspace-tabbar] [data-tab-id]').length === 3");
      let tabs = await rects();
      const ids = tabs.map(t => t.id);
      result.before = ids;

      // 1. Drag the first tab (in reading order) towards the end, slowly, past the others' edges.
      const sorted = [...tabs].sort((a, b) => language === 'ar' ? b.left - a.left : a.left - b.left);
      const [first, second, third] = sorted;
      const y = first.top + first.height / 2;
      const towardsEnd = language === 'ar' ? -1 : 1;
      const startX = first.left + first.width / 2;
      // Land past the third tab's far edge (outside its middle half), so it reorders rather than groups.
      const endX = language === 'ar' ? third.left + third.width * 0.1 : third.left + third.width * 0.9;
      mouse('mouseDown', startX, y);
      for (let step = 1; step <= 12; step++) { mouse('mouseMove', startX + (endX - startX) * step / 12, y); await pause(30); }
      await pause(250);
      tabs = await rects();
      const mid = Object.fromEntries(tabs.map(t => [t.id, t.transform]));
      result.midDrag = mid;
      assert.match(mid[first.id], /^translateX\(-?\d+(\.\d+)?px\)$/, 'the dragged tab follows the pointer');
      assert.notEqual(mid[second.id], 'translateX(0px)', 'a passed tab slid aside');
      assert.equal(Math.sign(parseFloat(mid[second.id].replace(/[^-\d.]/g, ''))), -towardsEnd, 'it slid towards the start');
      await shot('1-dragging');
      mouse('mouseUp', endX, y);
      await pause(500);
      const afterOrder = await evalPage(`[...document.querySelectorAll('[data-workspace-tabbar] [data-tab-id]')].map(el => el.dataset.tabId)`);
      result.afterReorder = afterOrder;
      assert.equal(afterOrder[afterOrder.length - 1], first.id, 'the dragged tab landed last');
      assert.equal(await evalPage("[...document.querySelectorAll('[data-workspace-tabbar] [data-tab-id]')].every(el => !el.style.transform)"), true, 'no slide left over');

      // 2. Drop the (new) first tab on the middle of the (new) last tab: a group is created with the default name.
      tabs = await rects();
      const ordered = [...tabs].sort((a, b) => language === 'ar' ? b.left - a.left : a.left - b.left);
      const dragged = ordered[0];
      const target = ordered[2];
      const sx = dragged.left + dragged.width / 2;
      const tx = target.left + target.width / 2;
      mouse('mouseDown', sx, y);
      for (let step = 1; step <= 12; step++) { mouse('mouseMove', sx + (tx - sx) * step / 12, y); await pause(30); }
      await pause(250);
      assert.equal(await evalPage(`!!document.querySelector('[data-tab-id="${target.id}"][data-merge-target]')`), true, 'the target tab is highlighted');
      await shot('2-group-target');
      mouse('mouseUp', tx, y);
      await until("!!document.querySelector('[data-workspace-tabbar] [data-group-id]')");
      const groupName = await evalPage("document.querySelector('[data-workspace-tabbar] [data-group-id]').textContent.trim()");
      result.groupName = groupName;
      assert.equal(groupName, language === 'ar' ? 'مجموعة جديدة' : 'New group');
      await shot('3-grouped');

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
