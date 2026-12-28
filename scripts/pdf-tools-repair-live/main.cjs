// KEY-895, 892, 891, 893, 894 live check: words are really removed from Arabic PDFs, text is written on a page, a new document
// opens over the whole window, the grid of pages stands beside the tools, and every entry of the tool list leads somewhere.
// Off-screen, a profile of its own that is deleted at the end. Run after build:main and build:renderer:
//   node scripts/pdf-tools-repair-live/run.cjs en   (and ar)        BAGLIB_ONLY=write,grid for some parts only
// A build in another folder is used with BAGLIB_BUILD=<folder>. The real files are copied from tests/real-files.
const { app, dialog } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const { spawnSync, execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..'), lang = process.argv.includes('ar') ? 'ar' : 'en', build = path.resolve(process.env.BAGLIB_BUILD || root);
const profile = path.join(root, '.baglib-data', `pdf-tools-repair-live-${lang}-${process.pid}`), evidence = path.join(root, '.baglib-data', 'pdf-tools-repair-evidence');
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
require('../lib/live-cleanup.cjs')(profile);
app.setPath('userData', profile); app.setAppPath(root);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0', BAGLIB_DATA_DIR: profile });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [], begun = Date.now();
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang} ${Math.round((Date.now() - begun) / 1000)}s: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
// The engine of this run is a program of its own: it ends with the check, and only it.
const finish = code => {
  spawnSync('taskkill', ['/PID', String(process.pid), '/T', '/F'], { windowsHide: true });
  app.exit(code);
};
const over = () => { console.log(failures.length ? `FAILED ${lang}: ${failures.join('; ')}` : `ALL PASSED ${lang}`); finish(failures.length ? 1 : 0); };
setTimeout(() => { console.log('TIMEOUT'); finish(2); }, 420_000).unref();
let saveTo = '';
dialog.showSaveDialog = async () => ({ canceled: false, filePath: saveTo });
const real = path.join(root, 'tests/real-files'), find = (folder, part) => path.join(real, folder, fs.readdirSync(path.join(real, folder)).find(name => name.includes(part)));
const python = path.join(root, '.baglib-data/pdf-engine/venv/Scripts/python.exe');
/** What MuPDF, a reader BagLib does not search with, reads in a file: how often each word stands there; the size and turn of each page. */
const read = (file, ...words) => JSON.parse(execFileSync(python, ['-X', 'utf8', '-c', `import sys,json,unicodedata,re
try: import pymupdf
except ImportError: import fitz as pymupdf
d=pymupdf.open(sys.argv[1]); plain=lambda t: re.sub('[\\u064b-\\u065f\\u0670\\u0640\\ufeff]','',unicodedata.normalize('NFKC',t)).replace('\\u06cc','\\u064a').replace('\\u06be','\\u0647')
t=[plain(p.get_text(sort=False)) for p in d]
print(json.dumps({'pages':len(d),'turns':[p.rotation for p in d][:6],'words':{w:sum(x.count(plain(w)) for x in t) for w in sys.argv[2:]},'first':t[0][:300],'annots':sum(len(list(p.annots())) for p in d)}))`, file, ...words], { encoding: 'utf8', maxBuffer: 1 << 26 }));
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.setAudioMuted(true);
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', lang, error.message); failures.push('error'); }).finally(over));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 300)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await js(code).catch(() => false); if (value) return value; await pause(100); } throw new Error(`timed out: ${label}`); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const strings = fs.readFileSync(path.join(root, `src/renderer/locales/${lang}.ts`), 'utf8');
  const T = key => { const found = strings.match(new RegExp(`^\\s*'?${key}'?:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`, 'm'))?.[1]; if (!found) throw new Error('no text ' + key); return Function('return ' + found)(); };
  const TOP = "([...document.querySelectorAll('[data-pdf-workstation]')].at(-1))";
  const button = (label, within = 'document') => `[...${within}.querySelectorAll('button')].filter(b => b.offsetParent && (b.textContent.trim() === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)})).at(-1)`;
  const press = async (label, within) => { await until(`(() => { const b = ${button(label, within)}; return b && !b.disabled; })()`, 'button ' + label); await jobNow(); await js(`${button(label, within)}.click()`); await pause(350); };
  const click = async selector => { await until(`!!document.querySelector(${JSON.stringify(selector)})`, selector); await js(`document.querySelector(${JSON.stringify(selector)}).click()`); await pause(400); };
  const fill = async (element, value) => { await js(`(() => { const e = ${element}; e.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`); await pause(150); };
  /** A real click of the mouse where the element is seen; false when something else lies over it. */
  const mouse = async element => {
    const at = await js(`(() => { const e = ${element}; if (!e) return null; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y); return { x, y, free: !!hit && (e === hit || e.contains(hit) || hit.contains(e)), by: hit?.outerHTML.slice(0, 120) }; })()`);
    if (!at) return { free: false, by: 'not there' };
    const send = (type, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(at.x), y: Math.round(at.y), ...extra });
    send('mouseMove'); await pause(250); send('mouseDown', { button: 'left', clickCount: 1 }); send('mouseUp', { button: 'left', clickCount: 1 }); await pause(350);
    return at;
  };
  const open = async id => {
    await win.loadURL('app://-/');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'the app'); await pause(700);
    await js("document.querySelector('[data-nav-item=library]').click()");
    await until(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === 'Book ${id}'); while (e) { const b = [...e.querySelectorAll('button')].find(b => /^(Read|قراءة)$/.test(b.title) || /^(Read|قراءة)$/.test(b.textContent.trim())); if (b) { b.click(); return true; } e = e.parentElement; } })()`, 'the book ' + id);
    await until("!!document.querySelector('[data-reader-bar-section=menu]')", 'the reader'); await pause(1800);
  };
  const tool = async (id, section = 'menu') => { await click(`[data-reader-bar-section=${section}]`); await pause(1200);
    // The button shuts a panel that is still open; pressed again, it shows the list.
    if (!await js("!!document.querySelector('[data-reader-chrome=tools]')")) await click(`[data-reader-bar-section=${section}]`); await until(`!!document.querySelector('[data-pdf-tool-item="${id}"]')`, 'tool ' + id); await until(`!document.querySelector('[data-pdf-tool-item="${id}"]').disabled`, 'tool ready ' + id, 40_000); await js(`document.querySelector('[data-pdf-tool-item="${id}"]').click()`); await pause(900); };
  let lastJob = '';
  /** The answer to the job that was started last: the page is also drawn by a job of its own. */
  const jobNow = async (frame = TOP) => { lastJob = await js(`${frame}?.dataset.pdfJobId ?? ''`); };
  const jobDone = async (label, frame = TOP) => {
    await until(`${frame}.dataset.pdfJobId !== ${JSON.stringify(lastJob)} && ['completed', 'failed', 'cancelled'].includes(${frame}.dataset.pdfJobState)`, label, 120_000); await pause(900);
    // The page may be drawn anew by now.
    await until(`${frame}.dataset.pdfJobState !== 'running'`, label, 60_000); await pause(300);
    return js(`({ state: ${frame}.dataset.pdfJobState, alert: [...${frame}.querySelectorAll('[role=alert]')].map(e => e.innerText).join(' | '), replaced: ${frame}.querySelector('[data-pdf-replaced]')?.innerText ?? '', notice: ${frame}.querySelector('[data-pdf-notice]')?.innerText ?? '' })`);
  };
  /** Saves what waits at the foot of the panel: a copy, or over the book. */
  const save = async (mode, frame = TOP) => {
    await until(`!!${frame}.querySelector('[data-pdf-staged-outputs] select')`, 'the save button', 30_000);
    await fill(`${frame}.querySelector('[data-pdf-staged-outputs] select')`, mode); await until(`!([...${frame}.querySelectorAll('[data-pdf-staged-outputs] button')].at(-1).disabled)`, 'the save button is ready'); await js(`[...${frame}.querySelectorAll('[data-pdf-staged-outputs] button')].at(-1).click()`);
    // After saving over the book it is opened anew, and the panel closes.
    await until(mode === 'copy' ? `${frame}.innerText.includes(${JSON.stringify(T('pdfSuiteSaved'))})` : `!${frame}.querySelector('[data-pdf-staged-outputs]')`, 'saved', 30_000); await pause(800);
  };

  win.setContentSize(1280, 860); win.show();
  await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'the app');
  const printed = path.join(profile, 'printed'); fs.mkdirSync(printed, { recursive: true });
  spawnSync(process.execPath, [path.join(root, 'tests/fixtures/print-arabic-pdf.cjs'), printed], { windowsHide: true, timeout: 60_000 });
  const files = { arabic: find('pdf/ar/text-layer', 'الدفاع'), english: find('pdf/en/text-layer', 'lyrics'), sound: path.join(printed, 'sound.pdf'), slipped: path.join(printed, 'slipped.pdf') };
  for (const [id, file] of Object.entries(files)) { files[id] = path.join(profile, id + '.pdf'); fs.copyFileSync(file, files[id]); }
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true })"); await js("window.electronAPI.settings.set('shell.navPinned.v1', true)");
  for (const [id, file] of Object.entries(files)) await js(`window.electronAPI.addBook(${JSON.stringify({ id: 'book-' + id, title: 'Book ' + id, author: 'x', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: file, language: id === 'english' ? 'en' : 'ar' })})`);
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', 'light')`);
  const own = lang === 'ar' ? 'arabic' : 'english', words = lang === 'ar' ? 'ملاحظة عربية مكتوبة على الورقة' : 'An English remark written here';
  const parts = {
    // KEY-892
    write: async () => {
      await open(own); await tool('edit-content'); await press(T('pdfAddText'));
      const offered = await js(`${TOP}.querySelector('[data-pdf-write-text]')?.innerText ?? ''`);
      check('write: the form of the new text is there', !!offered);
      await fill(`${TOP}.querySelector('[data-pdf-write-text] textarea')`, words); await press(T('pdfApplyStaged'));
      const done = await jobDone('writing'); check('write: it is written, no missing component', done.state === 'completed' && !done.alert, done);
      await shot('write'); await save('overwrite');
      const after = read(files[own], words); check('write: the words are in the saved book', after.words[words] === 1, after);
      await open(own); await shot('write-reopened');
      const seen = await until(`(() => { const t = [...document.querySelectorAll('.textLayer')].map(e => e.textContent).join(' ').normalize('NFKC'); return ${JSON.stringify(words.split(' '))}.every(w => t.includes(w)); })()`, 'the words on the page', 15_000).catch(() => false);
      check('write: they are on the page after opening it again', !!seen);
    },
    // KEY-895: "Replace words" and the search of the hiding tool
    replace: async () => {
      await open('sound'); await tool('edit-content'); await press(T('stirlingInplaceText'));
      await fill(`${TOP}.querySelector('[data-pdf-find]')`, 'كتاب'); await fill(`${TOP}.querySelector('[data-pdf-replacement]')`, 'سفر'); await press(T('pdfApplyReplacements'));
      const done = await jobDone('replacing'); check('replace: says how many places it changed', done.state === 'completed' && /[2٢]/.test(done.replaced), done);
      await shot('replace'); saveTo = path.join(profile, 'replaced.pdf'); await save('copy');
      const after = read(saveTo, 'كتاب', 'سفر'); check('replace: no place is left', after.words['كتاب'] === 0 && after.words['سفر'] === 2, after.words);
    },
    find: async () => {
      for (const [id, word] of [['sound', 'رب العالمين'], ['slipped', 'القياس']]) {
        await open(id); await tool('redact');
        const area = `[...${TOP}.querySelectorAll('textarea')].at(-1)`;
        await press(T('stirlingAutoRedactMode')); await until(`!!${area}`, 'where the words go');
        await fill(area, word); await until(`!${TOP}.querySelector('[data-redact-find] button').disabled`, 'the button to find'); await jobNow(); await js(`${TOP}.querySelector('[data-redact-find] button').click()`);
        await jobDone('finding'); const said = await until(`${TOP}.querySelector('[data-redact-found]')?.innerText`, 'what was found');
        if (id === 'sound') check('find words: all places of a phrase', /^\D*[3٣]/.test(said), said);
        else check('find words: says that it cannot be sure', said.includes(T('pdfWordsUnsure').split('{')[0].trim()), said);
        await shot('find-' + id);
      }
    },
    // KEY-895: "Remove words for good"
    remove: async () => {
      for (const [id, word] of [['sound', 'الصفحة'], ['slipped', 'رب العالمين'], ['arabic', 'أفغانستان'], ['english', 'Sonnet']]) {
        await open(id); await click('[data-reader-bar-section=menu]'); await js(`${TOP}.querySelector('[data-pdf-tools-home]')?.scrollIntoView()`);
        if (!await js(`!!${TOP}.querySelector('[data-pdf-tools-home]')`)) { await js(`document.querySelector('[data-pdf-tool-item="crop"]').click()`); await pause(600); await js("document.querySelector('[data-stirling-tool-modal] button').click()"); await pause(400); } else await js(`${TOP}.querySelector('[data-pdf-tools-home]').click()`);
        await until(`!!document.querySelector('[data-tool-card="auto-redact"]')`, 'the hub'); await js(`document.querySelector('[data-tool-card="auto-redact"]').click()`);
        const MODAL = "document.querySelector('[data-stirling-tool-modal]')"; await until(`!!${MODAL}`, 'the window of the tool'); await pause(500);
        if (await js(`!${MODAL}.querySelector('[data-tool-file]')`)) await js(`document.querySelector('[data-tool-book="book-${id}"]').click()`);
        await fill(`(${MODAL}.querySelector('textarea') ?? [...${MODAL}.querySelectorAll('input:not([type=checkbox]):not([type=number]):not([type=search])')][0])`, word); await js(`${MODAL}.querySelector('[data-tool-run]').click()`);
        await until(`!!${MODAL}.querySelector('[data-tool-result], [data-tool-error]')`, 'the result', 240_000); await pause(500);
        const said = await js(`({ error: ${MODAL}.querySelector('[data-tool-error]')?.innerText, result: ${MODAL}.querySelector('[data-tool-result]')?.innerText, notice: ${MODAL}.querySelector('[data-tool-notice]')?.dataset.toolNotice })`);
        await shot('remove-' + id);
        if (id === 'slipped') { check('remove slipped: does not say "Done"', !!said.error || !!said.notice && !said.result.includes(T('pdfToolDone')), said); continue; }
        if (said.error) { check(`remove ${id}`, false, said); continue; }
        saveTo = path.join(profile, `removed-${id}.pdf`); await js(`${MODAL}.querySelector('[data-tool-save]').click()`); await until(`!!${MODAL}.querySelector('[data-tool-note]')`, 'saved');
        const before = read(files[id], word), after = read(saveTo, word); check(`remove ${id}: «${word}» is gone for another reader too`, before.words[word] > 0 && after.words[word] === 0 && after.pages === before.pages, { before: before.words, after: after.words, said: said.result.split('\n').slice(0, 3), notice: said.notice });
      }
    },
    // KEY-891
    blank: async () => {
      const before = fs.readFileSync(files[own]);
      await open(own); await click('[data-reader-bar-section=menu]'); await click('[data-reader-create]'); await until("document.querySelectorAll('[data-pdf-workstation]').length > 1", 'the new document'); await until(`!!${TOP}.querySelector('.pdf-page-container, [data-pdf-page-preview]')`, 'the new page', 15_000).catch(error => check('blank: the page is seen', false)); await pause(800);
      const box = await js(`(() => { const r = ${TOP}.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight].map(Math.round); })()`);
      check('blank: it takes the whole window', box[2] >= box[4] - 2 && box[1] + box[3] >= box[5] - 2 && box[1] < 60, box);
      await shot('blank');
      const saves = `${TOP}.innerText`; console.log('blank says:', (await js(saves)).replace(/\s+/g, ' ').slice(0, 300));
      const make = await js(`[...${TOP}.querySelectorAll('button')].filter(b => b.offsetParent && !b.disabled).map(b => (b.textContent.trim() || b.getAttribute('aria-label') || '')).filter(Boolean).join(' · ')`); console.log('blank buttons:', make.slice(0, 700));
      if (await js(`!${TOP}.querySelector('[data-pdf-write-text]')`)) await press(T('pdfAddText'), TOP);
      await until(`!!${TOP}.querySelector('[data-pdf-write-text] textarea')`, 'the form'); await fill(`${TOP}.querySelector('[data-pdf-write-text] textarea')`, words); await press(T('pdfApplyStaged'), TOP);
      const done = await jobDone('writing on the new page'); check('blank: it can be written on', done.state === 'completed' && !done.alert, done); await shot('blank-written');
      saveTo = path.join(profile, 'blank.pdf'); await save('copy'); const after = read(saveTo, words); check('blank: it is saved with its words', after.words[words] === 1 && after.pages === 1, after);
      await press(T('studyClose'), TOP); await pause(500);
      check('blank: closing it leads back to the book', await js("document.querySelectorAll('[data-pdf-workstation]').length") === 1); check('blank: the book is unchanged', before.equals(fs.readFileSync(files[own])));
    },
    // KEY-893
    grid: async () => {
      const dock = "[...document.querySelectorAll('[data-reader-tool-dock]')].some(e => e.offsetParent || getComputedStyle(e).display !== 'none')", card = n => `[...document.querySelectorAll('[data-page-editor-card]')][${n}]`;
      const action = (n, key) => `${card(n)}?.querySelector('[data-page-editor-actions] button[aria-label=' + JSON.stringify(${JSON.stringify(T(key))}) + ']')`;
      for (const size of [[1280, 860], [800, 600]]) {
        win.setContentSize(...size); await open('arabic'); const name = size[0] === 800 ? 'grid-small' : 'grid';
        await tool('organize', 'menu'); await until(`!!${card(1)}`, 'the grid', 40_000); await pause(1500); await shot(name);
        const places = await js(`(() => { const c = ${card(0)}.getBoundingClientRect(), p = document.querySelector('[data-reader-chrome=tools]')?.getBoundingClientRect(); return { card: [c.left, c.right].map(Math.round), panel: p && [p.left, p.right].map(Math.round) }; })()`);
        check(`${name}: page 1 stands beside the panel`, !places.panel || places.card[0] >= places.panel[1] - 1 || places.card[1] <= places.panel[0] + 1, places);
        check(`${name}: the marking tools are away`, !await js(dock));
        const chosen = await mouse(`${card(0)}?.querySelector('input[type=checkbox]')`); check(`${name}: page 1 can be chosen`, chosen.free && await js(`${card(0)}.dataset.selected === 'true'`), chosen);
        const id = "(n => [...document.querySelectorAll('[data-page-editor-card]')][n].querySelector('img, canvas')?.getAttribute('alt') ?? '')";
        await js(`${card(0)}.scrollIntoView({ block: 'center' })`); await pause(300);
        const turned = await mouse(action(0, 'pdfPageEditorRotateRight')); check(`${name}: page 1 can be turned`, turned.free && (await js(`${card(0)}.innerText`)).includes('90°'), turned);
        const moved = await mouse(action(0, 'pdfPageEditorMoveRight')); check(`${name}: page 1 can be moved`, moved.free && (await js(`${card(1)}.innerText`)).includes('90°'), moved);
        const count = await js("document.querySelectorAll('[data-page-editor-card]').length"), gone = await mouse(action(0, 'pdfPageEditorDeletePage')); check(`${name}: a page can be deleted`, gone.free && await js("document.querySelectorAll('[data-page-editor-card]').length") === count - 1, gone);
        await mouse("document.querySelector('[data-page-editor-done]')"); check(`${name}: asks about changes that were not applied`, await js("!!document.querySelector('[data-page-editor-leave]')")); await shot(name + '-leave');
        if (size[0] === 800) { await mouse("document.querySelector('[data-page-editor-leave-discard]')"); await pause(500); check(`${name}: leads back to the page`, !await js("!!document.querySelector('[data-pdf-arranging]')") && await js("!!document.querySelector('.pdf-page-container')?.offsetParent")); check(`${name}: the marking tools are back`, await js(dock));
          await tool('organize', 'menu'); await until(`!!${card(1)}`, 'the grid again'); await pause(600); await mouse("document.querySelector('[data-page-editor-done]')"); check(`${name}: without changes it leaves at once`, !await js("!!document.querySelector('[data-pdf-arranging]')")); continue; }
        await jobNow(); await mouse(button(T('pdfPageEditorApplyChanges'), "document.querySelector('[data-page-editor-leave]')")); const done = await jobDone('applying the pages'); check(`${name}: the changes are applied`, done.state === 'completed' && !done.alert, done);
        await until("!!document.querySelector('[data-pdf-staged-outputs]')", 'the save buttons'); await pause(1200); await shot(name + '-applied');
        const twice = await js("document.querySelector('[data-pdf-arranging]') ? [...document.querySelectorAll('[data-page-editor-card]')].filter(c => /90°/.test(c.innerText)).length : 0"); check(`${name}: the turn is not offered a second time`, twice === 0, String(twice));
        saveTo = path.join(profile, 'arranged.pdf'); await save('copy'); const after = read(saveTo), was = read(files.arabic); check(`${name}: the saved file has them`, after.pages === was.pages - 1 && after.turns[0] === 90 && after.turns[1] === 0, after.turns);
      }
      win.setContentSize(1280, 860);
    },
    // KEY-894
    entries: async () => {
      await open(own); const MODAL = "document.querySelector('[data-stirling-tool-modal]')";
      await click('[data-reader-bar-section=menu]'); await pause(800);
      const list = await js("[...document.querySelectorAll('[data-pdf-tool-item]')].map(e => [e.dataset.pdfToolItem, e.disabled])"); console.log('entries:', JSON.stringify(list));
      check('entries: recognizing text stands once, with its own buttons', await js("!!document.querySelector('[data-ocr-panel-controls]')") && !list.some(([id]) => id === 'ocr'));
      for (const id of ['crop', 'inspect', 'repair-metadata']) {
        if (!list.some(([item]) => item === id)) { check(`entries: ${id} is not in the list`, true); continue; }
        await js(`document.querySelector('[data-pdf-tool-item="${id}"]').click()`); const there = await until(`!!${MODAL}?.querySelector('[data-tool-file]')`, id, 8000).catch(() => false); await pause(400); await shot('entry-' + id);
        check(`entries: ${id} opens its window with this book`, there && (await js(`${MODAL}.querySelector('[data-tool-file]').innerText`)).includes(own), there ? (await js(`${MODAL}.querySelector('h3').innerText`)) : '');
        if (id !== 'crop' && there) { await until(`!${MODAL}.querySelector('[data-tool-run]').disabled`, 'the button of ' + id); await js(`${MODAL}.querySelector('[data-tool-run]').click()`); await until(`!!${MODAL}.querySelector('[data-tool-result], [data-tool-error]')`, 'the result of ' + id, 120_000); await pause(400); const said = await js(`(${MODAL}.querySelector('[data-tool-error]') ?? ${MODAL}.querySelector('[data-tool-result]')).innerText`); check(`entries: ${id} does its work`, !await js(`!!${MODAL}.querySelector('[data-tool-error]')`), said.replace(/\s+/g, ' ').slice(0, 160)); await shot('entry-done-' + id); }
        await js(`(${button(T('close'), MODAL)} ?? ${MODAL}.querySelector('button')).click()`); await pause(400); if (await js("!!document.querySelector('[data-stirling-hub-close]')")) await click('[data-stirling-hub-close]');
        if (!await js(`!!document.querySelector('[data-pdf-tool-item="${id}"]')`)) await click('[data-reader-bar-section=menu]');
      }
    },
  };
  for (const name of (process.env.BAGLIB_ONLY || Object.keys(parts).join(',')).split(',')) await parts[name]().catch(async error => { check(name, false, error.message); await shot('fault-' + name); });
}
require(path.join(build, 'dist/main/boot.js'));
