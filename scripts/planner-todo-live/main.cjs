// KEY-469 live check: the Planner in the Microsoft To Do style — rename, star, steps, My Day, Important, list theme,
// Sort by, the clean-up banner, suggestions, and the keep-on-top small window with a task timer.
// KEY-474: the lists and the edit pane stay at the sides (never stacked, never scrolled away), the lists collapse to a
// rail when the Planner narrows, the edit pane floats at the side when very narrow, and clean-up sits in the edit pane.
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
      // Enough rows that the task list has to scroll (KEY-474 fixed side panes).
      for (let n = 1; n <= 24; n++) await evalPage(`window.electronAPI.planner.save(${JSON.stringify({ ...base, title: `${language === 'ar' ? 'مهمة للتمرير' : 'Scroll filler'} ${n}`, dueDate: null, sortOrder: 100 + n })})`);
      const rtl = language === 'ar';
      const probe = () => evalPage(`(() => {
        const box = sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
        const section = document.querySelector('[data-study-planner]');
        return { width: section.getBoundingClientRect().width, state: section.dataset.plannerLists, sectionScroll: section.scrollTop,
          lists: box('[data-planner-start]'), rail: box('[data-planner-rail]'), main: box('[data-planner-centre]'), details: box('[data-planner-details-pane]'),
          floating: document.querySelector('[data-planner-details-pane]')?.dataset.floating === 'true',
          centreBanner: !!document.querySelector('[data-planner-centre] [data-planner-cleanup]'), detailsBanner: !!document.querySelector('[data-planner-details] [data-planner-cleanup]') };
      })()`);
      const beside = (a, b, label) => { // a is at the inline start of b
        if (rtl) assert.ok(a.left >= b.right - 1, `${label}: ${JSON.stringify([a, b])}`);
        else assert.ok(a.right <= b.left + 1, `${label}: ${JSON.stringify([a, b])}`);
      };

      // 1. The renamed Planner opens.
      result.navLabel = await evalPage(`document.querySelector('[data-nav-item="planner"]').getAttribute('aria-label')`);
      assert.equal(result.navLabel, language === 'ar' ? 'المخطط' : 'Planner');
      await click('[data-nav-item="planner"]');
      await untilPage('!!document.querySelector("[data-study-planner]") && document.querySelectorAll("[data-planner-task]").length >= 3');

      // 2. KEY-474 layout, then clean-up from the missed daily task's edit pane.
      const dailyTask = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.daily);
      await click(`[data-task-id="${dailyTask.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-cleanup]")');
      const wide = await probe();
      result.wide = wide;
      assert.equal(wide.centreBanner, false, 'clean-up is not above the list any more');
      assert.equal(wide.state, wide.width >= 1000 ? 'wide' : 'compact');
      const start = wide.lists || wide.rail;
      beside(start, wide.main, 'lists beside the tasks');
      beside(wide.main, wide.details, 'edit pane beside the tasks');
      assert.ok(Math.abs(start.top - wide.main.top) < 2 && Math.abs(wide.details.top - wide.main.top) < 2, 'all three start on one row');
      // Scrolling the tasks moves neither side pane.
      await evalPage(`document.querySelector('[data-planner-centre]').scrollTop = 99999; true`);
      await pause(200);
      const scrolled = await probe();
      result.scrolledMainBy = await evalPage(`document.querySelector('[data-planner-centre]').scrollTop`);
      assert.ok(result.scrolledMainBy > 100, 'the task list scrolls');
      assert.equal(scrolled.sectionScroll, 0);
      assert.equal(Math.round((scrolled.lists || scrolled.rail).top), Math.round(start.top), 'lists stay put');
      assert.equal(Math.round(scrolled.details.top), Math.round(wide.details.top), 'edit pane stays put');
      await shot('1-cleanup-in-details');
      await evalPage(`document.querySelector('[data-planner-centre]').scrollTop = 0; true`);
      // Narrower: the lists collapse to a rail, the edit pane stays at the side; the menu opens the lists over the tasks.
      win.setContentSize(900, 900); await pause(500);
      const mid = await probe();
      result.mid = mid;
      assert.equal(mid.state, 'compact');
      assert.ok(mid.rail && !mid.lists, 'rail instead of the lists');
      beside(mid.rail, mid.main, 'rail beside the tasks');
      beside(mid.main, mid.details, 'edit pane beside the tasks at 900');
      await click('[data-planner-rail] [data-planner-lists-toggle]');
      await untilPage('document.querySelector("[data-study-planner]").dataset.plannerLists === "flyout" && !!document.querySelector("[data-planner-start]")');
      await shot('1b-lists-flyout');
      await click('[data-planner-flyout-backdrop]');
      await untilPage('!document.querySelector("[data-planner-start]")');
      // Very narrow: the edit pane floats at the inline-end side over the tasks, never below them.
      win.setContentSize(560, 900); await pause(500);
      const narrowLayout = await probe();
      result.narrow = narrowLayout;
      assert.equal(narrowLayout.floating, true);
      assert.ok(Math.abs(narrowLayout.details.top - narrowLayout.main.top) < 2, 'edit pane is not pushed below');
      if (rtl) assert.ok(narrowLayout.details.left <= narrowLayout.main.left + 1); else assert.ok(narrowLayout.details.right >= narrowLayout.main.right - 1);
      await shot('1c-narrow-floating');
      win.setContentSize(1280, 900); await pause(500);
      // The wide state comes back by itself.
      assert.equal((await probe()).state, wide.state);
      await click('[data-planner-details] [data-planner-cleanup-skip]');
      await untilPage('!document.querySelector("[data-planner-cleanup]")');
      const skipped = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.daily);
      assert.equal(skipped.dueDate, today);
      result.cleanup = true;
      await click('[data-planner-details] button');
      await untilPage('!document.querySelector("[data-planner-details]")');

      // 3. Star from the row; the Important list shows it.
      await click(`[data-task-id="${main.id}"] [data-planner-star]`);
      await untilPage(`document.querySelector('[data-task-id="${main.id}"] [data-planner-star]').getAttribute('aria-pressed') === 'true'`);
      await click('[data-planner-important]');
      await untilPage(`!!document.querySelector('[data-task-id="${main.id}"]') && document.querySelectorAll('[data-planner-task]').length === 1`);
      result.important = true;

      // 4. Details: steps, My Day, and edit-pane menus (KEY-475) at 1280, 900 and 560 px.
      await click(`[data-task-id="${main.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-add-step]")');
      const checkDetailsMenus = async width => {
        win.setContentSize(width, 900);
        await pause(450);
        for (const menuSel of ['[data-planner-list-menu]', '[data-planner-repeat-menu]']) {
          await click(`[data-planner-details] ${menuSel} summary`);
          await untilPage(`!!document.querySelector('[data-planner-details] ${menuSel}[open] [role="group"]')`);
          await pause(100);
          const box = await evalPage(`(() => {
            const panel = document.querySelector('[data-planner-details] ${menuSel}[open] [role="group"]');
            const r = panel.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, vw: window.innerWidth, vh: window.innerHeight, hitInside: !!hit && panel.contains(hit) };
          })()`);
          assert.ok(box.width > 100 && box.height > 40, `${menuSel} at ${width}: ${JSON.stringify(box)}`);
          assert.ok(box.left >= 0 && box.top >= 0 && box.right <= box.vw && box.bottom <= box.vh, `${menuSel} inside window at ${width}: ${JSON.stringify(box)}`);
          assert.equal(box.hitInside, true, `${menuSel} on top at ${width}: ${JSON.stringify(box)}`);
        }
        await evalPage("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
        await untilPage('!document.querySelector("[data-planner-details] details[open]")');
      };
      for (const width of [1280, 900, 560]) await checkDetailsMenus(width);
      win.setContentSize(1280, 900);
      await pause(300);
      await click('[data-planner-details] [data-planner-list-menu] summary');
      await untilPage(`!!document.querySelector('[data-planner-details] [data-planner-list-menu][open] [data-planner-list="${list.id}"]')`);
      await shot('2a-details-list-menu');
      await click(`[data-planner-details] [data-planner-list="${list.id}"]`);
      await click('[data-planner-details] [data-planner-repeat-menu] summary');
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-repeat-menu][open] [data-planner-repeat=weekly]")');
      await click('[data-planner-details] [data-planner-repeat="weekly"]');
      for (const step of [titles.step1, titles.step2]) {
        await setValue('[data-planner-add-step]', step);
        await evalPage(`document.querySelector('[data-planner-add-step]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`);
        await pause(150);
      }
      await untilPage('document.querySelectorAll("[data-planner-step]").length === 2');
      await evalPage(`document.querySelector('[data-planner-step] input[type=checkbox]').click(); true`);
      await click('[data-planner-detail-my-day]');
      await click('[data-planner-detail-save]');
      await until(async () => { const t = (await evalPage('window.electronAPI.planner.list()')).find(task => task.id === main.id); return t && t.steps.length === 2 && t.myDay === today && t.important && t.listId === list.id && t.recurrence?.kind === 'weekly'; }, 10000, 'saved details');
      await shot('2-details');
      result.details = true;
      result.detailsMenus = true;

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
