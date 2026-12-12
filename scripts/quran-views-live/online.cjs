// KEY-489: quran.ai lookups in the verse window, in ar and en, against the real service. Off first, then on.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/online.cjs. Only mcp.quran.ai is reachable; the profile is a throwaway.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let sources = [];
let aiPort = 0;
// A stand-in for a local AI: it quotes the opening of the quran.ai source when there is one, else of the first source.
const ai = require('node:http').createServer((request, response) => {
  let body = '';
  request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
    const text = JSON.parse(body || '{}');
    const prompt = (text.messages || []).map(message => message.content).find(content => { try { return JSON.parse(content).sources; } catch { return false; } }) || text.prompt;
    sources = JSON.parse(prompt).sources;
    const source = sources.find(item => /quran\.ai/.test(item.label)) || sources[0];
    const content = JSON.stringify({ answer: `[${source.id}]`, abstained: false, citations: [{ source: source.id, quote: source.text.split(/[\n.]/)[0].slice(0, 60).trim() }], cards: [] });
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ message: { role: 'assistant', content }, response: content, done: true }));
  });
}).listen(0, '127.0.0.1', () => { aiPort = ai.address().port; });
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  let online = 0;
  let reachable = true;
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const host = new URL(details.url).hostname;
    if (host === 'mcp.quran.ai') { online++; callback({ cancel: !reachable }); return; }
    callback({ cancel: !['localhost', '127.0.0.1'].includes(host) });
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code) => { for (let i = 0; i < 200; i++) { try { if (await evaluate(code)) return; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate("document.querySelector('[data-quran-verse-window]')?.innerText.slice(-800) || document.body.innerText.slice(-800)")); };
  const shot = async name => { await pause(700); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const fits = async label => assert.equal(await evaluate("(() => { const p = document.querySelector('[data-verse-window-panel=online]'); const r = p.getBoundingClientRect(); const bad = [...p.querySelectorAll('button,select,input,p')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > innerWidth + 1); }); return r.left >= 0 && r.right <= innerWidth && p.scrollWidth <= p.clientWidth + 2 && !bad.length; })()"), true, label + ' not clipped');
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    for (const lang of ['ar', 'en']) {
      reachable = true;
      win.setContentSize(1280, 900);
      await evaluate("window.electronAPI.quranOnline.setEnabled(false)");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate("window.electronAPI.settings.set('quran.readingMode.v1', 'verse')");
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      await pause(600);
      const before = online;
      await evaluate("document.querySelector('[data-nav-item=quran]').click()");
      await until("!!document.querySelector('[data-verse-tab=tafsir]')", 'verse list');
      await evaluate("document.querySelector('[data-verse-tab=tafsir]').click()");
      await until("!!document.querySelector('[data-verse-window-tab=online]')");
      await evaluate("document.querySelector('[data-verse-window-tab=online]').click()");
      await until("!!document.querySelector('[data-quran-online-switch=off]')");
      assert.deepEqual(await evaluate("window.electronAPI.quranOnline.text({ kind: 'tafsir', edition: 'ar-muyassar', surah: 1, from: 1 })"), { ok: false, error: 'online-off' });
      assert.equal(online, before, 'nothing sent while off');
      await fits(lang + ' off');
      await shot(`online-off-${lang}`);
      await evaluate("document.querySelector('[data-quran-online-toggle]').click()");
      await until("(document.querySelector('[data-quran-online-text]')?.textContent.length || 0) > 60", 'tafsir text');
      const editions = await evaluate("document.querySelectorAll('[data-quran-online-edition] option').length");
      assert.ok(editions >= 10, 'editions ' + editions);
      await fits(lang + ' tafsir');
      await shot(`online-tafsir-${lang}`);
      // A long tafsir, at phone width.
      await evaluate("(() => { const s = document.querySelector('[data-quran-online-edition]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'ar-tabari'); s.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until("!!document.querySelector('[data-quran-online-text=ar-tabari]')");
      win.setContentSize(480, 900);
      await fits(lang + ' narrow');
      await shot(`online-narrow-${lang}`);
      win.setContentSize(1280, 900);
      await evaluate("document.querySelector('[data-quran-online-kind=translation]').click()");
      await until("!!document.querySelector('[data-quran-online-text^=en]')", 'translation');
      await evaluate(`(() => { const s = document.querySelector('[data-quran-online-search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, ${JSON.stringify(lang === 'ar' ? 'الصبر عند البلاء' : 'patience in hardship')}); s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until("!document.querySelector('[data-quran-online-search-go]').disabled");
      // The service may answer "busy"; its message asks to try again, so the check does.
      for (let attempt = 0; attempt < 4; attempt++) {
        await evaluate("document.querySelector('[data-quran-online-search-go]').click()");
        await pause(5000);
        if (await evaluate("document.querySelectorAll('[data-quran-online-hit]').length > 3")) break;
      }
      await until("document.querySelectorAll('[data-quran-online-hit]').length > 3", 'search hits');
      await evaluate("document.querySelector('[data-quran-online-hit]').scrollIntoView({ block: 'center' })");
      await fits(lang + ' search');
      await shot(`online-search-${lang}`);
      const hit = await evaluate("document.querySelector('[data-quran-online-hit]').getAttribute('data-quran-online-hit')");
      await evaluate("document.querySelector('[data-quran-online-hit]').click()");
      await until(`!!document.querySelector('[data-quran-verse-window="${hit}"]')`, 'the hit opens its verse');
      await until("!!document.querySelector('[data-quran-online-text]')");
      // Offline: a plain message, and the installed tafsirs still work.
      reachable = false;
      await evaluate("document.querySelector('[data-verse-window-next]').click()");
      await until("document.querySelector('[data-quran-online-error]')?.getAttribute('data-quran-online-error') === 'offline'", 'offline message');
      await evaluate("document.querySelector('[data-verse-window-tab=tafsir]').click()");
      await until("(document.querySelector('[data-verse-window-panel=tafsir]')?.textContent.length || 0) > 100", 'installed tafsir');
    }
    // The assistant may quote a quran.ai tafsir; its citation is checked against the text that came back.
    reachable = true;
    await evaluate(`window.electronAPI.ai.saveSettings({ enabled: true, provider: 'ollama', ollamaEndpoint: 'http://127.0.0.1:${aiPort}', ollamaModel: 'stand-in' })`);
    const ask = online => evaluate(`window.electronAPI.studyAssistant.ask({ task: 'qa', question: 'ما معنى أحد؟', language: 'ar', allowRemote: false, notes: [], books: [], passages: [{ target: 'quran:hafs:112:1', label: '112:1'${online ? ", online: 'ar-muyassar'" : ''} }] })`);
    const answer = await ask(true);
    assert.equal(answer.ok, true, JSON.stringify(answer));
    assert.equal(answer.data.citations.length, 1, JSON.stringify(answer));
    assert.match(answer.data.citations[0].label, /quran\.ai/);
    assert.ok(sources.some(source => /quran\.ai/.test(source.label) && source.text.length > 20));
    const plain = await ask(false);
    assert.ok(plain.ok && !sources.some(source => /quran\.ai/.test(source.label)), 'not added unless chosen');
    await evaluate("window.electronAPI.quranOnline.setEnabled(false)");
    assert.equal((await ask(true)).error, 'online-source-failed', 'refused while off');
    const unexpected = errors.filter(message => !/mcp\.quran\.ai/.test(message));
    assert.deepEqual(unexpected, []);
    console.log(JSON.stringify({ passed: true, requests: online }));
    app.exit(0);
  })().catch(async error => { console.error(error, errors); try { await shot('online-failure'); } finally { app.exit(1); } });
});
require('../../dist/main/index.js');
