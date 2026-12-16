// KEY-554 live check: a real .docx is imported, opened in the reader as a view-only PDF, and searched.
// Copies of the user's own Word files (BAGLIB_DOCX_FILE) are used; the originals are only read. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_DOCX_DIR);
const evidence = process.env.BAGLIB_DOCX_EVIDENCE;
const lang = process.env.BAGLIB_DOCX_LANG === 'en' ? 'en' : 'ar';
const source = process.env.BAGLIB_DOCX_FILE;
const word = process.env.BAGLIB_DOCX_WORD;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3 && !/Download the React DevTools|net::ERR_|::highlight/u.test(message)) errors.push(String(message).slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label, tries = 160) => { for (let i = 0; i < tries; i++) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(250); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  (async () => {
    win.setContentSize(1360, 900); win.show();
    await until('!!window.electronAPI?.importDigitalFile && !!document.querySelector("[data-app-shell]")', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    const copy = path.join(directory, path.basename(source));
    fs.copyFileSync(source, copy);
    const before = hash(copy);
    const imported = await evaluate(`window.electronAPI.importDigitalFile({ filePath: ${JSON.stringify(copy)}, duplicateAction: 'skip', skipExactDuplicatesOnly: true })`);
    check('the Word file is imported', imported?.success && imported.workId, { title: imported?.extractedMetadata?.title, error: imported?.error });
    const title = imported?.extractedMetadata?.title || path.basename(source, '.docx');

    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=library]')`, 'shell');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    await until("document.querySelectorAll('[data-library-book-card]').length > 0", 'library'); await pause(800);
    const cards = await evaluate("[...document.querySelectorAll('[data-library-book-card]')].map(e => e.getAttribute('aria-label'))");
    const label = cards.find(name => name === title) ?? cards.find(name => !/^(Patience|كتاب)/u.test(name) && title.includes(name.slice(0, 6)));
    check('it is in the library', !!label, { title, cards });
    await shot('library');
    await evaluate(`[...document.querySelectorAll('[data-library-book-card]')].find(e => e.getAttribute('aria-label') === ${JSON.stringify(label)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    const rendered = await until("document.querySelectorAll('canvas').length > 0 && [...document.querySelectorAll('canvas')].some(c => c.width > 200)", 'page drawn').catch(() => false);
    check('it opens in the reader, its page drawn', rendered);
    await pause(1500);
    await shot('reader');
    const text = await until("(() => { const t = [...document.querySelectorAll('.textLayer, [data-pdf-text-layer]')].map(e => e.textContent).join(' '); return t.length > 20 && t; })()", 'text layer', 60).catch(() => '');
    check('its text is there to search and read', text.length > 20 && (!word || text.replace(/\s+/gu, ' ').includes(word)), text.slice(0, 120));
    const tools = await evaluate("(() => { const all = [...document.querySelectorAll('button')].filter(b => b.getClientRects().length); const named = re => all.filter(b => re.test((b.getAttribute('aria-label') || '') + ' ' + (b.title || ''))).length; return { save: named(/^(Save|حفظ)\\b/u), ocr: named(/\\bOCR\\b|التعرف الضوئي/u), readAloud: named(/Read aloud|قراءة بصوت|اقرأ/u) }; })()");
    check('view only: no save or OCR control is offered', tools.save === 0 && tools.ocr === 0, tools);
    check('the Word file is unchanged', hash(copy) === before);
    check('no renderer errors', errors.length === 0, errors.slice(0, 3));
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
