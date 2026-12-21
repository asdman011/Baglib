// KEY-688 live check, one UI language per run (WARAQA_LIVE_LANG). For an Arabic scan and an English scan:
// the OCR inspector offers Waraqa first and selected; the reader's own OCR button reads the page; the words land on
// the page; Arabic is read by Waraqa and English handed to Tesseract (OCRmyPDF); then the same through the API on a
// second Arabic page, with timings. Screenshots go to WARAQA_LIVE_EVIDENCE.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const files = process.env.WARAQA_LIVE_FILES;
const evidence = process.env.WARAQA_LIVE_EVIDENCE;
const lang = process.env.WARAQA_LIVE_LANG || 'ar';
app.setPath('userData', process.env.BAGLIB_DATA_DIR);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[waraqa-live] hard timeout'); process.exit(1); }, 560_000);
const results = { lang };
const strings = require('fs').readFileSync(path.resolve(__dirname, `../../src/renderer/locales/${lang}.ts`), 'utf8');
const text = name => strings.match(new RegExp(`\\b${name}: (['"])(.*?)\\1,`))[2];
const ui = { recognize: text('ocrRecognizePageBtn'), inspector: text('ocrOpenInspector') };

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR|Failed to load resource|addon-disabled/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, ms = 60_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(250); }
    throw new Error('Timeout: ' + String(label).slice(0, 200));
  };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(300); try { fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} };
  const key = async keyCode => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await pause(250); };
  const nav = id => evaluate(`document.querySelector('[data-nav-item=${id}]').click()`);

  const openBook = async (id) => {
    await nav('library');
    const card = `[...document.querySelectorAll('[data-library-book-card]')].find(x => x.textContent.includes(${JSON.stringify(id)}))`;
    try { await until(`!!(${card})?.querySelector('[data-card-read-button]')`, 'card ' + id, 30_000); }
    catch (error) { console.error('[waraqa-live] cards: ' + JSON.stringify(await evaluate(`[...document.querySelectorAll('[data-library-book-card]')].map(x => x.textContent.slice(0, 60))`))); await shot('library'); throw error; }
    await evaluate(`(${card}).querySelector('[data-card-read-button]').click(); true`);
    await until('!!document.querySelector("[data-reader-bar-section]")', 'reader');
    await until('[...document.querySelectorAll("canvas")].some(c => c.width > 200 && c.height > 200)', 'pdf drawn', 60_000);
    await pause(1200);
  };
  // The top bar's OCR chip opens the OCR panel: engine list, its one-line hint, and the run button.
  const openOcrPanel = async () => {
    await until(`document.querySelector('[data-reader-ocr-chip]')?.dataset.ocrState === 'no-text-layer'`, 'no text layer found', 60_000);
    await evaluate(`(() => { const chip = document.querySelector('[data-reader-ocr-chip]'); (chip.querySelector('button,[role=button]') || chip.firstElementChild || chip).click(); return true; })()`);
    await until(`!!document.querySelector('[data-ocr-panel-controls]')`, 'OCR panel');
    await pause(500);
    return evaluate(`(() => { const p = document.querySelector('[data-ocr-panel-controls]'); const s = p.querySelector('select'); return { selected: s.value, options: [...s.options].map(o => o.textContent), hint: p.querySelector('[data-ocr-engine-hint]')?.textContent ?? null, warning: p.querySelector('[role=status]')?.textContent ?? null, dir: document.documentElement.dir }; })()`);
  };
  const recognizeInReader = async (label) => {
    const panel = await openOcrPanel();
    await shot(label + '-ocr-panel');
    const started = Date.now();
    await evaluate(`(() => { const b = [...document.querySelectorAll('[data-ocr-panel-controls] button')].find(x => x.textContent.startsWith(${JSON.stringify(ui.recognize)})); if (!b) throw new Error('no run button'); b.click(); return true; })()`);
    await until(`document.querySelectorAll('.ocr-word-node').length > 0`, label + ' words', 180_000);
    const seconds = (Date.now() - started) / 1000;
    const words = await evaluate(`[...document.querySelectorAll('.ocr-word-node')].map(n => n.textContent)`);
    return { panel, seconds, count: words.length, sample: words.slice(0, 12).join(' ') };
  };
  const inspector = async (name) => {
    const review = text('ocrReviewUncertainDesc');
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === ${JSON.stringify(review)}); if (!b) throw new Error('no review button'); b.click(); return true; })()`);
    await until(`!!document.querySelector('aside[role=dialog] [role=radiogroup]')`, 'inspector');
    await pause(600);
    const state = await evaluate(`(() => { const radios = [...document.querySelectorAll('aside[role=dialog] [role=radiogroup] [role=radio]')]; return { order: radios.map(r => r.querySelector('span')?.textContent), selected: radios.find(r => r.getAttribute('aria-checked') === 'true')?.querySelector('span')?.textContent, hint: radios[0]?.querySelectorAll('span')[1]?.textContent }; })()`);
    await shot(name);
    await key('Escape');
    return state;
  };

  (async () => {
    win.setContentSize(1360, 920);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'shell');
    for (let i = 0; i < 3; i++) await key('Escape');

    const engines = await evaluate('window.electronAPI.ocrGetEngines()');
    results.engines = engines.map(e => ({ id: e.id, ready: e.runtimeReady && e.isDownloaded, missing: e.missingPackages }));
    results.preferred = await evaluate('window.electronAPI.ocrGetPreferredEngine()');
    assert.equal(engines[0].id, 'waraqa');
    assert.ok(engines[0].runtimeReady && engines[0].isDownloaded, 'Waraqa ready: ' + JSON.stringify(engines[0]));
    assert.equal(results.preferred, 'waraqa');

    // The same import the Library uses. The Arabic scan is a copy of the real file; its title comes from the file name.
    results.imported = await evaluate(`(async () => { const out = []; for (const filePath of ${JSON.stringify(['arabic-scan.pdf', 'english-scan.pdf'].map(f => path.join(files, f)))}) { const r = await window.electronAPI.importDigitalFile({ filePath }); out.push(!!(r && r.success)); } return out; })()`);
    assert.deepEqual(results.imported, [true, true]);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'shell after import');
    for (let i = 0; i < 3; i++) await key('Escape');

    // Arabic scan through the reader.
    await openBook('arabic-scan');
    results.arabicReader = await recognizeInReader('arabic');
    await shot('arabic-ocr-page');
    assert.equal(results.arabicReader.panel.selected, 'waraqa', 'Waraqa selected in the OCR panel');
    assert.ok(results.arabicReader.panel.hint, 'the panel says what Waraqa is good at');
    results.arabicInspector = await inspector('arabic-inspector');
    assert.ok(/[\u0600-\u06ff]/u.test(results.arabicReader.sample), 'Arabic words: ' + results.arabicReader.sample);
    assert.equal(results.arabicInspector.order[0], 'Waraqa');
    assert.equal(results.arabicInspector.selected, 'Waraqa');

    // The engine that answered, and timings, through the same call the reader makes.
    const arabicPdf = path.join(files, 'arabic-scan.pdf');
    for (const page of [5, 10]) {
      const t = Date.now();
      const r = await evaluate(`window.electronAPI.ocrRecognizePage({ filePath: ${JSON.stringify(arabicPdf)}, pageNumber: ${page}, language: 'auto' })`);
      results['arabicPage' + page] = { engine: r.engine, requested: r.requestedEngine ?? null, fallback: r.fallbackReason ?? null, seconds: (Date.now() - t) / 1000, lines: r.lines.length, words: r.words.length, tables: (r.tables || []).length, firstLines: r.text.split('\n').slice(0, 3) };
      assert.equal(r.engine, 'waraqa', 'Arabic page read by Waraqa: ' + JSON.stringify(results['arabicPage' + page]));
      assert.ok(r.words.every(w => w.bbox.width > 0 && w.bbox.height > 0 && w.bbox.x >= 0 && w.bbox.y >= 0 && w.bbox.x + w.bbox.width <= r.width + 1 && w.bbox.y + w.bbox.height <= r.height + 1), 'word boxes inside the page');
    }

    // English scan through the reader: handed to Tesseract.
    await openBook('english-scan');
    results.englishReader = await recognizeInReader('english');
    await shot('english-ocr-page');
    results.englishInspector = await inspector('english-inspector');
    const e = await evaluate(`window.electronAPI.ocrRecognizePage({ filePath: ${JSON.stringify(path.join(files, 'english-scan.pdf'))}, pageNumber: 1, language: 'auto' })`);
    results.englishPage = { engine: e.engine, requested: e.requestedEngine ?? null, words: e.words.length, firstLine: e.text.split('\n')[0] };
    assert.equal(e.engine, 'ocrmypdf', 'English page handed to Tesseract');
    assert.ok(/[A-Za-z]{3}/u.test(results.englishReader.sample), 'English words: ' + results.englishReader.sample);

    results.consoleErrors = errors.slice(0, 10);
    console.log('[waraqa-live] ' + JSON.stringify(results, null, 1));
    fs.writeFileSync(path.join(evidence, `${lang}-results.json`), JSON.stringify(results, null, 1));
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[waraqa-live error] ${error.stack || error}`);
    console.error('[waraqa-live] partial ' + JSON.stringify(results));
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    await shot('failure');
    app.exit(1);
  });
});

require('../../dist/main/index.js');
