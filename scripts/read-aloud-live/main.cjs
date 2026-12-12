// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY155_DIR);
const evidence = process.env.BAGLIB_KEY155_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const only = (process.env.BAGLIB_KEY155_ONLY || '').split(',').filter(Boolean);
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  win.webContents.setAudioMuted(true);
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-500)')); };
  const shot = async name => { await pause(400); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const L = {
    ar: { library: 'المكتبة', read: 'قراءة', aloud: 'القراءة بصوت عالٍ', stop: 'إيقاف وإغلاق', play: 'تشغيل القراءة', pause: 'إيقاف مؤقت', next: 'الجملة التالية', speed: 'سرعة التشغيل', sleep: 'مؤقت النوم', voices: 'إعدادات الصوت واللغات' },
    en: { library: 'Library', read: 'Read', aloud: 'Read aloud', stop: 'Stop & Close', play: 'Play Narration', pause: 'Pause', next: 'Next Sentence', speed: 'Playback Speed', sleep: 'Sleep Timer', voices: 'Voice & Language Settings' },
  };
  // Windows voices play straight to the speakers, so speaking is recorded and answered instead of heard.
  const instrument = () => evaluate(`(() => {
    window.__spoken = []; window.__audio = [];
    Object.defineProperty(speechSynthesis, 'speaking', { configurable: true, get: () => !!window.__current });
    speechSynthesis.speak = u => { window.__spoken.push({ full: u.text, text: u.text.slice(0, 60), lang: u.lang, voice: u.voice?.name ?? null, rate: u.rate }); u.__t = setTimeout(() => { window.__current = null; u.onend?.({}); }, 1500); window.__current = u; };
    speechSynthesis.cancel = () => { const u = window.__current; if (u) { clearTimeout(u.__t); window.__current = null; u.onerror?.({ error: 'canceled' }); } };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset) { const d = this.buffer.getChannelData(0); let peak = 0; for (let i = 0; i < d.length; i += 7) peak = Math.max(peak, Math.abs(d[i])); window.__audio.push({ at: when, offset: offset ?? 0, left: (this.buffer.duration - (offset ?? 0)) / this.playbackRate.value, length: this.buffer.duration / this.playbackRate.value, rate: this.playbackRate.value, peak, sentence: document.querySelector('[data-tts-player]')?.dataset.ttsSentence }); return start.call(this, when, offset); };
  })()`);
  const player = () => evaluate(`(() => { const p = document.querySelector('[data-tts-player]'); return p && { state: p.dataset.ttsPlayer, at: Number(p.dataset.ttsSentence), dir: getComputedStyle(p).direction, in: p.getBoundingClientRect().left >= 0 && p.getBoundingClientRect().right <= innerWidth }; })()`);
  const press = label => evaluate(`[...document.querySelectorAll('[data-tts-player] button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(label)}).click()`);
  const page = () => evaluate("Number(document.querySelector('[data-reader-page]').dataset.readerPage)");
  const state = (value, tries = 600) => until(`document.querySelector('[data-tts-player]')?.dataset.ttsPlayer === '${value}'`, 'state ' + value, tries);
  const highlighted = () => evaluate("[...(CSS.highlights.get('baglib-tts-active') ?? [])].map(r => r.toString()).join(' ').slice(0, 120)");
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
    await instrument();
  };
  const openHere = async (book, lang) => {
    await evaluate(`[...document.querySelectorAll('[data-nav-item], aside button')].find(b => b.getAttribute('aria-label') === '${L[lang].library}').click()`);
    await until(`[...document.querySelectorAll('h3,h4')].some(e => e.textContent.trim() === ${JSON.stringify(book.title)} && e.offsetParent)`, 'card');
    await pause(600);
    const at = Date.now();
    await evaluate(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === ${JSON.stringify(book.title)} && e.offsetParent); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === '${L[lang].read}' || b.textContent.trim() === '${L[lang].read}'); if (b) return b.click(); e = e.parentElement; } })()`);
    await until('!!document.querySelector("[data-reader-shared-header]")');
    return at;
  };
  const open = async (book, lang) => { await load(lang); return openHere(book, lang); };
  const readAloud = async lang => {
    const direct = `[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent).trim() === '${L[lang].aloud}')`;
    if (!await evaluate(`!!${direct}`)) {
      await evaluate("document.querySelector('[data-pdf-header-more]').click()");
      await until(`!!${direct}`, 'read aloud button', 40);
    }
    await evaluate(`${direct}.click()`);
  };
  const goTo = async number => {
    await evaluate(`(() => { const e = document.querySelector('[data-reader-shared-header] input'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${number}'); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    win.webContents.focus();
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await until(`Number(document.querySelector('[data-reader-page]').dataset.readerPage) === ${number}`, 'page ' + number, 80);
  };
  const start = async lang => {
    for (let i = 0; i < 60; i++) { await readAloud(lang); await pause(400); if (await player()) return; }
    throw Error('narration did not start');
  };
  const report = {};
  const failures = [];
  const header = () => evaluate("[...document.querySelectorAll('[data-reader-shared-header] input, [data-reader-shared-header] button')].map(e => e.tagName[0] + ':' + (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30)).join(' | ')");
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    const books = JSON.parse(fs.readFileSync(path.join(directory, 'books.json'), 'utf8'));
    for (const book of books) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: book.id, title: book.title, author: 'Author', workType: 'book', bookType: 'digital', digitalFormat: book.format, filePath: book.file, language: book.language })})`);
    const get = id => books.find(book => book.id === id);
    const run = async (name, body) => {
      if (only.length && !only.includes(name)) return;
      const r = report[name] = {};
      try { win.setContentSize(1280, 900); await body(r); } catch (error) { failures.push(name); console.error('FAILED', name, error.message.slice(0, 900)); try { r.header = await header(); await shot(name + '-failure'); } catch {} }
      console.log('==', name, JSON.stringify(r));
    };

    for (const id of ['en-pdf', 'en-epub']) await run(id, async r => {
      const lang = id === 'en-pdf' ? 'en' : 'ar';
      await open(get(id), lang);
      await pause(3000);
      await goTo(id === 'en-pdf' ? 12 : 4);
      await start(lang);
      await state('playing', 900);
      r.startPage = await page();
      // Page 4 of the EPUB is a picture; reading begins at the next page with text.
      assert.equal(r.startPage, id === 'en-pdf' ? 12 : 5, 'begins on the page that is open');
      const first = (await player()).at;
      await until(`Number(document.querySelector('[data-tts-player]').dataset.ttsSentence) >= ${first + 2}`, 'two sentences on', 900);
      r.highlight = await until("[...(CSS.highlights.get('baglib-tts-active') ?? [])].map(r => r.toString()).join(' ').slice(0, 160)", 'highlight', 60);
      await shot(id + '-playing');
      await press(L[lang].pause); await state('paused');
      const held = (await player()).at;
      await pause(2500);
      assert.equal((await player()).at, held, 'paused');
      await press(L[lang].play); await state('playing', 300);
      assert.ok(Math.abs((await player()).at - held) <= 1, 'resumes where it was');
      const from = (await player()).at;
      await press(L[lang].next);
      await until(`Number(document.querySelector('[data-tts-player]').dataset.ttsSentence) >= ${from + 1}`, 'next', 100);
      await until('window.__audio.length > 0 && document.querySelector(\'[data-tts-player]\').dataset.ttsPlayer === \'playing\'', 'sound', 300);
      await press(L[lang].speed);
      const atChange = await evaluate('({ n: window.__audio.length, s: document.querySelector(\'[data-tts-player]\').dataset.ttsSentence })');
      await evaluate("[...document.querySelectorAll('[data-tts-player] button')].find(b => b.textContent.trim() === '2x').click()");
      await until('window.__audio.some(a => a.rate === 2)', '2x audio', 600);
      // KEY-501: the sentence being read goes on at the new speed, in place: no repeat and no overlap.
      const changed = (await evaluate('window.__audio')).slice(atChange.n).filter(a => a.rate === 2);
      r.speed = { sentence: atChange.s, first: changed[0] };
      assert.equal(changed[0].sentence, atChange.s, 'the same sentence');
      for (let i = 1; i < changed.length; i++) assert.ok(changed[i].at >= changed[i - 1].at + changed[i - 1].left - 0.01, 'overlap');
      // The place is kept when the text is laid out again.
      const before = (await player()).at;
      win.setContentSize(900, 900); await pause(2500);
      const resized = await player();
      r.resize = { before, after: resized.at, state: resized.state };
      assert.notEqual(resized.state, 'stopped');
      assert.ok(resized.at > 0, 'not back to the start');
      win.setContentSize(1280, 900); await pause(1500);
      const pageThen = await page();
      await until(`Number(document.querySelector('[data-reader-page]').dataset.readerPage) > ${pageThen}`, 'page turns', 1200);
      r.turned = [pageThen, await page()];
      for (let i = 0; i < 40 && !r.highlightAfterTurn; i++) { r.highlightAfterTurn = await highlighted(); await pause(250); }
      assert.ok(r.highlightAfterTurn, 'highlight on the new page');
      await shot(id + '-turned');
      await press(L[lang].sleep);
      const custom = value => evaluate(`(() => { const e = document.querySelector('[data-tts-player] form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${value}'); e.dispatchEvent(new Event('input', { bubbles: true })); return new Promise(d => setTimeout(() => d(document.querySelector('[data-tts-player] form button').disabled), 100)); })()`);
      r.refused = [await custom(''), await custom('0'), await custom('-2'), await custom('1.5')];
      assert.deepEqual(r.refused, [true, true, true, true]);
      assert.equal(await custom('1'), false);
      await shot(id + '-timer');
      await evaluate("document.querySelector('[data-tts-player] form').requestSubmit()");
      await pause(1500);
      r.timer = await evaluate("document.querySelector('[data-tts-player]').innerText.match(/0:5\\d/)?.[0] ?? null");
      assert.ok(r.timer, 'timer runs');
      if (id === 'en-pdf') { await state('stopped', 750); r.timerStopped = true; await start(lang); await state('playing', 600); }
      await press(L[lang].stop);
      await until("!document.querySelector('[data-tts-player]')", 'closed');
      await pause(500);
      const count = await evaluate('window.__audio.length'); await pause(3000);
      assert.equal(await evaluate('window.__audio.length'), count, 'silent after stop');
      const audio = await evaluate('window.__audio');
      r.audio = { pieces: audio.length, seconds: Math.round(audio.reduce((s, a) => s + a.length, 0)), peak: Math.max(...audio.map(a => a.peak)).toFixed(2) };
      assert.ok(audio.length > 20 && Number(r.audio.peak) > 0.05, 'sound, not silence');
      let hole = 0; for (let i = 1; i < audio.length; i++) if (audio[i].sentence === audio[i - 1].sentence && audio[i].at >= audio[i - 1].at) hole = Math.max(hole, audio[i].at - audio[i - 1].at - audio[i - 1].length);
      r.longestHoleMs = Math.round(hole * 1000);
      r.systemVoice = (await evaluate('window.__spoken')).length;
    });

    await run('ar-pdf', async r => {
      await open(get('ar-pdf'), 'ar');
      await pause(3000);
      r.voices = await evaluate("new Promise(d => setTimeout(() => d(speechSynthesis.getVoices().map(v => v.name + ' ' + v.lang)), 500))");
      await goTo(6);
      await start('ar');
      r.toast = await until("(document.body.innerText.match(/لا يوجد صوت عربي مثبّت[^\\n]*|ستُستخدم أصوات النظام[^\\n]*/) || [])[0]", 'Arabic notice', 60);
      await pause(3000);
      r.player = await player();
      r.page = await page();
      r.spoken = (await evaluate('window.__spoken')).slice(0, 4);
      assert.ok(r.spoken.length > 1 && r.spoken[0].lang.startsWith('ar'), 'the system voice is used');
      assert.equal(r.player.dir, 'rtl');
      r.highlight = await until("[...(CSS.highlights.get('baglib-tts-active') ?? [])].map(r => r.toString()).join(' ').slice(0, 160)", 'highlight', 60);
      await press(L.ar.speed);
      const atChange = await evaluate('({ n: window.__spoken.length, s: Number(document.querySelector(\'[data-tts-player]\').dataset.ttsSentence), text: window.__spoken.at(-1)?.full })');
      await evaluate("[...document.querySelectorAll('[data-tts-player] button')].find(b => b.textContent.trim() === '2x').click()");
      await until(`window.__spoken.length > ${atChange.n}`, '2x spoken', 100);
      const next = await evaluate(`window.__spoken[${atChange.n}]`);
      r.speed = { sentenceBefore: atChange.s, sentenceAfter: (await player()).at, next };
      assert.equal(next.rate, 2, 'next utterance has rate 2');
      assert.equal(r.speed.sentenceAfter, atChange.s, 'continues the same sentence');
      assert.ok(atChange.text && atChange.text.endsWith(next.full), 'continues the same sentence text');
      await shot('ar-pdf-1280');
      win.setContentSize(480, 900); await pause(1500);
      r.narrow = await player();
      assert.ok(r.narrow.in, 'inside the window');
      await press(L.ar.voices); await pause(500);
      await shot('ar-pdf-480');
      await press(L.ar.stop);
    });

    await run('selection', async r => {
      await open(get('en-epub'), 'en');
      await pause(3000);
      await goTo(9);
      // A few words from the middle of the page, over a line break.
      r.words = await evaluate(`(() => { const p = [...document.querySelectorAll('[data-reader-page] p')].filter(e => e.offsetParent && e.textContent.trim().length > 200 && !e.closest('[role=dialog]')).at(-1) ?? [...document.querySelectorAll('[data-reader-page] p')].filter(e => e.offsetParent && e.textContent.trim().length > 80).at(-1); const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n = w.nextNode(); while (n && n.length < 60) n = w.nextNode(); const range = document.createRange(); range.setStart(n, 20); range.setEnd(n, 55); p.scrollIntoView({ block: 'center' }); const s = getSelection(); s.removeAllRanges(); s.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 300, clientY: 400 })); return range.toString(); })()`);
      await until("[...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === 'Read Aloud from Selection' || /read.*selection/i.test(b.getAttribute('aria-label') ?? ''))", 'selection menu', 60);
      await evaluate("[...document.querySelectorAll('button')].find(b => /read.*selection/i.test(b.getAttribute('aria-label') ?? '')).click()");
      await state('playing', 600);
      r.first = await until("[...(CSS.highlights.get('baglib-tts-active') ?? [])].map(x => x.toString()).join(' ').replace(/\\s+/g, ' ')", 'highlight', 60);
      r.at = (await player()).at;
      const letters = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');
      assert.ok(letters(r.first).includes(letters(r.words).slice(0, 12)), 'the sentence of the selection');
      await press(L.en.stop);
    });

    await run('scan', async r => {
      await open(get('scan'), 'en');
      await pause(4000);
      await readAloud('en');
      r.toast = await until("(document.body.innerText.match(/There is no text to read[^\\n]*|still being prepared[^\\n]*/) || [])[0]", 'says why', 60);
    });

    await run('opening', async r => {
      for (const id of ['en-pdf', 'big-pdf', 'ar-pdf']) {
        await load('en');
        const at = await openHere(get(id), 'en');
        await until("[...document.querySelectorAll('.pdf-page-holder canvas, .pdf-page-holder img, [data-pdf-width] canvas')].some(c => c.width > 50)", 'first page', 400);
        const firstPage = Date.now() - at;
        await start('en');
        r[id] = { firstPageMs: firstPage, textReadyMs: Date.now() - at };
        await press(L.en.stop);
      }
    });

    await run('switch', async r => {
      await open(get('en-pdf'), 'en');
      await pause(3000);
      await start('en'); await state('playing', 600);
      await openHere(get('en-epub'), 'en');
      await pause(2000);
      const count = await evaluate('window.__audio.length'); await pause(5000);
      assert.equal(await evaluate('window.__audio.length'), count, 'no sound from the closed book');
      r.player = await player();
      await start('en'); await state('playing', 600);
      r.newBook = await highlighted();
      await evaluate("[...document.querySelectorAll('[data-reader-shared-header] button')].find(b => /close|back/i.test(b.getAttribute('aria-label') || '')).click()");
      await pause(1500);
      const closed = await evaluate('window.__audio.length'); await pause(4000);
      assert.equal(await evaluate('window.__audio.length'), closed, 'silent after closing the reader');
    });

    report.errors = errors;
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 1));
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(failures, []);
    assert.deepEqual(errors, []);
    app.quit();
  })().catch(async error => { console.error(error, JSON.stringify(report)); try { await shot('failure'); } catch {} process.exitCode = 1; app.exit(1); });
});
require('../../dist/main/index.js');
