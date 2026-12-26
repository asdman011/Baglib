// KEY-835 live check of lectures that play from YouTube; see run.mjs.
const { app, dialog, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_ONLINE_DIR), evidence = process.env.BAGLIB_ONLINE_EVIDENCE;
const { lang, dark, narrow, served } = JSON.parse(process.env.BAGLIB_ONLINE_ARGS), ar = lang === 'ar';
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const root = path.resolve(__dirname, '../..');
app.setPath('userData', directory); app.setAppPath(root);
for (const name of ['showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(directory, 'said.srt')] });
// A long Arabic playlist (YouTube gives the first 200) and a short English one.
const LIST = ar ? 'PLnpYU8_AiEPct7B-VmBrWJWifYEcb2TtC' : 'PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab', name = `${lang}-${dark ? 'dark' : 'light'}${narrow ? '-narrow' : ''}${served ? '-served' : ''}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false, failures = 0;
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  const errors = [], referers = [], blocked = [];
  session.defaultSession.webRequest.onSendHeaders({ urls: ['https://www.youtube-nocookie.com/embed/*'] }, details => { referers.push(details.requestHeaders.Referer ?? details.requestHeaders.referer ?? null); });
  session.defaultSession.webRequest.onErrorOccurred({ urls: ['https://*/*'] }, details => { if (details.error === 'net::ERR_BLOCKED_BY_CLIENT') blocked.push(details.url.slice(0, 120)); });
  win.webContents.on('console-message', event => { if (event.level === 'error' && !/youtube|ytimg|google/i.test(event.sourceId ?? '')) errors.push(event.message.slice(0, 200)); });
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label, tries = 80) => { for (let i = 0; i < tries; i++) { try { const value = typeof code === 'function' ? await code() : await js(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const check = (label, ok, more) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, label, more === undefined ? '' : JSON.stringify(more)); };
  const soon = async (label, code, tries = 40) => { let value; try { value = await until(code, label, tries); } catch { value = false; } check(label, !!value); return value; };
  const shot = async label => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${label}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const at = selector => until(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`, selector);
  const mouse = async (type, x, y, extra = {}) => { win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra }); await pause(30); };
  const press = async selector => { const r = await at(selector), x = r.x + r.w / 2, y = r.y + r.h / 2; await mouse('mouseMove', x, y, { button: undefined }); await mouse('mouseDown', x, y); await mouse('mouseUp', x, y); await pause(350); };
  const key = async (keyCode, modifiers = []) => { for (const type of ['keyDown', 'char', 'keyUp']) if (type !== 'char' || keyCode === 'Enter') win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : keyCode, modifiers }); await pause(250); };
  /** YouTube's own page in its frame. */
  const player = () => win.webContents.mainFrame.framesInSubtree.find(frame => frame.url.startsWith('https://www.youtube-nocookie.com/embed/'));
  const film = expression => player().executeJavaScript(`(() => { const v = document.querySelector('video'); return ${expression}; })()`);
  const now = () => js("Number(document.querySelector('[data-lecture-at]')?.dataset.lectureAt ?? -1)");
  win.webContents.on('did-finish-load', () => { js("window.electronAPI?.settings.set('onboarding.v1', { seen: true })").catch(() => {}); });
  const reload = async () => { await win.loadURL(served ? 'http://localhost:3000' : 'app://-/'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'the app'); await pause(900); };
  const open = target => { win.webContents.send('study:navigate', target); return pause(900); };
  const home = async () => { await until("!!document.querySelector('[data-lecture-home], [data-lecture-back-to-list]')", 'lectures'); if (await js("!document.querySelector('[data-lecture-home]')")) await press('[data-lecture-back-to-list]'); await until("!!document.querySelector('[data-lecture-home]')", 'all lectures'); };
  const lectures = async () => { if (await js("!!document.querySelector('[data-nav-item=lectures]')")) await js("document.querySelector('[data-nav-item=lectures]').click()"); else await open('media:00000000-0000-0000-0000-000000000000:0'); await home(); };
  (async () => {
    win.setContentSize(narrow ? 760 : 1440, 900); win.show();
    await until('!!window.electronAPI?.lectures?.online && !!document.querySelector("[data-app-shell]")', 'start', 250);
    if (served) { await win.loadURL('http://localhost:3000'); await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")', 'the served pages'); }
    await js(`window.electronAPI.settings.set('shell.navPinned.v1', false).then(() => { localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${dark ? 'dark' : 'light'}'); })`);
    await reload(); await lectures();

    // Adding.
    await press('[data-lecture-add]'); await shot('menu'); await press('[data-lecture-add-youtube]');
    await until("document.activeElement?.matches('[data-online-address]')", 'the field');
    await win.webContents.insertText('https://example.com/lecture'); await soon('another address is refused in plain words', "!!document.querySelector('[data-online-fault=address]')");
    await key('a', ['control']); await win.webContents.insertText('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    await soon('a video that never was is said to be missing', "!!document.querySelector('[data-online-fault=gone]')", 60);
    await key('a', ['control']); await win.webContents.insertText('https://www.youtube.com/playlist?list=' + LIST);
    await soon('the playlist is found', "!!document.querySelector('[data-online-title]')", 80);
    // A new profile unpacks its data meanwhile, which keeps the player waiting.
    const count = await until("Number(document.querySelector('[data-online-count]')?.dataset.onlineCount)", 'its videos', 200);
    check('YouTube says which videos are in it', ar ? count === 200 : count >= 10, count);
    check('a list of 200 says that it may be longer', await js("!!document.querySelector('[data-online-limit]')") === (count === 200));
    const preview = await at('[data-online-preview]'); check('its player is large enough', preview.w >= 200 && preview.h >= 200, preview);
    await pause(900); await shot('add');
    const began = Date.now(); await press('[data-online-add]');
    await until("!!document.querySelector('[data-online-progress]')", 'the progress', 60).catch(() => {}); if (count > 50) { await pause(1200); await shot('adding'); }
    await until("!document.querySelector('[data-online-lectures]') || !!document.querySelector('[data-online-added]')", 'added', 260);
    const left = await js("Number(document.querySelector('[data-online-added]')?.dataset.onlineLeft ?? 0)");
    if (left) { await shot('added'); await press('[data-online-done]'); }
    const all = await js('window.electronAPI.lectures.list()'), [series] = await js('window.electronAPI.lectures.series.list()');
    check('each became a lecture, in the order of the playlist', all.length === count - left && series.items.length === all.length, { lectures: all.length, left, seconds: (Date.now() - began) / 1000, series: series.name });
    const ids = series.items.map(item => item.workId), first = all.find(item => item.id === ids[0]), second = all.find(item => item.id === ids[1]);
    await until("document.querySelectorAll('[data-lecture-row] img').length > 0", 'the pictures');
    await soon('their pictures are kept here', "[...document.querySelectorAll('[data-lecture-row] img')].slice(0, 4).every(img => img.naturalWidth >= 300 && !/^https?:/.test(img.src))");
    check('the series says where it is from', await js("!!document.querySelector('[data-series-youtube]')"));
    await shot('home');

    // The lecture.
    await js(`document.querySelector('[data-lecture-row="${first.id}"] [data-lecture-select]').click()`);
    await until("!!document.querySelector('[data-youtube-player]')", 'the player');
    await until(() => player() && film('!!v'), 'the video', 100);
    await pause(1500);
    const boxes = await js("(() => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; }; return { film: r('[data-youtube-player]'), marks: r('[data-lecture-marks]'), line: r('[data-lecture-note-line]'), side: r('[data-lecture-study-tools]'), win: { w: innerWidth, h: innerHeight } }; })()");
    check('nothing stands over the player', await js("(() => { const f = document.querySelector('[data-youtube-player]'), b = f.getBoundingClientRect(); for (let i = 1; i < 10; i++) for (let k = 1; k < 10; k++) if (document.elementFromPoint(b.left + b.width * i / 10, b.top + b.height * k / 10) !== f) return false; return true; })()"));
    check('the page has its places', boxes.film.w >= 200 && boxes.film.h >= 200 && boxes.marks.t >= boxes.film.b - 1 && boxes.line.t >= boxes.marks.b - 1 && boxes.side.b <= boxes.win.h + 1 && (narrow || Math.abs(boxes.film.w / boxes.film.h - 16 / 9) < .02 && boxes.line.b <= boxes.win.h && (ar ? boxes.side.r <= boxes.film.l : boxes.side.l >= boxes.film.r)), boxes);
    check('it does not begin by itself', await film('v.paused'));
    // An event sent to the window does not reach into another site's frame; the browser's own tools send one that does.
    win.webContents.debugger.attach();
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) { await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: boxes.film.l + boxes.film.w / 2, y: boxes.film.t + boxes.film.h / 2, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }); await pause(60); }
    await soon('a press on it plays it', async () => await now() > 1.5, 130);
    check('BagLib is named to YouTube', referers.some(from => from === 'https://com.baglib.app/') && referers.every(from => /^https:\/\/(?:com\.baglib\.app|www\.youtube-nocookie\.com)\//.test(from ?? '')), [...new Set(referers)].slice(0, 3));
    await press('[data-lecture-write]'); const words = ar ? 'ملاحظة على محاضرة من يوتيوب' : 'A note on a lecture from YouTube';
    await win.webContents.insertText(words); await pause(1500);
    const taken = await js("({ state: document.querySelector('[data-lecture-note-time]').dataset.lectureNoteTime, text: document.querySelector('[data-lecture-note-time]').textContent, now: Number(document.querySelector('[data-lecture-at]').dataset.lectureAt) })");
    check('the note takes its moment while it plays on', taken.state === 'taken' && !(await film('v.paused')) && taken.now > 2, taken);
    await key('Enter');
    await soon('the note is kept with the lecture', `window.electronAPI.studyNotes.list().then(all => all.some(n => n.content.includes(${JSON.stringify(words)}) && n.content.includes('media:${first.id}:')))`);
    await soon('and stands on the line under the video', "document.querySelectorAll('[data-lecture-marks] [data-lecture-pin]').length === 1");
    // A sentence and a section go to their moments; the words are the user's own file.
    await press('[data-lecture-more]'); check('what needs the file is not offered', await js("!document.querySelector('[data-lecture-transcribe]') && !document.querySelector('[data-lecture-pip]') && !!document.querySelector('[data-lecture-on-youtube]') && !document.querySelector('[data-lecture-take-shot]')?.getClientRects().length")); await shot('more');
    await press('[data-load-subtitles]'); await until("!!document.querySelector('[data-transcript-cue=\"12\"]')", 'the words');
    await press('[data-transcript-cue="12"]'); await soon('a press on a sentence goes to it', async () => { const at = await now(), v = await film('v.currentTime'); return at >= 59 && at < 75 && Math.abs(v - at) < 3; }, 60);
    await soon('the sentence stands under the video', narrow ? 'true' : "/1[2-6]/.test(document.querySelector('[data-lecture-said]').textContent)");
    await press('[data-lecture-marks] [data-lecture-pin]'); await soon('a press on the note goes to its moment', async () => { const at = await now(); return at >= 1 && at < 14; }, 60);
    await press('[data-transcript-cue="12"]'); await soon('and back', async () => await now() >= 59, 60);
    await pause(600); await shot('lecture');
    // Leaving and coming back.
    await press('[data-lecture-back-to-list]'); await until("!!document.querySelector('[data-lecture-home]')", 'back'); await pause(500);
    const kept = await js(`window.electronAPI.lectures.progress('${first.id}')`); check('its place is kept', kept.position >= 59 && kept.position < 80, kept);
    check('it knows its length now', (await js('window.electronAPI.lectures.list()')).find(item => item.id === first.id).duration > 60);
    await open('book:' + first.id); await until("!!document.querySelector('[data-youtube-player]')", 'opened from the library'); await until(() => player() && film('!!v'), 'the video again', 100);
    await soon('it opens from the library at its place', async () => Math.abs(await now() - kept.position) < 2 && film('v.paused'), 60);
    await pause(1200); await js("document.querySelector('[data-lecture-online]').focus()"); await key('k'); await soon('the keyboard plays it from there', async () => await now() > kept.position + .5 && !(await film('v.paused')), 100);
    // At its end the next one of the playlist is offered, and plays; then back to the first.
    await film('(v.currentTime = v.duration - 2, true)'); await soon('at its end the next one is offered', "!!document.querySelector('section[data-lecture-next]')", 130);
    await soon('and it counts as heard', `window.electronAPI.lectures.progress('${first.id}').then(p => p.completed)`); await shot('next');
    await press('[data-lecture-next-play]'); await soon('the next one plays', async () => await js("document.querySelector('[data-lecture-online]')?.dataset.lectureOnline") === second.online.videoId && await now() > .5 && !(await film('v.paused')), 130);
    // Hidden, it stops.
    await js("document.querySelector('[data-lecture-online]').closest('.lecture-page').style.display = 'none'"); await soon('out of sight it stops', () => film('v.paused')); await js("document.querySelector('.lecture-page').style.display = ''");
    // No internet, then again.
    await win.webContents.debugger.sendCommand('Network.enable'); const network = offline => win.webContents.debugger.sendCommand('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await network(true); await press('[data-lecture-back-to-list]'); await js(`document.querySelector('[data-lecture-row="${second.id}"] [data-lecture-select]').click()`);
    await soon('without the internet it says so', "document.querySelector('[data-lecture-online]')?.dataset.lectureOnlineFault === 'offline'"); check('and the line is there', await js("!!document.querySelector('[data-lecture-note-editor] .cm-content')")); await shot('offline');
    await network(false); await soon('it comes back by itself', "!!document.querySelector('[data-youtube-player]') && !document.querySelector('[data-lecture-online]').dataset.lectureOnlineFault"); win.webContents.debugger.detach();
    // A video that was removed.
    await press('[data-lecture-back-to-list]'); const db = new (require('better-sqlite3'))(path.join(directory, 'data', 'baglib.db')); db.prepare('UPDATE online_source_detail SET external_id=? WHERE external_id=?').run('aaaaaaaaaaa', second.online.videoId); db.close();
    await reload(); await lectures(); await js(`document.querySelector('[data-lecture-row="${second.id}"] [data-lecture-select]').click()`);
    await soon('a removed video says so', "document.querySelector('[data-lecture-online]')?.dataset.lectureOnlineFault === 'gone'", 120); await shot('gone');
    await press('[data-lecture-back-to-list]'); await soon('and so does its card', `!!document.querySelector('[data-lecture-row="${second.id}"] [data-lecture-online-gone]')`);
    // The playlist again.
    await js(`document.querySelector('[data-series-more-menu="${series.id}"]').click()`); await pause(300); await press('[data-series-refresh]');
    await soon('looking for new videos finds nothing new', "document.querySelector('[data-online-added]')?.dataset.onlineAdded === '0'", 130); await shot('refresh'); await press('[data-online-done]');
    // One video, from an address that names its playlist too.
    await press('[data-lecture-add]'); await press('[data-lecture-add-youtube]'); await until("document.activeElement?.matches('[data-online-address]')", 'the field again');
    await win.webContents.insertText('https://www.youtube.com/watch?v=M7lc1UVf-VE&list=' + LIST); await press('[data-online-single]');
    await soon('one video is found', "!!document.querySelector('[data-online-title]') && !document.querySelector('[data-online-count]') && !document.querySelector('[data-online-add]').disabled", 80); await press('[data-online-add]');
    await soon('it opens at once', "document.querySelector('[data-lecture-online]')?.dataset.lectureOnline === 'M7lc1UVf-VE'", 60);
    check('and stands in no series', await js("window.electronAPI.lectures.series.list().then(all => all.length === 1 && all[0].items.length === " + all.length + ")"));
    await press('[data-lecture-back-to-list]');
    // The players of the feed, the poems and the feature videos have the same address and are named the same way.
    const others = { feed: '?enablejsapi=1' + (served ? '&origin=' + encodeURIComponent('http://localhost:3000') : ''), feature: '', poem: '?rel=0' };
    await js(`for (const query of ${JSON.stringify(Object.values(others))}) { const f = document.createElement('iframe'); f.className = 'other-player'; f.width = 480; f.height = 270; f.style.cssText = 'position:fixed;top:0;left:0;z-index:99'; f.src = 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE' + query; document.body.append(f); } 0`);
    for (const [who, query] of Object.entries(others)) {
      // A frame that is still loading does not answer at all, so it is not waited for.
      const words = await until(() => { const frame = win.webContents.mainFrame.framesInSubtree.find(f => f.url === 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE' + query); return frame && Promise.race([pause(500), frame.executeJavaScript("document.querySelector('.ytp-error')?.innerText || (document.querySelector('video') && document.body.innerText.includes('Embedded Web Player') ? (/\\b153\\b/.test(document.body.innerText) ? 'error 153' : 'ready') : '')")]); }, 'the ' + who + ' player', 60).catch(error => error.message);
      check('the ' + who + ' player still stands', words === 'ready', words);
    }
    await js("document.querySelectorAll('.other-player').forEach(f => f.remove()), 0");
    check('nothing is wider than the window', await js('document.documentElement.scrollWidth <= innerWidth'));
    check('nothing of the player is held back', blocked.length === 0, blocked.slice(0, 3));
    check('no errors in the page', errors.filter(text => !/ERR_|Failed to load resource|postMessage/.test(text)).length === 0, errors.slice(0, 4));
    console.log(failures ? `FAIL ${failures} faults` : 'PASS all'); app.exit(failures ? 1 : 0);
  })().catch(async error => { console.log('FAIL', error.message); await shot('fault').catch(() => {}); app.exit(1); });
});
require(path.join(root, require(path.join(root, 'package.json')).main));
