// KEY-466 live check: a calendar task opens in place (no planner tab), can be edited and saved; Hijri special days show.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');

const language = process.env.BAGLIB_CALTASK_MODE || 'en';
const profile = process.env.BAGLIB_CALTASK_PROFILE;
const evidence = process.env.BAGLIB_CALTASK_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_CALTASK_PROFILE or BAGLIB_CALTASK_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`calendar-task hard timeout (${language})`); process.exit(1); }, 150_000);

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
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 250)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      const shot = async name => { win.webContents.invalidate(); await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!window.electronAPI.planner && !!document.querySelector('[data-nav-item="dashboard"]')`);
      await new Promise(r => setTimeout(r, 1500));
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

      // A task due today, created through the real planner API.
      const today = await evalPage("(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()");
      const title = language === 'ar' ? 'مراجعة باب بدء الوحي' : 'Review the chapter on the start of revelation';
      const task = await evalPage(`window.electronAPI.planner.save({ title: ${JSON.stringify(title)}, description: '', status: 'open', startDate: null, dueDate: ${JSON.stringify(today)}, priority: 0, sortOrder: 0, references: [], listId: 'tasks', subject: '', reminderAt: null, recurrence: null })`);
      result.taskId = task.id;
      // The planner announces changes like this; the calendar reloads on it (KEY-466).
      await evalPage("window.dispatchEvent(new Event('baglib:planner-changed')); true");

      await evalPage(`document.querySelector('[data-nav-item="dashboard"]').click(); true`);
      await until(`!!document.querySelector('[data-calendar-day="${today}"]')`, 30_000);
      await evalPage(`document.querySelector('[data-calendar-day="${today}"]').click(); true`);
      await until(`!!document.querySelector('[data-calendar-task="${task.id}"]')`);
      const viewBefore = await evalPage('document.querySelectorAll(\'[data-tab-id], [role="tab"]\').length');

      // Clicking the task opens the editor in place.
      await evalPage(`document.querySelector('[data-calendar-task="${task.id}"]').click(); true`);
      await until(`document.querySelector('[data-calendar-task-dialog]')?.open === true && !!document.querySelector('[data-calendar-task-dialog] [data-planner-detail-title]')`);
      assert.equal(await evalPage("document.querySelector('[data-calendar-task-dialog] [data-planner-detail-title]').value"), title);
      assert.equal(await evalPage('!!document.querySelector(\'[data-dashboard-module="calendar"]\')'), true, 'still on the dashboard');
      assert.equal(await evalPage('document.querySelectorAll(\'[data-tab-id], [role="tab"]\').length'), viewBefore, 'no new tab opened');
      await shot('1-task-open');

      // Edit and save in place.
      const edited = `${title} ✓`;
      await evalPage(`(() => { const input = document.querySelector('[data-calendar-task-dialog] [data-planner-detail-title]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(edited)}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await evalPage("document.querySelector('[data-calendar-task-dialog] [data-planner-detail-save]').click(); true");
      await until(`(document.querySelector('[data-calendar-task="${task.id}"]')?.textContent || '').includes(${JSON.stringify(edited)})`);
      const stored = (await evalPage('window.electronAPI.planner.list()')).find(item => item.id === task.id);
      assert.equal(stored.title, edited);
      result.saved = true;
      await evalPage("document.querySelector('[data-calendar-task-dialog] button[aria-label]').click(); true");
      await until("document.querySelector('[data-calendar-task-dialog]')?.open === false");

      // Hijri special days are marked; pick the first marked day this month and read its label.
      const marked = await evalPage("[...document.querySelectorAll('[data-hijri-special]')].map(el => ({ date: el.dataset.calendarDay, ids: el.dataset.hijriSpecial, title: el.title }))");
      result.marked = marked;
      assert.ok(marked.length >= 1, 'at least one special day this month (the white days come every month but Ramadan)');
      await evalPage(`document.querySelector('[data-calendar-day="${marked[0].date}"]').click(); true`);
      await until("!!document.querySelector('[data-calendar-special-days] li')");
      result.inspectorLabel = await evalPage("document.querySelector('[data-calendar-special-days] li').textContent.trim()");
      assert.ok(language === 'ar' ? /[؀-ۿ]/.test(result.inspectorLabel) : /White Days/.test(result.inspectorLabel), result.inspectorLabel);
      await evalPage("document.querySelector('[data-dashboard-module=\"calendar\"]').scrollIntoView({ block: 'start' }); true");
      await shot('2-special-days');

      await evalPage(`window.electronAPI.planner.remove(${JSON.stringify(task.id)}, ${JSON.stringify(stored.updatedAt)})`);
      assert.deepEqual(errors, []);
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
