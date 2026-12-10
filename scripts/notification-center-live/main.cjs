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
  const until = async (code, timeout = 60000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) { try { if (await evaluate(`(async()=>(${code}))()`)) return; } catch {} await pause(150); }
    throw new Error('Timed out ' + code + '\n' + await evaluate('document.body.innerText.slice(-1500)').catch(() => ''));
  };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shot = async name => { await pause(250); fs.writeFileSync(path.join(evidence, `${language}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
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
