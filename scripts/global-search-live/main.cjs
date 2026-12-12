// Live harness for KEY-581 (driven by run.mjs).
const { app, clipboard } = require('electron');
const { privateClipboard } = require('../lib/clipboard-guard.cjs');
const clip = privateClipboard(clipboard);
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.resolve(process.env.BAGLIB_LIVE_DIR);
const evidence = process.env.BAGLIB_LIVE_EVIDENCE;
const lang = process.env.BAGLIB_LIVE_LANG || 'en';
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

let mainWin = null;
let searchWin = null;
let started = false;

app.on('browser-window-created', (_, win) => {
  if (!started) {
    started = true;
    mainWin = win;
    runSuite(win).catch(async error => {
      console.error('LIVE-ERROR', lang, error && error.stack ? error.stack : String(error));
      try {
        await capture(win, `failure-${lang}`);
      } catch {}
      app.exit(2);
    });
  } else {
    searchWin = win;
  }
});

async function capture(win, name) {
  if (!win || win.isDestroyed()) return;
  // Off-screen windows sometimes fail one capture (Chromium "UnknownVizError"); retry, then note it.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      win.webContents.invalidate();
      await pause(350 + attempt * 400);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `${name}.png`), img.toPNG());
      return;
    } catch (error) {
      if (attempt === 2) console.warn('CAPTURE-FAILED', name, error && error.message);
    }
  }
}

const evalIn = (win, code) =>
  win.webContents.executeJavaScript(code, true).catch(error => {
    throw new Error(`${error.message} :: ${code.slice(0, 140)}`);
  });

async function until(win, code, label, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await evalIn(win, code)) return true;
    } catch {}
    await pause(150);
  }
  throw new Error(`Timeout waiting for: ${label}`);
}

async function setInputValue(win, selector, value) {
  await evalIn(
    win,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Input not found: ' + ${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`
  );
}

async function openTopBarSearch(win) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await clickTopBarSearch(win);
    try {
      await until(win, "!!document.querySelector('[data-global-search-modal] [data-global-search-input]')", 'search modal open', 60);
      return;
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

async function clickTopBarSearch(win) {
  await evalIn(win, `(() => {
    const btns = [...document.querySelectorAll('header button')];
    const searchBtn = btns.find(b => b.querySelector('svg') && b.className.includes('text-start'));
    if (!searchBtn) throw new Error('top bar search button not found');
    searchBtn.click();
  })()`);
}

async function runSuite(win) {
  const errors = [];
  win.webContents.on('console-message', (event, legacyLevel, legacyMessage) => {
    const message = typeof event?.message === 'string' ? event.message : String(legacyMessage ?? '');
    const level =
      typeof event?.level === 'string'
        ? event.level
        : ['verbose', 'info', 'warning', 'error'][legacyLevel] ?? 'info';
    if (level === 'error' && !/ResizeObserver/.test(message)) {
      errors.push(message.slice(0, 200));
    }
  });

  const checks = [];
  const check = (name, ok, extra) => {
    checks.push(Boolean(ok));
    console.log('CHECK', lang, name, ok ? 'ok' : 'FAULT', extra === undefined ? '' : JSON.stringify(extra));
  };

  win.setContentSize(1280, 840);
  win.show();

  await until(win, '!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'app boot', 360);
  await evalIn(win, "window.electronAPI.settings.set('onboarding.v1', { seen: true })");
  await evalIn(win, `localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);

  // Seed real AR & EN books from tests/real-files/ (read-only)
  const files = JSON.parse(fs.readFileSync(path.join(directory, 'inputs.json'), 'utf8'));
  for (const file of files) {
    await evalIn(
      win,
      `window.electronAPI.addBook(${JSON.stringify({
        id: file.id,
        title: file.title,
        author: file.author,
        workType: 'book',
        bookType: 'digital',
        digitalFormat: 'PDF',
        filePath: file.filename,
      })})`
    );
  }

  // Index both real PDFs through BagLib's existing index-all path (KEY-504 BookIndexer)
  await evalIn(win, 'window.electronAPI.searchIndex.setAll(true)');
  for (let i = 0; i < 400; i++) {
    const st = await evalIn(win, 'window.electronAPI.searchIndex.status()');
    if (st && !st.running && st.waiting === 0) break;
    await pause(250);
  }
  const indexStatus = await evalIn(win, 'window.electronAPI.searchIndex.status()');
  const indexStates = await evalIn(win, "window.electronAPI.settings.get('search.bookIndex.v1')");
  const arIndexed = await evalIn(win, `window.electronAPI.isBookIndexed(${JSON.stringify(files[0].id)})`);
  const enIndexed = await evalIn(win, `window.electronAPI.isBookIndexed(${JSON.stringify(files[1].id)})`);
  check(
    'both real PDFs indexed via existing index-all path',
    Boolean(arIndexed && enIndexed && indexStatus?.searchable >= 2),
    { arIndexed, enIndexed, indexStatus, indexStates }
  );
  if (!arIndexed || !enIndexed) {
    throw new Error(`Real PDF indexing failed: ${JSON.stringify({ arIndexed, enIndexed, indexStatus, indexStates })}`);
  }

  // Pick a real Arabic word from the indexed Arabic PDF (الدفاع عن أراضي المسلمين)
  const arBookHits = await evalIn(
    win,
    `window.electronAPI.searchLibraryFullText('الفتوى', { scope: 'books', limit: 5 })`
  );
  const arWord = Array.isArray(arBookHits) && arBookHits.some(h => h.bookId === files[0].id) ? 'الفتوى' : 'المسلمين';

  // Reload in target language
  await win.loadURL('http://localhost:3000');
  await until(
    win,
    `document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('header')`,
    'reloaded target language'
  );
  await until(win, "!document.querySelector('[data-splash-brand]')", 'splash dismissed');

  // Trigger first-run bundled Quran pack installation in the fresh throwaway profile and wait until ready
  await until(
    win,
    `(async () => {
      const cat = await window.electronAPI.quran.readerCatalog();
      return !!(cat && cat.ok && cat.data.sources.some(s => s.kind === 'script'));
    })()`,
    'quran script pack installed in throwaway profile',
    240
  );
  await pause(300);

  // Diagnostic (BAGLIB_PROBE=1): how long each search request blocks the main process on its own.
  if (process.env.BAGLIB_PROBE === '1') {
    const calls = {
      fullText: "window.electronAPI.searchLibraryFullText('الله', { scope: 'books', limit: 8, requestId: 'p1' })",
      sunnah: "window.electronAPI.sunnah.search({ text: 'الله', limit: 8 })",
      sunnahCatalog: "window.electronAPI.sunnah.catalog()",
      sunnahChapter: "window.electronAPI.sunnah.chapter('Bukhari', 1).then(r => r.ok ? r.data.hadiths.length : r)",
      sunnahChapterBig: "window.electronAPI.sunnah.chapter('MusnadAhmad', 24).then(r => r.ok ? r.data.hadiths.length : r)",
      dictionary: "window.electronAPI.dictionaryLookup('الله', { lang: 'ar', uiLang: 'ar', includeWikipedia: false })",
      people: "window.electronAPI.peopleSearch('الله', 8)",
      manuscripts: "window.electronAPI.manuscripts.search('الله')",
      feed: "window.electronAPI.feed.listItems({ smartView: 'all', search: 'الله', limit: 8, offset: 0 })",
      quranCatalog: "window.electronAPI.quran.readerCatalog()",
      poetry: "window.electronAPI.poetry.search({ query: 'الله', limit: 8 })",
    };
    for (let round = 0; round < 2; round++) {
      for (const [name, code] of Object.entries(calls)) {
        let worst = 0;
        let last = Date.now();
        const timer = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last - 20); last = now; }, 20);
        const t0 = Date.now();
        const out = await evalIn(win, `Promise.resolve(${code}).then(r => JSON.stringify(r).slice(0, 160)).catch(e => String(e))`).catch(() => null);
        if (name === 'people' || name.startsWith('sunnahChapter')) console.log('PROBE-OUT', lang, round, name, out);
        const took = Date.now() - t0;
        await pause(60);
        clearInterval(timer);
        console.log('PROBE', lang, round, name, 'took', took, 'ms, blocked main', worst, 'ms');
      }
    }
    app.exit(0);
    return;
  }

  // Diagnostic (BAGLIB_PROFILE=1): CPU profile of the main process during the first search of a session.
  if (process.env.BAGLIB_PROFILE === '1') {
    const inspector = require('node:inspector');
    const session = new inspector.Session();
    session.connect();
    const post = (method, params) => new Promise((resolve, reject) => session.post(method, params || {}, (err, res) => (err ? reject(err) : resolve(res))));
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: 200 });
    let worst = 0;
    let last = Date.now();
    const timer = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last - 20); last = now; }, 20);
    await post('Profiler.start');
    await openTopBarSearch(win);
    await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الإيمان');
    await until(win, `!!document.querySelector('[data-global-search-modal] [data-global-search-group="sunnah"]') && !document.querySelector('[data-global-search-modal] [data-global-search-status]')`, 'first search done', 200);
    await pause(500);
    const { profile } = await post('Profiler.stop');
    clearInterval(timer);
    fs.writeFileSync(path.join(evidence, `first-search-${lang}.cpuprofile`), JSON.stringify(profile));
    console.log('PROFILE', lang, 'worst main stall', worst, 'ms');
    app.exit(0);
    return;
  }

  // Verify RTL/LTR direction
  const rootDir = await evalIn(win, 'document.documentElement.dir');
  check('root direction matches language', rootDir === (lang === 'ar' ? 'rtl' : 'ltr'), { rootDir });

  // Open top-bar search modal
  await openTopBarSearch(win);

  // (a) Arabic query that hits Quran and Sunnah shows those groups WITH highlights in Quran & centred Sunnah snippets
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الإيمان');
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="quran"]') &&
     !!document.querySelector('[data-global-search-modal] [data-global-search-group="sunnah"]')`,
    'quran and sunnah groups for Arabic query'
  );
  const arGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  const quranMarks = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="quran"] [data-global-search-snippet] mark')].map(m => m.textContent)`
  );
  const sunnahRows = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="sunnah"] [data-global-search-result]')].map(r => ({
      title: r.querySelector('[data-global-search-title]')?.textContent || '',
      marks: [...r.querySelectorAll('[data-global-search-snippet] mark')].map(m => m.textContent)
    }))`
  );
  check(
    '(a1) Arabic query shows Quran and Sunnah groups',
    arGroups.includes('quran') && arGroups.includes('sunnah'),
    { arGroups }
  );
  check(
    '(a2) Quran Uthmani snippets highlight matched word',
    quranMarks.length > 0 && quranMarks.every(t => t && t.trim().length > 0),
    { quranMarks: quranMarks.slice(0, 4) }
  );

  // KEY-595: the open-search-window button lives only inside the search popup, not in the top bar.
  const topBarButton = await evalIn(win, "!!document.querySelector('header [data-open-search-window]')");
  const popupButton = await evalIn(win, "!!document.querySelector('[data-global-search-modal] [data-global-search-popout]')");
  check('(k1) search-window button only inside the search popup', !topBarButton && popupButton, { topBarButton, popupButton });

  // KEY-595: marks never add padding or a weight change, so Arabic letters stay joined.
  const markStyle = await evalIn(win, `(() => { const m = document.querySelector('[data-global-search-modal] [data-global-search-snippet] mark'); if (!m) return null; const c = getComputedStyle(m), p = getComputedStyle(m.parentElement); return { padding: c.paddingInlineStart + ' ' + c.paddingInlineEnd, border: c.borderInlineStartWidth, sameWeight: c.fontWeight === p.fontWeight }; })()`);
  check('(k2) highlight does not break the word (no padding, border or bold)', markStyle && markStyle.padding === '0px 0px' && markStyle.border === '0px' && markStyle.sameWeight, { markStyle });

  // KEY-595: "Show all" for the Quran stays in this window and pages past 50.
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الله');
  await until(win, `!!document.querySelector('[data-global-search-modal] [data-global-search-show-all="quran"]')`, 'quran show-all for الله');
  await evalIn(win, `document.querySelector('[data-global-search-modal] [data-global-search-show-all="quran"]').click()`);
  await until(win, `!!document.querySelector('[data-global-search-modal] [data-global-search-back]') && document.querySelectorAll('[data-global-search-modal] [data-global-search-result]').length >= 50`, 'quran focus view first page');
  const firstPage = await evalIn(win, `document.querySelectorAll('[data-global-search-modal] [data-global-search-result]').length`);
  await evalIn(win, `document.querySelector('[data-global-search-modal] [data-global-search-load-more]')?.click()`);
  await until(win, `document.querySelectorAll('[data-global-search-modal] [data-global-search-result]').length > ${50}`, 'quran focus view second page');
  const afterMore = await evalIn(win, `({ rows: document.querySelectorAll('[data-global-search-modal] [data-global-search-result]').length, sources: [...new Set([...document.querySelectorAll('[data-global-search-modal] [data-global-search-result]')].map(r => r.getAttribute('data-global-search-source')).filter(Boolean))], stillModal: !!document.querySelector('[data-global-search-modal]'), hub: !!document.querySelector('[data-search-hub]') })`);
  check('(k3) Show all stays in the search window and loads more than 50 Quran results', firstPage >= 50 && afterMore.rows > 50 && afterMore.stillModal && !afterMore.hub, { firstPage, afterMore });
  await capture(win, `focus-quran-${lang}`);
  await evalIn(win, `document.querySelector('[data-global-search-modal] [data-global-search-back]').click()`);
  await until(win, `!document.querySelector('[data-global-search-modal] [data-global-search-back]') && !!document.querySelector('[data-global-search-modal] [data-global-search-group="quran"]')`, 'back to all results');
  check('(k4) back button returns to all results', true);
  check(
    '(a3) every visible Sunnah snippet is centred with a visible highlighted hit',
    sunnahRows.length > 0 && sunnahRows.every(r => r.marks.length > 0),
    { sunnahRows }
  );
  await capture(win, `wide-arabic-query-${lang}`);

  // (b) English query "Shakespeare": shows Library (highlighted title!) + Inside books (with page number!) and NO Quran/Sunnah
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'Shakespeare');
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="library"]') &&
     !!document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'English Shakespeare query with Library and Inside books'
  );
  const enGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  const libTitleMarks = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group="library"] [data-global-search-title] mark')].map(m => m.textContent)`
  );
  const enInsideMeta = await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-global-search-meta]')?.textContent || ''`
  );
  check(
    '(b1) English query shows Library & Inside books and omits Quran/Sunnah headers completely',
    enGroups.includes('library') && enGroups.includes('insideBooks') && !enGroups.includes('quran') && !enGroups.includes('sunnah'),
    { enGroups }
  );
  check(
    '(b2) Library title highlights "Shakespeare"',
    libTitleMarks.some(m => m && m.toLowerCase() === 'shakespeare'),
    { libTitleMarks }
  );
  check(
    '(b3) English Inside books hit displays page number',
    /\d+/.test(enInsideMeta),
    { enInsideMeta }
  );
  await capture(win, `wide-english-query-${lang}`);

  // (b4) Arabic query inside the real Arabic PDF shows Inside books + Go to source opens the book at that page
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', arWord);
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'Arabic Inside books query settled'
  );
  const arInsideInfo = await evalIn(
    win,
    `(() => {
      const row = document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-global-search-result]');
      if (!row) return null;
      const id = row.getAttribute('data-global-search-result') || '';
      const meta = row.querySelector('[data-global-search-meta]')?.textContent || '';
      const parts = id.split(':');
      const page = Number(parts[2] || 0);
      return { id, meta, page };
    })()`
  );
  check(
    '(b4) Arabic query inside real Arabic book shows Inside books with page number',
    Boolean(arInsideInfo && arInsideInfo.page > 0 && /\d+/.test(arInsideInfo.meta)),
    { arWord, arInsideInfo }
  );
  await capture(win, `wide-arabic-insidebooks-${lang}`);

  // Click Go to source on the Inside books result and verify reader opens at that exact page
  await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-group="insideBooks"] [data-result-action="go"]').click()`
  );
  await until(win, "!!document.querySelector('[data-reader-shared-header]')", 'book reader opened from Inside books hit', 400);
  await until(
    win,
    `Number(document.querySelector('[data-reader-go-to]')?.getAttribute('aria-valuenow')) === ${arInsideInfo.page}`,
    `reader jumped to page ${arInsideInfo.page}`,
    160
  );
  const openedPage = await evalIn(
    win,
    "Number(document.querySelector('[data-reader-go-to]')?.getAttribute('aria-valuenow'))"
  );
  check(
    '(b5) Inside books Go to source opens the book at the exact page',
    openedPage === arInsideInfo.page,
    { expectedPage: arInsideInfo.page, openedPage }
  );

  if (process.env.BAGLIB_DUMP === '1') {
    await until(win, `[...document.querySelectorAll('.textLayer span')].length > 20`, 'text layer', 80);
    const dump = await evalIn(win, `[...document.querySelectorAll('.textLayer span')].map(s => { const b = s.getBoundingClientRect(); return [s.textContent, Math.round(b.left), Math.round(b.right), Math.round(b.top), Math.round(b.height), getComputedStyle(s).transform.slice(0, 40)]; })`);
    fs.writeFileSync(path.join(evidence, 'textlayer-dump.json'), JSON.stringify(dump, null, 0).replace(/\],\[/g, '],\n['));
    app.exit(0);
    return;
  }
  // KEY-595: Alt + click a word in the book shows its meaning card.
  await until(win, `[...document.querySelectorAll('.textLayer span')].some(s => /[\\u0600-\\u06FF]{3,}/.test(s.textContent || ''))`, 'pdf text layer ready', 80);
  const clicked = await evalIn(win, `(() => {
    const span = [...document.querySelectorAll('.textLayer span')].find(s => /[\\u0600-\\u06FF]{3,}/.test(s.textContent || '') && s.getBoundingClientRect().width > 10);
    const node = span.firstChild; const text = node.textContent; const m = /[\\u0600-\\u06FF]{3,}/.exec(text);
    const r = document.createRange(); r.setStart(node, m.index + 1); r.setEnd(node, m.index + 2);
    const box = r.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, clientX: x, clientY: y, button: 0 }));
    const sb = span.getBoundingClientRect();
    const near = [...document.querySelectorAll('.textLayer span')].map(s => { const q = s.getBoundingClientRect(); return [s.textContent, Math.round(q.left), Math.round(q.right), Math.round(q.top)]; }).filter(n => Math.abs(n[3] - sb.top) < 4 && Math.abs(n[1] - sb.left) < 80);
    return { piece: m[0], near };
  })()`);
  await until(win, "!!document.querySelector('[data-word-lookup-card]') && !document.querySelector('[data-word-lookup-card] [role=status] .animate-spin')", 'word lookup card', 80);
  console.log('K6-NEAR', lang, JSON.stringify(clicked));
  // Which word exactly is checked by (k8) below; here: the card opens with a word, in the UI's direction.
  const card = await evalIn(win, "(() => { const word = document.querySelector('[data-word-lookup-card]').getAttribute('data-word-lookup-card'); const page = [...document.querySelectorAll('.textLayer')].map(l => l.textContent).join(' ').normalize('NFKC'); return { word, onPage: page.includes(word), dir: getComputedStyle(document.querySelector('[data-word-lookup-card]')).direction }; })()");
  check('(k6) Alt + click on a word in the book opens its meaning card', card.word && card.word.length >= 3 && card.dir === (lang === 'ar' ? 'rtl' : 'ltr'), { clicked, card });
  await capture(win, `alt-click-lookup-${lang}`);
  await evalIn(win, "document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await until(win, "!document.querySelector('[data-word-lookup-card]')", 'word lookup card closes on Escape');

  // KEY-595 follow-up: accuracy on the real Arabic PDF. Words inside one text box must be named exactly;
  // a word split across two boxes must be named whole (the card word contains the clicked piece).
  const samples = await evalIn(win, `(() => {
    const out = [];
    const spans = [...document.querySelectorAll('.textLayer span')].filter(s => s.firstChild && s.firstChild.nodeType === 3);
    for (const span of spans) {
      const node = span.firstChild; const text = node.textContent;
      for (const m of text.matchAll(/[\\p{Script=Arabic}\\p{M}]{3,}/gu)) {
        const start = m.index, end = m.index + m[0].length;
        const inner = start > 0 && end < text.length;
        const mid = start + Math.floor(m[0].length / 2);
        const r = document.createRange(); r.setStart(node, mid); r.setEnd(node, mid + 1);
        const b = r.getBoundingClientRect();
        if (b.width < 1 || b.top < 120 || b.bottom > innerHeight - 20) continue;
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        if (!document.elementFromPoint(x, y)?.closest('.textLayer')) continue;
        out.push({ piece: m[0].normalize('NFKC'), inner, x, y });
      }
    }
    const inner = out.filter(o => o.inner), edge = out.filter(o => !o.inner);
    const pick = (list, n) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
    return [...pick(inner, 20), ...pick(edge, 10)];
  })()`);
  const misses = [];
  for (const sample of samples) {
    await evalIn(win, `document.elementFromPoint(${sample.x}, ${sample.y}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, clientX: ${sample.x}, clientY: ${sample.y}, button: 0 }))`);
    let word = null;
    for (let i = 0; i < 40 && word === null; i++) {
      word = await evalIn(win, "document.querySelector('[data-word-lookup-card]')?.getAttribute('data-word-lookup-card') ?? null");
      if (word === null) await pause(50);
    }
    const strip = w => (w || '').replace(/[\u064B-\u0652\u0670\u0640]/g, '');
    const pair = /^[\u0621-\u064A]{2}$/.test(sample.piece);
    const ok = sample.inner ? strip(word) === strip(sample.piece) : pair ? strip(word).includes([...sample.piece].reverse().join('')) || strip(word).includes(sample.piece) : strip(word).includes(strip(sample.piece));
    if (!ok) misses.push({ want: sample.piece, inner: sample.inner, got: word });
    await evalIn(win, "document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until(win, "!document.querySelector('[data-word-lookup-card]')", 'card closed between samples', 40);
  }
  // Known words of the first lines of «الدفاع عن أراضي المسلمين», clicked on each of their boxes.
  const expected = { 'ﺷ': 'شرور', 'ﺮﻭﺭ': 'شرور', 'ﻪ': 'ونستعينه', 'ﻭﻧﺴﺘﻌﻴﻨ': 'ونستعينه', 'ﻤﺪﻩ': 'نحمده', 'حن': 'نحمده', 'ﺍ': 'الحمد', 'حل': 'الحمد', 'ﻤﺪ': 'الحمد', 'ﺕ': 'وسيئات', 'ﻭﺳﻴﺌﺎ': 'وسيئات', 'ﻤﺪﺍ': 'محمدا', 'حم': 'محمدا', 'ﻬﺪ': 'وأشهد', 'ﻭﺃ': 'وأشهد', 'ﻭﺍحمل': 'والمحدثين', 'ﺪﺛني': 'والمحدثين', 'يف': 'في' };
  const knownWrong = [];
  let knownTried = 0;
  for (const [piece, want] of Object.entries(expected)) {
    const point = await evalIn(win, `(() => { const span = [...document.querySelectorAll('.textLayer span')].find(s => s.textContent === ${JSON.stringify(piece)}); if (!span) return null; const b = span.getBoundingClientRect(); if (b.top < 120 || b.bottom > innerHeight - 20) return null; return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (!point) continue;
    knownTried++;
    await evalIn(win, `document.elementFromPoint(${point.x}, ${point.y}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, clientX: ${point.x}, clientY: ${point.y}, button: 0 }))`);
    let word = null;
    for (let i = 0; i < 40 && word === null; i++) {
      word = await evalIn(win, "document.querySelector('[data-word-lookup-card]')?.getAttribute('data-word-lookup-card') ?? null");
      if (word === null) await pause(50);
    }
    if (word !== want) knownWrong.push({ piece, want, got: word });
    await evalIn(win, "document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await until(win, "!document.querySelector('[data-word-lookup-card]')", 'card closed between known words', 40);
  }
  console.log('ALTCLICK-KNOWN', lang, JSON.stringify({ tried: knownTried, wrong: knownWrong }));
  check('(k8) Alt + click rebuilds words split across PDF boxes', knownTried >= 12 && knownWrong.length === 0, { tried: knownTried, wrong: knownWrong });
  console.log('ALTCLICK', lang, JSON.stringify({ samples: samples.length, inner: samples.filter(s => s.inner).length, misses }));
  check('(k7) Alt + click names the exact word on the real Arabic PDF', samples.length >= 10 && misses.length === 0, { samples: samples.length, misses: misses.slice(0, 8) });

  // Reopen search modal to check (e) fast typing and (c) Settings Go to source
  await openTopBarSearch(win);
  const settingsWord = lang === 'ar' ? 'المظهر' : 'theme';
  // KEY-595: typing letter by letter must not block the main process.
  let worstStall = 0;
  let last = Date.now();
  const stallTimer = setInterval(() => { const now = Date.now(); worstStall = Math.max(worstStall, now - last - 50); last = now; }, 50);
  for (const partial of ['ا', 'ال', 'الل', 'الله', 'الله ا', 'الله أك', 'الله أكبر']) {
    await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', partial);
    await pause(40);
  }
  await pause(1500);
  clearInterval(stallTimer);
  check('(k5) fast typing never blocks the main process over 400 ms', worstStall < 400, { worstStall });
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'الإيمان');
  await pause(30);
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', 'Shakespeare');
  await pause(30);
  await setInputValue(win, '[data-global-search-modal] [data-global-search-input]', settingsWord);
  await until(
    win,
    `!!document.querySelector('[data-global-search-modal] [data-global-search-group="settings"]') &&
     !document.querySelector('[data-global-search-modal] [data-global-search-status]')`,
    'fast typing settled on settings query'
  );
  await pause(300);
  const fastGroups = await evalIn(
    win,
    `[...document.querySelectorAll('[data-global-search-modal] [data-global-search-group]')].map(e => e.getAttribute('data-global-search-group'))`
  );
  check(
    '(e) fast typing leaves only the last query results',
    fastGroups[0] === 'settings' && !fastGroups.includes('quran') && !fastGroups.includes('library'),
    { fastGroups }
  );

  // (c) Settings word shows Settings group and Go to source opens that setting
  await evalIn(
    win,
    `document.querySelector('[data-global-search-modal] [data-global-search-source="settings"] [data-result-action="go"]').click()`
  );
  await until(
    win,
    "!!document.querySelector('[data-settings-directory]') && !!document.querySelector('[data-settings-theme-panel]')",
    'settings theme panel opened',
    400
  );
  check('(c) Settings word shows Settings group and Go to source opens Theme setting', true);
  await capture(win, `wide-settings-opened-${lang}`);

  // Close theme modal & open a real note in Notes view so we can test "Insert into open note" from the separate window!
  await evalIn(win, `(() => {
    const closeBtn = document.querySelector('[role="dialog"] button[aria-label]');
    if (closeBtn) closeBtn.click();
  })()`);
  await pause(250);

  const noteId = 'live-note-581';
  await evalIn(
    win,
    `window.electronAPI.studyNotes.save(${JSON.stringify({
      id: noteId,
      title: 'Live Search Note',
      content: 'Initial note body.',
      aliases: [],
      tags: [],
    })})`
  );
  await evalIn(win, "window.dispatchEvent(new CustomEvent('baglib:notes-changed'))");
  await pause(250);

  // Open Notes workspace via AppLauncher; Notes auto-opens the newest note ("Live Search Note")
  await evalIn(win, `document.querySelector('[data-app-launcher]')?.click()`);
  await until(win, "!!document.querySelector('[data-nav-item=\"notes\"]')", 'notes nav item visible');
  await evalIn(win, `document.querySelector('[data-nav-item="notes"]').click()`);
  await until(
    win,
    `(async () => {
      const s = await window.electronAPI.searchWindow.getNoteState();
      return !!(s && s.open);
    })()`,
    'open note registered with searchWindow IPC'
  );

  // (d) Open separate always-on-top search window from the button inside the search popup
  searchWin = null;
  await openTopBarSearch(win);
  await evalIn(win, `document.querySelector('[data-global-search-modal] [data-global-search-popout]').click()`);
  for (let i = 0; i < 80 && !searchWin; i++) await pause(150);
  assert.ok(searchWin && !searchWin.isDestroyed(), 'Standalone search window failed to open');
  await until(searchWin, "!!document.querySelector('[data-search-mini-window] [data-global-search-input]')", 'search mini window loaded');

  const winState = await evalIn(searchWin, 'window.electronAPI.searchWindow.state()');
  const pinPressed = await evalIn(searchWin, "document.querySelector('[data-search-window-pin]')?.getAttribute('aria-pressed')");
  check(
    '(d1) separate search window opens with alwaysOnTop enabled',
    Boolean(winState?.open && winState?.alwaysOnTop && searchWin.isAlwaysOnTop() && pinPressed === 'true'),
    { winState, nativeAlwaysOnTop: searchWin.isAlwaysOnTop(), pinPressed }
  );

  // Test 360px width usability
  searchWin.setContentSize(360, 620);
  await pause(300);
  await setInputValue(searchWin, '[data-search-mini-window] [data-global-search-input]', 'الإيمان');
  await until(
    searchWin,
    `!!document.querySelector('[data-search-mini-window] [data-global-search-group="quran"]')`,
    'separate window quran results'
  );
  const overflow360 = await evalIn(
    searchWin,
    'document.documentElement.scrollWidth - document.documentElement.clientWidth'
  );
  check('(d2) separate window usable at 360px wide without horizontal overflow', overflow360 <= 2, { overflow360 });
  await capture(searchWin, `window-360-${lang}`);

  // Copy from separate window puts text on clipboard (in-memory via privateClipboard so user clipboard is untouched)
  clip.clear();
  await evalIn(
    searchWin,
    `(() => {
      const menuBtn = document.querySelector('[data-search-mini-window] [data-global-search-source="quran"] [data-result-action="menu"]');
      if (!menuBtn) throw new Error('menu btn missing');
      menuBtn.click();
    })()`
  );
  await until(searchWin, "!!document.querySelector('[data-result-menu-item=\"copy\"]')", 'copy menu open');
  await evalIn(searchWin, "document.querySelector('[data-result-menu-item=\"copy\"]').click()");
  await pause(300);
  const copiedText = String(clip.text || '');
  check('(d3) copy from separate window puts result text on clipboard', copiedText.trim().length > 4, {
    copiedLen: copiedText.length,
    sample: copiedText.slice(0, 60),
  });

  // (d4-note) Exercise "Insert into open note" from the separate window and assert the text lands in the note!
  await evalIn(
    searchWin,
    `(() => {
      const menuBtn = document.querySelector('[data-search-mini-window] [data-global-search-source="quran"] [data-result-action="menu"]');
      if (!menuBtn) throw new Error('menu btn missing for insert-note');
      menuBtn.click();
    })()`
  );
  await until(searchWin, "!!document.querySelector('[data-result-menu-item=\"insert-note\"]')", 'insert-note menu item visible');
  await evalIn(searchWin, "document.querySelector('[data-result-menu-item=\"insert-note\"]').click()");
  await until(
    win,
    `(async () => {
      const notes = await window.electronAPI.studyNotes.list();
      const target = notes.find(n => n.id === ${JSON.stringify(noteId)});
      return !!(target && (target.content.includes('quran:hafs:') || target.content.includes('ٱلۡإِيمَٰنِ') || target.content.length > 40));
    })()`,
    'inserted text persisted in open note',
    120
  );
  const updatedNote = await evalIn(
    win,
    `(async () => {
      const notes = await window.electronAPI.studyNotes.list();
      return notes.find(n => n.id === ${JSON.stringify(noteId)}) || null;
    })()`
  );
  await pause(250);
  await capture(win, `note-inserted-${lang}`);
  check(
    '(d4) Insert into open note from separate window inserts text into open note',
    Boolean(updatedNote && updatedNote.content.includes('Initial note body.') && updatedNote.content.includes('quran:hafs:')),
    { contentPreview: updatedNote?.content?.slice(0, 140) }
  );

  // Go to source from separate window navigates the MAIN window
  await setInputValue(searchWin, '[data-search-mini-window] [data-global-search-input]', settingsWord);
  await until(
    searchWin,
    `!!document.querySelector('[data-search-mini-window] [data-global-search-group="settings"]')`,
    'separate window settings result'
  );
  await evalIn(
    searchWin,
    `document.querySelector('[data-search-mini-window] [data-global-search-source="settings"] [data-result-action="go"]').click()`
  );
  await until(
    win,
    "!!document.querySelector('[data-settings-directory]') && !!document.querySelector('[data-settings-theme-panel]')",
    'main window navigated to Theme setting from separate search window',
    400
  );
  check('(d5) Go to source from separate window navigates main window', true);

  // Close separate window cleanly
  await evalIn(searchWin, "document.querySelector('[data-search-window-close]').click()");
  await pause(300);
  check('(d6) separate window closes cleanly', !searchWin || searchWin.isDestroyed());

  check('zero renderer console errors', errors.length === 0, errors);

  const passed = checks.filter(Boolean).length;
  const allOk = checks.every(Boolean);
  console.log('RESULT', lang, allOk ? 'PASS' : 'FAIL', `${passed}/${checks.length}`);
  app.exit(allOk ? 0 : 1);
}

require('../../dist/main/index.js');
