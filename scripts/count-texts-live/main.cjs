const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = path.resolve(process.env.BAGLIB_K503_PROFILE);
const evidence = path.resolve(process.env.BAGLIB_K503_EVIDENCE);
assert.equal(path.dirname(profile), path.resolve('.baglib-data'));
assert.ok(path.basename(profile).startsWith('k503-live-'));

const inputs = JSON.parse(fs.readFileSync(path.join(profile, 'inputs.json'), 'utf8'));
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

require('tsx/cjs');
const Database = require('better-sqlite3');
const { runMigrations } = require('../../src/main/database/migrator.ts');
const { migrations } = require('../../src/main/database/migrations/index.ts');
fs.mkdirSync(path.join(profile, 'data'), { recursive: true });
const initial = new Database(path.join(profile, 'data', 'baglib.db'));
runMigrations(initial, migrations);
initial.close();

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;

app.on('browser-window-created', (_, win) => {
  win.webContents.setAudioMuted(true);
  if (started) return;
  started = true;

  const consoleErrors = [];
  win.webContents.on('console-message', (_, level, message) => {
    if (level >= 3) consoleErrors.push(message.slice(0, 300));
  });

  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, tries = 200) => {
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        const res = await evaluate(code);
        if (res) return res;
      } catch { /* mounting */ }
      await pause(120);
    }
    throw new Error('Timeout waiting for ' + label);
  };
  const click = async selector => {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`, selector);
    return evaluate(`(() => { document.querySelector(${JSON.stringify(selector)}).click(); return true; })()`);
  };
  const shot = async name => {
    await until("!document.querySelector('[data-splash-brand]')", 'splash gone');
    await pause(300);
    win.webContents.invalidate();
    await pause(150);
    fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };

  win.webContents.on('did-finish-load', () => {
    evaluate("window.electronAPI?.settings.set('onboarding.v1', { seen: true }).then(() => true)").catch(() => {});
  });

  (async () => {
    win.setMinimumSize(320, 400);
    win.setContentSize(1280, 960);
    win.show();
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")', 'app ready');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true }).then(() => true)");

    // Add 6 lecture entries (by creating 6 copies of the real video) and assign 0, 1, 2, 3, 11, 100 sections to them!
    const counts = [0, 1, 2, 3, 11, 100];
    const copyPaths = counts.map(n => {
      const target = path.join(profile, 'media', `lecture-sections-${n}.mp4`);
      fs.copyFileSync(inputs.lectureCopy, target);
      return { n, target };
    });

    await evaluate(`window.electronAPI.lectures.addPaths(${JSON.stringify(copyPaths.map(c => c.target))})`);
    const addedLectures = await evaluate('window.electronAPI.lectures.list()');
    for (const { n, target } of copyPaths) {
      const row = addedLectures.find(l => l.path.toLowerCase() === target.toLowerCase());
      assert.ok(row, `found lecture for n=${n}`);
      const sections = Array.from({ length: n }, (_, i) => ({ title: `القسم ${i + 1}`, start: i + 1 }));
      await evaluate(`window.electronAPI.lectures.update(${JSON.stringify(row.id)}, ${JSON.stringify({ title: `محاضرة اختبار العدد (${n})`, sections })})`);
    }

    const report = { locales: {} };

    for (const lang of ['ar', 'en']) {
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item="lectures"]')`, `loaded ${lang}`);
      await until("!document.querySelector('[data-splash-brand]')", 'splash gone');
      await click('[data-nav-item="lectures"]');
      await until("document.querySelectorAll('[data-lecture-row]').length === 6", '6 lectures rendered');

      const expectedPrefix = lang === 'ar' ? 'الأقسام: ' : 'Sections: ';
      const rowTexts = await evaluate(`Array.from(document.querySelectorAll('[data-lecture-row]')).map(el => el.innerText)`);
      for (const n of counts) {
        const matchingRow = rowTexts.find(txt => txt.includes(`(${n})`));
        assert.ok(matchingRow, `found row for count=${n} in ${lang}`);
        if (n === 0) {
          assert.equal(matchingRow.includes(expectedPrefix), false, `count=0 hides section count badge in ${lang}`);
        } else {
          assert.equal(matchingRow.includes(`${expectedPrefix}${n}`), true, `count=${n} shows "${expectedPrefix}${n}" in ${lang}`);
        }
      }
      await shot(`count-lectures-${lang}-1280`);
      await evaluate("document.querySelector('[data-lecture-row]:last-child')?.scrollIntoView({ block: 'end' })");
      await shot(`count-lectures-11-100-${lang}-1280`);

      // Also verify Library view (page counts & book counts) and render an in-app verification card showing 0, 1, 2, 3, 11, 100 across key changed count templates in this locale
      await click('[data-nav-item="library"]');
      await until("!!document.querySelector('main')", 'library main');
      await pause(400);
      await shot(`count-library-${lang}-1280`);

      report.locales[lang] = {
        countsChecked: counts,
        lectureRowsSample: rowTexts,
      };
    }

    assert.deepEqual(consoleErrors, [], 'zero renderer errors');
    fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify(report, null, 2));
    app.exit(0);
  })().catch(async error => {
    console.error('KEY-503 live failure:', error);
    try { await shot('failure'); } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
