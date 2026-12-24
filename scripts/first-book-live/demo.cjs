// KEY-803: the two demo books, read as a new user would. Every instruction printed in them is really followed.
module.exports = async ({ js, until, shot, click, box, input, type, win, check, lang, pause }) => {
  await click('[data-welcome-leave]');
  await until("!!document.querySelector('[data-first-steps]') && !document.querySelector('[data-welcome]')", 'Home');
  await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(300);
  await click('[data-app-launcher-panel="open"] [data-nav-item="library"]');
  await until("!!document.querySelector('[data-library-empty]')", 'the empty library'); await pause(500);
  await click('[data-library-empty] button'); await until("!!document.querySelector('[data-import-demo-books]')", 'the offer of demo books'); await pause(500); await shot('add-books');
  await click('[data-import-demo-books]');
  await until("document.querySelectorAll('[data-library-book-card]').length === 2", 'two books'); await pause(900); await shot('library');
  await js("window.electronAPI.getAllBooks().then(all => { window.demo = all; })");
  const read = async title => { await js(`(() => { const card = [...document.querySelectorAll('[data-library-book-card]')].find(e => e.textContent.includes('${title}')); [...card.querySelectorAll('button')].find(e => /^(Read|اقرأ|قراءة)/.test(e.textContent.trim())).click(); })()`); };
  const words = require('../first-book/demo-text.cjs')[lang];
  // Away from the top edge, where the tab strip opens over the reader's bar.
  const rest = async () => { input('mouseMove', 720, 620); await pause(1200); };
  const library = async () => { await click('[data-app-launcher]'); await until("!!document.querySelector('[data-app-launcher-panel=\"open\"]')", 'places'); await pause(300); await click('[data-app-launcher-panel="open"] [data-nav-item="library"]'); await until("[...document.querySelectorAll('[data-library-book-card]')].some(e => e.checkVisibility())", 'the library'); await pause(600); };
  if (!process.argv.includes('scan')) await fit();
  if (!process.argv.includes('fit')) await scan();
  async function fit() {
  await read(words.fit.title); await rest();
  const page = '[data-study-epub-page]', ar = lang === 'ar';
  await until(`!!document.querySelector('${page} img')`, 'the EPUB opens', 20_000); await pause(800); await shot('fit-cover');
  const next = async title => { await click('[data-reader-next-page]'); await until(`document.querySelector('${page} h1')?.textContent === '${title}'`, title); await pause(500); };
  await next(words.fit.chapters[0].title);
  const look = await js(`(() => { const s = q => getComputedStyle(document.querySelector('${page} ' + q)); return { h1: parseFloat(s('h1').fontSize), p: parseFloat(s('p').fontSize), gap: parseFloat(s('p').marginTop) , list: s('ol').listStyleType }; })()`);
  check('an EPUB shows headings, paragraphs and numbers', look.h1 > look.p * 1.4 && look.list === (ar ? 'arabic-indic' : 'decimal'), JSON.stringify(look));
  await shot('fit-size');
  await click('[data-reader-zoom-in]'); await click('[data-reader-zoom-in]'); await pause(500);
  check('the plus sign makes the letters larger', await js(`parseFloat(getComputedStyle(document.querySelector('${page} p')).fontSize)`) > look.p); await shot('fit-larger');
  await click('[data-reader-tools]'); await until("[...document.querySelectorAll('select')].some(e => e.value === 'amiri' && e.checkVisibility())", 'Aa opens the letters'); await pause(400); await shot('fit-letters');
  const settings = "[...document.querySelectorAll('select')].find(e => e.value === 'amiri' && e.checkVisibility()).closest('.absolute')";
  const family = await js(`getComputedStyle(document.querySelector('${page} p')).fontFamily`);
  await js(`(() => { const box = ${settings}, set = (e, v) => { Object.getOwnPropertyDescriptor(e.constructor.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }; const ranges = [...box.querySelectorAll('input[type=range]')]; set(ranges[1], '2.2'); set(ranges.at(-1), '1.6'); set(box.querySelector('select'), 'sans'); })()`); await pause(500);
  const after = await js(`(() => { const s = getComputedStyle(document.querySelector('${page} p + p')); return { family: s.fontFamily, line: parseFloat(s.lineHeight) / parseFloat(s.fontSize), gap: parseFloat(s.marginTop) / parseFloat(s.fontSize) }; })()`);
  check('another font, more room between lines and paragraphs', after.family !== family && Math.abs(after.line - 2.2) < 0.05 && Math.abs(after.gap - 1.6) < 0.05, JSON.stringify(after)); await shot('fit-changed');
  await click('[data-reader-tools]'); await pause(300);
  check('pressing Aa again closes it', !await js("[...document.querySelectorAll('select')].some(e => e.value === 'sans' && e.checkVisibility())"));
  await next(words.fit.chapters[1].title); await next(words.fit.chapters[2].title);
  const word = ar ? 'قرطاس' : 'manuscript';
  const at = await js(`(() => { const w = document.createTreeWalker(document.querySelector('${page}'), NodeFilter.SHOW_TEXT); while (w.nextNode()) { const i = w.currentNode.data.indexOf('${word}'); if (i < 0) continue; const r = document.createRange(); r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + ${word.length}); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; } })()`);
  for (const count of [1, 2]) { input('mouseDown', at.x, at.y, { clickCount: count }); input('mouseUp', at.x, at.y, { clickCount: count }); } await pause(900); await shot('fit-word');
  check('two presses choose the word', (await js('getSelection().toString().trim()')) === word);
  await click(`[data-selection-menu-anchored] button[aria-label="${ar ? 'بحث في المعجم' : 'Dictionary Lookup'}"]`); await pause(3500); await shot('fit-dictionary');
  check('the meaning opens on the page', await js(`[...document.querySelectorAll('[role="dialog"]')].some(e => e.checkVisibility() && e.innerText.includes('${word}'))`));
  const escape = async () => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' }); await pause(400); };
  await escape(); await escape();
  await next(words.fit.chapters[3].title); await click(`${page} a.footnote-ref`); await pause(700); await shot('fit-note');
  check('the small number opens its note', await js(`[...document.querySelectorAll('[role="tooltip"]')].some(e => e.checkVisibility() && e.innerText.includes('${words.fit.chapters[3].note}'))`));
  await escape(); await next(words.fit.chapters[4].title); await shot('fit-last');
  await library();
  }
  async function scan() {
  await read(words.scan.title); await rest();
  await until("[...document.querySelectorAll('.pdf-page-container canvas')].some(c => c.checkVisibility() && c.width > 100)", 'the scan opens', 20_000); await pause(1500);
  await until("document.querySelector('[data-reader-ocr-chip]')?.dataset.ocrState === 'no-text-layer'", 'the book says it has no text', 15_000);
  await click('[data-reader-next-page]'); await until("document.querySelector('[data-reader-page]')?.dataset.readerPage === '2'", 'page 2'); await pause(900);
  const overLine = async () => { const p = await box('.pdf-page-container'), y = p.y + p.h * lineAt, [left, right] = ar ? [0.30, 0.70] : [0.345, 0.66], from = p.x + p.w * (ar ? right : left), to = p.x + p.w * (ar ? left : right);
    input('mouseMove', from, y); input('mouseDown', from, y); for (let k = 1; k <= 10; k++) { input('mouseMove', from + (to - from) * k / 10, y, { modifiers: ['leftButtonDown'] }); await pause(20); } input('mouseUp', to, y); await pause(700); return js('getSelection().toString().trim()'); };
  const lineAt = 0.372, ar = lang === 'ar';
  check('a line of a picture cannot be marked', (await overLine()) === ''); await shot('scan-picture');
  await click('[data-reader-ocr-status-slot] button'); await pause(900); await shot('scan-tools');
  const label = ar ? 'التعرف على كامل الكتاب' : 'Recognize Entire Document';
  await js(`[...document.querySelectorAll('button')].find(b => b.checkVisibility() && b.innerText.trim() === '${label}').click()`);
  const began = Date.now(); await until("document.querySelector('[data-reader-ocr-chip]')?.dataset.ocrState === 'done'", 'the pictures become words', 90_000);
  console.log('chosen', Math.round((Date.now() - began) / 1000) + ' seconds'); await pause(800); await shot('scan-words');
  await click('[data-reader-search]'); await until("!!document.querySelector('[data-reader-search-drawer] input')", 'search in the book'); await pause(500);
  await click('[data-reader-search-drawer] input'); await type(ar ? 'القنديل' : 'lantern');
  await until(`/${ar ? 'قنديل' : 'lantern'}/i.test(document.querySelector('[data-reader-search-drawer]').innerText)`, 'the word is found', 8000); await pause(500); await shot('scan-search');
  await js("document.querySelector('[data-reader-panel-toggle]').click()"); await pause(700); await rest();
  const line = await overLine(); console.log('chosen', line);
  const plain = text => text.normalize('NFKD').replace(/[\u064b-\u0652\u0640.\s\u200e\u200f]/g, '');
  check('the line of the picture can be marked now', plain(line).includes(plain(words.scan.pages[0].line).slice(4, -4)), line);
  await click('[data-selection-colours] button'); await until("document.querySelectorAll('.pdf-page-container [data-mark-id]').length > 0", 'the mark'); await pause(500); await shot('scan-marked');
  }
};
