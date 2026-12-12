// KEY-476 live check: open 3 tabs, group them, close the group, press Ctrl+Shift+T, assert 3 tabs in 1 group with same name & colour.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_TGR_MODE || 'en';
const profile = process.env.BAGLIB_TGR_PROFILE;
const evidence = process.env.BAGLIB_TGR_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_TGR_PROFILE or BAGLIB_TGR_EVIDENCE'); process.exit(1); }
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`tab-group-reopen hard timeout (${language})`); process.exit(1); }, 120_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration/iu.test(message)) errors.push(message); });
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      const pause = ms => new Promise(r => setTimeout(r, ms));

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 820);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-tab-new]')`);
      await pause(1500);
      await evalPage("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

      // 1. Open 3 new tabs (so 4 total: Home + 3 tabs).
      for (let i = 0; i < 3; i++) {
        await evalPage(`document.querySelector('[data-tab-new]').click(); true`);
        await pause(120);
      }
      await until(`document.querySelectorAll('[data-tab-id]').length === 4`);

      // 2. Select tabs 1..3 (the 3 new tabs) and group them.
      await evalPage(`document.querySelectorAll('[data-tab-id]')[1].click(); true`);
      await pause(150);
      await evalPage(`document.querySelectorAll('[data-tab-id]')[3].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true })); true`);
      await pause(150);
      await evalPage(`(() => {
        const t = document.querySelectorAll('[data-tab-id]')[3];
        const r = t.getBoundingClientRect();
        t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 }));
        return true;
      })()`);
      await until(`!!document.querySelector('[data-menu-action="add-to-group"]')`);
      await evalPage(`document.querySelector('[data-menu-action="add-to-group"]').click(); true`);
      await until(`!!document.querySelector('[data-menu-action="new-group"]')`);
      await evalPage(`document.querySelector('[data-menu-action="new-group"]').click(); true`);
      await until(`!!document.querySelector('[data-group-dialog]')`);

      const groupName = language === 'ar' ? 'مجموعة الفقه' : 'Fiqh Research';
      await evalPage(`(() => {
        const input = document.querySelector('[data-group-name-input]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(groupName)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('[data-group-color-pick="green"]').click();
        return true;
      })()`);
      await pause(100);
      await evalPage(`document.querySelector('[data-group-submit]').click(); true`);
      await until(`document.querySelectorAll('[data-group-id]').length === 1`);
      const before = await evalPage(`(() => {
        const g = document.querySelector('[data-group-id]');
        return { id: g.dataset.groupId, color: g.dataset.groupColor, name: g.textContent.trim(), tabCount: document.querySelectorAll('[data-tab-id]').length };
      })()`);
      result.before = before;
      assert.equal(before.color, 'green');
      assert.ok(before.name.includes(groupName), `group name ${before.name}`);

      // 3. Close the whole group via the group context menu.
      await evalPage(`(() => {
        const g = document.querySelector('[data-group-id]');
        const r = g.getBoundingClientRect();
        g.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 }));
        return true;
      })()`);
      await until(`!!document.querySelector('[data-menu-action="group-close"]')`);
      await evalPage(`document.querySelector('[data-menu-action="group-close"]').click(); true`);
      await until(`document.querySelectorAll('[data-group-id]').length === 0 && document.querySelectorAll('[data-tab-id]').length === 1`);
      result.closedGroup = true;

      // 4. Press Ctrl+Shift+T.
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers: ['control', 'shift'] });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'T', modifiers: ['control', 'shift'] });
      await until(`document.querySelectorAll('[data-group-id]').length === 1 && document.querySelectorAll('[data-tab-id]').length === 4`);

      // 5. Assert 3 tabs in 1 group with same name and colour.
      const after = await evalPage(`(() => {
        const g = document.querySelector('[data-group-id]');
        return { id: g.dataset.groupId, color: g.dataset.groupColor, name: g.textContent.trim(), tabCount: document.querySelectorAll('[data-tab-id]').length, groupCount: document.querySelectorAll('[data-group-id]').length };
      })()`);
      result.after = after;
      assert.equal(after.groupCount, 1);
      assert.equal(after.tabCount, 4);
      assert.equal(after.color, 'green');
      assert.ok(after.name.includes(groupName), `restored group name ${after.name}`);
      assert.deepEqual(errors, []);

      win.webContents.invalidate(); await pause(250);
      fs.writeFileSync(path.join(evidence, `${language}-group-reopened.png`), (await win.webContents.capturePage()).toPNG());
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      clearTimeout(hardTimeout); app.exit(0);
    } catch (error) {
      console.error(error);
      try { win.webContents.invalidate(); fs.writeFileSync(path.join(evidence, `${language}-failure.png`), (await win.webContents.capturePage()).toPNG()); } catch {}
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      clearTimeout(hardTimeout); app.exit(1);
    }
  })();
});
require(path.resolve('dist/main/index.js'));
