// See run.mjs. KEY-635 live check: BagLib's own modesty filter inside the integrated (Feed) browser.
const { app, webContents, net } = require('electron');
const http = require('node:http');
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
  const check = (name, ok, detail) => { checks.push(Boolean(ok)); console.log(ok ? 'PASS' : 'FAIL', lang, name, JSON.stringify(detail)?.slice(0, 700)); };
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    if (stage === 'seed') {
      await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await evaluate(`window.electronAPI.feed.completeOnboarding({ interests: [], enableRaqaiqWird: false, lang: '${lang}' })`);
      const hb = fs.readdirSync('extensions').filter(d => /^HaramBlur-0\.6[\d.]*-chrome$/.test(d)).sort().pop();
      if (hb) console.log('EXT', JSON.stringify(await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(path.resolve('extensions', hb))}).then(r => r.error || r.data?.name)`)));
      console.log('RESULT', lang, 'SEEDED');
      app.exit(0);
      return;
    }
    await win.loadURL(process.env.BAGLIB_DEV_URL || 'http://localhost:3000');
    await until(`!!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    await evaluate("document.querySelector('[data-nav-item=feed]').click()"); await pause(1500);
    const pages = { women: 'https://en.wikipedia.org/wiki/Hijab', men: 'https://en.wikipedia.org/wiki/The_Beatles', mixed: 'https://ar.wikipedia.org/wiki/%D9%85%D8%A7%D8%B1%D9%8A_%D9%83%D9%88%D8%B1%D9%8A' };
    for (const [name, url] of Object.entries(pages)) {
      await evaluate(`window.electronAPI.feed.browserOpen({ url: ${JSON.stringify(url)}, bounds: { x: 640, y: 90, width: 650, height: 790 } })`);
      let tab = null, state = null;
      for (let i = 0; i < 120; i++) {
        await pause(500);
        tab = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.session !== win.webContents.session && w.getURL().startsWith(url.split('#')[0]) && w.getType() !== 'backgroundPage');
        if (!tab) continue;
        state = await tab.executeJavaScript(`(() => { const imgs = [...document.images].filter(i => i.naturalWidth >= 48 && i.naturalHeight >= 48 && i.getBoundingClientRect().width > 40); return { style: !!document.querySelector('style[data-baglib-modesty-style]'), count: imgs.length, states: imgs.map(i => i.getAttribute('data-baglib-modesty') || 'none'), patches: document.querySelectorAll('[data-baglib-modesty-patch]').length, odd: imgs.filter(i => !['clear', 'faces'].includes(i.getAttribute('data-baglib-modesty'))).map(i => [i.getAttribute('data-baglib-modesty'), i.complete, i.loading, (i.currentSrc || i.src).slice(-70)]), firstFilter: imgs[0] ? getComputedStyle(imgs[0]).filter : null, clearFilter: imgs.find(i => i.getAttribute('data-baglib-modesty') === 'clear') ? getComputedStyle(imgs.find(i => i.getAttribute('data-baglib-modesty') === 'clear')).filter : null }; })()`).catch(e => ({ error: e.message }));
        if (state.count && state.odd && state.odd.every(([s, complete]) => s === 'faces' || s === 'blur' || (!s && !complete))) break;
      }
      const tally = (state?.states || []).reduce((a, s) => ({ ...a, [s]: (a[s] || 0) + 1 }), {});
      check(`${name}: every picture on the page is checked`, state?.style && state.count > 0 && state.odd.every(([s, complete]) => s === 'faces' || s === 'blur' || (!s && !complete)) && state.odd.every(([s]) => s !== 'pending'), { tally, patches: state?.patches, odd: state?.odd });
      if (name === 'women') check('women page: a woman is covered (patches or blur)', (tally.faces || 0) + (tally.blur || 0) > 0 && (tally.faces ? state.patches > 0 : true), { tally, patches: state.patches });
      if (name === 'men') check('men page: the lead picture of men is not blurred', state.states[0] === 'clear' && state.clearFilter === 'none', { first: state.states[0], tally });
      if (tab) {
        await tab.executeJavaScript("(document.querySelector('img[data-baglib-modesty=faces]') || document.querySelector('img[data-baglib-modesty]'))?.scrollIntoView({ block: 'center' })").catch(() => {});
        await pause(900);
        fs.writeFileSync(path.join(evidence, `browser-${lang}-${name}.png`), (await tab.capturePage()).toPNG());
      }
    }
    // Videos: a real lecture (same site), a video made from a woman's photo, and another site's video that the page
    // may not read (must stay blurred).
    const lecture = path.resolve('tests/real-files', JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8')).files.find(f => f.kind === 'video' && /\/ar\//.test(f.path)).path);
    const womanHtml = await (await net.fetch('https://en.wikipedia.org/wiki/Malala_Yousafzai')).text();
    const womanPhoto = Buffer.from(await (await net.fetch(womanHtml.match(/property="og:image" content="([^"]+)"/)[1].replace(/&amp;/g, '&'))).arrayBuffer());
    const serveVideo = (req, res) => {
      const size = fs.statSync(lecture).size, range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      const start = range ? Number(range[1]) : 0, end = range && range[2] ? Number(range[2]) : size - 1;
      res.writeHead(range ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
      fs.createReadStream(lecture, { start, end }).pipe(res);
    };
    const other = http.createServer(serveVideo).listen(0, '127.0.0.1');
    await new Promise(r => other.once('listening', r));
    const page = `<!doctype html><meta charset=utf-8><body style="margin:0">
<video id=lecture src="/lecture.mp4" muted width=320 height=180></video>
<video id=woman muted width=320 height=420></video>
<video id=foreign src="http://localhost:${other.address().port}/lecture.mp4" muted width=320 height=180></video>
<script>const img = new Image(); img.src = '/woman.jpg'; img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); setInterval(() => g.drawImage(img, 0, 0), 100); g.drawImage(img, 0, 0); const v = document.getElementById('woman'); v.srcObject = c.captureStream(10); v.play(); };</script>`;
    let pageFramed = '';
    const site = http.createServer((req, res) => {
      if (req.url === '/lecture.mp4') return serveVideo(req, res);
      if (req.url === '/woman.jpg') { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(womanPhoto); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(req.url === '/framed' ? pageFramed : page);
    }).listen(0, '127.0.0.1');
    await new Promise(r => site.once('listening', r));
    const videoUrl = `http://127.0.0.1:${site.address().port}/videos`;
    await evaluate(`window.electronAPI.feed.browserOpen({ url: ${JSON.stringify(videoUrl)}, bounds: { x: 640, y: 90, width: 650, height: 790 } })`);
    let vtab = null, vstate = null;
    for (let i = 0; i < 60; i++) {
      await pause(500);
      vtab = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getURL().startsWith(videoUrl));
      if (vtab) { await vtab.executeJavaScript("for (const v of document.querySelectorAll('video')) v.play().catch(() => {}); true", true).catch(() => {}); break; }
    }
    for (let i = 0; vtab && i < 40; i++) {
      await pause(500);
      vstate = await vtab.executeJavaScript("Object.fromEntries([...document.querySelectorAll('video')].map(v => [v.id, { state: v.getAttribute('data-baglib-modesty'), filter: getComputedStyle(v).filter, playing: !v.paused }]))").catch(e => ({ error: e.message }));
      if (vstate.lecture?.state === 'clear' && vstate.woman?.state === 'faces' && vstate.foreign?.state === 'blur') break;
    }
    const vpatches = vtab ? await vtab.executeJavaScript("[...document.querySelectorAll('[data-baglib-modesty-patch]')].filter(p => p.style.display !== 'none').length") : 0;
    check('videos: the lecture shows, the woman is covered while it plays, an unreadable video stays blurred', vstate?.lecture?.state === 'clear' && vstate.lecture.filter === 'none' && vstate.woman?.state === 'faces' && vpatches > 0 && vstate.foreign?.state === 'blur' && /blur/.test(vstate.foreign.filter), { vstate, vpatches });
    if (vtab) fs.writeFileSync(path.join(evidence, `browser-${lang}-videos.png`), (await vtab.capturePage()).toPNG());
    // KEY-638: embedded frames. In BagLib's own window (like YouTube in the Feed reader): a frame with the woman's
    // video from another site, and a real YouTube embed. In a browser page: the same frame inside the page.
    const framed = async (contents, test) => {
      for (let i = 0; i < 60; i++) {
        await pause(500);
        const frames = contents.mainFrame.framesInSubtree.filter(f => f !== contents.mainFrame && /^https?:/.test(f.url));
        const states = await Promise.all(frames.map(f => f.executeJavaScript("for (const v of document.querySelectorAll('video')) v.play().catch(() => {}); [...document.querySelectorAll('video')].map(v => ({ id: v.id, state: v.getAttribute('data-baglib-modesty'), playing: !v.paused, filter: getComputedStyle(v).filter }))").catch(() => null)));
        const out = frames.map((f, k) => ({ url: f.url.slice(0, 60), videos: states[k] }));
        if (test(out)) return out;
        if (i === 59) return out;
      }
    };
    await evaluate(`(() => { for (const src of ['http://localhost:${site.address().port}/videos', 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?autoplay=1&mute=1']) { const f = document.createElement('iframe'); f.src = src; f.setAttribute('data-modesty-test', ''); f.allow = 'autoplay'; f.style.cssText = 'position:fixed;top:0;width:480px;height:420px;z-index:99999;' + (src.includes('youtube') ? 'left:500px' : 'left:0'); document.body.appendChild(f); } })()`);
    const inApp = await framed(win.webContents, out => out.length >= 2 && out.find(o => /localhost/.test(o.url))?.videos?.find(v => v.id === 'woman')?.state === 'faces' && out.find(o => /youtube/.test(o.url))?.videos?.some(v => v.playing && (v.state === 'clear' || v.state === 'faces')));
    fs.writeFileSync(path.join(evidence, `app-frames-${lang}.png`), (await win.webContents.capturePage()).toPNG());
    const appFrame = inApp.find(o => /localhost/.test(o.url)), yt = inApp.find(o => /youtube/.test(o.url));
    check('in BagLib\'s window, an embedded video with a woman is covered', appFrame?.videos?.find(v => v.id === 'woman')?.state === 'faces' && /blur/.test(appFrame.videos.find(v => v.id === 'foreign')?.filter || ''), appFrame);
    check('in BagLib\'s window, an embedded YouTube video is read and checked while it plays', yt?.videos?.some(v => v.playing && (v.state === 'clear' || v.state === 'faces')), yt);
    const appTouched = await evaluate("document.documentElement.hasAttribute('data-baglib-modesty-on') || !!document.querySelector('style[data-baglib-modesty-style]')");
    check('BagLib\'s own page is never filtered', appTouched === false, appTouched);
    await evaluate("document.querySelectorAll('iframe[data-modesty-test]').forEach(f => f.remove())");
    const framePage = `http://127.0.0.1:${site.address().port}/framed`;
    pageFramed = `<!doctype html><body style="margin:0"><iframe src="http://localhost:${site.address().port}/videos" allow="autoplay" width=420 height=820></iframe></body>`;
    await evaluate(`window.electronAPI.feed.browserOpen({ url: ${JSON.stringify(framePage)}, bounds: { x: 640, y: 90, width: 650, height: 790 } })`);
    let ftab = null;
    for (let i = 0; i < 40 && !ftab; i++) { await pause(500); ftab = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getURL().startsWith(framePage)); }
    const inPage = ftab ? await framed(ftab, out => out[0]?.videos?.find(v => v.id === 'woman')?.state === 'faces') : null;
    check('in a browser page, a video inside an embedded frame is covered', inPage?.[0]?.videos?.find(v => v.id === 'woman')?.state === 'faces', inPage);
    site.close(); other.close();
    const wiki = webContents.getAllWebContents().find(w => !w.isDestroyed() && /wikipedia/.test(w.getURL()));
    const hbOnPage = wiki ? await wiki.executeJavaScript("!!document.getElementById('hb-stylesheet') || !!document.querySelector('[data-h-bstatus], [data-HBstatus]')").catch(() => null) : null;
    const hbRecord = await evaluate("window.electronAPI.browserExtensions.list().then(l => l.filter(x => /haram/i.test(x.name)).map(x => ({ enabled: x.enabled, state: x.readyState ?? x.state ?? null })))");
    check('HaramBlur stays installed but does not run while BagLib\'s filter is on', hbRecord.length === 1 && hbRecord[0].enabled && hbOnPage === false, { hbRecord, hbOnPage });
    // A page cannot use BagLib's checker for local addresses.
    const tab = webContents.getAllWebContents().find(w => !w.isDestroyed() && /wikipedia/.test(w.getURL()));
    const pageCall = tab ? await tab.executeJavaScript("typeof window.electronAPI === 'undefined' && typeof require === 'undefined'") : null;
    check('pages cannot see BagLib functions', pageCall === true, pageCall);
    console.log('RESULT', lang, checks.every(Boolean) ? 'PASS' : 'FAIL', `${checks.filter(Boolean).length}/${checks.length}`);
    app.exit(checks.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
