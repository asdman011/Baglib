// KEY-461 live check: Coursera inside a BagLib tab, against a local Coursera stand-in (no real account, no network).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { app, shell, webContents } = require('electron');

const language = process.env.BAGLIB_CEMBED_MODE || 'ar';
const profile = process.env.BAGLIB_CEMBED_PROFILE;
const evidence = process.env.BAGLIB_CEMBED_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_CEMBED_PROFILE or BAGLIB_CEMBED_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';

// Stays armed until the very end.
const hardTimeout = setTimeout(() => { console.error(`coursera-embed hard timeout (${language})`); process.exit(1); }, 250_000);

// Never open the user's real browser: record the request instead.
const externalOpened = [];
shell.openExternal = async url => { externalOpened.push(url); };

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My learning | Coursera stand-in</title></head>
<body style="font:16px sans-serif;margin:24px">
<h1>Coursera Local Stand-In</h1>
<p id="lesson">Ibn Khaldun describes asabiyyah as the bond of social cohesion.</p>
<p><a id="outside" href="https://example.com/outside">An outside link</a> · <a id="lesson2" href="/learn/second">Next lesson</a> · <a id="blank" target="_blank" rel="noopener" href="/learn/second">Lecture in a new window</a></p>
</body></html>`;

let coursera = { text: 'ملاحظتي على العصبية', missing: true };
const snapshotPng = () => require('electron').nativeImage.createFromBitmap(Buffer.alloc(1280 * 720 * 4, 120), { width: 1280, height: 720 }).toPNG();
const standInNotes = origin => [
  { id: 'n1', userText: coursera.text, createdAt: 1764460000000, updatedAt: 1764460000000, details: { typeName: 'video', definition: { courseId: 'c-a', itemId: 'i3', itemName: 'محاضرة في العصبية', noteStartTs: 83000, noteEndTs: 101000, captureTs: 83000, snapshotUrl: `${origin}/snapshots/one.png`, transcriptText: 'The bond of social cohesion' } } },
  { id: 'n2', userText: 'Only text', createdAt: 1764460000000, updatedAt: 1764460000000, details: { typeName: 'video', definition: { courseId: 'c-a', itemId: 'i5', itemName: 'Dynasties', noteStartTs: 5000, snapshotUrl: '' } } },
  { id: 'n3', userText: '', createdAt: 1764460000000, updatedAt: 1764460000000, details: { typeName: 'video', definition: { courseId: 'c-a', itemId: 'i5', itemName: 'Dynasties', noteStartTs: 9000, noteEndTs: 12000, snapshotUrl: '', transcriptText: 'Marked words only' } } },
];

function startStandIn() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const signed = String(req.headers.cookie || '').includes('CAUTH=mock-cauth-token');
    // As Coursera does: its data is given to its own pages only.
    const own = req.headers['sec-fetch-site'] === 'same-origin' && String(req.headers.referer || '').startsWith('http://127.0.0.1');
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/' || url.pathname === '/learn/second') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'CAUTH=mock-cauth-token; Path=/; HttpOnly' });
      res.end(url.pathname === '/' ? PAGE : PAGE.replace('My learning', 'Second lesson'));
      return;
    }
    if (url.pathname === '/api/userNotes.v1') {
      if (!signed || !own) return json(403, { errorCode: 'Not Authorized' });
      if (url.searchParams.get('courseId') !== 'c-a') return json(200, { elements: [], paging: {} });
      const start = Number(url.searchParams.get('start'));
      const all = standInNotes(`http://${req.headers.host}`);
      return json(200, { elements: all.slice(start, start + 2), paging: start + 2 < all.length ? { next: String(start + 2), total: all.length } : { total: all.length } });
    }
    if (url.pathname === '/snapshots/one.png') { res.writeHead(200, { 'Content-Type': 'binary/octet-stream' }); res.end(snapshotPng()); return; }
    if (url.pathname === '/api/courses.v1') return json(200, { elements: (url.searchParams.get('ids') || '').split(',').map(id => ({ id, s12nIds: ['s1'] })), linked: { 'onDemandSpecializations.v1': [{ id: 's1', name: 'شهادة العمران المهنية', courseIds: ['c-b', 'c-a'] }] } });
    if (url.pathname === '/api/onDemandSpecializationMemberships.v1') return json(403, {});
    if (url.pathname === '/api/memberships.v1') {
      if (!signed || !own) return json(403, { errorCode: 'Not Authorized' });
      return json(200, { elements: [{ id: 'u1~c-a', courseId: 'c-a' }, { id: 'u1~c-b', courseId: 'c-b' }], linked: { 'courses.v1': [{ id: 'c-a', slug: 'a', name: 'مقدمة ابن خلدون', courseType: 'Course' }, { id: 'c-b', slug: 'b', name: 'Islamic History', courseType: 'Course' }] } });
    }
    const progress = url.pathname.match(/^\/api\/onDemandCoursesProgress\.v1\/u1~(c-[ab])$/);
    if (progress) {
      if (!signed || !own) return json(403, { errorCode: 'Not Authorized' });
      return json(200, { elements: [{ id: 'u1~' + progress[1], overall: progress[1] === 'c-a' ? 0.4 : 1, items: progress[1] === 'c-a' ? { i1: { progressState: 'Completed' }, i2: { progressState: 'Completed' }, i3: { progressState: 'Started' } } : {} }] });
    }
    if (url.pathname === '/api/onDemandCourseMaterials.v2/' && url.searchParams.get('slug') === 'a') {
      return json(200, { elements: [{ id: 'c-a', moduleIds: ['m1', 'm2'] }], linked: {
        'onDemandCourseMaterialModules.v1': [{ id: 'm1', name: 'العمران البشري', lessonIds: ['l1'] }, { id: 'm2', name: 'Dynasties and rule', lessonIds: ['l2'] }],
        'onDemandCourseMaterialLessons.v1': [{ id: 'l1', itemIds: ['i1', 'i2', 'i3', 'i4'] }, { id: 'l2', itemIds: ['i5', 'i6', 'i7', 'i8', 'i9'] }],
        'onDemandCourseMaterialItems.v2': [['i1', 'مقدمة', 'lecture', 'm1'], ['i2', 'Reading one', 'supplement', 'm1'], ['i3', 'محاضرة في العصبية', 'lecture', 'm1'], ['i4', 'Reading: the Muqaddimah, chapter two', 'supplement', 'm1'], ['i5', 'Dynasties', 'lecture', 'm2'], ['i6', 'اختبار الوحدة الثانية', 'quiz', 'm2'], ['i7', 'Peer assignment: an essay', 'phasedPeer', 'm2'], ['i8', 'Discussion', 'discussionPrompt', 'm2'], ['i9', 'Extra', 'lecture', 'm2']].map(([id, name, typeName, moduleId], index) => ({ id, name, moduleId, timeCommitment: 60000 * (index + 4), contentSummary: { typeName }, isLocked: id === 'i7' })),
      } });
    }
    if (url.pathname.startsWith('/learn/a/item/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE.replace('My learning', 'Item ' + url.pathname.split('/').pop())); return; }
    res.writeHead(404); res.end('Not found');
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` })));
}

let standIn;
let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { language };
    try {
      standIn = await startStandIn();
      process.env.BAGLIB_COURSERA_WEB = standIn.origin;
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration|error/iu.test(message)) errors.push(message); });
      win.webContents.on('render-process-gone', (_e, details) => errors.push(`render-process-gone:${details.reason}`));
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { if (await evalPage(expr)) return; } catch {} await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for: ${expr}`);
      };
      const embedded = () => webContents.getAllWebContents().find(c => !c.isDestroyed() && c.getURL().startsWith(standIn.origin));
      const untilEmbed = async (test, label, ms = 20_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) { const c = embedded(); if (c && await test(c)) return c; await new Promise(r => setTimeout(r, 200)); }
        throw new Error(`Timeout waiting for embedded page: ${label} ` + JSON.stringify(webContents.getAllWebContents().map(c => [c.getURL().slice(0, 80), c.getTitle().slice(0, 40), c.isLoading()])) + ' ' + JSON.stringify(await evalPage("(async () => { const p = document.querySelector('[data-coursera-placeholder]'); const r = p?.getBoundingClientRect(); return { r: r && [r.width, r.height], hidden: !!p?.closest('[hidden], [aria-hidden=\"true\"], [inert]'), raf: await Promise.race([new Promise(r => requestAnimationFrame(() => r('raf-ok'))), new Promise(r => setTimeout(() => r('raf-none'), 1500))]), vis: document.visibilityState, dialogs: [...document.querySelectorAll('[role=dialog], [role=menu], [role=listbox], [role=alertdialog], dialog[open], [data-floating-overlay]')].filter(n => n.getClientRects().length).map(n => n.outerHTML.slice(0, 160)) }; })()").catch(e => String(e))));
      };
      const state = () => evalPage('window.__cembedState');

      await until('!!window.electronAPI?.courses && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 860);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {});`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="coursera"]')`);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
      const dir = language === 'ar' ? 'rtl' : 'ltr';
      assert.equal(await evalPage('document.documentElement.dir'), dir);
      await evalPage('window.__cembedState = null; window.electronAPI.courses.onViewState(s => { window.__cembedState = s; }); true');

      // 1. Open the Coursera tab from the navigation; the live page covers the placeholder exactly.
      await evalPage(`document.querySelector('[data-nav-item="coursera"]').click()`);
      await until("!!document.querySelector('[data-coursera-placeholder]')");
      const page = await untilEmbed(async c => !c.isLoading() && c.getTitle().includes('My learning'), 'loaded');
      await until("window.__cembedState?.attached === true && /My learning/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      const rect = await evalPage(`(() => { const r = document.querySelector('[data-coursera-placeholder]').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
      const view = win.contentView.children.find(child => child.webContents === page);
      assert.ok(view, 'embedded view is a child of the window');
      const bounds = view.getBounds();
      for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(bounds[key] - rect[key]) <= 2, `bounds.${key} ${bounds[key]} vs placeholder ${rect[key]}`);
      result.bounds = bounds;
      result.signedIn = (await state()).signedIn;

      // 2. An outside link goes to the system browser (recorded), never inside the tab.
      await page.executeJavaScript("document.getElementById('outside').click()");
      await new Promise(r => setTimeout(r, 800));
      assert.ok(page.getURL().startsWith(standIn.origin), 'stayed on Coursera');
      assert.deepEqual(externalOpened, ['https://example.com/outside']);

      // 3. Clip the user's selection into the companion note, with the page link.
      await page.executeJavaScript("(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('lesson')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()");
      await evalPage("document.querySelector('[data-coursera-clip]').click()");
      // The note editor is a frame now, so its text is read from the saved draft.
      await until("!!document.querySelector('[data-companion-pane]')", 15_000);
      const companionText = await (async () => { for (let i = 0; i < 60; i++) { const text = await evalPage("(async () => { const frames = [...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument?.body.innerText || ''; } catch { return ''; } }).join(' '); return frames + ' | ' + (document.querySelector('[data-companion-pane]')?.textContent || ''); })()"); if (text.includes('asabiyyah')) return text; await new Promise(r => setTimeout(r, 250)); } return ''; })();
      result.companionText = companionText.slice(0, 600);
      assert.ok(companionText.includes('asabiyyah'), 'clip is in the note');
      result.clipped = true;

      // 4. Sync progress reads the two stand-in courses.
      await evalPage("document.querySelector('[data-coursera-sync]').click()");
      await until("/2/.test(document.querySelector('[data-coursera-message]')?.textContent || '')", 15_000);
      result.synced = (await evalPage('window.electronAPI.courses.snapshot()')).courses.length;
      assert.equal(result.synced, 2);

      // 4b. What is left: counts, kinds, course order, the panel beside the page, and opening an item.
      await until(`!!document.querySelector('[data-coursera-left-panel] [data-course-left="c-a"]')`);
      const leftText = await evalPage("document.querySelector('[data-course-left-summary]').textContent");
      result.left = leftText;
      assert.match(leftText, language === 'ar' ? /٧ من ٩/u : /7 of 9/u);
      assert.deepEqual(await evalPage("[...document.querySelectorAll('[data-course-left-item]')].map(e => e.dataset.courseLeftItem)"), ['i3', 'i4', 'i5', 'i6', 'i7']);
      await evalPage("document.querySelector('[data-course-left-all]').click()");
      await until("document.querySelectorAll('[data-course-left-item]').length === 7");
      await evalPage("document.querySelector('[data-course-left-kind=assignment]').click()");
      await until("document.querySelectorAll('[data-course-left-item]').length === 1 && !!document.querySelector('[data-course-left-item=i7] svg[aria-label]')");
      await evalPage("document.querySelector('[data-course-left-kind=lecture]').click()");
      await until("document.querySelectorAll('[data-course-left-item]').length === 3");
      await until("window.__cembedState?.attached === true");
      const panelFits = await evalPage("(() => { const p = document.querySelector('[data-coursera-left-panel]').getBoundingClientRect(); const q = document.querySelector('[data-coursera-placeholder]').getBoundingClientRect(); return p.right <= innerWidth + 1 && p.left >= -1 && (p.left >= q.right - 1 || p.right <= q.left + 1) && document.documentElement.scrollWidth <= innerWidth + 1; })()");
      assert.equal(panelFits, true, 'panel beside the page');
      win.webContents.invalidate();
      await new Promise(r => setTimeout(r, 500));
      fs.writeFileSync(path.join(evidence, `coursera-left-${language}.png`), (await win.webContents.capturePage()).toPNG());
      await evalPage("document.querySelector('[data-course-left-item=i5]').click()");
      await until("/Item i5/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      for (const bad of ['https://accounts.google.com/', 'https://example.com/', 'file:///c:/', 'javascript:alert(1)']) assert.equal(await evalPage(`window.electronAPI.courses.viewOpen(${JSON.stringify(bad)}).then(() => 'opened', () => 'refused')`), 'refused');
      await evalPage("document.querySelector('[data-coursera-left-panel] button').click()");
      await evalPage("document.querySelector('[data-coursera-home]').click()");
      await until("/My learning/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");

      // 5. Screenshots: the BagLib shell and the embedded page (the live view is a separate surface).
      await new Promise(r => setTimeout(r, 400));
      win.webContents.invalidate();
      fs.writeFileSync(path.join(evidence, `coursera-shell-${language}.png`), (await win.webContents.capturePage()).toPNG());
      fs.writeFileSync(path.join(evidence, `coursera-page-${language}.png`), (await page.capturePage()).toPNG());

      // 6. A BagLib overlay makes the live page step aside (a still image stays), and it returns afterwards.
      await evalPage("(() => { const d = document.createElement('div'); d.id = 'cembed-overlay'; d.setAttribute('role', 'dialog'); d.textContent = 'overlay'; d.style.cssText = 'position:fixed;inset:40%;background:#fff;z-index:9999'; document.body.appendChild(d); })()");
      await until("window.__cembedState?.attached === false && !!document.querySelector('[data-coursera-placeholder] img')");
      assert.ok(!win.contentView.children.some(child => child.webContents === page), 'view detached under overlay');
      await evalPage("document.getElementById('cembed-overlay').remove()");
      await until('window.__cembedState?.attached === true');
      result.overlay = true;

      // 7. Navigation inside Coursera, then Back.
      await page.executeJavaScript("document.getElementById('lesson2').click()", true);
      await new Promise(r => setTimeout(r, 1500));
      result.afterClick = { url: page.getURL(), title: page.getTitle(), state: await state(), toolbar: await evalPage("document.querySelector('[data-coursera-title]')?.textContent") };
      await until("/Second lesson/.test(document.querySelector('[data-coursera-title]')?.textContent || '') && window.__cembedState?.canGoBack === true");
      await evalPage("document.querySelector('[data-coursera-back]').click()");
      await until("/My learning/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      result.navigation = true;

      // 7b. A lecture Coursera opens in a new window opens here, with Back; no window appears (KEY-507).
      const windowsBefore = require('electron').BrowserWindow.getAllWindows().length;
      await page.executeJavaScript("document.getElementById('blank').click()", true);
      await until("/Second lesson/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      assert.equal(require('electron').BrowserWindow.getAllWindows().length, windowsBefore, 'no new window');
      await evalPage("document.querySelector('[data-coursera-back]').click()");
      await until("/My learning/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      result.sameTab = true;

      // 7c. Notes: brought with their snapshot, seen for one course and for all, kept in step (KEY-507).
      await evalPage("document.querySelector('[data-coursera-course-notes]').click()");
      await until("!!document.querySelector('[data-course-notes-sync]')");
      await evalPage("document.querySelector('[data-course-notes-sync]').click()");
      await until("document.querySelectorAll('[data-course-note]').length === 3 && !!document.querySelector('[data-course-notes-result]')", 20_000);
      const notes = () => evalPage("window.electronAPI.studyNotes.list().then(all => all.filter(n => n.id.startsWith('coursera-')))");
      const first = (await notes()).find(n => n.content.includes('العصبية') && n.content.includes('baglib-image'));
      result.courseNote = first.content;
      assert.match(first.content, /^\[▶ محاضرة في العصبية · 1:23–1:41\]\(https:\/\/www\.coursera\.org\/learn\/a\/lecture\/i3\?t=83\)/u);
      assert.match(first.content, /\|1280x720\]\(baglib-image:/u, 'the snapshot as it was taken');
      assert.ok(first.content.includes('> The bond of social cohesion') && first.content.endsWith('ملاحظتي على العصبية'));
      assert.ok(first.tags.includes('Coursera') && first.tags.includes('مقدمة ابن خلدون'));
      await until("document.querySelector('[data-course-note] img')?.naturalWidth === 1280");
      await evalPage("(() => { const s = document.querySelector('[data-course-notes-course]'); s.value = 'c-a'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await until("document.querySelectorAll('[data-course-note]').length === 3");
      const box = await evalPage("(() => { const r = document.querySelector('[data-ui-dialog=modal]').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, iw: innerWidth, ih: innerHeight }; })()");
      assert.ok(box.left >= 0 && box.right <= box.iw && box.top >= 0 && box.bottom <= box.ih, 'dialog on screen ' + JSON.stringify(box));
      await new Promise(r => setTimeout(r, 500)); win.webContents.invalidate();
      await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(evidence, `course-notes-${language}.png`), (await win.webContents.capturePage()).toPNG());
      // Nothing new: nothing changes. Changed there: brought up to date. Changed on both sides: both are kept.
      const syncAgain = () => evalPage(`window.electronAPI.courses.syncNotes(null, ${JSON.stringify(language)})`);
      assert.deepEqual(await syncAgain().then(r => [r.added, r.updated, r.merged]), [0, 0, 0]);
      coursera = { ...coursera, text: 'نص جديد من كورسيرا' };
      assert.deepEqual(await syncAgain().then(r => [r.added, r.updated, r.merged]), [0, 1, 0]);
      let now = (await notes()).find(n => n.id === first.id);
      assert.ok(now.content.endsWith('نص جديد من كورسيرا'));
      await evalPage(`window.electronAPI.studyNotes.save(${JSON.stringify({ id: first.id, title: 'x', aliases: [], tags: now.tags, content: now.content + '\n\nكتبته هنا' })})`);
      assert.deepEqual(await syncAgain().then(r => [r.added, r.updated, r.merged]), [0, 0, 0], 'a change made here alone stays');
      coursera = { ...coursera, text: 'نص ثالث' };
      assert.deepEqual(await syncAgain().then(r => [r.added, r.updated, r.merged]), [0, 0, 1]);
      now = (await notes()).find(n => n.id === first.id);
      assert.ok(now.content.includes('كتبته هنا') && now.content.includes('نص ثالث'));
      const gone = (await notes()).find(n => n.content.includes('Only text'));
      await evalPage(`window.electronAPI.studyNotes.remove(${JSON.stringify(gone.id)})`);
      assert.equal((await syncAgain()).added, 0, 'a note deleted here does not come back');
      // 7c2. KEY-511: the notes in the notes log, under their certificate and course; the user's folders; resizable panels.
      await evalPage("document.querySelector('[data-course-notes-log]').click()");
      const inCourse = "courses/certificate-s1/c-a";
      await until(`!!document.querySelector('[data-notes-tree-pane] [data-notes-folder="${inCourse}"]')`, 15_000);
      result.folders = await evalPage("[...document.querySelectorAll('[data-notes-tree-pane] [data-notes-folder^=courses]')].map(e => [e.dataset.notesFolder, e.textContent])");
      assert.equal(await evalPage(`document.querySelector('[data-notes-tree-pane] [data-notes-folder="${inCourse}"]').closest('[role=treeitem]').getAttribute('aria-selected')`), 'true');
      assert.equal(await evalPage("document.querySelectorAll('[data-notes-list-pane] [data-study-note]').length"), 2);
      assert.equal(await evalPage("!!document.querySelector('[data-note-details-pane]')"), false, 'details and links start hidden');
      const type = text => evalPage(`(() => { const i = document.querySelector('[data-notes-folder-form] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(text)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`);
      await evalPage("document.querySelector('[data-notes-folder-new]').click()");
      await until("!!document.querySelector('[data-notes-folder-form] input')"); await type('مراجعة الاختبار');
      await until("!!document.querySelector('[data-notes-tree-pane] [data-notes-folder^=\"my/\"]')");
      await evalPage("document.querySelector('[data-notes-folder-add]').click()");
      await until("!!document.querySelector('[data-notes-folder-form] input')"); await type('Chapter 1');
      await until("document.querySelectorAll('[data-notes-tree-pane] [data-notes-folder^=\"my/\"]').length === 2");
      // A note dragged onto the inner folder.
      await evalPage("(() => { const note = document.querySelector('[data-notes-list-pane] [data-study-note]'), row = [...document.querySelectorAll('[data-notes-tree-pane] [data-notes-folder^=\"my/\"]')].at(-1).parentElement; const data = new DataTransfer(); note.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data })); row.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data })); row.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); })()");
      await until("window.electronAPI.settings.get('notes.folders.v1').then(v => Object.values(v?.notes ?? {}).flat().length === 1)");
      await until("[...document.querySelectorAll('[data-notes-tree-pane] [data-notes-folder^=\"my/\"]')].at(-1).textContent.match(/[1١]$/)");
      const panelBox = selector => evalPage(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, width: r.width, rtl: document.documentElement.dir === 'rtl' }; })()`);
      const dragPanel = async (selector, edge, by) => {
        const before = await panelBox(selector);
        const right = (edge === 'end') !== before.rtl, x = Math.round(right ? before.right + 1 : before.left - 1), y = Math.round(before.top + 60);
        const send = (kind, at) => { win.webContents.sendInputEvent({ type: kind, x: at, y, button: 'left', clickCount: 1, ...(kind === 'mouseMove' && kind !== 'x' ? {} : {}) }); return new Promise(r => setTimeout(r, 120)); };
        await send('mouseMove', x);
        const cursor = await evalPage(`[document.documentElement.dataset.panelEdge, getComputedStyle(document.body).cursor, document.elementFromPoint(${x}, ${y})?.outerHTML.slice(0, 120)]`);
        await send('mouseDown', x);
        for (const part of [0.5, 1]) { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x + by * part * (right ? 1 : -1)), y, modifiers: ['leftButtonDown'] }); await new Promise(r => setTimeout(r, 120)); }
        await send('mouseUp', Math.round(x + by * (right ? 1 : -1)));
        const after = await panelBox(selector);
        return { cursor, before: before.width, after: after.width };
      };
      result.resize = { tree: await dragPanel('[data-notes-tree-pane]', 'end', 70), list: await dragPanel('[data-notes-list-pane]', 'end', -50) };
      const resizeChecks = [['tree', 70], ['list', -50]];
      if (await evalPage("!!document.querySelector('[data-notes-toggle-panel]')")) {
        await evalPage("document.querySelector('[data-notes-toggle-panel]').click()");
        await until("!!document.querySelector('[data-note-details-pane]')");
        await new Promise(r => setTimeout(r, 400));
        result.resize.details = await dragPanel('[data-note-details-pane]', 'start', 60);
        resizeChecks.push(['details', 60]);
      }
      await new Promise(r => setTimeout(r, 400)); win.webContents.invalidate(); await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(evidence, `notes-log-${language}.png`), (await win.webContents.capturePage()).toPNG());
      console.log('RESIZE', JSON.stringify(result.resize), JSON.stringify(result.folders));
      for (const [name, by] of resizeChecks) { const r = result.resize[name]; assert.equal(r.cursor[1], 'col-resize', name); assert.ok(Math.abs(r.after - r.before - by) <= 3, name + JSON.stringify(r)); }
      await evalPage("document.querySelector('[data-nav-item=dashboard]').click()"); await new Promise(r => setTimeout(r, 500));
      await evalPage("document.querySelector('[data-nav-item=notes]').click()"); await until("!!document.querySelector('[data-notes-tree-pane]')?.getClientRects().length"); await new Promise(r => setTimeout(r, 600));
      assert.ok(Math.abs((await panelBox('[data-notes-tree-pane]')).width - result.resize.tree.after) <= 1, 'the width is remembered');
      await evalPage("document.querySelector('[data-nav-item=coursera]').click()");
      await until("window.__cembedState?.attached === true");
      await evalPage("document.querySelector('[data-coursera-course-notes]').click()");
      await until("!!document.querySelector('[data-course-note-moment]')");
      await evalPage("document.querySelector('[data-course-note-moment]').click()");
      await until("window.__cembedState?.attached === true");
      await evalPage("document.querySelector('[data-coursera-home]').click()");
      await until("/My learning/.test(document.querySelector('[data-coursera-title]')?.textContent || '')");
      result.notes = true;

      // 7d. From the pathways tab, as the first thing after a start: no page was browsed, and Coursera gives its data to
      // its own pages only.
      await evalPage("window.electronAPI.settings.set('courses.coursera.v1', null)");
      await evalPage("document.querySelector('[data-nav-item=pathways]').click()");
      await until("!!document.querySelector('[data-courses-sync]')");
      await evalPage("document.querySelector('[data-online-courses]').open = true; document.querySelector('[data-courses-sync]').click()");
      await until("document.querySelectorAll('[data-course-item]').length === 2", 20_000);
      assert.equal(await evalPage("!!document.querySelector('[data-online-courses] [role=alert]')"), false);
      await evalPage("document.querySelector('[data-course-item-notes]').click()");
      await until("!!document.querySelector('[data-course-notes]')");
      const inPathways = await evalPage("(() => { const r = document.querySelector('[data-ui-dialog=modal]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + 30)?.closest('[data-ui-dialog=modal]') !== null; })()");
      await new Promise(r => setTimeout(r, 400)); win.webContents.invalidate(); await new Promise(r => setTimeout(r, 300)); fs.writeFileSync(path.join(evidence, `course-notes-pathways-${language}.png`), (await win.webContents.capturePage()).toPNG());
      assert.equal(inPathways, true, 'dialog over the pathways page');
      await evalPage("document.querySelector('[data-ui-dialog=modal] button[aria-label]').click()");
      await evalPage(`document.querySelector('[data-nav-item="coursera"]').click()`);
      await until('window.__cembedState?.attached === true');
      result.pathways = true;

      // 8. Another workspace view hides the page; coming back shows it again.
      await evalPage(`document.querySelector('[data-nav-item="dashboard"]').click()`);
      await until('window.__cembedState?.attached === false');
      await evalPage(`document.querySelector('[data-nav-item="coursera"]').click()`);
      await until('window.__cembedState?.attached === true');
      result.tabSwitch = true;

      // 8b. KEY-512: the page ends with its tab, so nothing is heard after it; the next tab opens where it was.
      const live = webContents.getAllWebContents().filter(c => !c.isDestroyed() && c.getURL().startsWith(standIn.origin));
      console.log('PAGES', live.map(c => `${c.id} ${c.getURL()}`).join(' | '));
      const own = [...live].sort((a, b) => a.id - b.id)[0];
      const left = own.getURL();
      await evalPage("document.querySelector('[data-tab-new]').click()"); await new Promise(r => setTimeout(r, 800));
      assert.ok(!own.isDestroyed(), 'a tab in the background keeps its page');
      await evalPage("document.querySelector('[data-tab-view=coursera] [data-tab-close], [data-tab-close=\"' + document.querySelector('[data-tab-view=coursera]').dataset.tabId + '\"]').click()");
      await until('true'); for (let i = 0; i < 40 && !own.isDestroyed(); i++) await new Promise(r => setTimeout(r, 100));
      assert.equal(own.isDestroyed(), true, 'the page is closed with its tab: ' + live.map(c => `${c.isDestroyed()} ${c.isDestroyed() ? '' : c.getType()}`).join(' | '));
      await evalPage(`document.querySelector('[data-nav-item="coursera"]').click()`);
      await until('window.__cembedState?.attached === true'); await new Promise(r => setTimeout(r, 800));
      assert.ok(webContents.getAllWebContents().some(c => !c.isDestroyed() && c !== own && !live.includes(c) && c.getURL() === left), 'the next tab opens where it was');
      result.tabClosed = true;

      // 9. The dashboard module, at phone width too (optional secondary modules are hidden under KEY-646).
      await evalPage("window.electronAPI.settings.set('dashboard.layout.v1', { version: 1, modules: [{ id: 'courses', visible: true }] })");
      for (const width of [1280, 480]) {
        win.setMinimumSize(320, 400);
        win.setContentSize(width, 860);
        await win.loadURL('http://localhost:3000');
        await until("!!document.querySelector('[data-nav-item=dashboard]')");
        await evalPage("document.querySelector('[data-nav-item=dashboard]')?.click()");
        await until("!!document.querySelector('[data-today-focus], [data-courses-left-module]')");
        assert.equal(await evalPage('document.documentElement.scrollWidth <= innerWidth + 1'), true);
        if (await evalPage("!!document.querySelector('[data-dashboard-secondary]')")) {
          await until("!!document.querySelector('[data-courses-left-module] [data-course-left-item]')");
          await evalPage("document.querySelector('[data-courses-left-module]').scrollIntoView({ block: 'center' })");
        }
        await new Promise(r => setTimeout(r, 700));
        win.webContents.invalidate();
        fs.writeFileSync(path.join(evidence, `coursera-dashboard-${language}-${width}.png`), (await win.webContents.capturePage()).toPNG());
      }
      result.dashboard = true;

      assert.deepEqual(errors, []);
      result.errors = errors;
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify(result, null, 2));
      standIn.server.closeAllConnections(); standIn.server.close();
      clearTimeout(hardTimeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result)}`);
      try { standIn?.server.closeAllConnections(); standIn?.server.close(); } catch {}
      clearTimeout(hardTimeout);
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
