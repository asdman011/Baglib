// KEY-211 (discovery), KEY-212 (reading, copy, notes) and KEY-213 (narration) in the real app, ar and en. See run.mjs.
const { app, BrowserWindow, clipboard, dialog } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY211_DIR);
const evidence = process.env.BAGLIB_KEY211_EVIDENCE;
const phase = process.env.BAGLIB_KEY211_PHASE;
const facts = JSON.parse(process.env.BAGLIB_KEY211_FACTS);
const online = process.env.BAGLIB_POETRY_ONLINE === '1';
const labels = JSON.parse(fs.readFileSync(path.join(directory, 'labels.json'), 'utf8'));
const verses = JSON.parse(facts.bayt.verses);
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [facts.tone] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const bare = text => text.replace(/[ً-ٰٟ]/gu, '');
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  win.webContents.setAudioMuted(true);
  const errors = [];
  const embeds = [];
  win.webContents.on('console-message', (_event, level, message, _line, source) => { if (level >= 3 && !/youtube|googlevideo|google\.com|doubleclick/iu.test(message + source)) errors.push(message.slice(0, 300)); });
  win.webContents.session.webRequest.onCompleted({ urls: ['https://www.youtube-nocookie.com/*'] }, details => { embeds.push({ status: details.statusCode, url: details.url }); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 220)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-900)')); };
  const shot = async name => { await pause(500); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const value = (selector, text) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const t = key => labels[lang][key];
  const button = (scope, key) => evaluate(`[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(b => b.textContent.trim() === ${JSON.stringify(t(key))}).click()`);
  const fits = async label => assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('[data-bayan-view] button, [data-poetry-id] button, [data-islamic-reader-panel] button')].every(b => { const r = b.getBoundingClientRect(); return !r.width || getComputedStyle(b).opacity === '0' || b.closest('[data-poetry-line-actions]') || (r.left >= -1 && r.right <= innerWidth + 1); })"), true, label + ' fits');
  let lang = 'ar';
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const load = async () => {
    win.setContentSize(1280, 900);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('footer')`);
    await pause(600);
    await click('[data-nav-item=bayan]');
    await until("document.querySelectorAll('[data-bayan-view] article, [data-poetry-id]').length > 0", 'poetry view', 400);
    if (await evaluate("!!document.querySelector('[data-poetry-id]')")) { await button('[data-reader-picker]', 'bayanBack'); await until("!!document.querySelector('[data-bayan-view] article')"); }
  };
  const search = async text => {
    await value('[data-bayan-view] input[type=search]', text);
    await pause(400);
    await until("document.querySelector('[data-bayan-view] [aria-busy]').getAttribute('aria-busy') === 'false'", 'search done', 400);
  };
  const openPoem = async id => {
    // The way every link in the app opens a poem.
    app.emit('open-url', { preventDefault() {} }, `baglib:poetry:ashaar:${id}:0:1`);
    await until(`document.querySelector('[data-poetry-id]')?.getAttribute('data-poetry-id') === '${id}'`, 'poem ' + id);
  };
  const panel = async tab => {
    if (!await evaluate("!!document.querySelector('[data-islamic-reader-panel]')")) await click('[data-reader-panel-toggle]');
    await until("!!document.querySelector('[data-islamic-reader-panel]')");
    await click(`[data-islamic-reader-panel] [data-reader-panel-tab=${tab}]`);
    await pause(200);
  };
  // The user's clipboard is put back after each copy.
  const copied = async action => {
    const kept = { text: clipboard.readText(), html: clipboard.readHTML(), image: clipboard.readImage() };
    try {
      clipboard.clear();
      await action();
      for (let i = 0; i < 25 && !clipboard.readText(); i++) await pause(100);
      return clipboard.readText().split(String.fromCharCode(13)).join('');
    } finally {
      clipboard.clear();
      const data = {};
      if (kept.text) data.text = kept.text;
      if (kept.html) data.html = kept.html;
      if (!kept.image.isEmpty()) data.image = kept.image;
      if (Object.keys(data).length) clipboard.write(data);
    }
  };
  const first = async () => {
    const results = {};
    for (lang of ['ar', 'en']) {
      await load();
      assert.equal(await evaluate("document.querySelector('[data-bayan-view]').dir"), lang === 'ar' ? 'rtl' : 'ltr');
      // KEY-211: one window of results at a time, forwards and back.
      const ids = () => evaluate("[...document.querySelectorAll('[data-bayan-view] article h2')].map(e => e.textContent)");
      await search('');
      const firstPage = await ids();
      assert.equal(firstPage.length, 40);
      await evaluate(`[...document.querySelectorAll('[data-bayan-view] button')].filter(b => b.textContent.trim() === ${JSON.stringify(t('bayanNext'))}).at(-1).click()`);
      await until(`JSON.stringify([...document.querySelectorAll('[data-bayan-view] article h2')].map(e => e.textContent)) !== ${JSON.stringify(JSON.stringify(firstPage))} && document.querySelector('[data-bayan-view] [aria-busy]').getAttribute('aria-busy') === 'false'`, 'next page');
      assert.equal((await ids()).length, 40, 'the page replaces the one before');
      await evaluate(`[...document.querySelectorAll('[data-bayan-view] button')].filter(b => b.textContent.trim() === ${JSON.stringify(t('bayanPrevious'))}).at(-1).click()`);
      await until(`JSON.stringify([...document.querySelectorAll('[data-bayan-view] article h2')].map(e => e.textContent)) === ${JSON.stringify(JSON.stringify(firstPage))}`, 'previous page');
      // Every result has a name, also a poem the source left untitled.
      assert.ok((await ids()).every(title => title.trim()));
      // Search without vowel marks finds vowelled text, which stays as the source wrote it.
      const words = bare(verses[0]).split(/\s+/u).slice(0, 4).join(' ');
      await search(words);
      await until(`document.querySelectorAll('[data-bayan-view] article').length > 0`, 'search results');
      const found = await evaluate(`window.electronAPI.poetry.search({ query: ${JSON.stringify(words)}, language: 'ar', limit: 40 })`);
      const hit = found.data.items.find(item => item.id === facts.bayt.id);
      assert.ok(hit, 'found by its own words');
      assert.ok(hit.match.lines.every(line => verses.includes(line)), 'the excerpt is the original line');
      await fits(lang + ' results');
      await shot('results-' + lang);
      // Filters offer only what the chosen language has.
      await button('[data-bayan-view]', 'bayanFilters');
      await until("document.querySelectorAll('[data-bayan-view] aside select').length === 5");
      const meters = () => evaluate("[...document.querySelectorAll('[data-bayan-view] aside select')][1].options.length");
      await until("[...document.querySelectorAll('[data-bayan-view] aside select')][1].options.length > 10", 'Arabic metres');
      await search('');
      await evaluate(`[...document.querySelectorAll('[data-bayan-view] button[aria-pressed]')][1].click()`);
      await until("document.querySelectorAll('[data-bayan-view] article').length === 1", 'English poems');
      await until("[...document.querySelectorAll('[data-bayan-view] aside select')][1].options.length === 2", 'English metres only');
      assert.equal(await evaluate("document.querySelector('[data-bayan-view] article').dir"), 'ltr');
      results[lang + 'EnglishMetres'] = await meters() - 1;
      await evaluate("document.querySelector('[data-bayan-view] article h2 button').click()");
      await until(`document.querySelector('[data-poetry-id]')?.getAttribute('data-poetry-id') === '${facts.english}'`);
      assert.equal(await evaluate("document.querySelector('[data-poetry-poem]').dir"), 'ltr');
      assert.equal(await evaluate("document.querySelector('[data-poetry-line-number]')?.textContent.length > 0"), true, 'every fifth English line is numbered');
      await shot('english-' + lang);
      // KEY-212: a classical poem.
      await openPoem(facts.bayt.id);
      const shown = () => evaluate("[...document.querySelectorAll('[data-poetry-source-index=\"0\"] [data-poetry-hemistich]')].map(e => e.textContent)");
      assert.deepEqual(await shown(), verses.slice(0, 2));
      const whole = await evaluate("(() => { const e = document.querySelector('[data-poetry-poem]'); return { dir: e.dir, font: getComputedStyle(e).fontFamily, lead: parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize) }; })()");
      assert.equal(whole.dir, 'rtl');
      assert.ok(whole.lead >= 2, 'room for vowel marks');
      await click('[data-reader-settings]');
      await evaluate("document.querySelector('[data-reader-settings-popover] input[type=checkbox]').click()");
      await until(`document.querySelector('[data-poetry-source-index="0"] [data-poetry-hemistich]').textContent === ${JSON.stringify(bare(verses[0]))}`, 'marks hidden');
      // Copy keeps the marks although they are hidden, and adds the citation; this is the real Windows clipboard.
      const text = await copied(() => button('[data-reader-settings-popover]', 'bayanCopyPoem'));
      assert.ok(text.startsWith(`${verses[0]} *** ${verses[1]}\n`), JSON.stringify(text.slice(0, 200)));
      assert.ok(text.split('\n').at(-1).includes(facts.bayt.poet), 'citation');
      await evaluate("document.querySelector('[data-reader-settings-popover] input[type=checkbox]').click()");
      await until(`document.querySelector('[data-poetry-source-index="0"] [data-poetry-hemistich]').textContent === ${JSON.stringify(verses[0])}`, 'marks shown');
      await click('[data-reader-settings]');
      await fits(lang + ' poem');
      await shot('poem-' + lang);
      // A note on the second bayt, saved through the selection bar, opens the same verses again.
      await evaluate("document.querySelector('[data-poetry-source-index=\"2\"]').focus()");
      await evaluate(`document.querySelector('[data-poetry-source-index="2"] [data-poetry-line-actions] button[aria-pressed]').click()`);
      await until("[...document.querySelectorAll('[data-poetry-selection-toolbar] textarea')].length === 1", 'selection bar');
      await value('[data-poetry-selection-toolbar] textarea', lang === 'ar' ? 'تأمل في هذا البيت' : 'A thought on this verse');
      await button('[data-poetry-selection-toolbar]', 'bayanSaveNote');
      await until("(async () => { const r = await window.electronAPI.poetry.saved(); return r.ok && r.data.items.length > 0; })()");
      await until("!!document.querySelector('[data-poetry-selection-toolbar] [role=status]')", 'saved message where it was asked for');
      await click('[data-poetry-selection-close]');
      await until("!document.querySelector('[data-poetry-selection-toolbar]')", 'selection closed');
      const saved = (await evaluate('window.electronAPI.poetry.saved()')).data.items[0];
      const reference = `poetry:ashaar:${facts.bayt.id}:${saved.reference.split(':').slice(3).join(':')}`;
      assert.equal(saved.reference, reference);
      await openPoem(facts.english);
      await panel('notes');
      await until("document.querySelectorAll('[data-islamic-reader-panel] [role=tabpanel] aside button').length > 0", 'saved list');
      await evaluate("document.querySelector('[data-islamic-reader-panel] [role=tabpanel] aside button').click()");
      await until(`document.querySelector('[data-poetry-id]').getAttribute('data-poetry-id') === '${facts.bayt.id}' && document.querySelector('[data-poetry-reference]').getAttribute('data-poetry-reference') === '${saved.reference.split(':').slice(3).join(':')}'`, 'the note opens its verses');
      // The poet's page leads back to a bounded list of poems.
      await panel('related');
      await until("document.querySelectorAll('[data-islamic-reader-panel] [role=tabpanel] button').length > 0", 'poet');
      // KEY-213: narration has its own, rightly named place and never offers computer speech for Arabic.
      await panel('recitation');
      await until("document.querySelector('[data-poetry-narrations]') && !document.querySelector('[data-poetry-narrations]').hidden", 'narrations');
      assert.equal(await evaluate("document.querySelector('[data-reader-panel-tab=recitation]').textContent.trim()"), t('bayanNarrations'));
      assert.equal(await evaluate("!!document.querySelector('[data-reader-panel-tab=translation]')"), false);
      assert.equal(await evaluate('!!document.querySelector("[data-poetry-narration]")'), false, 'no computer speech for Arabic');
      await click('[data-narration-record]');
      await until("!!document.querySelector('[data-narration-stop]')", 'recording');
      await pause(2600);
      await click('[data-narration-stop]');
      await until("!!document.querySelector('[data-poetry-narrations] audio')", 'preview');
      await value('[data-poetry-narrations] input[dir=auto]', 'Recording ' + lang);
      await button('[data-poetry-narrations]', 'bayanNarrationSaveRecording');
      await until("document.querySelectorAll('[data-narration-provider=local]').length > 0", 'recording saved');
      await button('[data-poetry-narrations]', 'bayanNarrationUpload');
      const expected = lang === 'ar' ? 2 : 4;
      await until(`document.querySelectorAll('[data-narration-provider=local]').length === ${expected}`, 'file saved');
      assert.deepEqual(await evaluate(`(async () => { const r = await window.electronAPI.poetry.addNarrationLink({ poemId: ${facts.bayt.id}, url: 'https://evil.example/a.html' }); return r; })()`), { ok: false, error: 'unsupported-poetry-narration' });
      if (lang === 'ar') {
        await value('[data-poetry-narrations] input[type=url]', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=1');
        await button('[data-poetry-narrations] form', 'bayanNarrationAddLink');
        await until("!!document.querySelector('[data-narration-provider=youtube]')", 'link saved');
        assert.equal(await evaluate("document.querySelectorAll('[data-poetry-narrations] iframe').length"), 0, 'nothing loads before asking');
        assert.equal(embeds.length, 0);
        if (online) {
          await button('[data-narration-provider=youtube]', 'bayanNarrationLoadPlayer');
          await until("!!document.querySelector('[data-narration-provider=youtube] iframe')");
          for (let i = 0; i < 60 && !embeds.length; i++) await pause(250);
          results.youtube = embeds[0] ?? null;
          await pause(3500);
          const frame = win.webContents.mainFrame.framesInSubtree.find(item => /youtube-nocookie/.test(item.url));
          results.youtubePlayer = frame ? await frame.executeJavaScript("({ player: !!document.querySelector('video'), error: document.querySelector('.ytp-error')?.innerText || null, title: document.title })").catch(error => String(error)) : null;
          await evaluate("document.querySelector('[data-narration-provider=youtube] iframe').scrollIntoView({ block: 'center' })");
          await shot('youtube');
        }
      }
      await fits(lang + ' narrations');
      await shot('narrations-' + lang);
      win.setContentSize(480, 900);
      await pause(500);
      await fits(lang + ' narrow');
      await shot('narrow-' + lang);
      win.setContentSize(1280, 900);
      await click('[data-reader-panel-toggle]');
    }
    // A page that is not BagLib's cannot use the poetry calls, although it gets the same preload script.
    const server = http.createServer((_request, response) => response.end('<!doctype html><title>other</title>')).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const other = new BrowserWindow({ show: false, webPreferences: { preload: path.resolve('dist/preload/index.js'), contextIsolation: true, sandbox: win.webContents.getLastWebPreferences().sandbox } });
    await other.loadURL(`http://127.0.0.1:${server.address().port}/`);
    const refused = await other.webContents.executeJavaScript("Promise.all([window.electronAPI.poetry.search({ query: '' }), window.electronAPI.poetry.narrations(1), window.electronAPI.poetry.saved()])");
    assert.deepEqual(refused.map(item => item.error), ['permission-denied', 'permission-denied', 'permission-denied']);
    other.destroy(); server.close();
    // Many requests at once are answered or refused; the app stays usable.
    const burst = await evaluate("Promise.all(Array.from({ length: 60 }, (_, i) => window.electronAPI.poetry.search({ query: 'قلب ' + (i % 3 ? '' : 'حب'), language: 'ar', limit: 5 }))).then(all => ({ ok: all.filter(r => r.ok).length, refused: all.filter(r => !r.ok).length }))");
    assert.ok(burst.ok >= 30 && burst.ok + burst.refused === 60, JSON.stringify(burst));
    assert.equal((await evaluate("window.electronAPI.poetry.search({ query: '', language: 'ar', limit: 5 })")).data.items.length, 5);
    return { ...results, burst };
  };
  const restart = async () => {
    const results = {};
    for (lang of ['ar', 'en']) {
      await load();
      await openPoem(facts.bayt.id);
      await panel('recitation');
      await until("document.querySelectorAll('[data-narration-provider=local]').length === (window.__left ?? 4)", 'narrations kept');
      assert.equal(await evaluate("document.querySelectorAll('[data-narration-provider=youtube]').length"), 1);
      // Both a recording and a file play through the managed store and can be moved along.
      const played = await evaluate(`(async () => {
        const out = [];
        for (const audio of [...document.querySelectorAll('[data-narration-provider=local] audio')].slice(0, 4)) {
          audio.muted = true;
          if (!(audio.readyState >= 1)) await new Promise((resolve, reject) => { audio.onloadedmetadata = resolve; audio.onerror = () => reject(new Error('media ' + audio.error?.code)); audio.load(); });
          for (let i = 0; i < 20 && !Number.isFinite(audio.duration); i++) await new Promise(resolve => setTimeout(resolve, 100));
          await audio.play();
          await new Promise(resolve => setTimeout(resolve, 600));
          const moved = audio.currentTime;
          audio.currentTime = 1.5;
          await new Promise(resolve => setTimeout(resolve, 300));
          out.push({ duration: audio.duration, moved, sought: audio.currentTime });
          audio.pause();
        }
        return out;
      })()`);
      assert.equal(played.length, 4);
      for (const item of played) assert.ok(item.duration > 1.5 && Number.isFinite(item.duration) && item.moved > 0 && item.sought >= 1.4, JSON.stringify(played));
      results[lang] = played.map(item => Math.round(item.duration * 10) / 10);
      const saved = (await evaluate('window.electronAPI.poetry.saved()')).data.items;
      assert.equal(saved.length, 2, 'notes kept');
      await shot('restart-' + lang);
      await click('[data-reader-panel-toggle]');
    }
    const store = path.join(directory, 'poetry-narrations');
    assert.equal(fs.readdirSync(store).length, 4);
    await panel('recitation');
    await evaluate('window.confirm = () => true; void 0');
    await until("!!document.querySelector('[data-narration-provider=local]')");
    await button('[data-narration-provider=local]', 'bayanNarrationDelete');
    await until("document.querySelectorAll('[data-narration-provider=local]').length === 3", 'deleted');
    assert.equal(fs.readdirSync(store).length, 3, 'its file is gone too');
    return results;
  };
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('footer')");
    const results = phase === 'first' ? await first() : await restart();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: phase, results }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('failure-' + phase); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
