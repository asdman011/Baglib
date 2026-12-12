// See run.mjs. KEY-624 live check: the Feed's Clean Reader and article list blur only pictures with women (or nudity).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const stage = process.env.BAGLIB_STAGE || 'seed';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const checks = [];
  const check = (name, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? 'PASS' : 'FAIL', lang, name, JSON.stringify(detail)?.slice(0, 600)); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    if (stage === 'seed') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);
      for (const url of ['https://feeds.bbci.co.uk/news/world/rss.xml', 'https://www.aljazeera.net/feed/rss2'])
        await evaluate(`window.electronAPI.feed.addSource({ title: ${JSON.stringify(url.split('/')[2])}, url: ${JSON.stringify(url)}, feedUrl: ${JSON.stringify(url)}, sourceType: 'rss', domainPillar: 'dunya' })`);
      await evaluate("window.electronAPI.feed.refresh({ scope: 'all' })");
      await pause(6000);
      console.log('RESULT', lang, 'SEEDED');
      app.exit(0);
      return;
    }
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`!!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    const status = await evaluate('window.electronAPI.modesty.status()');
    check('the modesty filter is ready and on by default', status.available && status.active && status.settings.blurFemale && !status.settings.blurMale, status);
    await evaluate("document.querySelector('[data-nav-item=feed]').click()");
    await until("document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer').length > 3", 'feed items');
    await until("(() => { const t = [...document.querySelectorAll('[data-feed-stream-pane] img[data-modesty]')]; return t.length > 0 && t.every(i => i.dataset.modesty !== 'pending'); })()", 'thumbs checked', 600);
    const thumbs = await evaluate("[...document.querySelectorAll('[data-feed-stream-pane] img[data-modesty]')].map(i => ({ mode: i.dataset.modesty, blur: getComputedStyle(i).filter }))");
    const counts = thumbs.reduce((a, t) => ({ ...a, [t.mode]: (a[t.mode] || 0) + 1 }), {});
    check('list pictures are checked one by one: some show, blurred ones carry a blur', thumbs.length && (counts.clear || 0) > 0 && thumbs.every(t => (t.mode === 'clear') === (t.blur === 'none')), counts);
    fs.writeFileSync(path.join(evidence, `list-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    // Open articles until one has pictures in the Clean Reader.
    const rows = await evaluate("document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer').length");
    let reader = null;
    for (let i = 0; i < Math.min(rows, 12) && !reader; i++) {
      await evaluate(`document.querySelectorAll('[data-feed-stream-pane] div.p-3.cursor-pointer')[${i}].click()`);
      const ok = await until("(document.querySelector('[data-feed-reader-blur]')?.innerText || '').length > 600 && document.querySelectorAll('[data-feed-reader-blur] img').length > 0", 'reader', 75).then(() => true, () => false);
      if (!ok) continue;
      await until("[...document.querySelectorAll('[data-feed-reader-blur] img')].every(i => i.dataset.modesty && i.dataset.modesty !== 'pending')", 'reader checked', 300).catch(() => {});
      reader = await evaluate(`(() => { const box = document.querySelector('[data-feed-reader-blur]'); return { mode: box.dataset.feedReaderBlur, imgs: [...box.querySelectorAll('img')].map(i => ({ mode: i.dataset.modesty, filter: getComputedStyle(i).filter, patches: i.parentElement.hasAttribute('data-modesty-wrap') ? i.parentElement.querySelectorAll(':scope > [data-modesty-box]').length : 0 })) }; })()`);
      await evaluate("(document.querySelector('[data-feed-reader-blur] img[data-modesty=faces]') || document.querySelector('[data-feed-reader-blur] img'))?.scrollIntoView({ block: 'center' })");
      await pause(600);
      fs.writeFileSync(path.join(evidence, `reader-${lang}-${i}.png`), (await win.webContents.capturePage()).toPNG());
    }
    check('the Clean Reader uses the modesty filter', reader?.mode === 'smart', reader?.mode);
    check('reader pictures: clear ones show, faces are covered by patches, the rest stay blurred', reader && reader.imgs.every(i => (i.mode === 'clear' && i.filter === 'none' && !i.patches) || (i.mode === 'faces' && i.filter === 'none' && i.patches > 0) || (i.mode === 'blur' && /blur/.test(i.filter))), reader);
    await evaluate("document.querySelector('[data-nav-item=settings]')?.click()"); await pause(1500);
    const panel = await evaluate(`(async () => { const e = document.querySelector('[data-settings-entry=modestyFilter]'); if (!e) return { entry: false }; e.click(); await new Promise(r => setTimeout(r, 900)); const p = document.querySelector('[data-modesty-settings]'); const out = { entry: true, label: e.innerText.split('\\n')[0], dir: p?.getAttribute('dir'), toggles: p ? [...p.querySelectorAll('[data-modesty-toggle]')].map(i => i.dataset.modestyToggle + '=' + i.checked) : [], level: p?.querySelector('[aria-checked=true][data-modesty-level]')?.textContent, status: p?.querySelector('[data-modesty-status]')?.textContent }; p?.querySelector('[data-modesty-toggle=blurMale]')?.click(); await new Promise(r => setTimeout(r, 600)); out.saved = (await window.electronAPI.modesty.status()).settings.blurMale; p?.querySelector('[data-modesty-toggle=blurMale]')?.click(); await new Promise(r => setTimeout(r, 400)); return out; })()`);
    fs.writeFileSync(path.join(evidence, `settings-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    check('Settings has the Modesty filter page in the right language and it saves a choice', panel.entry && panel.label === (lang === 'ar' ? 'فلتر الحشمة' : 'Modesty filter') && panel.dir === (lang === 'ar' ? 'rtl' : 'ltr') && panel.toggles.join() === 'enabled=true,blurFemale=true,blurMale=false,nudity=true,facesOnly=true' && panel.level === (lang === 'ar' ? 'متوازن' : 'Balanced') && panel.saved === true, panel);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    const dir = await evaluate("document.documentElement.dir || getComputedStyle(document.body).direction");
    check('page direction follows the language', dir === (lang === 'ar' ? 'rtl' : 'ltr'), dir);
    console.log('RESULT', lang, checks.every(Boolean) ? 'PASS' : 'FAIL', `${checks.filter(Boolean).length}/${checks.length}`);
    app.exit(checks.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
