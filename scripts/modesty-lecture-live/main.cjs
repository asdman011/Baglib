// See run.mjs. KEY-638 live check: BagLib's own lecture player. The user's poem video (a woman reads Sonnet 18) is
// covered while it plays; the Arabic real-file lecture (a man) shows; Alt+click shows and covers again.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const stage = process.env.BAGLIB_STAGE || 'seed';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const poemFolder = 'M:\\مقاطع مميزة\\غربي\\Poetry';
const poem = fs.readdirSync(poemFolder).map(name => path.join(poemFolder, name)).find(file => /Sonnet 18/.test(file) && file.endsWith('.mp4'));
const files = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8')).files;
const lecture = path.resolve('tests/real-files', files.find(f => f.kind === 'video' && /\/ar\//.test(f.path)).path);
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const checks = [];
  const check = (name, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? 'PASS' : 'FAIL', lang, name, JSON.stringify(detail)?.slice(0, 700)); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    if (stage === 'seed') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-first-run-seen', '1')`);
      const added = await evaluate(`window.electronAPI.lectures.addPaths(${JSON.stringify([poem, lecture])})`);
      console.log('RESULT', lang, 'SEEDED', added.length);
      app.exit(0);
      return;
    }
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`!!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    const list = await evaluate('window.electronAPI.lectures.list()');
    const open = async match => {
      const item = list.find(l => match.test(l.path));
      await evaluate('document.querySelector("[data-nav-item=lectures]").click(); true;');
      await pause(500); await evaluate('document.querySelector("[data-lecture-back-to-list]")?.click(); true;');
      await until(`!!document.querySelector('[data-lecture-row="${item.id}"] [data-lecture-select]')`, 'row');
      await evaluate(`document.querySelector('[data-lecture-row="${item.id}"] [data-lecture-select]').click(); true;`);
      await until("(() => { const v = document.querySelector('video[data-lecture-player]'); return v && v.readyState >= 2; })()", 'video ready', 150);
      await evaluate("(() => { const v = document.querySelector('video[data-lecture-player]'); v.muted = true; return v.play().then(() => true, () => false); })()");
    };
    const watch = async (seconds, stopWhen) => {
      const seen = [];
      for (let i = 0; i < seconds * 2; i++) {
        await pause(500);
        const s = await evaluate("(() => { const v = document.querySelector('video[data-lecture-player]'); return { mode: v.dataset.modesty, filter: v.style.filter || 'none', patches: document.querySelectorAll('[data-video-modesty-patch]').length, t: Math.round(v.currentTime), playing: !v.paused }; })()");
        seen.push(s);
        if (stopWhen?.(s)) break;
      }
      return seen;
    };
    // The poem: before the first check the video is blurred; while it plays, the woman is covered.
    await open(/Sonnet 18/);
    const poemSeen = await watch(40, s => s.mode === 'faces' && s.patches > 0 && s.t > 3);
    const first = poemSeen[0], covered = poemSeen.find(s => s.mode === 'faces' && s.patches > 0);
    fs.writeFileSync(path.join(evidence, `poem-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    check('the poem video is never shown uncovered before it is checked', first.mode !== 'clear' || first.filter === 'none', first);
    check('while the poem plays, the woman reading it is covered', Boolean(covered), poemSeen.map(s => `${s.t}:${s.mode}:${s.patches}`).join(' '));
    const shown = await evaluate("(() => { const v = document.querySelector('video[data-lecture-player]'); const r = v.getBoundingClientRect(); v.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, clientX: r.left + 20, clientY: r.top + 20 })); return new Promise(res => setTimeout(() => res({ mode: v.dataset.modesty, patches: document.querySelectorAll('[data-video-modesty-patch]').length, filter: v.style.filter || 'none' }), 500)); })()");
    const again = await evaluate("(() => { const v = document.querySelector('video[data-lecture-player]'); const r = v.getBoundingClientRect(); v.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, clientX: r.left + 20, clientY: r.top + 20 })); return new Promise(res => setTimeout(() => res({ mode: v.dataset.modesty, patches: document.querySelectorAll('[data-video-modesty-patch]').length, filter: v.style.filter || 'none' }), 2000)); })()");
    check('Alt+click shows the video, and Alt+click again covers it again', shown.mode === 'shown' && shown.patches === 0 && shown.filter === 'none' && again.mode !== 'shown' && (again.patches > 0 || /blur/.test(again.filter)), { shown, again });
    // The Arabic lecture: a man speaks; it shows.
    await open(/ايمن/);
    const lectureSeen = await watch(20, s => s.mode === 'clear' && s.t > 2);
    fs.writeFileSync(path.join(evidence, `lecture-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    const last = lectureSeen[lectureSeen.length - 1];
    check('the Arabic lecture (a man) shows without blur', last.mode === 'clear' && last.filter === 'none' && last.patches === 0, lectureSeen.map(s => `${s.t}:${s.mode}`).join(' '));
    const dir = await evaluate("document.documentElement.dir");
    check('page direction follows the language', dir === (lang === 'ar' ? 'rtl' : 'ltr'), dir);
    console.log('RESULT', lang, checks.every(Boolean) ? 'PASS' : 'FAIL', `${checks.filter(Boolean).length}/${checks.length}`);
    app.exit(checks.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
