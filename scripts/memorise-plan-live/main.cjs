// KEY-532 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_MEMOPLAN_DIR), evidence = process.env.BAGLIB_MEMOPLAN_EVIDENCE, lang = process.env.BAGLIB_MEMOPLAN_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 250) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const set = (selector, text) => evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(text))}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const menu = async selector => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + Math.min(20, r.height / 2) })); })()`);
    await until("!!document.querySelector('[data-menu-action=memorise]')", 'menu');
    await click('[data-menu-action=memorise]');
    await until("!!document.querySelector('[data-memorise-line]')", 'window'); await pause(400);
  };
  const shown = () => evaluate("[...document.querySelectorAll('[data-memorise-line]')].map(p => [...p.querySelectorAll('[data-memorise-word]')].map(w => w.textContent).join(' ')).join('\\n')");
  const count = kind => evaluate(`document.querySelectorAll('[data-memorise-${kind}]').length`);
  const level = async name => { await click(`[data-memorise-level=${name}]`); await pause(250); };
  const close = async () => { await evaluate("document.querySelector('[data-memorise]').closest('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await until("!document.querySelector('[data-memorise]')", 'closed', 30); };
  const plans = () => evaluate("window.electronAPI.settings.get('study.memorise.v1')");
  const day = n => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // Pace and memorising plans are in the advanced Statistics view, which is off by default.
  const nav = async (id, ready) => { await click(`[data-nav-item=${id}]`); if (id === 'statistics') { await pause(800); await evaluate("document.querySelector('[data-statistics-open-advanced]')?.click()"); } await until(ready, id); await pause(1200); };
  const step = () => evaluate("document.querySelector('[data-memorise-step]')?.dataset.memoriseStep");
  const next = async () => { await click('[data-memorise-step-next]'); await pause(200); };
  const start = async () => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=quran]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
  };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")');
    await start();
    await nav('statistics', "!!document.querySelector('[data-memorise-plans]')");
    check('empty at first', (await count('plans-empty')) === 1);

    await click('[data-nav-item=quran]');
    const input = `input[aria-label=${JSON.stringify(lang === 'ar' ? 'انتقال إلى صفحة...' : 'Jump to page...')}]`;
    await until(`!!document.querySelector('[data-quran-mushaf]') && !!document.querySelector(${JSON.stringify(input)})`, 'mushaf');
    await set(input, 42);
    await until(`document.querySelector(${JSON.stringify(input)})?.value === '42' && !!document.querySelector('[data-quran-ayah-actions]')`, 'page 42'); await pause(900);
    await click('[data-quran-ayah-actions]');
    await until("!!document.querySelector('[data-menu-action=memorise]')", 'ayah menu'); await click('[data-menu-action=memorise]');
    await until("!!document.querySelector('[data-memorise-line]')", 'window');
    await click('[data-memorise-plan-open]'); await until("!!document.querySelector('[data-memorise-plan-form]')");
    await set('[data-memorise-plan-field=from]', 255); await set('[data-memorise-plan-field=to]', 300); await pause(200);
    check('a plan beyond the surah is refused', await evaluate("document.querySelector('[data-memorise-plan-save]').disabled"));
    await set('[data-memorise-plan-field=to]', 260); await set('[data-memorise-plan-field=size]', 3); await pause(200);
    await shot('plan-form');
    await click('[data-memorise-plan-save]'); await until("!document.querySelector('[data-memorise-plan-form]')"); await pause(500);
    const made = (await plans())[0];
    check('two portions of three ayahs, the place only', made.portions.length === 2 && made.portions[0].from === 255 && !JSON.stringify(made).includes('ٱللَّهُ') && made.source.surah === 2, made.source);
    await close();

    // KEY-646 (14 Dec, the user's choice): Today shows only its cards, so the steps list is hidden there.
    // When it is hidden, today's portion is started from its plan in Statistics instead.
    await click('[data-nav-item=dashboard]'); await pause(2500);
    const stepsOnToday = await evaluate("!!document.querySelector('[data-dashboard-secondary]')");
    if (stepsOnToday) {
      await until("!!document.querySelector('[data-today-step^=memorise]')", 'today step'); await pause(800);
      check('it is a step of today', true);
      await evaluate("document.querySelector('[data-today-step^=memorise] [data-today-step-open]').click()");
    } else {
      check('Today keeps to its cards (KEY-646)', await evaluate("!document.querySelector('[data-today-step]')"));
      await nav('statistics', "!!document.querySelector('[data-memorise-task=learn]')");
      check('it is a task of its plan', true);
      await click('[data-memorise-task=learn]');
    }
    await until("!!document.querySelector('[data-memorise-step]')", 'session'); await pause(600);
    const kinds = [await step()];
    check('it begins with reading, nothing hidden', kinds[0] === 'read' && (await count('hidden')) === 0);
    await next(); kinds.push(await step());
    const oneLine = await count('hidden');
    check('then one ayah is said, the others stand', oneLine > 5 && (await count('word')) > 5);
    await shot('session-line');
    while (!(await evaluate("document.querySelector('[data-memorise-step]').dataset.memoriseStep === 'whole'")) && kinds.length < 30) { await next(); kinds.push(await step()); }
    check('line by line, then groups, then the whole', kinds.join() === 'read,line,line,line,group,group,whole', kinds);
    const whole = await count('hidden');
    check('the whole is hidden', whole > oneLine && (await evaluate("[...document.querySelectorAll('[data-memorise-line]')].every(p => p.querySelector('[data-memorise-hidden]'))")));
    await evaluate("document.querySelectorAll('[data-memorise-line]')[1].querySelector('[data-memorise-hidden]').click()"); await pause(200);
    await next();
    check('the line looked at comes again alone', (await step()) === 'weak' && (await count('hidden')) < whole);
    await next(); check('and then the whole', (await step()) === 'whole' && (await count('finish')) === 1);
    await shot('session-finish');
    await click('[data-memorise-finish]'); await until("!document.querySelector('[data-memorise]')"); await pause(600);
    const after = (await plans())[0].portions[0];
    check('the result is kept, due tomorrow', after.stage === 1 && after.due === day(1) && after.log[0].seen === 1 && after.log[0].words === whole && after.weak.join() === '1', after);
    check('today asks for nothing more of it', stepsOnToday ? (await evaluate("document.querySelectorAll('[data-today-step^=memorise]').length")) === 0 : (await evaluate("!document.querySelector('[data-memorise-task=learn]')")));

    // The next day.
    await evaluate(`window.electronAPI.settings.get('study.memorise.v1').then(all => { all[0].portions[0].due = '${day(0)}'; all[0].portions[0].log[0].day = '${day(-1)}'; return window.electronAPI.settings.set('study.memorise.v1', all); })`);
    await start();
    await nav('statistics', "!!document.querySelector('[data-memorise-task]')");
    check('again, and the next portion', JSON.stringify(await evaluate("[...document.querySelectorAll('[data-memorise-task]')].map(e => e.dataset.memoriseTask)")) === '["again","learn"]');
    await evaluate("document.querySelector('[data-memorise-plans]').scrollIntoView()"); await shot('plans');
    await click('[data-memorise-task=again]'); await until("!!document.querySelector('[data-memorise-step]')"); await pause(500);
    check('it begins with the whole', (await step()) === 'whole' && (await count('hidden')) === whole);
    await next(); check('then the place that was weak', (await step()) === 'weak');
    await next(); await click('[data-memorise-finish]'); await until("!document.querySelector('[data-memorise]')"); await pause(600);
    const firm = (await plans())[0].portions[0];
    check('firm: on to the third day', firm.stage === 2 && firm.due === day(1) && firm.log[1].seen === 0, firm);
    check('the panel follows', JSON.stringify(await evaluate("[...document.querySelectorAll('[data-memorise-task]')].map(e => e.dataset.memoriseTask)")) === '["learn"]');
    await click('[data-memorise-plan-remove]'); await pause(600);
    check('deleted', (await plans()).length === 0);
    await evaluate(`[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'تراجع' : 'Undo')}).at(-1).click()`); await pause(800);
    check('undo brings it back', (await plans())[0]?.portions[0].stage === 2);

    // A poem.
    await click('[data-nav-item=bayan]');
    await until("!!document.querySelector('input[type=search]') && !!document.querySelector('article h2 button')", 'bayan');
    const before = await evaluate("document.querySelector('article').textContent");
    await set('input[type=search]', 'قفا نبك من ذكرى حبيب ومنزل');
    await until(`!!document.querySelector('article h2 button') && document.querySelector('article').textContent !== ${JSON.stringify(before)}`, 'poem found', 400); await pause(1500); await click('article h2 button');
    await until("!!document.querySelector('[data-poem-heading]') && document.querySelectorAll('[data-poetry-row]').length > 20", 'poem'); await pause(800);
    await menu('[data-poem-heading]');
    await click('[data-memorise-plan-open]'); await set('[data-memorise-plan-field=to]', 4); await set('[data-memorise-plan-field=size]', 2); await pause(200);
    await click('[data-memorise-plan-save]'); await pause(800); await close();
    await nav('statistics', "document.querySelectorAll('[data-memorise-plan]').length === 2");
    await evaluate("document.querySelectorAll('[data-memorise-plan]')[1].querySelector('[data-memorise-task]').click()");
    await until("!!document.querySelector('[data-memorise-step]')", 'poem session'); await pause(600);
    check('the poem is read anew from its source', (await count('line')) === 2 && (await shown()).length > 40, await shown());
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-memorise] button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; })"));
    await shot('narrow');
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
