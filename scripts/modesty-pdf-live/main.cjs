// See run.mjs. KEY-636 live check: pictures inside real PDFs (tests/real-files) are checked; women are covered,
// clear pictures and pages of text are not; scanned pages are not falsely covered.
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
const files = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8')).files;
const books = [
  { id: 'modesty-en-magazine', title: 'New Scientist', file: files.find(f => /New Scientist/.test(f.path)).path, pages: (process.env.PDF_PAGES || '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,18,20,22,24,26,28,30,32,34,36').split(',').map(Number) },
  { id: 'modesty-ar-scan', title: 'تفسير المعوذتين', file: files.find(f => /scanned-image-only/.test(f.path) && f.pages < 100).path, pages: [1, 2, 3] },
];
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
    await until('!!window.electronAPI?.addBook && !!document.querySelector("footer")', 'boot');
    if (stage === 'seed') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-first-run-seen', '1')`);
      for (const b of books) await evaluate(`window.electronAPI.addBook({ id: ${JSON.stringify(b.id)}, title: ${JSON.stringify(b.title)}, author: 'test', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: ${JSON.stringify(path.resolve('tests/real-files', b.file))} })`);
      console.log('RESULT', lang, 'SEEDED');
      app.exit(0);
      return;
    }
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`!!document.querySelector('footer')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    const libraryLabel = lang === 'ar' ? 'المكتبة' : 'Library', readLabel = lang === 'ar' ? 'قراءة' : 'Read';
    const tally = {};
    for (const book of books) {
      await evaluate(`document.querySelector('[data-app-launcher-panel] button[aria-label="${libraryLabel}"]')?.click() || document.querySelector('[data-nav-item=library]')?.click()`);
      await until(`[...document.querySelectorAll('*')].some(e => e.children.length === 0 && e.textContent.includes(${JSON.stringify(book.title)}))`, 'book in library');
      await evaluate(`(() => {
        const isRead = b => b.title === '${readLabel}' || b.textContent.trim() === '${readLabel}';
        let node = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.includes(${JSON.stringify(book.title)}));
        while (node && ![...node.querySelectorAll('button')].some(isRead)) node = node.parentElement;
        [...node.querySelectorAll('button')].find(isRead).click();
      })()`);
      await until("!!document.querySelector('.pdf-page-container canvas[data-pdf-painted-at]')", 'pdf painted', 600);
      const states = {};
      for (const page of book.pages) {
        await evaluate(`(() => {
          const input = [...document.querySelectorAll('input')].find(i => /صفحة|page/i.test(i.getAttribute('aria-label') || '') && !i.closest('[role=dialog]'));
          if (!input) return false;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${page}');
          input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
          if (input.form) input.form.requestSubmit(); else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          return true;
        })()`);
        await until(`!!document.querySelector('.pdf-page-container[data-page-number="${page}"] canvas[data-pdf-painted-at]')`, 'page ' + page, 100).catch(() => {});
        const has = await until(`(() => { const l = document.querySelector('.pdf-page-container[data-page-number="${page}"] [data-pdf-modesty-layer]'); return l && !l.dataset.pdfModestyLayer.split(',').includes('pending'); })()`, 'checked ' + page, 150).then(() => true, () => false);
        const info = await evaluate(`(() => { const c = document.querySelector('.pdf-page-container[data-page-number="${page}"]'); const l = c?.querySelector('[data-pdf-modesty-layer]'); return { modes: l ? l.dataset.pdfModestyLayer : '', patches: l ? l.querySelectorAll('[data-pdf-modesty=faces]').length : 0, covers: l ? l.querySelectorAll('[data-pdf-modesty=blur]').length : 0, verdicts: l ? [...l.querySelectorAll('[data-pdf-modesty-verdict]')].map(e => e.dataset.pdfModestyVerdict).join() : '' }; })()`);
        if (process.env.DEBUG_PDF) info.debug = await evaluate(`(() => { const c = document.querySelector('.pdf-page-container[data-page-number="${page}"]'); return { exists: !!c, painted: !!c?.querySelector('canvas[data-pdf-painted-at]'), containers: document.querySelectorAll('.pdf-page-container').length, numbers: [...document.querySelectorAll('.pdf-page-container')].slice(0, 5).map(e => e.dataset.pageNumber) }; })()`);
        if (process.env.REVEAL_PDF && info.covers) {
          info.revealed = await evaluate(`(() => { const c = document.querySelector('.pdf-page-container[data-page-number="${page}"]'); const b = c.querySelector('[data-pdf-modesty=blur]').getBoundingClientRect(); c.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 })); return new Promise(r => setTimeout(() => r({ left: c.querySelectorAll("[data-pdf-modesty=blur]").length, modes: c.querySelector("[data-pdf-modesty-layer]")?.dataset.pdfModestyLayer, box: [b.left, b.top, b.width, b.height], page: (() => { const p = c.getBoundingClientRect(); return [p.left, p.top, p.width, p.height]; })() }), 600)); })()`);
          fs.writeFileSync(path.join(evidence, `${book.id}-${lang}-p${page}-revealed.png`), (await win.webContents.capturePage()).toPNG());
        }
        states[page] = info;
        for (const m of info.modes.split(',').filter(Boolean)) tally[m] = (tally[m] || 0) + 1;
        if (has && /faces|blur/.test(info.modes)) { await pause(500); fs.writeFileSync(path.join(evidence, `${book.id}-${lang}-p${page}.png`), (await win.webContents.capturePage()).toPNG()); }
      }
      book.states = states;
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(800);
    }
    const mag = Object.values(books[0].states), scan = Object.values(books[1].states);
    check('magazine pictures are all checked (none left waiting)', mag.some(s => s.modes) && mag.every(s => !s.modes.includes('pending')), books[0].states);
    check('magazine: some pictures show, and women are covered by patches or blur', /clear/.test(mag.map(s => s.modes).join()) && mag.some(s => s.patches + s.covers > 0), tally);
    check('magazine: every picture with women has its patches, every blurred picture its cover', mag.every(s => (!s.modes.includes('faces') || s.patches > 0) && s.covers === s.modes.split(',').filter(m => m === 'blur').length), books[0].states);
    if (process.env.REVEAL_PDF) check('Alt+click shows a blurred picture', mag.filter(s => s.revealed).every(s => s.revealed.left === 0 && s.revealed.modes.includes('shown')), mag.map(s => s.revealed).filter(Boolean));
    check('scanned Arabic pages of text are not covered', scan.every(s => !/faces|blur/.test(s.modes)), books[1].states);
    const dir = await evaluate("document.documentElement.dir");
    check('page direction follows the language', dir === (lang === 'ar' ? 'rtl' : 'ltr'), dir);
    console.log('RESULT', lang, checks.every(Boolean) ? 'PASS' : 'FAIL', `${checks.filter(Boolean).length}/${checks.length}`);
    app.exit(checks.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
