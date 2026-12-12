// KEY-626..KEY-633 live check: the physical-library scanner in the real app, in Arabic or English.
// Stand-in "photos" are the real cover scans inside tests/real-files (two Arabic scanned PDFs, two English EPUBs),
// extracted by run.mjs into the throwaway evidence folder. Windows stay off-screen (live-harness-window).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.BAGLIB_SCAN_PROFILE;
const evidence = process.env.BAGLIB_SCAN_EVIDENCE;
const lang = process.env.BAGLIB_SCAN_LANG === 'en' ? 'en' : 'ar';
const photos = process.env.BAGLIB_SCAN_PHOTOS;
// KEY-629: a Gemini key for this run only (never written to the repo); without it the run checks the "set up Gemini" path.
const geminiKey = process.env.BAGLIB_SCAN_GEMINI_KEY || '';
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const L = {
  ar: { more: 'المزيد', menu: 'مسح كتب ورقية', title: 'مسح الكتب الورقية', start: 'ابدأ', fileReady: 'أضف الكتب الجاهزة', covers: 'فحص الأغلفة', vision: 'اقرأ الأغلفة بـ Gemini', needs: 'لقراءة الأغلفة بـ Gemini' },
  en: { more: 'More', menu: 'Scan paper books', title: 'Scan paper books', start: 'Start', fileReady: 'Add ready books', covers: 'Cover check', vision: 'Read covers with Gemini', needs: 'To read covers with Gemini' },
}[lang];
let started = false;

require('../../dist/main/index.js');

app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/::highlight|Download the React DevTools|net::ERR_/u.test(message)) consoleErrors.push(message.slice(0, 300));
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label, tries = 200, every = 400) => {
    for (let i = 0; i < tries; i++) {
      try { if (await evaluate(code)) return; } catch { /* page still loading */ }
      await pause(every);
    }
    throw new Error(`timed out: ${label}`);
  };
  const shot = async name => {
    win.webContents.invalidate();
    await pause(400);
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  const clickText = (selector, text) => evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => (n.textContent || '').trim().includes(${JSON.stringify(text)}));
    if (!el) throw new Error('not found: ' + ${JSON.stringify(text)});
    el.click(); return true;
  })()`);

  (async () => {
    win.setContentSize(1440, 960);
    await until('!!window.electronAPI', 'api');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true })");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`).catch(() => undefined);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app-lang');
    await until("!document.querySelector('[data-splash-brand]')", 'splash');
    await pause(800);

    await evaluate("document.querySelector('[data-nav-item=\"library\"]').click()");
    await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim().includes(${JSON.stringify(L.more)}))`, 'more-button');
    await clickText('button', L.more);
    await until(`[...document.querySelectorAll('[role=menuitem]')].some(b => b.textContent.includes(${JSON.stringify(L.menu)}))`, 'scanner-menu-item');
    await clickText('[role=menuitem]', L.menu);
    await until(`!!document.querySelector('[aria-label=${JSON.stringify(L.title)}]')`, 'scanner-dialog');
    await shot('1-start');

    // KEY-629: the Gemini switch. With no AI set up it explains what to do and stays off.
    const visionSwitch = `[...document.querySelectorAll('label')].find(l => l.textContent.includes(${JSON.stringify(L.vision)}))?.querySelector('input')`;
    await evaluate(`${visionSwitch}.click()`);
    await until(`document.body.textContent.includes(${JSON.stringify(L.needs)})`, 'vision-needs-setup', 30);
    const visionBlocked = await evaluate(`!${visionSwitch}.checked`);
    await shot('1b-vision-needs-setup');
    let visionOn = false;
    if (geminiKey) {
      await evaluate(`window.electronAPI.ai.saveSettings({ enabled: true, geminiApiKey: ${JSON.stringify(geminiKey)} })`);
      await evaluate("window.dispatchEvent(new Event('baglib:ai-settings-changed')); window.confirm = () => true; true");
      await pause(600);
      await evaluate(`${visionSwitch}.click()`);
      await until(`${visionSwitch}.checked`, 'vision-on', 30);
      visionOn = true;
    }

    // A new batch with a shelf stamp.
    await evaluate(`(() => {
      const dialog = document.querySelector('[aria-label=${JSON.stringify(L.title)}]');
      const inputs = [...dialog.querySelectorAll('input')];
      const set = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); };
      set(inputs[0], ${JSON.stringify(lang === 'ar' ? 'رف المكتبة الأول' : 'First shelf')});
      set(inputs[1], ${JSON.stringify(lang === 'ar' ? 'غرفة الجلوس' : 'Living room')});
      set(inputs[3], '2');
    })()`);
    await clickText('button', L.start);
    await until(`!!document.querySelector('input[type=file][multiple]')`, 'session-open');

    // The photos go through the real file input, so the renderer prepares them exactly as for a reader.
    const files = fs.readdirSync(photos).filter(name => /\.(jpe?g|png)$/iu.test(name)).map(name => ({ name, type: /png$/iu.test(name) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(path.join(photos, name)).toString('base64') }));
    await evaluate(`(() => {
      const input = document.querySelector('input[type=file][multiple]');
      const transfer = new DataTransfer();
      for (const file of ${JSON.stringify(files)}) {
        const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0));
        transfer.items.add(new File([bytes], file.name, { type: file.type }));
      }
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const sessionId = await (async () => {
      for (let i = 0; i < 60; i++) {
        const list = await evaluate('window.electronAPI.bookScanner.listSessions()');
        if (list[0]?.total === files.length) return list[0].id;
        await pause(500);
      }
      throw new Error('photos not added');
    })();
    await shot('2-reading');

    // Wait for the background queue (OCR + catalogue lookups), up to 6 minutes.
    await until(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)}).then(s => s.items.every(i => !['queued','reading','searching'].includes(i.status)))`, 'queue-done', 360, 1000);
    const read = await evaluate(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)})`);
    await shot('3-read');

    // Open the first Arabic and the first English scan in the editor.
    for (const [index, item] of read.items.entries()) {
      await evaluate(`(() => { const cards = document.querySelectorAll('[aria-label=${JSON.stringify(L.title)}] ul li > button'); cards[${index}].click(); })()`);
      await pause(700);
      await shot(`4-editor-${index}-${item.name.slice(0, 2)}`);
    }

    // Where reading failed, the reader types the title and author and searches again (as in real use).
    const KNOWN = {
      'ar-cover-1.jpg': { title: 'تهافت الفلاسفة', authors: ['الغزالي'] },
      'ar-cover-2.jpg': { title: 'شرح لغة المحدث', authors: ['طارق بن عوض الله'] },
      'en-cover-2.jpeg': { title: 'Why Would Feminists Trust the Police?', authors: ['Leah Cowan'] },
    };
    const corrected = [];
    for (const item of read.items) {
      const known = KNOWN[item.name];
      if (!known || (item.fields.title || '').toLowerCase().includes(known.title.slice(0, 8).toLowerCase())) continue;
      await evaluate(`window.electronAPI.bookScanner.updateItem(${JSON.stringify(sessionId)}, ${JSON.stringify(item.id)}, { fields: ${JSON.stringify({ ...item.fields, ...known })} })`);
      await evaluate(`window.electronAPI.bookScanner.searchAgain(${JSON.stringify(sessionId)}, ${JSON.stringify(item.id)}, false)`);
      corrected.push(item.name);
    }
    await until(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)}).then(s => s.items.every(i => !['queued','reading','searching'].includes(i.status)))`, 'search-again-done', 180, 1000);
    const afterEdit = await evaluate(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)})`);

    // File: the ready ones through the toolbar button, the rest that have a title one by one (as a reader would after checking).
    const readyBefore = afterEdit.items.filter(item => item.status === 'ready').length;
    if (readyBefore) { await clickText('button', L.fileReady); await pause(1500); }
    const reviewIds = afterEdit.items.filter(item => item.status === 'review' && item.fields.title).map(item => item.id);
    for (const id of reviewIds) await evaluate(`window.electronAPI.bookScanner.updateItem(${JSON.stringify(sessionId)}, ${JSON.stringify(id)}, { keepDuplicate: true })`);
    const outcomes = reviewIds.length ? await evaluate(`window.electronAPI.bookScanner.file(${JSON.stringify(sessionId)}, ${JSON.stringify(reviewIds)})`) : [];
    await pause(800);
    const filed = await evaluate(`window.electronAPI.bookScanner.getSession(${JSON.stringify(sessionId)})`);
    const books = await evaluate('window.electronAPI.getAllBooks()');
    const filedBooks = filed.items.filter(item => item.filedWorkId).map(item => {
      const book = books.find(entry => entry.id === item.filedWorkId) || {};
      return { scan: item.name, title: book.title, author: book.author, contributors: book.contributors, publisher: book.publisher, edition: book.edition, publicationYear: book.publicationYear, isbn: book.isbn, seriesTitle: book.seriesTitle, volumeNumber: book.volumeNumber, bookType: book.bookType, room: book.room, shelf: book.shelf, coverImage: book.coverImage, coverExists: Boolean(book.coverImage && fs.existsSync(book.coverImage)) };
    });

    // Switch one filed book's cover to the reader's photo and back.
    let coverSwitch = null;
    const withOnline = filed.items.find(item => item.filedWorkId && item.onlineCover);
    const anyFiled = withOnline || filed.items.find(item => item.filedWorkId);
    if (anyFiled) {
      const before = books.find(entry => entry.id === anyFiled.filedWorkId)?.coverImage;
      await evaluate(`window.electronAPI.bookScanner.switchCover(${JSON.stringify(sessionId)}, ${JSON.stringify(anyFiled.id)}, 'photo')`);
      const after = (await evaluate('window.electronAPI.getAllBooks()')).find(entry => entry.id === anyFiled.filedWorkId)?.coverImage;
      coverSwitch = { scan: anyFiled.name, hadOnline: Boolean(withOnline), before, after, changedOrSame: Boolean(after && fs.existsSync(after)) };
    }

    // Cover check tab.
    await clickText('[role=tab]', L.covers);
    await pause(600);
    await shot('5-cover-check');

    // Digital copies for every filed book (search only; one small Shamela book is attached when found).
    const digital = [];
    let attached = null;
    const catalogue = await evaluate('window.electronAPI.shamela.catalogue()').catch(() => null);
    for (const item of filed.items.filter(entry => entry.filedWorkId)) {
      const found = await evaluate(`window.electronAPI.bookScanner.findDigital(${JSON.stringify(sessionId)}, ${JSON.stringify(item.id)})`);
      digital.push({ scan: item.name, title: item.fields.title, candidates: (found.digital?.candidates || []).map(c => ({ provider: c.provider, title: c.title, author: c.author, score: c.score })) });
      const shamela = (found.digital?.candidates || []).find(c => c.provider === 'shamela');
      const size = shamela && catalogue?.books?.find(book => book.id === shamela.shamelaId)?.bytes;
      if (!attached && shamela && size && size < 3 * 1024 * 1024 && lang === 'ar') {
        try {
          const done = await evaluate(`window.electronAPI.bookScanner.attachDigital(${JSON.stringify(sessionId)}, ${JSON.stringify(item.id)}, ${JSON.stringify(shamela.id)})`);
          const book = (await evaluate('window.electronAPI.getAllBooks()')).find(entry => entry.id === item.filedWorkId);
          attached = { scan: item.name, bytes: size, attached: done.digital?.attached, bookType: book?.bookType, filePath: book?.filePath, fileExists: Boolean(book?.filePath && fs.existsSync(book.filePath)) };
        } catch (error) { attached = { scan: item.name, error: String(error) }; }
      }
    }
    await clickText('[role=tab]', lang === 'ar' ? 'في المكتبة' : 'In library');
    await pause(400);
    const filedIndex = 0;
    await evaluate(`(() => { const cards = document.querySelectorAll('[aria-label=${JSON.stringify(L.title)}] ul li > button'); cards[${filedIndex}]?.click(); })()`);
    await pause(800);
    await shot('6-digital');

    const layout = await evaluate(`(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, dialogDir: document.querySelector('[aria-label=${JSON.stringify(L.title)}] > div, [aria-label=${JSON.stringify(L.title)}]')?.getAttribute('dir') }))()`);
    const result = {
      lang, layout,
      visionBlocked, visionOn,
      scans: read.items.map(item => ({ name: item.name, readBy: item.readBy, visionError: item.visionError, status: item.status, reasons: item.reasons, matchedBy: item.matchedBy, provider: item.matchProvider, confidence: item.confidence, engine: item.engine, fields: item.fields, readLines: item.readLines, onlineCover: item.onlineCover ? item.onlineCover.size : null, photo: item.photo.size, duplicate: item.duplicate })),
      corrected, afterEdit: afterEdit.items.map(item => ({ name: item.name, status: item.status, reasons: item.reasons, matchedBy: item.matchedBy, provider: item.matchProvider, confidence: item.confidence, fields: item.fields, onlineCover: item.onlineCover ? item.onlineCover.size : null })),
      readyBefore, outcomes, filedBooks, coverSwitch, digital, attached, consoleErrors,
    };
    fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
    app.exit(0);
  })().catch(async error => {
    try { await shot('error'); } catch { /* window gone */ }
    fs.writeFileSync(path.join(evidence, `error-${lang}.txt`), String(error && error.stack ? error.stack : error));
    app.exit(1);
  });
});
