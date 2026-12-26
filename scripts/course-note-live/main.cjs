// KEY-824 live check of the note box beside a course; see run.mjs.
const { app, dialog, shell, webContents } = require('electron');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path'), assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_COURSE_DIR), evidence = process.env.BAGLIB_COURSE_EVIDENCE;
const { lang, dark, narrow } = JSON.parse(process.env.BAGLIB_COURSE_ARGS), before = process.env.BAGLIB_COURSE_BEFORE, ar = lang === 'ar';
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
const root = before ? path.resolve(before) : path.resolve(__dirname, '../..');
app.setPath('userData', directory); app.setAppPath(root); shell.openExternal = async () => {};
for (const name of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) dialog[name] = async () => ({ canceled: true, filePaths: [], response: 1 });
const text = ar ? { title: 'العمران البشري', words: 'العصبية رابطة تجمع أهل البلد الواحد.', more: 'يقرأ الدارس الفصل ثم يكتب بجانبه سطرًا واحدًا.', note: 'أقارن هذا بما قرأت #تاريخ' } : { title: 'Human civilisation', words: 'Asabiyyah is the bond that holds a people together.', more: 'Read the chapter, then write one line beside it.', note: 'Compare this with what I read #history' };
const page = title => `<!doctype html><html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}"><meta charset="utf-8"><title>${title} | Coursera</title><body style="font:19px/1.8 'Segoe UI',sans-serif;margin:40px;color:#1f1f1f"><h1>${title}</h1><p id="lesson">${text.words}</p><p>${text.more}</p><p id="tick">0</p><script>setInterval(()=>{tick.textContent=+tick.textContent+1},100)</script></body></html>`;
// A lecture that is drawn here: no file, no network.
const filmPage = `<!doctype html><meta charset="utf-8"><title>${text.title} 3 | Coursera</title><body style="margin:30px;font:19px sans-serif"><video id="v" muted autoplay style="width:640px;height:400px;background:#000"></video><div id="hint" style="position:absolute;left:60px;top:80px;width:300px;height:90px;background:#f00">Is this video too quiet?</div><p>Under the lecture</p><script>const c=document.createElement('canvas');c.width=640;c.height=360;const g=c.getContext('2d');setInterval(()=>{g.fillStyle='#0a7d5c';g.fillRect(0,0,640,360);g.fillStyle='#fff';g.font='60px sans-serif';g.fillText('Board '+Math.floor(v.currentTime),200,200)},60);v.srcObject=c.captureStream(20);v.play()</script>`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), name = `${lang}-${dark ? 'dark' : 'light'}${narrow ? '-narrow' : ''}`;
let started = false, failures = 0;
const server = http.createServer((request, response) => { const lesson = /^\/learn\/(a|b)/u.exec(request.url); if (request.url.startsWith('/api')) { response.writeHead(403); response.end('{}'); return; } response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(request.url.startsWith('/learn/film') ? filmPage : page(lesson ? `${text.title}${lesson[1] === 'b' ? ' 2' : ''}` : 'My learning')); });
app.on('browser-window-created', (_, win) => {
  if (started) return; started = true;
  const errors = [];
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message.slice(0, 200)); });
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label, tries = 80) => { for (let i = 0; i < tries; i++) { try { const value = typeof code === 'function' ? await code() : await js(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const check = (label, ok, more) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, label, more === undefined ? '' : JSON.stringify(more)); };
  const soon = async (label, code, tries = 40) => { let value; try { value = await until(code, label, tries); } catch { value = false; } check(label, !!value); return value; };
  const press = async selector => { const r = await until(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`, selector); for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) { win.webContents.sendInputEvent({ type, x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 }); await pause(30); } await pause(350); };
  const key = async keyCode => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode }); await pause(250); };
  const go = async id => { await js("document.querySelector('[data-app-launcher]').click()"); await until(`(() => { const e = document.querySelector('[data-app-launcher-panel=open] [data-nav-item=${id}]'); e?.click(); return !!e; })()`, id); await pause(700); };
  const courses = async () => { await go('pathways'); await until("(() => { const e = [...document.querySelectorAll('[data-pathways-tab=coursera]')].find(e => e.getClientRects().length); e?.click(); return !!e; })()", 'Coursera'); await pause(500); };
  const live = () => js('window.__view?.attached === true');
  const box = () => js("document.querySelector('[data-course-note-box]')?.dataset.courseNoteBox ?? ''");
  const notes = () => js('window.electronAPI.studyNotes.list().then(all => all.map(n => ({ id: n.id, title: n.title, content: n.content, tags: n.tags })))');
  win.webContents.on('did-finish-load', () => { js("window.electronAPI?.settings.set('onboarding.v1', { seen: true })").catch(() => {}); });
  (async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`; process.env.BAGLIB_COURSERA_WEB = origin;
    win.setContentSize(narrow ? 700 : 1440, 900); win.show();
    await until('!!window.electronAPI?.courses && !!document.querySelector("[data-app-shell]")', 'start', 250);
    await js(`window.electronAPI.settings.set('shell.navPinned.v1', false); localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${dark ? 'dark' : 'light'}')`);
    await win.loadURL('app://-/'); await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'the app'); await pause(900);
    await js('window.__view = null; window.electronAPI.courses.onViewState(s => { window.__view = s; }); true');
    await courses();
    const embedded = () => webContents.getAllWebContents().find(item => !item.isDestroyed() && item.getURL().startsWith(origin));
    const course = await until(async () => { const found = embedded(); return found && !found.isLoading() && await live() ? found : null; }, 'the course page', 150);
    const open = async to => { await js(`window.electronAPI.courses.viewOpen('${origin}/learn/${to}').then(() => true)`); await until(() => course.getURL().includes('/learn/' + to) && !course.isLoading(), 'lesson ' + to); await pause(400); };
    const select = () => course.executeJavaScript("(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('lesson')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()");
    const drop = () => course.executeJavaScript('getSelection().removeAllRanges(); true');
    const tick = () => course.executeJavaScript('+tick.textContent');
    const view = () => win.contentView.children.find(child => child.webContents === course);
    const shot = async label => { win.webContents.invalidate(); await pause(400); const file = path.join(evidence, `${before ? 'before-' : ''}${label}-${name}`); fs.writeFileSync(file + '.png', (await win.webContents.capturePage()).toPNG()); const place = view(); if (place) { fs.writeFileSync(file + '.page.png', (await course.capturePage()).toPNG()); fs.writeFileSync(file + '.json', JSON.stringify(place.getBounds())); } };
    await open('a'); await select();
    if (before) { await js("document.querySelector('[data-coursera-clip]').click()"); await pause(6000); await shot('course'); return app.exit(0); }

    const bar = await js("(() => { const all = [...document.querySelector('[data-coursera-view] [role=toolbar]').children].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect()); return [Math.min(...all.map(r => r.left)), Math.max(...all.map(r => r.right)), innerWidth].map(Math.round); })()"); check('the bar fits in the window', bar[0] >= 0 && bar[1] <= bar[2], bar);
    const wide = view().getBounds();
    await press('[data-coursera-note]');
    await until("!!document.querySelector('[data-course-note-box] .cm-content')", 'the box');
    await pause(700);
    check('the page stays live beside it', await live());
    const at = await js("(() => { const r = document.querySelector('[data-course-note-box]').getBoundingClientRect(), p = document.querySelector('[data-coursera-placeholder]').getBoundingClientRect(); return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), page: [p.left, p.top, p.right, p.bottom].map(Math.round) }; })()");
    const [left, top, right, bottom] = at.box, [pl, pt, pr, pb] = at.page, now = view().getBounds();
    check('and it is not on the page', narrow ? top >= pb : ar ? right <= pl : left >= pr, at);
    check('the box is in the window', left >= 0 && top >= 0 && right <= (narrow ? 700 : 1440) && bottom <= 900);
    check('the page gave the room', narrow ? now.height < wide.height : now.width < wide.width && now.width >= 1000, now);
    check('the page is exactly where BagLib left room', Math.abs(now.x - pl) <= 1 && Math.abs(now.y - pt) <= 1 && Math.abs(now.width - (pr - pl)) <= 1);
    check('it says which page, and which words', (await js("document.querySelector('[data-course-note-box] h2').textContent")) === '— ' + text.title && (await js("document.querySelector('[data-note-help]').textContent")) === text.words);
    check('one can write at once', await js("!!document.activeElement.closest('[data-course-note-box]')"));
    const from = await tick(); await win.webContents.insertText(text.note);
    await soon('the note is kept by itself', async () => (await notes()).length === 1);
    const [first] = await notes();
    check('with the words of the page, the page and its tag', first.content === `> ${text.words}\n— [${text.title}](${origin}/learn/a)\n\n${text.note}` && first.tags.length === 1 && first.title.startsWith(text.note.slice(0, 8)), first);
    check('the page went on meanwhile', await tick() > from + 5 && await live());
    await shot('course');
    await key('Enter'); await win.webContents.insertText('/'); await soon('/ opens what can be put in', "!!document.querySelector('.cm-tooltip')"); await pause(500);
    check('and the page is still there', await live(), await js("(() => { const r = document.querySelector('.cm-tooltip').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })()"));
    await shot('slash'); await key('Escape'); await key('Backspace');
    // Another size of the window, and a long note.
    win.setContentSize(narrow ? 640 : 1200, 820); await pause(900);
    check('in another window size it keeps its place', await live() && await js(`(() => { const r = document.querySelector('[data-course-note-box]').getBoundingClientRect(), p = document.querySelector('[data-coursera-placeholder]').getBoundingClientRect(); return r.right <= innerWidth && (${narrow} ? r.top >= p.bottom : ${ar} ? r.right <= p.left : r.left >= p.right); })()`));
    win.setContentSize(narrow ? 700 : 1440, 900); await pause(700);
    // A window over the page: it steps aside and comes back.
    await js("(() => { const d = document.createElement('div'); d.id = 'over'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;inset:30%;background:#fff'; document.body.append(d); return true; })()");
    await soon('a window over the page is not hidden by it', '!window.__view.attached'); await js("document.getElementById('over').remove()"); await soon('and the page comes back', 'window.__view.attached');
    // Another tab of BagLib: the box does not stay on it.
    await go('notes');
    check('elsewhere in BagLib there is no box', await js("!document.querySelector('[data-course-note-box]')?.getClientRects().length"));
    await courses(); await soon('the course is there again', 'window.__view.attached');
    if (await box()) { await js("document.querySelector('[data-course-note-box] [data-note-close]').click()"); await pause(400); }
    check('without the box the page is whole again', Math.abs(view().getBounds().width - wide.width) <= 2 && Math.abs(view().getBounds().height - wide.height) <= 2);
    // The same page later: the earlier note is under the new one, and goes on in the same box.
    await open('a'); await drop(); await press('[data-coursera-note]');
    await soon('the earlier note of this page is offered', `!!document.querySelector('[data-course-note-earlier="${first.id}"]')`);
    await press('[data-course-note-earlier]'); await soon('and opens in the box', `document.querySelector('[data-course-note-box] .cm-content')?.innerText.includes(${JSON.stringify(text.note.slice(0, 8))})`);
    await js("document.querySelector('[data-course-note-box] .cm-content').focus()"); await key('End'); await win.webContents.insertText(' Q8');
    await soon('its words change, its source stays', async () => { const all = await notes(); return all.length === 1 && all[0].content.includes(' Q8') && all[0].content.startsWith(first.content.split('\n\n')[0]); });
    await js("document.querySelector('[data-course-note-box] [data-note-close]').click()");
    await open('b'); await press('[data-coursera-note]'); await pause(500);
    check('another page has no notes of this one', await js("!document.querySelector('[data-course-note-earlier]')"));
    await key('Escape'); await pause(500); check('an empty box leaves nothing', await box() === '' && (await notes()).length === 1);
    // KEY-831: a picture of the lecture, with its moment, in a note; a second one goes into the same note.
    await open('film'); await until(() => course.executeJavaScript('v.currentTime > 1.2'), 'the lecture plays');
    await press('[data-coursera-shot]'); await soon('a picture of the lecture is in a note by itself', async () => (await notes()).some(n => /!\[0:0\d\|\d+x\d+\]\(baglib-image:/.test(n.content) && /\[▶ 0:0\d\]\(http[^)]*\/learn\/film\?t=\d+\)/.test(n.content)));
    const size = /\|(\d+)x(\d+)\]/.exec((await notes()).find(n => n.content.includes('baglib-image')).content); check('only the lecture, in its shape', Math.abs(size[1] / size[2] - 16 / 9) < .03, size.slice(1));
    const red = await js(`(async () => { const id = ${JSON.stringify(/baglib-image:([^)]+)/.exec((await notes()).find(n => n.content.includes('baglib-image')).content)[1])}, v = await window.electronAPI.researchEditor.blobs.get(id), b = await createImageBitmap(new Blob([new Uint8Array(v.bytes)], { type: v.type })), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, b.width, b.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60) n++; return n; })()`);
    check('what lies over the lecture is not in the picture, and is there again', red === 0 && await course.executeJavaScript("getComputedStyle(hint).visibility === 'visible' && !document.querySelector('[data-baglib-away]')"), red);
    await soon('it is seen in the box', "[...document.querySelectorAll('[data-course-note-box] img')].some(e => e.naturalWidth > 200)");
    check('the lecture plays on, and one can write', await course.executeJavaScript('!v.paused') && await live() && await js("!!document.activeElement.closest('[data-course-note-box]')"));
    await win.webContents.insertText('Q5 words'); await pause(1200); await shot('film');
    await press('[data-coursera-shot]'); await soon('the next picture goes into the same note', async () => { const film = (await notes()).filter(n => n.content.includes('baglib-image')); return film.length === 1 && film[0].content.split('baglib-image').length === 3 && film[0].content.includes('Q5 words'); });
    await js("document.querySelector('[data-course-note-box] [data-note-close]').click()"); await pause(300);
    // KEY-832: a video on the full screen has all of it, and the page is back in its place afterwards.
    const covers = () => { const [w, h] = win.getContentSize(), b = view().getBounds(); return b.x === 0 && b.y === 0 && b.width === w && b.height === h; };
    await course.executeJavaScript('v.requestFullscreen().then(() => true)', true); await soon('a full-screen video is on the full screen', () => win.isFullScreen()); await pause(1200);
    check('and nothing of BagLib is left around it', covers(), [view().getBounds(), win.getContentSize()]);
    await js("window.dispatchEvent(new Event('resize'))"); await pause(500); check('also when BagLib lays itself out again', covers());
    for (const type of ['keyDown', 'keyUp']) course.sendInputEvent({ type, keyCode: 'Escape' });
    await soon('Escape brings the page back to its place', async () => { const b = view().getBounds(), r = await js("(() => { const r = document.querySelector('[data-coursera-placeholder]').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()"); return !win.isFullScreen() && b.y > 40 && [b.x, b.y, b.width, b.height].every((n, i) => Math.abs(n - r[i]) <= 1); });
    win.webContents.send('study:navigate', 'note:' + (await notes()).find(n => n.content.includes('baglib-image')).id); await soon('and it is in the notes screen', async () => { for (const frame of win.webContents.mainFrame.framesInSubtree) if (frame !== win.webContents.mainFrame && await frame.executeJavaScript("(() => { const all = [], walk = n => { for (const e of n.querySelectorAll('*')) { if (e.tagName === 'IMG') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document); return all.some(e => e.getClientRects().length && e.naturalWidth > 200); })()").catch(() => false)) return true; return false; }, 60); await pause(500); await shot('notes-log');
    check('no errors in the page', errors.filter(line => !/ERR_|Failed to load resource|ResizeObserver loop completed/.test(line)).length === 0, errors.slice(0, 4));
    console.log(failures ? `FAIL ${failures} faults` : 'PASS all'); app.exit(failures ? 1 : 0);
  })().catch(error => { console.log('FAIL', error.message); app.exit(1); });
});
require(path.join(root, require(path.join(root, 'package.json')).main));
