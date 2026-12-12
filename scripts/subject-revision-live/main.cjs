const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const profile = path.resolve(process.env.BAGLIB_KEY237_PROFILE);
const evidence = process.env.BAGLIB_KEY237_EVIDENCE;
assert.equal(path.dirname(profile), path.resolve('.baglib-data'));
assert.ok(path.basename(profile).startsWith('KEY-237-live-'));
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_, level, message) => { if (level >= 3) errors.push(message); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async code => {
    for (let attempt = 0; attempt < 200; attempt++) {
      try { if (await evaluate(code)) return; } catch { /* mounting */ }
      await pause(150);
    }
    throw Error('Timeout ' + code + '\n' + await evaluate('document.body.innerText.slice(-2000)'));
  };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`); return evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); };
  const shot = async name => {
    await until("!document.querySelector('[data-splash-brand]')");
    await pause(500);
    fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  win.webContents.on('did-finish-load', () => evaluate("window.electronAPI?.settings.set('onboarding.v1',{seen:true})").catch(() => {}));
  (async () => {
    win.setMinimumSize(320, 400);
    win.setContentSize(1280, 1000);
    win.show();
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate("window.electronAPI.settings.set('onboarding.v1',{seen:true})");
    const db = new Database(path.join(profile, 'data', 'baglib.db'));
    try {
      db.prepare("INSERT INTO category(id,name_ar,name_en) VALUES ('revision-live','\u062d\u064e\u062f\u0650\u064a\u062b Hadith','Hadith \u062d\u062f\u064a\u062b')").run();
      db.prepare("INSERT INTO work(id,title,primary_category_id) VALUES ('revision-live','Study Book','revision-live')").run();
      db.prepare("INSERT INTO reading_session(id,work_id,started_at,ended_at,pages_read) VALUES ('live-reading','revision-live','2026-11-01T10:00:00','2026-11-01T11:00:00',12)").run();
    } finally { db.close(); }
    const matrix = [];
    for (const lang of ['ar', 'en']) {
      await evaluate(`localStorage.setItem('baglib-lang','${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang==='${lang}' && !!document.querySelector('[data-dashboard-customize-btn]')`);
      await until("!document.querySelector('[data-splash-brand]')");
      assert.equal(await evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
      const card = await evaluate(`window.electronAPI.knowledgeCards.save(${JSON.stringify({front: 'Revision ' + lang + ' حديث', back: 'Answer جواب',sourceKind:'book',workId:'revision-live',sourceRef:'book:revision-live:' + lang})})`);
      await evaluate(`window.electronAPI.knowledgeCards.setMemorizing(${JSON.stringify(card.id)},true)`);
      const before = await evaluate('window.electronAPI.studyInsights.summary()');
      await click('[data-nav-item=notes]');
      await until("!!document.querySelector('[data-nav-item=notes-cards]')");
      await evaluate("document.querySelector('[data-nav-item=notes-cards]').click()");
      await until("!!document.querySelector('[data-start-review-button]')");
      await click('[data-start-review-button]');
      await until(`!!document.querySelector('[data-srs-card="${card.id}"]')`);
      await click('input[name=srs-confidence-screen][value="3"]');
      await click('[data-srs-reveal]');
      await until("!!document.querySelector('[data-srs-rating]')");
      await shot('review-' + lang + '-1280');
      await pause(2000);
      await click('[data-srs-rating="3"]');
      await until(`!document.querySelector('[data-srs-card="${card.id}"]')`);
      const after = await evaluate('window.electronAPI.studyInsights.summary()');
      const subject = after.subjects.find(item => item.en?.startsWith('Hadith'));
      const oldSubject = before.subjects.find(item => item.en?.startsWith('Hadith'));
      assert.ok(subject.revisionSeconds > (oldSubject?.revisionSeconds || 0));
      assert.equal(subject.seconds, 3600);
      assert.equal(after.seconds, before.seconds);
      await click('[data-srs-exit-button]');
      await click('[data-nav-item=dashboard]');
      await until("!!document.querySelector('[data-dashboard-customize-btn]')");
      await click('[data-dashboard-customize-btn]');
      const selector = '[data-customize-module-row="studyInsights"] [role=switch]';
      await until(`!!document.querySelector(${JSON.stringify(selector)})`);
      if (await evaluate(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-checked')==='false'`)) await click(selector);
      await click('[data-customize-close-btn]');
      await until("!!document.querySelector('[data-study-subject-hours] tbody tr')");
      const table = await evaluate(`(() => {const el=document.querySelector('[data-study-subject-hours]');return {headers:[...el.querySelectorAll('thead th')].map(e=>e.textContent),rows:[...el.querySelectorAll('tbody tr')].map(e=>[...e.children].map(c=>c.textContent)),overflow:el.scrollWidth>el.clientWidth};})()`);
      const expectedHours = (subject.revisionSeconds / 3600).toLocaleString(lang, {maximumFractionDigits:4});
      assert.equal(table.rows[0][2], expectedHours);
      assert.notEqual(expectedHours, Number(0).toLocaleString(lang));
      assert.equal(table.rows[0][1], Number(1).toLocaleString(lang));
      assert.equal(table.overflow, false);
      await evaluate("document.querySelector('[data-study-subject-hours]').scrollIntoView({block:'center'})");
      await shot('subject-hours-' + lang + '-1280');
      matrix.push({lang,width:1280,subject,table,passed:true});
    }
    assert.deepEqual(errors, [], 'zero renderer errors');
    const result = {matrix,passed:matrix.length,rendererErrors:errors.length};
    fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
    app.quit();
  })().catch(async error => { console.error(error); console.error(JSON.stringify({errors})); try { await shot('failure'); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
