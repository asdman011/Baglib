// KEY-521 live run. See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_MEMORISE_DIR), evidence = process.env.BAGLIB_MEMORISE_EVIDENCE, lang = process.env.BAGLIB_MEMORISE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 250) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) console.log('CONSOLE', lang, message.slice(0, 600)); });
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const set = (selector, text) => evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(text))}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const menu = async selector => {
    await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + Math.min(20, r.height / 2) })); })()`);
    await until("!!document.querySelector('[data-menu-action=memorise]')", 'menu');
    await click('[data-menu-action=memorise]');
    await until("!!document.querySelector('[data-memorise-line]')", 'window'); await pause(400);
  };
  const shown = () => evaluate("[...document.querySelectorAll('[data-memorise-line]')].map(p => [...p.querySelectorAll('[data-memorise-word]')].map(w => w.textContent).join(' ')).join('\\n')");
  const count = kind => evaluate(`document.querySelectorAll('[data-memorise-${kind}]').length`);
  const level = async name => { await click(`[data-memorise-level=${name}]`); await pause(250); };
  const close = async () => { await evaluate("document.querySelector('[data-memorise]').closest('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await until("!document.querySelector('[data-memorise]')", 'closed', 30); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.quran && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item=quran]')`); await pause(1500);

    // Quran: the ayah menu of page 42, then 2:255 to 2:256.
    await click('[data-nav-item=quran]');
    const input = `input[aria-label=${JSON.stringify(lang === 'ar' ? 'انتقال إلى صفحة...' : 'Jump to page...')}]`;
    await until(`!!document.querySelector('[data-quran-mushaf]') && !!document.querySelector(${JSON.stringify(input)})`, 'mushaf');
    await set(input, 42);
    await until(`document.querySelector(${JSON.stringify(input)}).value === '42' && !!document.querySelector('[data-quran-ayah-actions]')`, 'page 42'); await pause(900);
    await click('[data-quran-ayah-actions]');
    await until("!!document.querySelector('[data-menu-action=memorise]')", 'ayah menu');
    await click('[data-menu-action=memorise]');
    await until("!!document.querySelector('[data-memorise-line]')", 'window');
    await set('[data-memorise-range=to]', 256); await set('[data-memorise-range=from]', 255);
    await until("document.querySelectorAll('[data-memorise-line]').length === 2", 'two ayahs'); await pause(300);
    const exact = await evaluate("window.electronAPI.quran.readerCatalog().then(c => window.electronAPI.quran.read({ script: c.data.sources.find(s => s.kind === 'script' && s.profile === 'hafs').id, surah: 2, from: 255 })).then(r => r.data.ayahs.filter(a => a.number <= 256).map(a => a.words.filter(w => !w.marker).map(w => w.text).join(' ')).join('\\n'))");
    check('quran: the exact text of the two ayahs', (await shown()) === exact, (await shown()).slice(0, 60));
    await level('few'); const few = await count('hidden');
    await level('half'); const half = await count('hidden');
    await level('all'); const all = await count('hidden');
    check('quran: each level hides more, the last all', few > 0 && half > few * 2 && all >= half * 2 - 2, [few, half, all]);
    check('quran: no level of half verses', (await count('level=second')) === 0);
    await shot('quran-all');
    await level('letters');
    check('quran: first letters', (await evaluate("[...document.querySelectorAll('[data-memorise-letter]')].slice(0, 2).map(e => e.textContent.normalize('NFC').match(/\\p{L}/u)[0]).join('')")).length === 2 && (await count('letter')) === all);
    await shot('quran-letters');
    await click('[data-memorise-hidden]'); await click('[data-memorise-next-word]'); await pause(200);
    check('quran: words are shown one by one, and counted', (await count('hidden')) === all - 2 && /[2٢]/.test(await evaluate("document.querySelector('[data-memorise-count]').textContent")));
    await click('[data-memorise-show-all]'); await pause(200);
    check('quran: shown again it is the same text', (await shown()) === exact);
    await set('[data-memorise-range=to]', 999); await pause(300);
    check('quran: a range outside the surah is refused', (await count('range-error')) === 1);
    await close();

    // Hadith.
    await click('[data-nav-item=sunnah]');
    await until("!!document.querySelector('[data-hadith-id]')", 'hadith', 400); await pause(800);
    const chosen = await evaluate("[...document.querySelectorAll('[data-hadith-id]')].findIndex(e => e.textContent.length > 120)");
    await evaluate(`[...document.querySelectorAll('[data-hadith-id]')][${chosen}].setAttribute('data-live-hadith', '')`);
    await menu('[data-live-hadith]');
    const matn = (await shown()).replace(/\s+/g, ' ').trim();
    const page = await evaluate("document.querySelector('[data-live-hadith]').textContent.replace(/\\s+/g, ' ')");
    check('hadith: its own words, with no range', matn.length > 20 && page.includes(matn.slice(0, 40)) && (await count('range=from')) === 0, matn.slice(0, 60));
    await level('half'); check('hadith: hides', (await count('hidden')) > 3); await shot('hadith');
    await close();

    // Poem.
    await click('[data-nav-item=bayan]');
    await until("!!document.querySelector('input[type=search]') && !!document.querySelector('article h2 button')", 'bayan');
    const before = await evaluate("document.querySelector('article').textContent");
    await set('input[type=search]', 'قفا نبك من ذكرى حبيب ومنزل');
    await until(`!!document.querySelector('article h2 button') && document.querySelector('article').textContent !== ${JSON.stringify(before)}`, 'poem found', 400); await pause(1500); await click('article h2 button');
    await until("!!document.querySelector('[data-poem-heading]') && document.querySelectorAll('[data-poetry-row]').length > 20", 'poem'); await pause(800);
    await menu('[data-poem-heading]');
    check('poem: ten verses', (await count('line')) === 10);
    await level('second');
    const halves = await evaluate("[...document.querySelectorAll('[data-poetry-row]')].slice(0, 10).map(row => row.querySelector('[data-poetry-hemistich=sadr]').textContent.trim().split(/\\s+/).join(' ')).join('\\n')");
    check('poem: the second halves are hidden and the first stand', (await shown()).replace(/ #/g, '') === halves, (await shown()).slice(0, 50));
    await shot('poem');
    await close();
    await evaluate("document.querySelectorAll('[data-poetry-row]')[4].setAttribute('data-live-row', '')");
    await menu('[data-live-row]');
    check('poem: from a verse on', (await evaluate("document.querySelector('[data-memorise-range=from]').value")) === '5');
    console.log('DONE', lang, results.filter(Boolean).length, results.length);
    app.exit(results.every(Boolean) ? 0 : 2);
  })().catch(async error => { console.error(error); try { await shot('failure'); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
