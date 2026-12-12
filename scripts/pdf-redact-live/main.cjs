// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const directory = path.resolve(process.env.BAGLIB_KEY202_DIR);
const evidence = process.env.BAGLIB_KEY202_EVIDENCE;
const root = path.resolve(__dirname, '../..');
assert.equal(path.dirname(directory), path.join(root, '.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(root);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const python = path.join(root, '.baglib-data/pdf-engine/venv/Scripts/python.exe');
const keytool = path.join(root, '.baglib-data/pdf-engine/java/jdk-25.0.5+8-jre/bin/keytool.exe');
const inspect = (file, ...words) => JSON.parse(execFileSync(python, ['-X', 'utf8', path.join(__dirname, 'look.py'), file, ...words], { encoding: 'utf8', maxBuffer: 1 << 26 }));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-600)')); };
  const shot = async name => { await pause(500); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const job = (workId, operation, payload) => evaluate(`(async () => {
    const opened = await window.electronAPI.pdfEditor.open({ workId: ${JSON.stringify(workId)} });
    if (!opened.ok) return opened;
    const begun = Date.now();
    const started = await window.electronAPI.pdfEditor.start({ sessionId: opened.data.id, operation: ${JSON.stringify(operation)}, language: 'en', payload: ${JSON.stringify(payload)} });
    if (!started.ok) return started;
    let job = started.data;
    while (job.state === 'running') { await new Promise(r => setTimeout(r, 300)); job = (await window.electronAPI.pdfEditor.status(job.id)).data; }
    return { ok: job.state === 'completed', error: job.error, ms: Date.now() - begun, id: job.id, pages: job.errorPages, found: job.result?.found, file: job.result?.outputs?.[0]?.filename ?? job.outputs?.[0]?.filename, keys: Object.keys(job), outputs: job.outputs };
  })()`);
  const saveCopy = async result => {
    // Outputs stay in the engine's staging folder; the newest one is this job's.
    if (result.file && fs.existsSync(result.file)) return result.file;
    const folders = [path.join(directory, 'pdf-editor'), path.join(root, '.baglib-data/pdf-engine/staged')];
    const files = folders.flatMap(function walk(folder) { return !fs.existsSync(folder) ? [] : fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(folder, entry.name)) : entry.name.endsWith('.pdf') ? [path.join(folder, entry.name)] : []); });
    return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  };
  const tool = (operation, files, parameters) => evaluate(`window.electronAPI.pdfEditor.executePipeline(${JSON.stringify({ filePaths: files, pipelineConfig: { name: 'Standalone: live', singleTool: true, pipeline: [{ operation, parameters }] } })})`);
  const report = {};
  const failures = [];
  const only = (process.env.BAGLIB_KEY202_ONLY || '').split(',').filter(Boolean);
  const run = async (name, body) => {
    if (only.length && !only.includes(name)) return;
    const r = report[name] = {};
    try { await body(r); } catch (error) { failures.push(name); console.error('FAILED', name, error.message.slice(0, 700)); try { await shot('failure-' + name); } catch {} }
    console.log('==', name, JSON.stringify(r).slice(0, 1400));
  };
  (async () => {
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    const books = JSON.parse(fs.readFileSync(path.join(directory, 'books.json'), 'utf8'));
    const get = id => books.find(book => book.id === id);
    const add = book => evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: book.id, title: book.title, author: 'Author', workType: 'book', bookType: 'digital', digitalFormat: 'PDF', filePath: book.file })})`);
    for (const book of books) if (book.id !== 'signed') await add(book);

    // The engine refuses the whole book: it cannot verify the word on 47 pages (hyphens, spaced capitals). The refusal
    // is said; nothing comes back. Ten pages of it work.
    const short = path.join(directory, 'short.pdf');
    execFileSync(python, ['-c', 'import sys,pikepdf\nwith pikepdf.open(sys.argv[1]) as d:\n    del d.pages[33:]\n    del d.pages[0:23]\n    d.save(sys.argv[2])', get('lyrics').file, short]);
    await add({ id: 'short', title: 'KEY202 short', file: short });
    await run('whole-book', async r => { const done = await job('lyrics', 'redact', { words: ['Sonnet'] }); r.error = done.error; r.pages = done.pages; assert.equal(done.error, 'redaction-unverified'); assert.equal(done.pages.length, 47); });
    await run('find-redact-en', async r => {
      const found = await job('lyrics', 'find-text', { words: ['Sonnet'] });
      assert.equal(found.ok, true, JSON.stringify(found));
      const marks = found.found?.marks ?? [];
      const pages = [...new Set(marks.map(m => m.page))].sort((a, b) => a - b);
      r.found = { marks: marks.length, pages: pages.length, findMs: found.ms };
      assert.ok(marks.length > 0);
      const done = await job('lyrics', 'redact', { regions: marks.map(m => ({ page: m.page, rect: m.rect })), convertPdfToImage: true });
      assert.equal(done.ok, true, JSON.stringify(done));
      const out = await saveCopy(done);
      const after = inspect(out, 'Sonnet');
      const leftText = JSON.parse(execFileSync(python, ['-c', 'import sys,json,pypdfium2 as p; d=p.PdfDocument(sys.argv[1]); print(json.dumps([n for n in json.loads(sys.argv[2]) if d[n-1].get_textpage().get_text_range().strip()]))', out, JSON.stringify(pages)], { encoding: 'utf8' }));
      r.after = { ms: done.ms, onPages: after.onPages, hidden: after.hidden, leftText };
      assert.deepEqual(leftText, []);
      assert.deepEqual(after.onPages.Sonnet, []);
      assert.equal(after.hidden.Sonnet, 0);
    });
    await run('find-redact-ar', async r => {
      const found = await job('azzam', 'find-text', { words: ['أفغانستان'] });
      assert.equal(found.ok, true, JSON.stringify(found));
      const marks = found.found?.marks ?? [];
      const pages = [...new Set(marks.map(m => m.page))].sort((a, b) => a - b);
      r.found = { marks: marks.length, pages: pages.length, findMs: found.ms };
      assert.ok(marks.length > 0);
      const done = await job('azzam', 'redact', { regions: marks.map(m => ({ page: m.page, rect: m.rect })), convertPdfToImage: true });
      assert.equal(done.ok, true, JSON.stringify(done));
      const out = await saveCopy(done);
      const after = inspect(out, 'أفغانستان');
      const leftText = JSON.parse(execFileSync(python, ['-c', 'import sys,json,pypdfium2 as p; d=p.PdfDocument(sys.argv[1]); print(json.dumps([n for n in json.loads(sys.argv[2]) if d[n-1].get_textpage().get_text_range().strip()]))', out, JSON.stringify(pages)], { encoding: 'utf8' }));
      r.after = { ms: done.ms, onPages: after.onPages, hidden: after.hidden, leftText };
      assert.deepEqual(leftText, []);
      assert.deepEqual(after.onPages['أفغانستان'], []);
      assert.equal(after.hidden['أفغانستان'], 0);
    });
    for (const keep of [false, true]) await run('words' + (keep ? '-kept-outside' : ''), async r => {
      const before = inspect(short, 'lyric', 'Boyd');
      r.before = { hidden: before.hidden, onPages: before.onPages, titles: before.titles.length };
      const done = await job('short', 'redact', { words: ['lyric'], convertPdfToImage: true, scrubHidden: !keep });
      r.result = done.ok ? 'ok' : done.error;
      assert.equal(done.ok, true, JSON.stringify(done));
      const after = inspect(await saveCopy(done), 'lyric', 'Boyd');
      r.after = { ms: done.ms, pages: after.pages, hidden: after.hidden, onPages: after.onPages, titles: after.titles };
      assert.deepEqual(after.onPages.lyric, []);
      assert.equal(after.hidden.lyric > 0, keep && before.hidden.lyric > 0);
    });
    await run('expression', async r => {
      const done = await job('short', 'redact', { pattern: '[0-9]{4}', patternIsRegex: true, words: ['poetry'], convertPdfToImage: true });
      r.result = done.ok ? 'ok' : done.error;
      if (done.ok) { const after = inspect(await saveCopy(done), 'poetry'); r.after = { onPages: after.onPages, hidden: after.hidden, info: after.info }; assert.deepEqual(after.onPages.poetry, []); assert.equal(after.hidden.poetry, 0); }
      else assert.equal(done.error, 'redaction-unverified');
    });
    await run('box', async r => {
      // A chapter title in the contents page: its bookmark goes too.
      const done = await job('lyrics', 'redact', { regions: [{ page: 8, rect: [80, 250, 320, 480] }], convertPdfToImage: true });
      assert.equal(done.ok, true, JSON.stringify(done));
      const after = inspect(await saveCopy(done), 'Poetry, Pattern, and Attention');
      r.after = { ms: done.ms, titles: after.titles, hidden: after.hidden };
      assert.equal(after.hidden['Poetry, Pattern, and Attention'], 0);
      assert.ok(after.titles.includes('Contents') && after.titles.includes('Acknowledgments\n'), 'titles above the box stay');
    });
    await run('arabic-box', async r => {
      const done = await job('azzam', 'redact', { regions: [{ page: 6, rect: [0, 0, 600, 400] }], convertPdfToImage: true });
      assert.equal(done.ok, true, JSON.stringify(done));
      const after = inspect(await saveCopy(done), 'أفغانستان');
      r.after = { ms: done.ms, pages: after.pages, empty: after.empty, hidden: after.hidden };
      assert.equal(after.pages, 45);
    });
    await run('every-page', async r => {
      const done = await job('magazine', 'redact', { regions: Array.from({ length: 69 }, (_, index) => ({ page: index + 1, rect: [40, 40, 200, 90] })), convertPdfToImage: true });
      assert.equal(done.ok, true, JSON.stringify(done));
      const out = await saveCopy(done);
      r.after = { ms: done.ms, bytes: fs.statSync(out).size, originalBytes: fs.statSync(get('magazine').file).size };
    });
    await run('stamp', async r => {
      for (const [name, text] of [['mixed', 'BagLib مكتبة بغداد 2026'], ['arabic', 'نسخة خاصة'], ['english', 'Private copy']]) {
        const done = await tool('/api/v1/misc/add-stamp', [get('azzam').file], { stampType: 'text', stampText: text, pageNumbers: '1', position: 8, customMargin: 'medium', fontSize: 30, rotation: 0, opacity: 0.8, customColor: '#ff0000' });
        r[name] = done.ok ? 'ok' : done.error;
        if (done.ok) {
          const file = path.join(evidence, `stamp-${name}.pdf`);
          fs.copyFileSync(done.data.outputPath, file);
          execFileSync(python, ['-c', 'import sys,pypdfium2 as p; p.PdfDocument(sys.argv[1])[0].render(scale=1.2).to_pil().save(sys.argv[2])', file, file.replace('.pdf', '.png')]);
          fs.rmSync(file);
        }
        assert.equal(done.ok ? 'ok' : done.error, name === 'mixed' ? 'unsupported' : 'ok', name);
      }
    });
    await run('signed', async r => {
      const keystore = path.join(directory, 'signer.p12');
      execFileSync(keytool, ['-genkeypair', '-alias', 'baglib', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '2', '-dname', 'CN=Baglib Test', '-storetype', 'PKCS12', '-keystore', keystore, '-storepass', 'testpass', '-keypass', 'testpass'], { stdio: 'ignore' });
      const signed = await tool('/api/v1/security/cert-sign', [get('signed').file], { certType: 'PKCS12', p12File: keystore, password: 'testpass', showSignature: true, reason: 'Test', location: 'Cairo', name: 'BagLib', pageNumber: 1, showLogo: false });
      assert.equal(signed.ok, true, JSON.stringify(signed));
      fs.copyFileSync(signed.data.outputPath, get('signed').file);
      await add(get('signed'));
      const before = sha(get('signed').file);
      for (const lang of ['ar', 'en']) {
        await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
        await win.loadURL('http://localhost:3000');
        await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
        win.webContents.send('study:navigate', 'book:signed#p=1');
        await until('!!document.querySelector("[data-pdf-width]")', 'signed book opens');
        await pause(1500);
        await evaluate(`window.electronAPI.knowledge.save({ id: 'mark-${lang}', workId: 'signed', knowledgeType: 'highlight', location: JSON.stringify({ page: 1, rects: [{ x: 10, y: 10, width: 40, height: 3 }] }), quotedText: 'x', color: 'amber' })`).catch(error => { r.knowledge = error.message.slice(0, 120); });
        const status = await evaluate("window.electronAPI.materialSave.status('signed')");
        const saved = await evaluate("window.electronAPI.materialSave.save('signed')");
        r[lang] = { status: status.data, saved };
        assert.equal(status.data.signed, true);
        assert.equal(saved.data.written, false);
        await win.webContents.focus();
        await evaluate("document.querySelector('[data-reader-save]')?.click()");
        await pause(800);
        await shot('signed-' + lang);
        r[lang].text = await evaluate("(document.body.innerText.match(/(ملف موقّع رقميًا|هذا الملف موقّع رقميًا|Digitally signed file|This file is digitally signed)[^\\n]*/) || [])[0] ?? null");
      }
      const rotated = await job('signed', 'organize', { pages: [{ page: 1, rotation: 90 }, { page: 2, rotation: 0 }] });
      r.rotate = { ok: rotated.ok, error: rotated.error };
      if (rotated.ok) {
        r.overwrite = await evaluate(`window.electronAPI.pdfEditor.save({ jobId: ${JSON.stringify(rotated.id)}, outputIndex: 0, mode: 'overwrite' })`);
        assert.equal(r.overwrite.ok, false);
        assert.equal(r.overwrite.error, 'signed-document-locked');
      }
      const redacted = await job('signed', 'redact', { regions: [{ page: 1, rect: [40, 40, 200, 90] }] });
      r.redact = redacted.error;
      assert.equal(redacted.ok, false);
      assert.equal(sha(get('signed').file), before, 'the signed file is untouched');
    });
    await run('dialog', async r => {
      for (const lang of ['ar', 'en']) {
        await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
        await win.loadURL('http://localhost:3000');
        await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
        win.webContents.send('study:navigate', 'book:lyrics#p=8');
        await until('!!document.querySelector("[data-pdf-width]")', 'book opens');
        await evaluate("document.querySelector('[data-reader-tools]').click()");
        await until("!!document.querySelector('[data-pdf-tool-item=\"redact\"]')", 'redact tool');
        await evaluate("document.querySelector('[data-pdf-tool-item=\"redact\"]').click()");
        await until("!!document.querySelector('[data-redact-scrub]')", 'redact dialog');
        r[lang] = await evaluate("(() => { const e = document.querySelector('[data-redact-scrub]'); e.scrollIntoView({ block: 'center' }); return { checked: e.checked, text: e.closest('label').textContent }; })()");
        assert.equal(r[lang].checked, true);
        await shot('dialog-' + lang);
      }
    });
    await run('panel', async r => {
      for (const [lang, bookId, word] of [['ar', 'azzam', 'عزام'], ['en', 'lyrics', 'Bronwen']]) {
        await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
        await win.loadURL('http://localhost:3000');
        await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
        win.webContents.send('study:navigate', `book:${bookId}#p=1`);
        await until('!!document.querySelector("[data-pdf-width]")', 'book opens');
        await evaluate("document.querySelector('[data-reader-tools]').click()");
        await until("!!document.querySelector('[data-pdf-tool-item=\"redact\"]')", 'redact tool');
        await evaluate("document.querySelector('[data-pdf-tool-item=\"redact\"]').click()");
        await until("!!document.querySelector('[data-redact-scrub]')", 'redact panel');
        await evaluate("[...document.querySelectorAll('[data-reader-chrome=\"tools\"] button')].find(b => /تلقائي|Auto/i.test(b.textContent)).click()");
        await until("!!document.querySelector('[data-redact-find] button')", 'auto mode');
        assert.equal(await evaluate("[...document.querySelectorAll('[data-reader-chrome=\"tools\"] button')].some(b => /حجب مباشر|Redact directly/i.test(b.textContent))"), false);
        await evaluate(`(() => {
          const ta = document.querySelector('[data-reader-chrome="tools"] textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(word)});
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          ta.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await until(`document.querySelector('[data-reader-chrome="tools"] textarea')?.value === ${JSON.stringify(word)} && !document.querySelector('[data-redact-find] button').disabled`, 'find enabled');
        await evaluate("document.querySelector('[data-redact-find] button').click()");
        await until("Number(document.querySelector('[data-redact-found]')?.dataset.redactFound) > 0 && document.querySelectorAll('[data-redact-mark]').length > 0", 'found list', 200);
        const foundInfo = await evaluate("({ found: Number(document.querySelector('[data-redact-found]').dataset.redactFound), text: document.querySelector('[data-redact-found]').textContent, marks: [...document.querySelectorAll('[data-redact-mark]')].map(b => ({ page: Number(b.dataset.redactMark), text: b.textContent.trim() })) })");
        await evaluate("document.querySelector('[data-redact-mark]').click()");
        const targetPage = foundInfo.marks[0].page;
        await until(`!!document.querySelector('[data-pdf-page-preview] img') && document.querySelectorAll('[data-redaction-box]').length > 0`, 'redaction box over page', 200);
        const boxInfo = await evaluate(`(() => {
          const preview = document.querySelector('[data-pdf-page-preview]').getBoundingClientRect();
          const box = document.querySelector('[data-redaction-box]').getBoundingClientRect();
          const applyBtn = [...document.querySelectorAll('[data-reader-chrome="tools"] button')].find(b => /تطبيق كافة علامات الحجب|Apply All Redactions/i.test(b.textContent));
          return {
            page: ${targetPage},
            boxCount: document.querySelectorAll('[data-redaction-box]').length,
            insidePreview: box.left >= preview.left && box.top >= preview.top && box.right <= preview.right && box.bottom <= preview.bottom && box.width > 4 && box.height > 4,
            relRect: [Math.round(((box.left - preview.left) / preview.width) * 1000) / 10, Math.round(((box.top - preview.top) / preview.height) * 1000) / 10, Math.round((box.width / preview.width) * 1000) / 10, Math.round((box.height / preview.height) * 1000) / 10],
            applyDisabledBeforeConfirm: applyBtn?.disabled,
          };
        })()`);
        assert.equal(boxInfo.insidePreview, true);
        assert.equal(boxInfo.applyDisabledBeforeConfirm, true);
        await shot('panel-box-' + lang);
        await evaluate(`(() => {
          const cb = [...document.querySelectorAll('[data-reader-chrome="tools"] input[type="checkbox"]')].at(-1);
          cb.click();
        })()`);
        await until("![...document.querySelectorAll('[data-reader-chrome=\"tools\"] button')].find(b => /تطبيق كافة علامات الحجب|Apply All Redactions/i.test(b.textContent)).disabled", 'apply enabled');
        await evaluate("[...document.querySelectorAll('[data-reader-chrome=\"tools\"] button')].find(b => /تطبيق كافة علامات الحجب|Apply All Redactions/i.test(b.textContent)).click()");
        await until("!!document.querySelector('[data-redact-scrub]') && document.querySelectorAll('[data-redact-mark]').length === 0 && !document.querySelector('[data-redact-found]')", 'list empty after apply', 300);
        await shot('panel-applied-' + lang);
        r[lang] = { ...foundInfo, ...boxInfo, marksAfter: await evaluate("document.querySelectorAll('[data-redact-mark]').length") };
        assert.equal(r[lang].marksAfter, 0);
      }
    });
    await run('hub', async r => {
      for (const lang of ['ar', 'en']) for (const width of [1280, 480]) {
        win.setContentSize(width, 900);
        await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
        await win.loadURL('http://localhost:3000');
        await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
        win.webContents.send('study:navigate', 'book:lyrics#p=8');
        await until('!!document.querySelector("[data-pdf-width]")', 'book opens');
        await evaluate("document.querySelector('[data-reader-tools]').click()");
        await until("!!document.querySelector('[data-pdf-tool-item=watermark]')", 'tools');
        await evaluate("[...document.querySelectorAll('button')].find(b => /جميع أدوات PDF|All PDF tools/i.test(b.textContent)).click()");
        await until("!!document.querySelector('[data-pdf-tools-hub]')", 'hub');
        await pause(800);
        r[lang + width] = await evaluate("(() => { const close = document.querySelector('[data-stirling-hub-close]').getBoundingClientRect(); const title = document.querySelector('[data-pdf-tools-hub] h1').getBoundingClientRect(); const seen = box => !!document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('[data-pdf-tools-hub]'); return { title: seen(title), close: seen(close), top: Math.round(title.top) }; })()");
        assert.deepEqual([r[lang + width].title, r[lang + width].close], [true, true], lang + width);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-pdf-tools-hub] h4')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)"), [], 'names are whole');
        await shot('hub-' + lang + '-' + width);
      }
      win.setContentSize(1280, 900);
    });
    report.errors = errors;
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 1));
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(failures, []);
    assert.deepEqual(errors, []);
    app.quit();
  })().catch(error => { console.error(error); app.exit(1); });
});
require('../../dist/main/index.js');
