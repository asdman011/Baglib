// KEY-650 / KEY-652: turning PDF pages never shows a blurry or wrong page for a moment, and paging or scrolling fast logs no errors.
// Every animation frame after a turn is measured: which page is shown, how sharp it is compared with its final drawing,
// and whether it is the same picture as the final one. Real files from tests/real-files, Arabic and English UI.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = process.env.BAGLIB_PAGES_PROFILE;
const evidence = process.env.BAGLIB_PAGES_EVIDENCE;
const measureOnly = process.env.BAGLIB_TURN_MEASURE_ONLY === '1';
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
// The main process drives the window's frames and input: a busy main process freezes the page. Pauses over 250 ms are kept.
const mainStalls = [];
let lastTick = Date.now();
setInterval(() => { const now = Date.now(); if (now - lastTick > 300) mainStalls.push({ at: new Date(lastTick).toISOString().slice(11, 23), ms: now - lastTick - 50 }); lastTick = now; }, 50).unref();

// Runs in the page: a frame probe that records the shown page on every frame.
const PROBE = `(() => {
  if (window.__turnProbe) return;
  const scratch = document.createElement('canvas');
  const look = () => {
    const probe = window.__turnProbe;
    if (!probe) return;
    if (probe.on) {
      const dpr = window.devicePixelRatio || 1;
      const page = document.querySelector('.pdf-native-viewer-container .pdf-page-container[data-page-number]');
      const frame = { t: performance.now(), page: Number(page?.dataset.pageNumber || 0), overlay: !!page?.querySelector('[data-pdf-page-loading], .animate-spin'), locked: !!page?.querySelector('[data-pdf-modesty-layer="locked"]'), modesty: !!page?.querySelector('[data-pdf-modesty-layer]') };
      const canvases = [...(page?.querySelectorAll('canvas.pdf-canvas') ?? [])].filter(c => c.isConnected && c.width > 0);
      const canvas = canvases[canvases.length - 1];
      if (page && canvas) {
        const box = canvas.getBoundingClientRect();
        const w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
        frame.ratio = +(canvas.width / w).toFixed(3);
        frame.painted = !!canvas.dataset.pdfPaintedAt;
        frame.preview = !!canvas.dataset.pdfPreviewPaintedAt && !canvas.dataset.pdfPaintedAt;
        frame.source = canvas.dataset.pdfPaintSource || '';
        frame.canvases = canvases.length;
        const style = getComputedStyle(page);
        frame.opacity = style.opacity; frame.filter = style.filter;
        // What the eye sees: the canvas scaled to its shown size, the middle 240 x 240 device pixels.
        const size = 240;
        scratch.width = size; scratch.height = size;
        const ctx = scratch.getContext('2d', { willReadFrequently: true });
        const sx = (w - size) / 2 / w * canvas.width, sy = (h - size) / 2 / h * canvas.height;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(canvas, sx, sy, size / w * canvas.width, size / h * canvas.height, 0, 0, size, size);
        const d = ctx.getImageData(0, 0, size, size).data;
        const g = new Float32Array(size * size);
        for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
        let sum = 0, sq = 0, n = 0;
        for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
          const i = y * size + x;
          const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - size] - g[i + size];
          sum += lap; sq += lap * lap; n++;
        }
        frame.sharp = +(sq / n - (sum / n) ** 2).toFixed(1);
        const sig = [];
        for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
          let s = 0;
          for (let y = by * 30; y < by * 30 + 30; y += 3) for (let x = bx * 30; x < bx * 30 + 30; x += 3) s += g[y * size + x];
          sig.push(Math.round(s / 100));
        }
        frame.sig = sig;
      }
      probe.frames.push(frame);
    }
    requestAnimationFrame(look);
  };
  window.__turnProbe = { on: false, frames: [], long: [] };
  try { new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__turnProbe.long.push({ at: Math.round(entry.startTime), ms: Math.round(entry.duration) }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  requestAnimationFrame(look);
})()`;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, tries = 250) => {
    for (let i = 0; i < tries; i++) {
      try { if (await evaluate(code)) return; } catch {}
      await pause(150);
    }
    throw new Error('Timed out ' + code);
  };
  const press = keyCode => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const shot = async name => { await pause(250); fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const problems = [];
  // KEY-650: with no click or key, how long until the picture filter's cover leaves the page (-1: still there after 10 s).
  const COVER = '.pdf-native-viewer-container .pdf-page-container [data-pdf-modesty-layer="locked"], .pdf-native-viewer-container .pdf-page-container [data-pdf-modesty="pending"]';
  const coverGone = async () => {
    const start = Date.now();
    while (Date.now() - start < 10000) {
      if (!await evaluate('!!document.querySelector(' + JSON.stringify(COVER) + ')')) return Date.now() - start;
      await pause(100);
    }
    // Still covered: record what covers it, for the report.
    lastCoverState = await evaluate('[...document.querySelectorAll(".pdf-native-viewer-container .pdf-page-container [data-pdf-modesty-layer]")].map(el => el.getAttribute("data-pdf-modesty-layer") + " " + [...el.querySelectorAll("[data-pdf-modesty]")].map(c => c.getAttribute("data-pdf-modesty") + ":" + c.getAttribute("data-pdf-modesty-verdict")).join("|"))');
    return -1;
  };
  let lastCoverState = null;
  win.webContents.on('console-message', (event, level, message) => {
    const text = typeof event === 'object' && event && 'message' in event ? event.message : message;
    const lvl = typeof event === 'object' && event && 'level' in event ? event.level : level;
    if (lvl === 'error' || lvl === 3 || /Error|Uncaught|Unhandled/.test(String(text))) problems.push(String(text).slice(0, 400));
  });
  win.webContents.on('render-process-gone', (_e, details) => problems.push('render-process-gone ' + JSON.stringify(details)));
  win.webContents.on('did-finish-load', () => { void evaluate("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  (async () => {
    win.setContentSize(1280, 900);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
    const pick = (lang, folder) => manifest.files.find(file => file.kind === 'pdf' && file.lang === lang && file.path.includes(folder));
    const files = [pick('ar', '/scanned-image-only/'), pick('ar', '/text-layer/'), pick('en', '/text-layer/')];
    assert.ok(files.every(Boolean));
    const result = await evaluate('window.electronAPI.importDigitalFiles(' + JSON.stringify(files.map(file => ({ filePath: path.resolve('tests/real-files', file.path), duplicateAction: 'import_anyway' }))) + ',"page-turn")');
    assert.equal(result.successfulImports, files.length);
    const books = await evaluate('window.electronAPI.getAllBooks()');
    const report = [];
    const runs = [['ar', files[0]], ['ar', files[1]], ['en', files[2]]];
    for (const [language, file] of runs) {
      problems.length = 0;
      await evaluate('localStorage.setItem("baglib-lang",' + JSON.stringify(language) + ')');
      await win.loadURL('http://localhost:3000');
      await until('!!document.querySelector("[data-nav-item=library]")');
      await evaluate('document.querySelector("[data-nav-item=library]").click()');
      await until('!!document.querySelector("[data-view-mode-toggle]")');
      await evaluate('document.querySelector("[data-view-mode-toggle] button:last-child").click()');
      const book = books.find(entry => entry.filePath === path.resolve('tests/real-files', file.path));
      assert.ok(book);
      await until('[...document.querySelectorAll("[data-library-book-row]")].some(row=>row.getAttribute("aria-label")===' + JSON.stringify(book.title) + ')');
      await evaluate('[...document.querySelectorAll("[data-library-book-row]")].find(row=>row.getAttribute("aria-label")===' + JSON.stringify(book.title) + ').focus()');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await until('!!document.querySelector(".pdf-page-container canvas.pdf-canvas[data-pdf-painted-at]")');
      assert.equal(await evaluate('document.documentElement.dir'), language === 'ar' ? 'rtl' : 'ltr');
      // The first page of a freshly opened book: how long the picture filter covers it (each book opens in a new app).
      const openCoverMs = await coverGone();
      await evaluate(PROBE);
      await pause(4000);
      // One turn first, unmeasured: the app is still settling right after the book opens.
      await evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
      const shownPage = 'Number(document.querySelector(".pdf-page-container[data-page-number]")?.dataset.pageNumber || 0)';
      const opened = await evaluate(shownPage);
      // The first book of a run can wait while the development server builds the reader; press until a page turns.
      for (let i = 0; i < 10 && await evaluate(shownPage) === opened; i++) { press('PageDown'); await pause(1500); }
      assert.notEqual(await evaluate(shownPage), opened, 'the first page turn');
      // Presses held up by a busy moment may still arrive: wait until the page has stayed put for 3 s.
      for (let last = await evaluate(shownPage), still = 0; still < 6;) { await pause(500); const now = await evaluate(shownPage); still = now === last ? still + 1 : 0; last = now; }
      await evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
      const label = `${language}-${path.basename(path.dirname(file.path))}`;

      // 1. Page turns at a reading pace (the next page has time to be prepared): every frame between the key press and 1.2 s later.
      const turns = [], unmeasured = [];
      for (let i = 0; i < 8; i++) {
        const before = await evaluate('Number(document.querySelector(".pdf-page-container[data-page-number]")?.dataset.pageNumber || 0)');
        await pause(1300); // with the 1.2 s measured below: one turn every 2.5 s
        await evaluate('window.__turnProbe.frames = []; window.__turnProbe.on = true');
        press('PageDown');
        await pause(1200);
        const frames = await evaluate('window.__turnProbe.on = false, window.__turnProbe.frames');
        // A turn the probe could not watch (the window got almost no frames: a busy main process) is redone, and reported.
        if (frames.length < 10 && unmeasured.length < 3) { unmeasured.push({ from: before, frames: frames.length }); await pause(1500); i--; continue; }
        const target = frames.length ? frames[frames.length - 1].page : 0;
        const final = frames[frames.length - 1];
        const shown = frames.filter(frame => frame.page === target && frame.sig);
        const distance = (a, b) => a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0) / a.length;
        const blurry = shown.filter(frame => final.sharp > 20 && frame.sharp < final.sharp * 0.75);
        const wrong = shown.filter(frame => distance(frame.sig, final.sig) > 6);
        const lowRes = shown.filter(frame => frame.ratio < 0.95);
        // The loading overlay over a drawn page is what the eye sees as a blurry page (it was a blur overlay before KEY-650).
        const covered = shown.filter(frame => frame.overlay && frame.sharp > 0);
        // KEY-654: the picture filter's whole-page cover while a page's pictures are not yet checked.
        const locked = shown.filter(frame => frame.locked);
        const firstPainted = shown.findIndex(frame => frame.painted);
        turns.push({ from: before, to: target, frames: frames.length, finalSharp: final?.sharp, finalRatio: final?.ratio,
          blurryFrames: blurry.length, coveredFrames: covered.length, filterLockedFrames: locked.length, filterLayerFrames: shown.filter(frame => frame.modesty).length, wrongPictureFrames: wrong.length, lowResFrames: lowRes.length, oldPageFrames: frames.filter(frame => frame.page !== target).length,
          emptyFrames: frames.filter(frame => frame.page === target && !frame.sig).length, firstPaintedFrame: firstPainted,
          sample: shown.slice(0, 8).map(frame => ({ ms: Math.round(frame.t - frames[0].t), sharp: frame.sharp, ratio: frame.ratio, src: frame.source, preview: frame.preview, painted: frame.painted, d: +distance(frame.sig, final.sig).toFixed(1), n: frame.canvases, overlay: frame.overlay })) });
        turns[turns.length - 1].filterCoverGoneMs = await coverGone();
      }
      await shot(label + '-calm');

      // KEY-654: the picture filter for this book, from the reader's menu. Off by default for Arabic books, on for English.
      const menuLabels = language === 'ar' ? ['إخفاء صور الأشخاص في هذا الكتاب', 'إيقاف إخفاء الصور في هذا الكتاب'] : ['Blur pictures of people in this book', 'Stop blurring pictures in this book'];
      const menuItem = async () => {
        await evaluate('document.querySelector("[data-pdf-header-more]").click()');
        await pause(400);
        const found = await evaluate('(() => { const labels = ' + JSON.stringify(menuLabels) + '; const item = [...document.querySelectorAll("[role=menuitem], [role=menuitemcheckbox], button")].find(el => labels.includes(el.textContent.trim())); return item ? item.textContent.trim() : null; })()');
        return found;
      };
      const clickFilterItem = async () => {
        const item = '[...document.querySelectorAll("[role=menuitem], [role=menuitemcheckbox], button")].find(el => ' + JSON.stringify(menuLabels) + '.includes(el.textContent.trim()))';
        if (!await evaluate('!!' + item)) { await evaluate('document.querySelector("[data-pdf-header-more]").click()'); await pause(400); }
        await evaluate(item + '.click()');
      };
      const arabicBook = path.basename(path.dirname(path.dirname(file.path))) === 'ar';
      const before = await menuItem();
      assert.equal(before, arabicBook ? menuLabels[0] : menuLabels[1], label + ': menu item for the filter');
      await shot(label + '-menu');
      await clickFilterItem();
      await pause(1500);
      const saved = await evaluate('window.electronAPI.settings.get("modesty.books.v1", {})');
      assert.equal(saved[book.id], arabicBook, label + ': choice saved for this book (turned on for an Arabic book, off for an English one)');
      const after = await menuItem();
      assert.equal(after, arabicBook ? menuLabels[1] : menuLabels[0], label + ': menu item flipped');
      const layerOn = await evaluate('!!document.querySelector("[data-pdf-modesty-layer]")');
      // With the filter on, page turns again: the cover must leave every page by itself, with no click.
      const filterOnTurns = [];
      if (arabicBook) {
        press('Escape'); await pause(300); // the menu is open from reading its item
        await evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
        for (let i = 0; i < 4; i++) {
          const from = await evaluate(shownPage);
          press('PageDown');
          await pause(400);
          lastCoverState = null;
          filterOnTurns.push({ from, to: await evaluate(shownPage), coverGoneMs: await coverGone(), coverState: lastCoverState });
          await pause(1200);
        }
      }
      // Back to the default for the measurements that follow.
      await clickFilterItem();
      await pause(800);
      const filterMenu = { default: before, switched: after, savedChoice: saved[book.id], layerAfterSwitch: layerOn, filterOnTurns };
      console.log(label, 'filter menu', JSON.stringify(filterMenu));

      // 2. Fast paging: 150 turns 15 ms apart, then 100 back 10 ms apart.
      for (let i = 0; i < 150; i++) { press('PageDown'); await pause(15); }
      for (let i = 0; i < 100; i++) { press('PageUp'); await pause(10); }
      await pause(2500);
      await shot(label + '-fast-paging');
      const afterPaging = problems.splice(0);

      // 3. Fast continuous scrolling with the wheel.
      const scrolledLabel = language === 'ar' ? 'تمرير مستمر' : 'Continuous Scroll';
      const switched = await evaluate('(() => { const b = [...document.querySelectorAll("button[aria-label]")].find(x => x.getAttribute("aria-label") === ' + JSON.stringify(scrolledLabel) + '); if (!b) return false; b.click(); return true; })()');
      let afterScrolling = [];
      if (switched) {
        await pause(1500);
        const box = await evaluate('(() => { const r = document.querySelector(".pdf-native-viewer-container").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()');
        for (let i = 0; i < 300; i++) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: box.x, y: box.y, deltaX: 0, deltaY: -900, canScroll: true }); await pause(8); }
        for (let i = 0; i < 150; i++) { win.webContents.sendInputEvent({ type: 'mouseWheel', x: box.x, y: box.y, deltaX: 0, deltaY: 900, canScroll: true }); await pause(8); }
        await pause(2500);
        await shot(label + '-fast-scroll');
        afterScrolling = problems.splice(0);
      }
      const longTasks = await evaluate('window.__turnProbe.long');
      const stalls = mainStalls.splice(0);
      console.log(label, 'main-process stalls', JSON.stringify(stalls), 'turns redone', JSON.stringify(unmeasured));
      const item = { label, file: file.path, openCoverMs, filterMenu, longTasks, mainStalls: stalls, unmeasured, turns, scrolledModeFound: switched, errorsAfterFastPaging: afterPaging, errorsAfterFastScrolling: afterScrolling };
      report.push(item);
      console.log(label, '[from,to,filterLocked,covered,blurry,wrong,lowRes,oldPage,empty]', JSON.stringify(turns.map(t => [t.from, t.to, t.filterLockedFrames, t.coveredFrames, t.blurryFrames, t.wrongPictureFrames, t.lowResFrames, t.oldPageFrames, t.emptyFrames])), 'cover gone ms', JSON.stringify(turns.map(t => t.filterCoverGoneMs)), 'first page cover ms', openCoverMs, 'errors', afterPaging.length, afterScrolling.length, 'long tasks over 200 ms', JSON.stringify(longTasks.filter(task => task.ms > 200)));
    }
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2));
    if (!measureOnly) {
      for (const item of report) {
        for (const turn of item.turns) {
          assert.ok(turn.to !== turn.from, `${item.label}: page turned ${JSON.stringify(turn)}`);
          assert.ok(turn.filterCoverGoneMs >= 0 && turn.filterCoverGoneMs < 3000, `${item.label}: the picture filter's cover stayed without a click ${JSON.stringify(turn)}`);
          if (item.label.startsWith('ar-')) assert.equal(turn.filterLockedFrames, 0, `${item.label}: Arabic book covered by the picture filter ${JSON.stringify(turn)}`);
          assert.equal(turn.coveredFrames, 0, `${item.label}: page covered by the loading overlay ${JSON.stringify(turn)}`);
          assert.equal(turn.blurryFrames, 0, `${item.label}: blurry frames ${JSON.stringify(turn)}`);
          assert.equal(turn.wrongPictureFrames, 0, `${item.label}: wrong picture ${JSON.stringify(turn)}`);
          assert.equal(turn.lowResFrames, 0, `${item.label}: low resolution ${JSON.stringify(turn)}`);
          // A jump of several pages (a held-up press) may show a page not yet prepared; one page on must never be blank.
          if (turn.to === turn.from + 1) assert.equal(turn.emptyFrames, 0, `${item.label}: empty frames ${JSON.stringify(turn)}`);
        }
        // The first page after switching the filter on waits for the filter to start; the pages after it are checked ahead.
        for (const [i, turn] of item.filterMenu.filterOnTurns.entries()) assert.ok(turn.coverGoneMs >= 0 && turn.coverGoneMs < (i === 0 ? 15000 : 3000), `${item.label}: filter on, cover stayed without a click ${JSON.stringify(turn)}`);
        assert.ok(item.openCoverMs >= 0 && item.openCoverMs < 4000, `${item.label}: the first page stayed covered ${item.openCoverMs} ms`);
        assert.deepEqual(item.errorsAfterFastPaging, [], `${item.label}: errors while paging fast`);
        assert.deepEqual(item.errorsAfterFastScrolling, [], `${item.label}: errors while scrolling fast`);
      }
    }
    console.log('PASS reader page turns', report.length, 'Evidence', evidence);
    app.quit();
  })().catch(async error => {
    console.error(error);
    fs.writeFileSync(path.join(evidence, 'failure.txt'), String(error.stack || error));
    try { await shot('failure'); } finally { app.exit(1); }
  });
});
require('../../dist/main/index.js');
