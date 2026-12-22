// KEY-707 walk-through: screenshots of each version-one screen in the packaged build, in Arabic and English, for review.
// The packaged app is driven over the DevTools protocol with a throwaway profile; its window is moved off-screen.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const exe = path.resolve(process.argv[2] || 'release/key591/win-unpacked/Baglib.exe');
const evidence = path.resolve('docs/agent-ops/reports/KEY-707');
fs.mkdirSync(evidence, { recursive: true });
const arBook = path.resolve('tests/real-files/pdf/ar/text-layer/مآلات الخطاب المدني _إبراهيم السكران.pdf');
const enBook = path.resolve('tests/real-files/pdf/en/text-layer/Why lyrics last_ evolution, cognition, and Shakesp.pdf');
const enEpub = path.resolve('tests/real-files/epub/en/Why Would Feminists Trust the Police -- Leah Cowan -- Verso 2024 -- Anna’s Archive.epub');
const scanned = path.resolve('tests/real-files/pdf/ar/scanned-image-only/تهافت الفلاسفة.pdf');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runOne(lang, port) {
  // port is also used to list the Coursera page's own target.
  const profile = fs.mkdtempSync(path.resolve('.baglib-data/key707-walk-'));
  // Only Windows' own folders on PATH, so the app can use nothing but the tools it ships with.
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0', PATH: 'C:\\Windows\\System32;C:\\Windows' };
  delete env.Path;
  delete env.ELECTRON_RUN_AS_NODE; // set in a terminal started from Electron; it would run the app as plain Node
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], { env, stdio: 'ignore', windowsHide: true });
  const result = { lang, checks: {}, errors: [] };
  try {
    let target;
    for (let i = 0; i < 240 && !target; i++) {
      await pause(500);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        target = list.find(item => item.type === 'page' && item.url.startsWith('app://'));
      } catch {}
    }
    if (!target) throw new Error('no page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); }
      if (message.method === 'Runtime.exceptionThrown') result.errors.push(message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') result.errors.push(message.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    };
    const send = (method, params = {}) => new Promise(resolve => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async expression => {
      const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.result?.exceptionDetails) throw new Error(`${reply.result.exceptionDetails.text}: ${expression.slice(0, 120)}`);
      return reply.result?.result?.value;
    };
    const until = async (expression, label, tries = 120) => {
      for (let i = 0; i < tries; i++) { try { if (await evaluate(expression)) return; } catch {} await pause(500); }
      throw new Error(`timed out: ${label}`);
    };
    // Off the screen at once, so the check does not cover the user's work.
    const { windowId } = (await send('Browser.getWindowForTarget')).result ?? {};
    if (windowId) await send('Browser.setWindowBounds', { windowId, bounds: { left: -3000, top: 0, width: 1440, height: 960 } });
    await send('Runtime.enable');

    await until('!!window.electronAPI?.settings', 'api');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await evaluate('location.reload()').catch(() => undefined);
    await pause(2500);
    const shot = async name => {
      await pause(1200);
      const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      if (image.result?.data) fs.writeFileSync(path.join(evidence, `${lang}-${name}.jpg`), Buffer.from(image.result.data, 'base64'));
      result.shots.push(name);
    };
    result.shots = [];
    // 1. First run, exactly as a new user sees it.
    await shot('01-first-run');
    // Seed: the first-run choices done, one Arabic PDF, one English EPUB, two cards due for review.
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
    await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' }).catch(() => undefined)`);
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'walk-ar', title: 'مآلات الخطاب المدني', author: 'إبراهيم السكران', language: 'ar', bookType: 'digital', digitalFormat: 'PDF', filePath: arBook, readingStatus: 'reading', readingProgress: 10, lastReadLocation: '12' })})`);
    await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'walk-en', title: 'Why Would Feminists Trust the Police?', author: 'Leah Cowan', language: 'en', bookType: 'digital', digitalFormat: 'EPUB', filePath: enEpub, readingStatus: 'reading', readingProgress: 5 })})`);
    for (const card of [
      { front: lang === 'ar' ? 'ما المقصود بالخطاب المدني؟' : 'What does the author mean by civil discourse?', back: lang === 'ar' ? 'خطاب يقدّم القيم المدنية على المرجعية الشرعية.' : 'A discourse that puts civic values ahead of religious reference.', sourceKind: 'book', workId: 'walk-ar', sourceLabel: 'مآلات الخطاب المدني', language: lang },
      { front: lang === 'ar' ? 'من مؤلف الكتاب؟' : 'Who wrote the book?', back: 'إبراهيم السكران', sourceKind: 'book', workId: 'walk-ar', sourceLabel: 'مآلات الخطاب المدني', language: lang },
    ]) {
      const saved = await evaluate(`window.electronAPI.knowledgeCards.save(${JSON.stringify(card)}).then(value => value?.id || value?.card?.id || null)`);
      if (saved) await evaluate(`window.electronAPI.knowledgeCards.setMemorizing(${JSON.stringify(saved)}, true)`).catch(() => undefined);
    }
    await evaluate('location.reload()').catch(() => undefined);
    await pause(2500);
    await until("!!document.querySelector('[data-app-shell]')", 'shell');
    const open = async id => {
      await until("!!document.querySelector('[data-app-launcher]')", 'launcher');
      await evaluate("document.querySelector('[data-app-launcher]').click()");
      try { await until(`!!document.querySelector('[data-nav-item="${id}"]')`, `nav ${id}`, 20); } catch { result.missing.push(id); await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); return false; }
      await evaluate(`document.querySelector('[data-nav-item="${id}"]').click()`);
      await pause(2500);
      return true;
    };
    result.missing = [];
    let n = 2;
    for (const id of ['dashboard', 'planner', 'statistics', 'library', 'feed', 'categories', 'lectures', 'notes', 'notes-editor', 'notes-boards', 'notes-cards', 'pathways', 'search', 'quran', 'sunnah', 'bayan', 'settings']) {
      if (await open(id)) await shot(`${String(n).padStart(2, '0')}-${id}`);
      // Search opens as a window over the screen; close any such window before the next step.
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await pause(400);
      n += 1;
    }
    // Review: open the due cards.
    if (await open('notes-cards')) {
      await evaluate("[...document.querySelectorAll('button')].find(b => /review|مراجعة|راجع/iu.test(b.textContent || ''))?.click()");
      await pause(2500);
      await shot('30-review-card');
    }
    // Reader: Arabic PDF at page 12, then a selection for the highlight bar; then the English EPUB. Opened from the Library card.
    const openBook = async title => {
      await open('library');
      await until(`[...document.querySelectorAll('[data-library-book-card]')].some(card => card.textContent.includes(${JSON.stringify(title)}))`, `card ${title}`, 30);
      await evaluate(`(() => { const card = [...document.querySelectorAll('[data-library-book-card]')].find(c => c.textContent.includes(${JSON.stringify(title)})); card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); card.querySelector('[data-card-read-button]').click(); })()`);
    };
    try {
      await openBook('مآلات الخطاب المدني');
      await until("[...document.querySelectorAll('.textLayer span')].map(s => s.textContent).join('').length > 200", 'pdf-text', 120);
      await shot('31-reader-pdf');
      await evaluate(`(() => { const spans = [...document.querySelectorAll('.textLayer span')].filter(s => (s.textContent || '').trim().length > 3); const a = spans[6], b = spans[9] || spans[7]; const r = document.createRange(); r.setStart(a.firstChild, 0); r.setEnd(b.firstChild, b.firstChild.length); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); const box = b.getBoundingClientRect(); for (const type of ['pointerup', 'mouseup']) b.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: box.right, clientY: box.bottom })); document.dispatchEvent(new Event('selectionchange')); })()`);
      await pause(1500);
      await shot('32-reader-selection');
    } catch (error) { result.readerError = String(error.message || error); await shot('31-reader-pdf-timeout'); }
    try {
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
      await openBook('Why Would Feminists Trust the Police');
      await pause(8000);
      await shot('33-reader-epub');
    } catch (error) { result.epubError = String(error.message || error); }
    ws.close();
  } catch (error) {
    result.error = String(error?.message || error);
  } finally {
    child.kill();
    await pause(1500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return result;
}

let failed = false;
for (const [lang, port] of [['ar', 9381], ['en', 9382]]) {
  const result = await runOne(lang, port);
  fs.writeFileSync(path.join(evidence, `result-${lang}.json`), JSON.stringify(result, null, 2));
  console.log(`[key707-walk] ${lang}:`, result.shots.length, 'shots; missing', JSON.stringify(result.missing), result.readerError || '', result.epubError || '', result.error || '', 'errors', result.errors.length);
  if (result.error) failed = true;
}
process.exit(failed ? 1 : 0);
