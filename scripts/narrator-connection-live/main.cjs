// KEY-536 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_NARRATOR_DIR), evidence = process.env.BAGLIB_NARRATOR_EVIDENCE, lang = process.env.BAGLIB_NARRATOR_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(300); };
  const type = async (selector, text) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const timed = async code => { const start = Date.now(); const value = await evaluate(code); return { ...value, ms: Date.now() - start }; };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.sunnah && !!document.querySelector("footer")');
    if (lang === 'ar') {
      const named = async text => (await evaluate(`window.electronAPI.sunnah.narratorSearch(${JSON.stringify(text)})`)).data ?? [];
      const some = await named('مالك بن أنس'); check('search by name', some.length > 0, some.slice(0, 3));
      const pairs = [];
      for (const [a, b] of [['مالك بن أنس', 'يحيى بن سعيد'], ['أحمد بن محمد بن حنبل', 'عبد الرحمن بن صخر'], ['أحمد بن محمد بن حنبل', 'سلمان بن مر']]) {
        const first = (await named(a))[0], second = (await named(b))[0];
        if (!first || !second) { check('found ' + a + ' / ' + b, false, [first, second]); continue; }
        pairs.push([first.id, second.id]);
        const result = await timed(`window.electronAPI.sunnah.narratorConnection('${first.id}', '${second.id}')`);
        check(`path: ${a} to ${b}`, result.ok && result.ms < 15000 && Array.isArray(result.data?.path) && result.data.path.length >= 2 && result.data.path[0].id === first.id && result.data.path.at(-1).id === second.id, { ms: result.ms, first, second, partial: result.data?.partial, path: result.data?.path?.map(s => s.relation + ' ' + s.name.slice(0, 40) + ' ' + s.deathYear), teachers: result.data?.teachers.total, students: result.data?.students.total });
      }
      if (pairs.length) {
        const back = await evaluate(`Promise.all([window.electronAPI.sunnah.narratorConnection('${pairs[0][0]}', '${pairs[0][1]}'), window.electronAPI.sunnah.narratorConnection('${pairs[0][1]}', '${pairs[0][0]}')].map(p => p.catch(e => ({ ok: false }))))`);
        check('asked twice at once, the last answer comes', back[1].ok);
        const one = await evaluate(`window.electronAPI.sunnah.narratorConnection('${pairs[0][1]}', '${pairs[0][0]}')`);
        check('the same length both ways', (one.data.path?.length ?? 0) >= 2 && (one.data.path?.length ?? 0) === (back[1].data.path?.length ?? 0));
      }
      const bad = await evaluate("Promise.all([window.electronAPI.sunnah.narratorConnection('x', '1'), window.electronAPI.sunnah.narratorSearch(5)])");
      check('what is no narrator is refused', bad.every(item => !item.ok));
    }
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=sunnah]')`); await until("!document.querySelector('[data-splash-brand]')"); await pause(1500);
    await click('[data-nav-item=sunnah]'); const button = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'الموضوعات والإحصاءات' : 'Subjects and statistics')})`;
    await until(`!!${button}`, 'insights', 400); await pause(800); await evaluate(`${button}.click()`);
    const statsTab = `[...document.querySelectorAll('.sunnah-insights [role=group] button')].find(b => b.textContent.trim() === ${JSON.stringify(lang === 'ar' ? 'الإحصاءات' : 'Statistics')})`;
    await until(`!!${statsTab}`, 'statistics tab', 200); await pause(300); await evaluate(`${statsTab}.click()`);
    await until("!!document.querySelector('.sunnah-subjects li button[aria-expanded]') && document.querySelectorAll('.sunnah-subjects [lang=ar]').length > 5", 'narrators', 600); await pause(800);
    await evaluate("[...document.querySelectorAll('.sunnah-subjects li button[aria-expanded]')].find(b => b.querySelector('[lang=ar]')).click()");
    await until("!!document.querySelector('[data-narrator-connection] summary')", 'card'); await pause(400);
    await evaluate("document.querySelector('[data-narrator-connection] summary').click()"); await pause(200);
    await type('[data-connection-search]', 'ققققققق');
    await until("!!document.querySelector('[data-narrator-connection] ul li')", 'nobody', 60).catch(() => {});
    check('nobody of this name', await evaluate(`!document.querySelector('[data-connection-choice]') && document.querySelector('[data-narrator-connection]').textContent.includes(${JSON.stringify(lang === 'ar' ? 'لا راوي بهذا الاسم.' : 'No narrator of this name.')})`));
    await type('[data-connection-search]', 'مالك بن أنس'); await until("!!document.querySelector('[data-connection-choice]')", 'choices');
    await click('[data-connection-choice]'); await until("!!document.querySelector('[data-connection-ready]')", 'connection', 300); await pause(400);
    const relationTexts = lang === 'ar' ? ['روى عن', 'روى عنه'] : ['narrated from', 'narrated to'];
    check('the way, from one to the other', await evaluate(`((steps, rels) => steps.length > 1 && steps[0].dataset.connectionStep === 'start' && steps.slice(1).every(e => (e.dataset.connectionStep === 'teacher' || e.dataset.connectionStep === 'student') && rels.some(r => e.textContent.includes(r))))([...document.querySelectorAll('[data-connection-step]')], ${JSON.stringify(relationTexts)})`), await evaluate("[...document.querySelectorAll('[data-connection-step]')].map(e => e.textContent)"));
    check('shared teachers or students shown', await evaluate("document.querySelectorAll('[data-connection-shared]').length > 0"), await evaluate("[...document.querySelectorAll('[data-connection-shared]')].map(e => e.dataset.connectionShared)"));
    await evaluate("document.querySelector('[data-narrator-connection]').scrollIntoView()"); await shot('connection');
    win.setContentSize(420, 800); await pause(800);
    check('fits a narrow window', await evaluate("(e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('[data-narrator-connection]'))"));
    await shot('narrow'); win.setContentSize(1300, 900); await pause(300);
    const id = await evaluate("document.querySelector('[data-sunnah-narrator]').dataset.sunnahNarrator");
    await evaluate("[...document.querySelectorAll('[data-connection-person]')].at(-1).click()");
    await until(`document.querySelector('[data-sunnah-narrator]') && document.querySelector('[data-sunnah-narrator]').dataset.sunnahNarrator !== '${id}'`, 'other card', 60).then(() => check('a narrator of the way opens', true), () => check('a narrator of the way opens', false));
    check('no errors', errors.length === 0, errors.slice(0, 2));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
