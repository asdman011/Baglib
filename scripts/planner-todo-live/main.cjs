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

      await untilPage('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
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
      const promoTask = await evalPage(`window.electronAPI.planner.save(${JSON.stringify({
        ...base,
        title: language === 'ar' ? 'مهمة بخطوة' : 'Task with step',
        listId: list.id,
        dueDate: null,
        reminderAt: `${today}T19:00`,
        steps: [{ id: 'step-promote-1', title: language === 'ar' ? 'خطوة للترقية' : 'Promoted step task', done: false }],
      })})`);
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

      // 2. KEY-478 layout: wide at 900 (lists stay visible even with details open; details float at 900),
      // lists hidden below 790 behind ☰ (no icon rail), clean-up directly under Reminder/Due/Repeat + toast.
      const dailyTask = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.daily);
      await click(`[data-task-id="${dailyTask.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-cleanup]")');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-cleanup-close]")'), false, 'no close button on clean-up card');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-detail-save]")'), false, 'no Save button in details');
      const wide = await probe();
      result.wide = wide;
      assert.equal(wide.centreBanner, false, 'clean-up is not above the list any more');
      assert.equal(wide.state, 'wide');
      assert.ok(Math.abs(wide.details.width - 340) <= 6, `details width ~340: ${wide.details.width}`);
      beside(wide.lists, wide.main, 'lists beside the tasks');
      beside(wide.main, wide.details, 'edit pane beside the tasks');
      assert.ok(Math.abs(wide.lists.top - wide.main.top) < 2 && Math.abs(wide.details.top - wide.main.top) < 2, 'all three start on one row');
      // Scrolling the tasks moves neither side pane.
      await evalPage(`document.querySelector('[data-planner-centre]').scrollTop = 99999; true`);
      await pause(200);
      const scrolled = await probe();
      result.scrolledMainBy = await evalPage(`document.querySelector('[data-planner-centre]').scrollTop`);
      assert.ok(result.scrolledMainBy > 100, 'the task list scrolls');
      assert.equal(scrolled.sectionScroll, 0);
      assert.equal(Math.round(scrolled.lists.top), Math.round(wide.lists.top), 'lists stay put');
      assert.equal(Math.round(scrolled.details.top), Math.round(wide.details.top), 'edit pane stays put');
      await shot('1-cleanup-in-details');
      await evalPage(`document.querySelector('[data-planner-centre]').scrollTop = 0; true`);

      // At 900 px: lists stay visible (not collapsed early), edit pane floats over dimmed tasks, outside click closes it.
      win.setContentSize(900, 900); await pause(500);
      const at900 = await probe();
      result.at900 = at900;
      assert.equal(at900.state, 'wide', 'lists do not collapse at 900 even with details open');
      assert.equal(at900.floating, true, 'details pane floats at 900');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-details-backdrop]")'), true, 'dimmed backdrop behind floating details');
      await shot('1b-floating-900');
      await click('[data-planner-details-backdrop]');
      await untilPage('!document.querySelector("[data-planner-details]")');

      // Reopen and test Escape -> closes details and focuses quick-add.
      await click(`[data-task-id="${dailyTask.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details]")');
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      await untilPage('!document.querySelector("[data-planner-details]") && document.activeElement === document.querySelector("[data-planner-quick-title]")');
      result.escapeFocusQuickAdd = true;

      // Below 790 px (740 px): lists hide completely (no rail), ☰ above list title opens overlay.
      win.setContentSize(740, 900); await pause(500);
      const at740 = await probe();
      result.at740 = at740;
      assert.equal(at740.state, 'compact');
      assert.equal(at740.rail, null, 'no icon rail');
      assert.equal(at740.lists, null, 'lists hidden below 790');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-centre] [data-planner-lists-toggle]")'), true, 'hamburger above list title');
      await click('[data-planner-centre] [data-planner-lists-toggle]');
      await untilPage('document.querySelector("[data-study-planner]").dataset.plannerLists === "flyout" && !!document.querySelector("[data-planner-start]")');
      await shot('1c-lists-flyout-740');
      await click('[data-planner-flyout-backdrop]');
      await untilPage('!document.querySelector("[data-planner-start]")');

      // Back to 1280, skip daily task and check toast "Task skipped for N days".
      win.setContentSize(1280, 900); await pause(500);
      assert.equal((await probe()).state, 'wide');
      await click(`[data-task-id="${dailyTask.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-cleanup-skip]")');
      await click('[data-planner-details] [data-planner-cleanup-skip]');
      await untilPage('!document.querySelector("[data-planner-cleanup]") && !!document.querySelector("[data-planner-cleanup-toast]")');
      const skipped = (await evalPage('window.electronAPI.planner.list()')).find(task => task.title === titles.daily);
      assert.equal(skipped.dueDate, today);
      result.cleanupToast = await evalPage('document.querySelector("[data-planner-cleanup-toast]").textContent');
      assert.ok(result.cleanupToast.includes('3'), `toast mentions 3 days: ${result.cleanupToast}`);
      result.cleanup = true;
      await click('[data-planner-details] button');
      await untilPage('!document.querySelector("[data-planner-details]")');

      // 3. New task on top, star to top, Completed (N) section, and right-click context menu.
      const quickTitle = language === 'ar' ? 'مهمة سريعة جديدة' : 'New quick task';
      await setValue('[data-planner-quick-title]', quickTitle);
      await click('[data-planner-quick-add] [data-planner-due-menu] summary');
      await untilPage('!!document.querySelector("[data-planner-quick-add] [data-planner-due-menu][open]")');
      await evalPage('document.querySelectorAll("[data-planner-quick-add] [data-planner-due-menu] button")[1].click(); true');
      await pause(150);
      assert.equal(await evalPage('document.activeElement === document.querySelector("[data-planner-quick-title]")'), true, 'quick-add keeps focus after menu pick');
      await evalPage('document.querySelector("[data-planner-quick-add]").requestSubmit(); true');
      await untilPage(`document.querySelector("[data-planner-task]")?.textContent?.includes(${JSON.stringify(quickTitle)})`);
      result.newTaskOnTop = true;

      // Star `main` -> moves to top of open tasks, and Important list shows it.
      await click(`[data-task-id="${main.id}"] [data-planner-star]`);
      await untilPage(`document.querySelector("[data-planner-task]")?.dataset?.taskId === ${JSON.stringify(main.id)}`);
      result.starToTop = true;

      // Right-click context menu on `main`.
      await evalPage(`(() => { const el = document.querySelector('[data-task-id="${main.id}"]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 10 })); return true; })()`);
      await untilPage('!!document.querySelector("[data-planner-context-menu]")');
      // A real right-click is cancelable: only the task menu opens, never the app-wide menu as well.
      await pause(300);
      assert.equal(await evalPage('document.querySelectorAll("[data-baglib-menu]").length'), 0, 'the app-wide context menu stays closed');
      assert.ok(await evalPage('document.querySelector("[data-planner-context-menu]").textContent.includes("Ctrl+T")'));
      assert.ok(await evalPage('document.querySelector("[data-planner-context-menu]").textContent.includes("Ctrl+D")'));
      await shot('1d-context-menu');
      await click('[data-planner-ctx-complete]');
      await untilPage('!!document.querySelector("[data-planner-completed-section]")');
      result.completedSection = await evalPage('document.querySelector("[data-planner-completed-toggle]").textContent');
      // Re-open `main` from Completed section so rest of test uses it as open.
      await click(`[data-task-id="${main.id}"] input[type=checkbox]`);
      await untilPage(`!document.querySelector('[data-planner-completed-section] [data-task-id="${main.id}"]')`);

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
      // Autosave without a Save button (~400 ms debounce).
      await until(async () => { const t = (await evalPage('window.electronAPI.planner.list()')).find(task => task.id === main.id); return t && t.steps.length === 2 && t.myDay === today && t.important && t.listId === list.id && t.recurrence?.kind === 'weekly'; }, 10000, 'autosaved details');
      assert.ok(await evalPage('!!document.querySelector("[data-planner-detail-created]")'), 'footer shows Created ago');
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

      // 6. A list theme (fills centre, menu stays open), Sort chip (flip & clear), and Delete list confirmation.
      await click(`[data-planner-list-id="${list.id}"]`);
      await click('[data-planner-list-menu]');
      await untilPage('!!document.querySelector("[data-planner-theme-option=forest]")');
      await click('[data-planner-theme-option=forest]');
      await untilPage('document.querySelector("[data-planner-centre]").dataset.plannerTheme === "forest"');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-list-menu-panel]")'), true, 'menu stays open after picking theme');
      assert.equal(await evalPage('!!document.querySelector("[data-planner-sort=manual]")'), false, 'Manual removed from Sort by menu');
      await click('[data-planner-sort=alpha]');
      await untilPage('!!document.querySelector("[data-planner-sort-chip]")');
      result.sortSaved = (await evalPage("window.electronAPI.settings.get('planner.sort.v1')"))[list.id];
      assert.deepEqual(result.sortSaved, { by: 'alpha', dir: 'asc' });
      await click('[data-planner-sort-dir]');
      await untilPage('true');
      await pause(250);
      assert.deepEqual((await evalPage("window.electronAPI.settings.get('planner.sort.v1')"))[list.id], { by: 'alpha', dir: 'desc' });
      await shot('4-theme');
      await click('[data-planner-sort-clear]');
      await untilPage('!document.querySelector("[data-planner-sort-chip]")');
      // Verify delete-list confirmation message includes list name (cancel so list remains).
      await click('[data-planner-list-menu]');
      await untilPage('!!document.querySelector("[data-planner-menu-delete-list]")');
      const confirmMsg = await evalPage('(() => { let msg = ""; const orig = window.confirm; window.confirm = m => { msg = m; return false; }; document.querySelector("[data-planner-menu-delete-list]").click(); window.confirm = orig; return msg; })()');
      assert.ok(confirmMsg.includes(titles.list), `delete confirm includes list name: ${confirmMsg}`);
      result.deleteConfirm = confirmMsg;
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");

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

      // 8. KEY-480 checks: date recognition, promote step, duplicate list, search, completed footer, preferences, shortcuts, repeat->due today.
      await click(`[data-planner-list-id="${list.id}"]`);
      await untilPage('document.querySelectorAll("[data-planner-task]").length >= 0');

      // 8a. Repeat on a task with no due date sets dueDate to today (in quick-add).
      await setValue('[data-planner-quick-title]', language === 'ar' ? 'مهمة متكررة' : 'Repeating quick task');
      await untilPage('!!document.querySelector("[data-planner-quick-row] [data-planner-repeat-menu]")');
      await click('[data-planner-quick-row] [data-planner-repeat-menu] summary');
      await untilPage('!!document.querySelector("[data-planner-quick-row] [data-planner-repeat=daily]")');
      await click('[data-planner-quick-row] [data-planner-repeat=daily]');
      await untilPage('!!document.querySelector("[data-planner-quick-row] [data-planner-due-menu] span")');
      await evalPage('document.querySelector("[data-planner-quick-add]").requestSubmit(); true');
      await untilPage(`(async () => (await window.electronAPI.planner.list()).some(t => t.title === ${JSON.stringify(language === 'ar' ? 'مهمة متكررة' : 'Repeating quick task')} && t.dueDate === ${JSON.stringify(today)}))()`);
      result.repeatSetsDueToday = true;

      // 8b. Date & time phrase recognition in quick-add (underlines phrase & fills reminder chip).
      const datePhraseTitle = language === 'ar' ? 'قراءة غدًا الساعة 5 مساءً' : 'Pay bill tomorrow at 5pm';
      const expectedPhrase = language === 'ar' ? 'غدًا الساعة 5 مساءً' : 'tomorrow at 5pm';
      await setValue('[data-planner-quick-title]', datePhraseTitle);
      await untilPage(`document.querySelector("[data-planner-quick-underline]")?.textContent === ${JSON.stringify(expectedPhrase)}`);
      assert.equal(await evalPage('!!document.querySelector("[data-planner-quick-row] [data-planner-reminder-menu] span")'), true, 'reminder chip filled');
      await evalPage('document.querySelector("[data-planner-quick-add]").requestSubmit(); true');
      await untilPage(`(async () => (await window.electronAPI.planner.list()).some(t => t.title === ${JSON.stringify(datePhraseTitle)} && !!t.reminderAt))()`);
      // KEY-480 review: the reminder is tomorrow 17:00 and the due date follows it (not quick add's default of today).
      const recognised = (await evalPage('window.electronAPI.planner.list()')).find(t => t.title === datePhraseTitle);
      assert.equal(recognised.dueDate, daysAgo(-1), 'due date follows the recognised reminder day');
      assert.ok(String(recognised.reminderAt).startsWith(`${daysAgo(-1)}T17:00`), `reminder tomorrow 17:00: ${recognised.reminderAt}`);
      result.dateRecognition = expectedPhrase;

      // 8c. Promote step to task + Completed task footer/strikethrough/greyed reminder.
      await click(`[data-planner-list-id="${list.id}"]`);
      await untilPage(`!!document.querySelector('[data-task-id="${promoTask.id}"]')`);
      await click(`[data-task-id="${promoTask.id}"] [data-planner-edit]`);
      await untilPage('!!document.querySelector("[data-planner-details] [data-planner-step-menu]")');
      await click('[data-planner-details] [data-planner-step-menu]');
      await untilPage('!!document.querySelector("[data-planner-step-promote]")');
      await click('[data-planner-step-promote]');
      await untilPage(`(async () => (await window.electronAPI.planner.list()).some(t => t.title === ${JSON.stringify(language === 'ar' ? 'خطوة للترقية' : 'Promoted step task')} && t.listId === ${JSON.stringify(list.id)}))()`);
      result.promoteStep = true;

      // Complete open task in details pane and verify strikethrough, greyed reminder, and "Completed today" footer.
      await click('[data-planner-detail-complete]');
      await untilPage('document.querySelector("[data-planner-detail-title]").classList.contains("line-through")');
      assert.equal(await evalPage('document.querySelector("[data-planner-detail-reminder]").classList.contains("text-muted")'), true, 'reminder greyed out');
      const footerText = await evalPage('document.querySelector("[data-planner-detail-created]").textContent');
      assert.ok(footerText.includes(language === 'ar' ? 'تم الإكمال اليوم' : 'Completed today'), `completed footer: ${footerText}`);
      result.completedFooter = footerText;
      await shot('6-completed-details');
      await click('[data-planner-details] > div button');
      await untilPage('!document.querySelector("[data-planner-details]")');

      // 8d. Duplicate list.
      await click(`[data-planner-list-id="${list.id}"]`);
      await evalPage('if (!document.querySelector("[data-planner-list-menu-panel]")) document.querySelector("[data-planner-list-menu]").click(); true');
      await untilPage('!!document.querySelector("[data-planner-duplicate-list]")');
      await click('[data-planner-duplicate-list]');
      const expectedDupName = language === 'ar' ? `${titles.list} (نسخة)` : `${titles.list} copy`;
      await untilPage(`(async () => (await window.electronAPI.planner.lists()).some(l => l.name === ${JSON.stringify(expectedDupName)}))()`);
      result.duplicateList = expectedDupName;

      // 8e. Search: bold match, list name, hide completed, empty state.
      const searchTerm = language === 'ar' ? 'الاربعين' : 'Forty';
      await setValue('[data-planner-search]', searchTerm);
      await untilPage('!!document.querySelector("[data-planner-task] strong") && !!document.querySelector("[data-planner-result-list]")');
      await click('[data-planner-list-menu]');
      await untilPage('!!document.querySelector("[data-planner-hide-completed]")');
      await click('[data-planner-hide-completed]');
      await untilPage(`(async () => !!(await window.electronAPI.settings.get('planner.prefs.v1'))?.hideCompletedInSearch)()`);
      await setValue('[data-planner-search]', 'zzznomatch480');
      await untilPage('!!document.querySelector("[data-planner-empty-text]")');
      const emptySearchText = await evalPage('document.querySelector("[data-planner-empty-text]").textContent');
      assert.ok(emptySearchText.includes(language === 'ar' ? 'بحثنا في كل مكان' : 'searched high and low'), `empty state: ${emptySearchText}`);
      result.searchEmpty = emptySearchText;
      await shot('7-search-empty');
      await setValue('[data-planner-search]', '');

      // 8f. Settings popover: toggle each switch and verify persistence.
      await click('[data-planner-settings-open]');
      await untilPage('!!document.querySelector("[data-planner-settings-popover]")');
      for (const prefKey of ['addNewTasksOnTop', 'moveStarredToTop', 'confirmBeforeDeleting', 'playCompletionSound', 'recognizeDatesInTitles', 'removeDatesFromTitles', 'showDueTodayInMyDay']) {
        await click(`[data-planner-pref="${prefKey}"]`);
      }
      await pause(200);
      const toggledPrefs = await evalPage("window.electronAPI.settings.get('planner.prefs.v1')");
      assert.equal(toggledPrefs.addNewTasksOnTop, false);
      assert.equal(toggledPrefs.playCompletionSound, true);
      assert.equal(toggledPrefs.removeDatesFromTitles, true);
      await shot('8-settings-popover');
      // Restore defaults.
      for (const prefKey of ['addNewTasksOnTop', 'moveStarredToTop', 'confirmBeforeDeleting', 'playCompletionSound', 'recognizeDatesInTitles', 'removeDatesFromTitles', 'showDueTodayInMyDay']) {
        await click(`[data-planner-pref="${prefKey}"]`);
      }
      await click('[data-planner-settings-open]');
      result.settingsToggled = true;

      // 8g. Shortcuts: Ctrl+N, Ctrl+F, Ctrl+L, Alt+Shift+ArrowUp/Down.
      await evalPage("document.querySelector('[data-study-planner]').focus?.(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', ctrlKey: true, bubbles: true })); true");
      assert.equal(await evalPage('document.activeElement === document.querySelector("[data-planner-quick-title]")'), true, 'Ctrl+N focuses quick-add');
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true })); true");
      await untilPage('document.activeElement === document.querySelector("[data-planner-search]")');
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', ctrlKey: true, bubbles: true })); true");
      await untilPage('!!document.querySelector("[data-planner-management]")');
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('[data-planner-management] button[type=button]')?.click(); true");
      await untilPage('!document.querySelector("[data-planner-management]")');
      await click(`[data-planner-list-id="${list.id}"]`);
      const orderBefore = (await evalPage('window.electronAPI.planner.lists()')).find(l => l.id === list.id).sortOrder;
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true })); true");
      await untilPage(`(async () => (await window.electronAPI.planner.lists()).find(l => l.id === ${JSON.stringify(list.id)}).sortOrder !== ${orderBefore})()`);
      result.shortcuts = true;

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
