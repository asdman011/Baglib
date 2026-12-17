// KEY-733 live check: Planner sidebar (My Day/All + fixed bottom bar), inline new list/group,
// Suggestions side panel + missed repeating task step-forward, Settings window Planner section, slimmer task panel.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_K733_PROFILE;
const evidence = process.env.BAGLIB_K733_EVIDENCE;
const lang = process.env.BAGLIB_K733_LANG === 'en' ? 'en' : 'ar';
const theme = process.env.BAGLIB_K733_THEME === 'light' ? 'light' : 'dark';

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let started = false;

function civilDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(d, n) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  copy.setDate(copy.getDate() + n);
  return copy;
}

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  const pageErrors = [];

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) {
      consoleErrors.push(message.slice(0, 400));
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    pageErrors.push(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const evaluateIn = (targetWin, code) =>
    targetWin.webContents.executeJavaScript(code, true).catch((err) => {
      throw new Error(`${err.message} :: ${code.slice(0, 180)}`);
    });
  const evaluate = (code) => evaluateIn(win, code);

  const untilIn = async (targetWin, code, label, tries = 160, every = 200) => {
    for (let i = 0; i < tries; i += 1) {
      try {
        if (await evaluateIn(targetWin, code)) return;
      } catch { /* still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };
  const until = (code, label, tries = 160, every = 200) => untilIn(win, code, label, tries, every);

  const shotWin = async (targetWin, name) => {
    targetWin.webContents.invalidate();
    await pause(300);
    const out = path.join(evidence, `${lang}-${theme}-${name}.png`);
    fs.writeFileSync(out, (await targetWin.webContents.capturePage()).toPNG());
    return out;
  };
  const shot = (name) => shotWin(win, name);

  (async () => {
    win.setContentSize(1400, 900);
    await until('!!window.electronAPI?.settings && !!window.electronAPI?.planner', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}');`);
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    // Seed lists, two groups, and tasks
    const now = new Date();
    const today = civilDate(now);
    const fiveDaysAgo = civilDate(addDays(now, -5));
    const fourDaysAgo = civilDate(addDays(now, -4));
    const twoDaysAgo = civilDate(addDays(now, -2));
    const inTwoDays = civilDate(addDays(now, 2));

    const g1 = lang === 'ar' ? 'العلوم الشرعية' : 'Islamic Studies';
    const g2 = lang === 'ar' ? 'مشاريع وبرمجة' : 'Projects & Code';
    await evaluate(`window.electronAPI.settings.set('planner.groups.v1', ${JSON.stringify([g1, g2])})`);

    const l1 = await evaluate(`window.electronAPI.planner.saveList(${JSON.stringify({ name: lang === 'ar' ? 'الفقه' : 'Fiqh', icon: '📖', groupName: g1, sortOrder: 1 })})`);
    const l2 = await evaluate(`window.electronAPI.planner.saveList(${JSON.stringify({ name: lang === 'ar' ? 'الحديث' : 'Hadith', icon: '🕌', groupName: g1, sortOrder: 2 })})`);
    await evaluate(`window.electronAPI.planner.saveList(${JSON.stringify({ name: 'BagLib', icon: '💻', groupName: g2, sortOrder: 3 })})`);

    const repTitle = lang === 'ar' ? 'ورد المراجعة اليومي' : 'Daily Review Wird';
    const overdueTitle = lang === 'ar' ? 'تلخيص فصل أصول الفقه' : 'Summarize Usul Chapter';
    const upcomingTitle = lang === 'ar' ? 'مذاكرة اختبار النحو' : 'Prepare Grammar Exam';
    const recentTitle = lang === 'ar' ? 'تنظيم ملاحظات البحث' : 'Organize Research Notes';

    await evaluate(`window.electronAPI.planner.save(${JSON.stringify({
      title: repTitle, description: lang === 'ar' ? 'ملاحظة متكررة' : 'Repeating note',
      status: 'open', startDate: null, dueDate: fiveDaysAgo, priority: 1, sortOrder: 0,
      references: [], listId: l1.id, recurrence: { kind: 'daily' }, subject: lang === 'ar' ? 'الفقه' : 'Fiqh',
    })})`);
    await evaluate(`window.electronAPI.planner.save(${JSON.stringify({
      title: overdueTitle, description: '', status: 'open', startDate: null, dueDate: twoDaysAgo,
      priority: 2, sortOrder: 1, references: [], listId: l2.id, important: true,
    })})`);
    await evaluate(`window.electronAPI.planner.save(${JSON.stringify({
      title: upcomingTitle, description: '', status: 'open', startDate: null, dueDate: inTwoDays,
      priority: 0, sortOrder: 2, references: [], listId: l1.id,
    })})`);
    await evaluate(`window.electronAPI.planner.save(${JSON.stringify({
      title: recentTitle, description: '', status: 'open', startDate: null, dueDate: null,
      priority: 0, sortOrder: 3, references: [], listId: 'tasks',
    })})`);

    // Reload and open Planner
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash-gone');
    await evaluate(`document.documentElement.classList.toggle('dark', ${theme === 'dark'});`);

    const directNav = await evaluate("!!document.querySelector('[data-nav-item=\"planner\"]')");
    if (directNav) {
      await evaluate("document.querySelector('[data-nav-item=\"planner\"]').click()");
    } else {
      await evaluate("document.querySelector('[data-app-launcher]')?.click()");
      await until("!!document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"planner\"]')", 'launcher-planner');
      await evaluate("document.querySelector('[data-app-launcher-panel=\"open\"] [data-nav-item=\"planner\"]').click()");
    }
    await until("!!document.querySelector('[data-study-planner]') && !!document.querySelector('[data-planner-sidebar-footer]')", 'planner-mounted');
    await pause(300);

    const shots = {};
    // 1. Sidebar at 1400x900
    shots.sidebar1400 = await shot('1400-sidebar');
    const sidebarChecks = await evaluate(`(() => {
      const aside = document.querySelector('[data-planner-start]');
      const footer = document.querySelector('[data-planner-sidebar-footer]');
      const aRect = aside?.getBoundingClientRect();
      const fRect = footer?.getBoundingClientRect();
      return {
        dir: document.documentElement.dir,
        dark: document.documentElement.classList.contains('dark'),
        hasMyDay: !!document.querySelector('[data-planner-my-day]'),
        hasAll: !!document.querySelector('[data-planner-all]'),
        hasImportant: !!document.querySelector('[data-planner-important]'),
        hasSettingsGear: !!document.querySelector('[data-planner-settings-open]'),
        hasSeparator: !!document.querySelector('[data-planner-sidebar-separator]'),
        hasFooter: !!footer,
        footerAtBottom: !!aRect && !!fRect && Math.abs(fRect.bottom - aRect.bottom) <= 2,
      };
    })()`);

    // 2. Inline new list: click -> screenshot inline box -> Enter (saves untitled) -> click -> type name -> Enter
    await evaluate("document.querySelector('[data-planner-new-list]').click()");
    await until("!!document.querySelector('[data-planner-inline-name]')", 'inline-list-box');
    shots.inlineListBox = await shot('1400-inline-list-box');
    const inlineListInfo = await evaluate(`(() => {
      const inp = document.querySelector('[data-planner-inline-name]');
      return {
        value: inp.value,
        focused: document.activeElement === inp,
        selectedAll: inp.selectionStart === 0 && inp.selectionEnd === inp.value.length,
        hasDialog: !!document.querySelector('[data-planner-management]'),
      };
    })()`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await until("!document.querySelector('[data-planner-inline-name]')", 'inline-list-committed');
    await pause(250);

    // Second list with typed name
    const customListName = lang === 'ar' ? 'قائمة مخصصة' : 'Custom List';
    await evaluate("document.querySelector('[data-planner-new-list]').click()");
    await until("!!document.querySelector('[data-planner-inline-name]')", 'inline-list-box-2');
    await evaluate(`(() => {
      const inp = document.querySelector('[data-planner-inline-name]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, ${JSON.stringify(customListName)});
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await until("!document.querySelector('[data-planner-inline-name]')", 'inline-list-2-committed');
    await pause(250);

    // 3. Inline new group: click -> screenshot inline box -> Enter (saves untitled group)
    await evaluate("document.querySelector('[data-planner-new-group]').click()");
    await until("!!document.querySelector('[data-planner-inline-name]')", 'inline-group-box');
    shots.inlineGroupBox = await shot('1400-inline-group-box');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await until("!document.querySelector('[data-planner-inline-name]')", 'inline-group-committed');
    await pause(250);
    shots.afterInlineCreate = await shot('1400-after-inline-create');

    const listsAfterCreate = await evaluate('window.electronAPI.planner.lists()');
    const groupsAfterCreate = await evaluate("window.electronAPI.settings.get('planner.groups.v1')");

    // 4. Switch to My Day and open Suggestions side panel
    await evaluate("document.querySelector('[data-planner-my-day]').click()");
    await until("!!document.querySelector('[data-planner-suggestions-open]')", 'lightbulb');
    await evaluate("document.querySelector('[data-planner-suggestions-open]').click()");
    await until("!!document.querySelector('[data-planner-suggestions-pane]')", 'suggestions-pane');
    await pause(250);
    shots.suggestionsBefore = await shot('1400-suggestions');

    const suggestionsBefore = await evaluate(`(() => {
      const earlier = [...document.querySelectorAll('[data-planner-suggestions-section="earlier"] [data-planner-suggestion]')];
      const later = [...document.querySelectorAll('[data-planner-suggestions-section="later"] [data-planner-suggestion]')];
      const recent = [...document.querySelectorAll('[data-planner-suggestions-section="recent"] [data-planner-suggestion]')];
      const repRows = earlier.filter(el => el.textContent.includes(${JSON.stringify(repTitle)}));
      return {
        earlierCount: earlier.length,
        laterCount: later.length,
        recentCount: recent.length,
        repCount: repRows.length,
        repDue: repRows[0]?.querySelector('time')?.getAttribute('datetime') ?? null,
      };
    })()`);

    // Complete the missed repeating task right from Suggestions and verify it moves to next date (4 days ago), still once!
    await evaluate(`(() => {
      const earlier = [...document.querySelectorAll('[data-planner-suggestions-section="earlier"] [data-planner-suggestion]')];
      const repRow = earlier.find(el => el.textContent.includes(${JSON.stringify(repTitle)}));
      repRow.querySelector('[data-planner-suggestion-complete]').click();
    })()`);
    await until(`(() => {
      const earlier = [...document.querySelectorAll('[data-planner-suggestions-section="earlier"] [data-planner-suggestion]')];
      const repRows = earlier.filter(el => el.textContent.includes(${JSON.stringify(repTitle)}));
      return repRows.length === 1 && repRows[0].querySelector('time')?.getAttribute('datetime') === ${JSON.stringify(fourDaysAgo)};
    })()`, 'repeating-stepped-to-next-date');
    await pause(200);
    shots.suggestionsAfterComplete = await shot('1400-suggestions-after-complete');

    // 5. Open a task's panel and expand More fields -> verify slimmer panel
    await evaluate("document.querySelector('[data-planner-all]').click()");
    await until("!!document.querySelector('[data-planner-task] [data-planner-edit]')", 'task-row');
    await evaluate("document.querySelector('[data-planner-task] [data-planner-edit]').click()");
    await until("!!document.querySelector('[data-planner-details]')", 'details-pane');
    await evaluate("document.querySelector('[data-planner-detail-more]').click()");
    await until("!!document.querySelector('[data-planner-link-input]')", 'link-input');
    await pause(200);
    shots.taskPanel = await shot('1400-task-panel');
    const taskPanelChecks = await evaluate(`(() => {
      const details = document.querySelector('[data-planner-details]');
      return {
        hasSubject: !!details.querySelector('[data-planner-detail-subject]'),
        hasPriority: !!details.querySelector('[data-planner-detail-priority]'),
        hasLinkInput: !!details.querySelector('[data-planner-link-input]'),
        hasOldLinkPicker: !!details.querySelector('[data-study-link-picker]'),
        dateInputCount: details.querySelectorAll('input[type="date"]').length,
        selectCount: details.querySelectorAll('select').length,
      };
    })()`);

    // 6. Open Settings window at Planner section, screenshot, toggle a switch, verify Planner follows
    const beforeWinCount = BrowserWindow.getAllWindows().length;
    await evaluate("window.electronAPI.settingsWindow.open({ section: 'planner' })");
    let settingsWin = null;
    for (let i = 0; i < 60; i++) {
      const wins = BrowserWindow.getAllWindows().filter(w => w !== win && !w.isDestroyed());
      if (wins.length > 0) { settingsWin = wins[0]; break; }
      await pause(150);
    }
    if (!settingsWin) throw new Error(`Settings window did not open (before=${beforeWinCount})`);
    settingsWin.setContentSize(1000, 760);
    await untilIn(settingsWin, "document.querySelector('[data-settings-directory]')?.getAttribute('data-settings-active-section') === 'planner' && !!document.querySelector('[data-planner-pref=\"showDueTodayInMyDay\"]')", 'settings-planner-section');
    await pause(300);
    shots.settingsPlanner = await shotWin(settingsWin, 'settings-planner');

    // Toggle showDueTodayInMyDay off in Settings window
    const beforeChecked = await evaluateIn(settingsWin, "document.querySelector('[data-planner-pref=\"showDueTodayInMyDay\"]').getAttribute('aria-checked')");
    await evaluateIn(settingsWin, "document.querySelector('[data-planner-pref=\"showDueTodayInMyDay\"]').click()");
    await untilIn(settingsWin, `document.querySelector('[data-planner-pref="showDueTodayInMyDay"]').getAttribute('aria-checked') !== ${JSON.stringify(beforeChecked)}`, 'settings-switch-toggled');
    const savedPrefs = await evaluate("window.electronAPI.settings.get('planner.prefs.v1')");
    // Also verify Planner reacts without restart: toggle hideCompletedInSearch in Settings -> check Planner's ⋯ menu item reflects it
    await evaluateIn(settingsWin, "document.querySelector('[data-planner-pref=\"hideCompletedInSearch\"]').click()");
    await untilIn(settingsWin, "document.querySelector('[data-planner-pref=\"hideCompletedInSearch\"]').getAttribute('aria-checked') === 'true'", 'hide-completed-toggled');
    await pause(250);
    await evaluate("document.querySelector('[data-planner-list-menu]').click()");
    await until("!!document.querySelector('[data-planner-hide-completed]')", 'planner-list-menu');
    const plannerFollowed = await evaluate("document.querySelector('[data-planner-hide-completed]').getAttribute('aria-checked') === 'true'");
    await evaluate("document.querySelector('[data-planner-list-menu]').click()");
    settingsWin.close();

    // 7. Resize to 1000x800 and screenshot
    win.setContentSize(1000, 800);
    await pause(350);
    await evaluate("document.querySelector('[data-planner-details] button[aria-label]')?.click()").catch(() => undefined);
    await pause(200);
    shots.sidebar1000 = await shot('1000-sidebar');

    fs.writeFileSync(
      path.join(evidence, `result-${lang}-${theme}.json`),
      JSON.stringify({
        lang, theme, today, fiveDaysAgo, fourDaysAgo,
        sidebarChecks, inlineListInfo,
        listsCount: listsAfterCreate.length,
        hasUntitledList: listsAfterCreate.some(l => l.name === (lang === 'ar' ? 'قائمة بلا عنوان' : 'Untitled list')),
        hasCustomList: listsAfterCreate.some(l => l.name === customListName),
        hasUntitledGroup: Array.isArray(groupsAfterCreate) && groupsAfterCreate.includes(lang === 'ar' ? 'مجموعة بلا عنوان' : 'Untitled group'),
        suggestionsBefore,
        taskPanelChecks,
        savedPrefs,
        plannerFollowed,
        shots,
        consoleErrors,
        pageErrors,
      }, null, 2),
    );
    app.exit(0);
  })().catch((err) => {
    fs.writeFileSync(path.join(evidence, `error-${lang}-${theme}.txt`), String(err?.stack || err));
    app.exit(1);
  });
});
