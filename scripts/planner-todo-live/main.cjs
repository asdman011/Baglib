// KEY-469 live check: the Planner in the Microsoft To Do style — rename, star, steps, My Day, Important, list theme,
// Sort by, the clean-up banner, suggestions, and the keep-on-top small window with a task timer.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

const language = process.env.BAGLIB_PTODO_MODE || 'en';
const profile = process.env.BAGLIB_PTODO_PROFILE;
const evidence = process.env.BAGLIB_PTODO_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_PTODO_PROFILE or BAGLIB_PTODO_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
const hardTimeout = setTimeout(() => { console.error(`planner-todo hard timeout (${language})`); process.exit(1); }, 170_000);

let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration/iu.test(message)) errors.push(message); });
      const evalIn = (w, js) => w.webContents.executeJavaScript(js, true);
      const evalPage = js => evalIn(win, js);
      const until = async (fn, ms = 25_000, label = 'condition') => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for: ${label}`);
      };
      const untilPage = (expr, ms) => until(() => evalPage(expr), ms, expr);
      const pause = ms => new Promise(r => setTimeout(r, ms));
      const click = sel => evalPage(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('missing ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
      const setValue = (sel, value) => evalPage(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
      const today = await (async () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
      const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const base = { description: '', status: 'open', startDate: null, priority: 0, sortOrder: 0, references: [], listId: 'tasks', subject: '', reminderAt: null };

      await untilPage('!!window.electronAPI && !!document.querySelector("footer")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await untilPage(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="planner"]')`);
      await pause(1500);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

      // Seed: a task for the details pane, a missed daily task (clean-up), an overdue one (suggestion), a themed list.
      const titles = language === 'ar'
        ? { main: 'حفظ الأربعين النووية', daily: 'ورد يومي', late: 'مراجعة متن الآجرومية', step1: 'الحديث الأول', step2: 'الحديث الثاني', list: 'القرآن' }
        : { main: 'Memorise the Forty Hadith', daily: 'Daily wird', late: 'Review the Ajurrumiyyah', step1: 'Hadith one', step2: 'Hadith two', list: 'Quran' };
      const main = await evalPage(`window.electronAPI.planner.save(${JSON.stringify({ ...base, title: titles.main, dueDate: null })})`);
      await evalPage(`window.electronAPI.planner.save(${JSON.stringify({ ...base, title: titles.daily, dueDate: daysAgo(3), recurrence: { kind: 'daily' } })})`);
      await evalPage(`window.electronAPI.planner.save(${JSON.stringify({ ...base, title: titles.late, dueDate: daysAgo(2) })})`);
      const list = await evalPage(`window.electronAPI.planner.saveList(${JSON.stringify({ name: titles.list, icon: null, groupName: null, sortOrder: 1 })})`);

      // 1. The renamed Planner opens.
      result.navLabel = await evalPage(`document.querySelector('[data-nav-item="planner"]').getAttribute('aria-label')`);
      assert.equal(result.navLabel, language === 'ar' ? 'المخطط' : 'Planner');
      await click('[data-nav-item="planner"]');
      await untilPage('!!document.querySelector("[data-study-planner]") && document.querySelectorAll("[data-planner-task]").length >= 3');

      // 2. Clean up incomplete tasks: the banner shows for the missed daily task and skips it to today.
      await untilPage('!!document.querySelector("[data-planner-cleanup]")');
      await shot('1-cleanup');
      await click('[data-planner-cleanup-skip]');
      await untilPage('!document.querySelector("[data-planner-cleanup]")');
      const skipped = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.daily);
      assert.equal(skipped.dueDate, today);
      result.cleanup = true;

      // 3. Star from the row; the Important list shows it.
      await click(`[data-task-id="${main.id}"] [data-planner-star]`);
      await untilPage(`document.querySelector('[data-task-id="${main.id}"] [data-planner-star]').getAttribute('aria-pressed') === 'true'`);
      await click('[data-planner-important]');
      await untilPage(`!!document.querySelector('[data-task-id="${main.id}"]') && document.querySelectorAll('[data-planner-task]').length === 1`);
      result.important = true;

      // 4. Details: steps and My Day, saved.
      await click(`[data-task-id="${main.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-add-step]")');
      for (const step of [titles.step1, titles.step2]) {
        await setValue('[data-planner-add-step]', step);
        await evalPage(`document.querySelector('[data-planner-add-step]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`);
        await pause(150);
      }
      await untilPage('document.querySelectorAll("[data-planner-step]").length === 2');
      await evalPage(`document.querySelector('[data-planner-step] input[type=checkbox]').click(); true`);
      await click('[data-planner-detail-my-day]');
      await click('[data-planner-detail-save]');
      await until(async () => { const t = (await evalPage('window.electronAPI.planner.list()')).find(task => task.id === main.id); return t && t.steps.length === 2 && t.myDay === today && t.important; }, 10000, 'saved details');
      await shot('2-details');
      result.details = true;

      // 5. My Day lists it; suggestions offer the overdue task, and adding it puts it in My Day.
      await click('[data-planner-my-day]');
      await untilPage(`!!document.querySelector('[data-task-id="${main.id}"]')`);
      await click('[data-planner-suggestions-open]');
      const lateTask = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.late);
      await untilPage(`!!document.querySelector('[data-planner-suggestion="${lateTask.id}"]')`);
      await shot('3-my-day-suggestions');
      await evalPage(`document.querySelector('[data-planner-suggestion="${lateTask.id}"] button').click(); true`);
      await untilPage(`!!document.querySelector('[data-task-id="${lateTask.id}"]')`);
      result.suggestions = true;

      // 6. A list theme and Sort by.
      await click(`[data-planner-list-id="${list.id}"]`);
      await click('[data-planner-list-menu]');
      await untilPage('!!document.querySelector("[data-planner-theme-option=forest]")');
      await click('[data-planner-theme-option=forest]');
      await untilPage('document.querySelector("[data-planner-header]").dataset.plannerTheme === "forest"');
      await click('[data-planner-list-menu]');
      await click('[data-planner-sort=alpha]');
      result.sortSaved = (await evalPage("window.electronAPI.settings.get('planner.sort.v1')"))[list.id];
      assert.equal(result.sortSaved, 'alpha');
      await shot('4-theme');

      // 7. The keep-on-top small window: tasks, then a timer on a task that records study time.
      await click('[data-planner-mini-open]');
      const mini = await until(() => BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && /widget=planner/.test(w.webContents.getURL())), 20000, 'mini window');
      result.miniOnTop = mini.isAlwaysOnTop();
      assert.equal(result.miniOnTop, true);
      await until(() => evalIn(mini, `document.querySelectorAll('[data-planner-mini-task]').length >= 2`), 25000, 'mini tasks');
      await evalIn(mini, `document.querySelector('[data-planner-mini-tab="timer"]').click(); true`);
      await until(() => evalIn(mini, `!!document.querySelector('[data-planner-mini-timer] select')`));
      await evalIn(mini, `(() => { const s = document.querySelector('[data-planner-mini-timer] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(main.id)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await evalIn(mini, `document.querySelector('[data-planner-timer-start]').click(); true`);
      await pause(2600);
      result.clock = await evalIn(mini, `document.querySelector('[data-planner-mini-clock]').textContent`);
      mini.webContents.invalidate(); await pause(200);
      fs.writeFileSync(path.join(evidence, `${language}-5-mini-timer.png`), (await mini.webContents.capturePage()).toPNG());
      await evalIn(mini, `document.querySelector('[data-planner-timer-stop]').click(); true`);
      await until(() => evalIn(mini, `!!document.querySelector('[data-planner-timer-message]')`), 10000, 'timer saved');
      const totals = await evalPage('window.electronAPI.planner.timeTotals()');
      result.loggedSeconds = totals[main.id];
      assert.ok(result.loggedSeconds >= 2, `logged ${result.loggedSeconds}s`);
      await evalPage('window.electronAPI.planner.toggleMiniWindow()');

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
