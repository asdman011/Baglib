// KEY-599 live check: bell in the launcher panel, unread badge, groups by source, 5 s pop-up from the
// start side, silent focus (zen) mode with one summary after, and a turned-off add-on hidden.
const electron = require('electron');
const { app } = electron;
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = process.env.BAGLIB_K599_PROFILE;
const evidence = process.env.BAGLIB_K599_EVIDENCE;
const language = process.env.BAGLIB_K599_LANG;
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
// Never put a real OS banner on the user's screen during a run (the off-screen window has no focus).
electron.Notification.isSupported = () => false;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  // Test alerts must never play the Athan out loud on the user's speakers.
  win.webContents.setAudioMuted(true);
  const until = async (code, timeout = 60000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) { try { if (await evaluate(`(async()=>(${code}))()`)) return; } catch {} await pause(150); }
    throw new Error('Timed out ' + code + '\n' + await evaluate('document.body.innerText.slice(-1500)').catch(() => ''));
  };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  // stayHidden/stayAwake: the off-screen window keeps painting, so each screenshot is a fresh frame.
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); };
  const errors = [];
  const steps = [];
  const ok = name => { steps.push(name); console.log('PASS', language, name); };
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/Download the React DevTools|favicon/.test(message)) errors.push(message); });
  const localStamp = offsetMinutes => {
    const d = new Date(Date.now() + offsetMinutes * 60000);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const task = title => evaluate(`window.electronAPI.planner.save({title:${JSON.stringify(title)},description:'',status:'open',startDate:null,dueDate:null,priority:1,sortOrder:0,references:[],reminderAt:${JSON.stringify(localStamp(-1))}})`);
  // The off-screen harness window never has focus; pretend it does so the 5 s timer runs as it would for a user.
  const pretendFocused = () => evaluate(`document.hasFocus=()=>true;window.dispatchEvent(new Event('focus'))`);
  (async () => {
    await until('!!window.electronAPI?.notifications && !!document.querySelector("[data-app-launcher]")', 120000);
    await evaluate(`window.electronAPI.settings.set('onboarding.v1',{seen:true});localStorage.setItem('baglib-lang',${JSON.stringify(language)})`);
    win.setContentSize(1280, 860);
    await win.loadURL('http://localhost:3000');
    await until('!!document.querySelector("[data-app-launcher]") && !document.querySelector("[data-first-run]")', 120000);
    await pause(1500);
    await pretendFocused();
    const dir = language === 'ar' ? 'rtl' : 'ltr';
    assert.equal(await evaluate('document.documentElement.dir'), dir);

    // 1. The bell is gone from the top bar and lives in the launcher panel.
    assert.equal(await evaluate('!!document.querySelector("header [data-notification-bell], [data-titlebar] [data-notification-bell]")'), false);
    await click('[data-app-launcher]');
    await until('!!document.querySelector("#app-launcher-panel:not([hidden]) [data-notification-bell]")');
    await shot('01-bell-in-launcher');
    await click('[data-app-launcher]');
    ok('bell-in-side-navigation');

    // 2. A task reminder arrives: pop-up from the start side, badge on the launcher, gone after about 5 s.
    const title = language === 'ar' ? 'مهمة تجربة التنبيهات KEY-599' : 'Notification test task KEY-599';
    await task(title);
    await until(`[...document.querySelectorAll('[data-notification-popup]')].some(e=>e.dataset.notificationSource==='tasks')`, 30000);
    const seenAt = Date.now();
    const rect = await evaluate(`(()=>{const r=document.querySelector('[data-notification-popup]').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,width:innerWidth}})()`);
    if (dir === 'rtl') assert.ok(rect.right > rect.width - 40, 'pop-up at the right (start) edge in RTL'); else assert.ok(rect.left < 40, 'pop-up at the left (start) edge in LTR');
    assert.ok(rect.top < 90, 'pop-up at the top');
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-notification-popup]")).animationName'), 'notification-in');
    await until('!!document.querySelector("[data-app-launcher] [data-notification-badge]")');
    await shot('02-popup-and-badge');
    await pause(3000);
    assert.ok(await evaluate('!!document.querySelector("[data-notification-popup]")'), 'still visible at 3 s');
    await until('!document.querySelector("[data-notification-popup]")', 6000);
    const hiddenAfter = Date.now() - seenAt;
    assert.ok(hiddenAfter >= 4500 && hiddenAfter <= 7500, `hidden after ${hiddenAfter} ms`);
    ok(`popup-hides-after-${hiddenAfter}ms`);

    // 3. A prayer alert adds an Athan group; the center groups by source and opening it clears the badge.
    await evaluate('window.electronAPI.athan.getState().then(s=>window.electronAPI.athan.updateSettings({notifications:{...s.settings.notifications,enabled:true}}))');
    await evaluate('window.electronAPI.athan.triggerTestAlert("asr")');
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.kind==='prayer')`, 15000);
    await until('!document.querySelector("[data-notification-popup]")', 8000);
    await click('[data-app-launcher]');
    await until('!!document.querySelector("#app-launcher-panel:not([hidden]) [data-notification-bell]")');
    await click('#app-launcher-panel [data-notification-bell]');
    await until('!!document.querySelector("[data-notification-group=tasks]") && !!document.querySelector("[data-notification-group=athan]")');
    assert.equal(await evaluate('document.querySelector("[data-notification-history]").closest("[dir]").dir'), dir);
    await shot('03-center-grouped');
    await click('[data-notification-filter=athan]');
    await until('!document.querySelector("[data-notification-group=tasks]") && !!document.querySelector("[data-notification-group=athan]")');
    await shot('04-filter-athan');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until('!document.querySelector("[data-notification-history]")');
    await until('!document.querySelector("[data-app-launcher] [data-notification-badge]")');
    ok('grouped-center-filter-and-badge-cleared');

    // 4. Focus (zen) mode: no pop-up, no athan audio broadcast; the record is stored quietly. Leaving shows one summary.
    const zenButton = `[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||'').includes('F11'))`;
    await evaluate(`${zenButton}.click()`);
    await pause(800);
    const quiet = language === 'ar' ? 'مهمة أثناء التركيز KEY-599' : 'Task during focus KEY-599';
    await task(quiet);
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.body===${JSON.stringify(quiet)}&&r.status==='suppressed')`, 30000);
    await pause(1200);
    assert.equal(await evaluate('document.querySelectorAll("[data-notification-popup]").length'), 0, 'no pop-up in focus mode');
    await shot('05-focus-silent');
    await evaluate(`${zenButton}.click()`);
    await until(`document.querySelector('[data-notification-popup]')?.dataset.notificationSource==='missed'`, 8000);
    await shot('06-missed-summary');
    ok('focus-mode-silent-then-summary');

    // 4b (KEY-601/KEY-603). Settings > Notifications decides, per source, what reaches the user during focus mode:
    // 'off' stays silent, 'popup' pops up quietly, 'sound' pops up with sound (the Athan for prayer times).
    await until('!document.querySelector("[data-notification-popup]")', 8000);
    await evaluate(`window.__k601Alerts=0;window.__k603Sounds=0;window.electronAPI.athan.onAlert(()=>{window.__k601Alerts++});window.addEventListener('baglib:notification-sound',()=>{window.__k603Sounds++});0`);
    const setPrefs = prefs => evaluate(`window.electronAPI.settings.set('notifications.preferences.v1',${JSON.stringify(prefs)}).then(()=>{window.dispatchEvent(new Event('baglib:notification-preferences'));return 0})`).then(() => pause(300));
    const prayerCount = () => evaluate(`window.electronAPI.notifications.history().then(h=>h.filter(r=>r.kind==='prayer').length)`);
    const popupSources = () => evaluate(`[...document.querySelectorAll('[data-notification-popup]')].map(e=>e.dataset.notificationSource)`);
    const closePopups = async () => { await evaluate(`[...document.querySelectorAll('[data-notification-popup-close]')].forEach(b=>b.click());0`); await until('!document.querySelector("[data-notification-popup]")', 3000); };
    await evaluate(`${zenButton}.click()`);
    await pause(800);
    for (const mode of ['off', 'popup', 'sound']) {
      await setPrefs({ tone: 'soft', sources: { athan: { duringFocus: mode } } });
      const before = await prayerCount();
      const alertsBefore = await evaluate('window.__k601Alerts');
      const soundsBefore = await evaluate('window.__k603Sounds??0');
      await evaluate('window.electronAPI.athan.triggerTestAlert("maghrib");0');
      await until(`(await window.electronAPI.notifications.history()).filter(r=>r.kind==='prayer').length>${before}`, 10000);
      const latest = await evaluate(`window.electronAPI.notifications.history().then(h=>h.find(r=>r.kind==='prayer'))`);
      await pause(1200);
      const popups = await popupSources();
      const alerts = (await evaluate('window.__k601Alerts')) - alertsBefore;
      assert.equal(await evaluate('window.__k603Sounds??0') - soundsBefore, 0, 'the notification tone never doubles the Athan');
      if (mode === 'off') { assert.equal(latest.status, 'suppressed'); assert.deepEqual(popups, []); assert.equal(alerts, 0); }
      else {
        assert.equal(latest.status, 'new'); assert.deepEqual(popups, ['athan'], `athan pop-up in focus (${mode})`);
        assert.equal(alerts, mode === 'sound' ? 1 : 0, `athan sound alerts (${mode})`);
        if (mode === 'popup') await shot('05b-focus-prayer-popup');
        await closePopups();
      }
    }
    await evaluate(`window.electronAPI.athan.stopAudio?.();0`).catch(() => {});
    ok('focus-prayer-off-popup-sound');

    // 4c (KEY-603). Not only prayer times: tasks let through focus mode with sound; then tasks without pop-ups outside focus.
    await setPrefs({ tone: 'soft', sources: { tasks: { duringFocus: 'sound' } } });
    const focusTask = language === 'ar' ? 'مهمة مسموح بها أثناء التركيز KEY-603' : 'Task allowed during focus KEY-603';
    let soundsBefore = await evaluate('window.__k603Sounds??0');
    await task(focusTask);
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.body===${JSON.stringify(focusTask)}&&r.status==='new')`, 30000);
    await until(`[...document.querySelectorAll('[data-notification-popup]')].some(e=>e.dataset.notificationSource==='tasks')`, 5000);
    assert.equal(await evaluate('window.__k603Sounds??0') - soundsBefore, 1, 'task pop-up played the tone in focus mode');
    await shot('05d-focus-task-popup');
    await closePopups();
    await evaluate(`${zenButton}.click()`);
    await pause(800);
    await closePopups().catch(() => {});
    await setPrefs({ tone: 'soft', sources: { tasks: { popup: false } } });
    const hiddenTask = language === 'ar' ? 'مهمة دون نافذة منبثقة KEY-603' : 'Task without pop-up KEY-603';
    soundsBefore = await evaluate('window.__k603Sounds??0');
    await task(hiddenTask);
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.body===${JSON.stringify(hiddenTask)}&&r.status==='new')`, 30000);
    await pause(1500);
    assert.deepEqual(await popupSources(), [], 'tasks pop-ups turned off');
    assert.equal(await evaluate('window.__k603Sounds??0') - soundsBefore, 0);
    await setPrefs({});
    ok('focus-exceptions-any-source');

    // 4d (KEY-603). The settings page, reached from the center's settings button.
    await click('[data-app-launcher]');
    await until('!!document.querySelector("#app-launcher-panel:not([hidden]) [data-notification-bell]")');
    await click('#app-launcher-panel [data-notification-bell]');
    await until('!!document.querySelector("[data-notification-settings]")');
    await click('button[data-notification-settings]');
    await until('!!document.querySelector("div[data-notification-settings] [data-notification-pref-source=tasks]")', 15000);
    assert.ok(await evaluate('!!document.querySelector("div[data-notification-settings] [data-notification-pref-source=athan]")'));
    assert.equal(await evaluate('document.querySelector("[data-notification-pref-source=tasks] [data-notification-pref=focus]").options.length'), 3);
    await evaluate(`(()=>{const s=document.querySelector('[data-notification-pref=tone]');const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(s,'soft');s.dispatchEvent(new Event('change',{bubbles:true}));return 0})()`);
    await until(`(await window.electronAPI.settings.get('notifications.preferences.v1'))?.tone==='soft'`, 5000);
    await until('!!document.querySelector("[data-notification-pref=test]")', 3000);
    await shot('05c-notification-settings');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await pause(500);
    await setPrefs({});
    ok('notification-settings-page');

    // 4e (KEY-606). A quiet time with "lock BagLib": the lock screen covers the app, notifications stay silent,
    // "Bypass now" opens it with a note that leads to Settings; with bypass turned off there is no way out.
    const allDay = (id, allowBypass) => setPrefs({ quiet: { allowBypass, times: [{ id, label: language === 'ar' ? 'وِرد القرآن' : 'Quran wird', enabled: true, start: '00:00', end: '23:59', lock: true }] } });
    await allDay('wird-a', true);
    await until('document.querySelector("[data-quiet-lock]")?.dataset.quietLock==="quiet"', 20000);
    assert.equal(await evaluate('!!document.querySelector("[data-quiet-lock-bypass]")'), true);
    const lockedTask = language === 'ar' ? 'مهمة أثناء القفل KEY-606' : 'Task during the lock KEY-606';
    await task(lockedTask);
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.body===${JSON.stringify(lockedTask)}&&r.status==='suppressed')`, 30000);
    await pause(1200);
    assert.deepEqual(await popupSources(), [], 'no pop-up while locked');
    assert.equal(await evaluate('[...document.body.children].filter(e=>!e.hasAttribute("data-quiet-lock")&&!e.querySelector("[data-quiet-lock]")).every(e=>e.inert)'), true, 'everything behind the lock is inert');
    await shot('08-quiet-lock');
    await click('[data-quiet-lock-bypass]');
    await until('!document.querySelector("[data-quiet-lock]") && !!document.querySelector("[data-quiet-lock-note]")', 10000);
    await shot('09-bypassed-note');
    await click('[data-quiet-lock-settings]');
    await until('!!document.querySelector("div[data-notification-settings] [data-quiet-times]")', 15000);
    await evaluate('document.querySelector("[data-quiet-times]").scrollIntoView({block:"start"});0');
    await shot('10-quiet-settings');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await pause(500);
    // A new lock with bypass turned off: no bypass button, the lock stays.
    await allDay('wird-b', false);
    await until('!!document.querySelector("[data-quiet-lock] [data-quiet-lock-strict]")', 20000);
    assert.equal(await evaluate('!!document.querySelector("[data-quiet-lock-bypass]")'), false);
    await evaluate('window.electronAPI.notifications.lockBypass().then(()=>"opened",()=>"refused")').then(result => assert.equal(result, 'refused'));
    await shot('11-strict-lock');
    await setPrefs({});
    await until('!document.querySelector("[data-quiet-lock]")', 20000);
    ok('quiet-time-lock-bypass-and-strict');

    // 5. Turning the Athan add-on off hides its notifications; turning it back on shows them again.
    await evaluate('window.electronAPI.addons.setEnabled("athan", false)');
    await until(`!(await window.electronAPI.notifications.history()).some(r=>r.kind==='prayer')`, 10000);
    await click('[data-app-launcher]');
    await until('!!document.querySelector("#app-launcher-panel:not([hidden]) [data-notification-bell]")');
    await click('#app-launcher-panel [data-notification-bell]');
    await until('!!document.querySelector("[data-notification-history]") && !document.querySelector("[data-notification-group=athan]") && !!document.querySelector("[data-notification-group=tasks]")');
    await shot('07-athan-off');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await evaluate('window.electronAPI.addons.setEnabled("athan", true)');
    await until(`(await window.electronAPI.notifications.history()).some(r=>r.kind==='prayer')`, 10000);
    ok('turned-off-addon-hidden-and-back');

    const overflow = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    assert.ok(overflow <= 1, 'no horizontal overflow');
    fs.writeFileSync(path.join(evidence, `${language}-results.json`), JSON.stringify({ language, dir, steps, errors }, null, 2));
    if (errors.length) throw new Error('Renderer errors: ' + errors.join('\n'));
    console.log('ALL PASS', language, steps.length);
    app.quit();
  })().catch(async error => { console.error(error); await shot('failure').catch(() => {}); fs.writeFileSync(path.join(evidence, `${language}-results.json`), JSON.stringify({ language, steps, errors, failure: String(error) }, null, 2)); app.exit(1); });
});
require('../../dist/main/index.js');
