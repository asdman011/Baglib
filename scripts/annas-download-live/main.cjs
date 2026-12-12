// KEY-462 live check: download from Anna's Archive inside BagLib.
// Modes: `standin-ar` / `standin-en` use a local stand-in that forces a wait timer (no network);
// `real-ar` / `real-en` use the real site through the configured mirrors (network, a public-domain book).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { app, shell } = require('electron');

const mode = process.env.BAGLIB_AADL_MODE || 'standin-en';
const language = mode.endsWith('-ar') ? 'ar' : 'en';
const real = mode.startsWith('real');
const profile = process.env.BAGLIB_AADL_PROFILE;
const evidence = process.env.BAGLIB_AADL_EVIDENCE;
if (!profile || !evidence) { console.error('Missing BAGLIB_AADL_PROFILE or BAGLIB_AADL_EVIDENCE'); process.exit(1); }

app.setPath('userData', profile);
const downloads = path.join(profile, 'downloads');
fs.mkdirSync(downloads, { recursive: true });
app.setPath('downloads', downloads);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';
shell.openExternal = async () => {};

const hardTimeout = setTimeout(() => { console.error(`annas-download hard timeout (${mode})`); process.exit(1); }, real ? 840_000 : 180_000);
const log = (...parts) => console.log(`[${mode}]`, ...parts);

// ---- Local stand-in (shapes copied from the live pages observed on 2026-11-25) ----
const WAIT_SECONDS = 6;
const BOOK = Buffer.concat([Buffer.from('%PDF-1.4\n%stand-in\n'), crypto.randomBytes(300_000)]);
const MD5 = crypto.createHash('md5').update(BOOK).digest('hex');
const TITLE = language === 'ar' ? 'مقدمة ابن خلدون (نسخة تجريبية)' : 'The Muqaddimah (stand-in)';

function startStandIn() {
  const firstVisit = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const html = (body, title) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><main>${body}</main></body></html>`); };
    if (url.pathname === '/search') {
      return html(`<div class="flex pt-3 pb-3 border-b"><a href="/md5/${MD5}" class="custom-a block mr-2"><img src="${origin}/cover.png" alt=""></a>
        <div class="max-w-full"><div><a href="/md5/${MD5}" class="js-vim-focus custom-a font-semibold text-lg">${TITLE}</a><a href="/search?q=a" class="block custom-a text-sm"><span class="icon-[mdi--user-edit] text-base align-sub"></span> Ibn Khaldun</a></div>
        <div class="text-gray-800 font-semibold text-sm">${language === 'ar' ? 'Arabic [ar]' : 'English [en]'} · PDF · 0.3MB · 1900 · 📘 Book (non-fiction)</div></div></div>`, `${url.searchParams.get('q')} - Search - Anna’s Archive`);
    }
    if (url.pathname === `/md5/${MD5}`) {
      const li = (s, n, label, note) => `<li><a href="/${s}_download/${MD5}/0/${n}">${label}</a> ${note}</li>`;
      return html(`<div id="md5-panel-downloads"><ul>${li('fast', 0, 'Fast Partner Server #1 ⭐️', '')}
        ${li('slow', 0, 'Slow Partner Server #1', '(slightly faster but with waitlist)')}
        ${li('slow', 8, 'Slow Partner Server #9', '(no waitlist, but can be very slow)')}</ul></div>`, `${TITLE} - Anna’s Archive`);
    }
    if (url.pathname.startsWith('/fast_download/')) { res.writeHead(403); return res.end('members only'); }
    if (url.pathname.startsWith(`/slow_download/${MD5}/`)) {
      const key = url.pathname;
      if (!firstVisit.has(key)) firstVisit.set(key, Date.now());
      const left = Math.ceil(WAIT_SECONDS - (Date.now() - firstVisit.get(key)) / 1000);
      if (left > 0) {
        return html(`<p>Please wait <span class="js-partner-countdown">${left}</span> seconds to download this file.</p>
          <script>let n=${left};setInterval(()=>{n--;document.querySelector('.js-partner-countdown').textContent=Math.max(0,n);if(n<=0)location.reload()},1000)</script>`, 'Download from partner website - Anna’s Archive');
      }
      return html(`<p class="italic">Slow Partner Server</p><p><a href="/files/book.pdf" target="_blank">📚 Download now</a></p>`.replace('/files/', `${origin.replace('127.0.0.1', 'localhost')}/files/`), 'Download from partner website - Anna’s Archive');
    }
    if (url.pathname === '/files/book.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': BOOK.length, 'Content-Disposition': 'attachment; filename="book.pdf"' });
      // Slow it down a little so progress is visible.
      let offset = 0;
      const pump = () => { if (offset >= BOOK.length) return res.end(); res.write(BOOK.subarray(offset, offset += 60_000)); setTimeout(pump, 120); };
      return pump();
    }
    res.writeHead(404); res.end('Not found');
  });
  let origin = '';
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => { origin = `http://127.0.0.1:${server.address().port}`; resolve({ server, origin }); }));
}

let standIn;
let started = false;
app.on('browser-window-created', (_event, win) => {
  if (started) return;
  started = true;
  (async () => {
    const result = { mode, language };
    try {
      if (!real) {
        standIn = await startStandIn();
        process.env.BAGLIB_ANNAS_TEST_ORIGIN = standIn.origin;
      }
      const errors = [];
      win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && /uncaught|hydration/iu.test(message)) errors.push(message); });
      win.webContents.on('render-process-gone', (_e, details) => errors.push(`render-process-gone:${details.reason}`));
      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000, label = expr) => {
        const start = Date.now();
        while (Date.now() - start < ms) { try { const v = await evalPage(expr); if (v) return v; } catch {} await new Promise(r => setTimeout(r, 250)); }
        throw new Error(`Timeout waiting for: ${label}`);
      };
      const shot = async name => { win.webContents.invalidate(); await new Promise(r => setTimeout(r, 250)); fs.writeFileSync(path.join(evidence, `${mode}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };

      await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
      win.setContentSize(1280, 900);
      await evalPage(`localStorage.setItem('baglib-lang', ${JSON.stringify(language)}); localStorage.removeItem('baglib-annas-preference'); window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {}); true`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="library"]')`);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
      assert.equal(await evalPage('document.documentElement.dir'), language === 'ar' ? 'rtl' : 'ltr');

      // Library → new item → "Search and import from open libraries" → Anna's Archive.
      await evalPage(`document.querySelector('[data-nav-item="library"]').click(); true`);
      await new Promise(r => setTimeout(r, 1500));
      await evalPage("window.dispatchEvent(new Event('baglib:add-physical-book')); true");
      const hubLabel = language === 'ar' ? 'البحث والاستيراد من المكتبات المفتوحة وخلاصات RSS' : 'Search and import from open libraries and RSS feeds';
      await until(`!!document.querySelector('button[aria-label=${JSON.stringify(JSON.stringify(hubLabel)).slice(1, -1)}]')`, 20_000, 'hub button');
      await evalPage(`document.querySelector('button[aria-label=${JSON.stringify(JSON.stringify(hubLabel)).slice(1, -1)}]').click(); true`);
      await until(`!!document.querySelector('[data-online-source="AnnasArchive"]')`);
      await evalPage(`document.querySelector('[data-online-source="AnnasArchive"]').click(); true`);
      await until(`!!document.querySelector('[data-annas-preference]')`);
      result.defaultPreference = await evalPage(`document.querySelector('[data-annas-preference]').value`);
      assert.equal(result.defaultPreference, 'no-wait');
      if (!real) {
        // The stand-in forces a timer on every server, so either preference shows the countdown; use "with wait".
        await evalPage(`(() => { const s = document.querySelector('[data-annas-preference]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'waitlist'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      }

      const query = real ? (language === 'ar' ? 'مقدمة ابن خلدون' : 'Pride and Prejudice Jane Austen') : 'muqaddimah';
      await evalPage(`(() => {
        const input = document.querySelector('form input[type=text]');
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(input, ${JSON.stringify(query)}); input.dispatchEvent(new Event('input', { bubbles: true }));
        input.closest('form').requestSubmit(); return true; })()`);
      await until(`document.querySelectorAll('[data-online-download]').length > 0`, real ? 90_000 : 30_000, 'search results');
      result.results = await evalPage(`document.querySelectorAll('[data-online-download]').length`);
      await shot('1-results');

      // Pick the smallest PDF/EPUB under 4 MB (the free servers can be slow), else the first result.
      const pick = await evalPage(`(() => {
        const rows = [...document.querySelectorAll('[data-online-download]')].map((button, index) => {
          const row = button.closest('.group') || button.parentElement.parentElement;
          const text = row.innerText;
          const size = text.match(/(\\d+(?:\\.\\d+)?)\\s*(KB|MB|GB)/i);
          const mb = size ? Number(size[1]) * ({ KB: 1 / 1024, MB: 1, GB: 1024 })[size[2].toUpperCase()] : 99;
          const format = (text.match(/\\b(PDF|EPUB)\\b/) || [])[1] || '';
          return { index, md5: button.getAttribute('data-online-download'), mb, format, title: (row.querySelector('h4') || {}).textContent || '' };
        });
        const good = rows.filter(r => r.format && r.mb > 0.02 && r.mb < 4).sort((a, b) => a.mb - b.mb);
        return good[0] || rows[0];
      })()`);
      result.picked = pick;
      log('picked', JSON.stringify(pick));
      await evalPage(`document.querySelectorAll('[data-online-download]')[${pick.index}].click(); true`);

      const seen = new Set();
      const countdown = [];
      const startedAt = Date.now();
      const limit = real ? 720_000 : 90_000;
      let shotWaiting = false;
      let shotDownloading = false;
      for (;;) {
        if (Date.now() - startedAt > limit) throw new Error(`download did not finish in time; phases ${[...seen].join(',')}`);
        const snapshot = await evalPage(`(() => {
          const status = document.querySelector('[data-annas-status]');
          const toast = document.querySelector('[data-online-toast]');
          return { phase: status && status.getAttribute('data-annas-status'), text: (document.querySelector('[data-annas-status-text]') || {}).textContent || '', toast: toast && toast.getAttribute('data-online-toast'), toastText: toast ? toast.innerText : '', hubOpen: !!document.querySelector('[data-online-source]') };
        })()`);
        if (snapshot.phase) seen.add(snapshot.phase);
        if (snapshot.phase === 'waiting') {
          countdown.push(snapshot.text);
          if (!shotWaiting) { shotWaiting = true; await shot('2-waiting'); }
        }
        if (snapshot.phase === 'downloading' && !shotDownloading && /\d|[٠-٩]/u.test(snapshot.text)) { shotDownloading = true; await shot('3-downloading'); log('downloading', snapshot.text); }
        if (snapshot.toast) { result.toast = snapshot.toast; result.toastText = snapshot.toastText; break; }
        // Inside "new item", a finished import closes the online library and links the file, so there is no toast.
        if (!snapshot.phase && seen.size && !snapshot.hubOpen && fs.readdirSync(downloads).some(name => !name.startsWith('.'))) { result.toast = 'success'; result.toastText = 'imported (hub closed)'; break; }
        await new Promise(r => setTimeout(r, 500));
      }
      result.phases = [...seen];
      result.countdown = [...new Set(countdown)];
      await shot('4-done');
      assert.equal(result.toast, 'success', `toast: ${result.toastText}`);

      const files = fs.readdirSync(downloads).filter(name => !name.startsWith('.'));
      assert.equal(files.length, 1, `downloads: ${files.join(', ')}`);
      const saved = fs.readFileSync(path.join(downloads, files[0]));
      result.file = { name: files[0], bytes: saved.length, md5: crypto.createHash('md5').update(saved).digest('hex') };
      assert.equal(result.file.md5, real ? pick.md5.toLowerCase() : MD5, 'the saved file is the requested one');
      if (!real) {
        assert.ok(result.phases.includes('waiting'), 'the wait timer was shown');
        const numbers = result.countdown.map(text => Number(text.replace(/[٠-٩]/gu, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '')));
        assert.ok(numbers.length >= 3 && numbers[0] > numbers[numbers.length - 1], `countdown went down: ${result.countdown.join(' | ')}`);
        if (language === 'ar') assert.ok(result.countdown.some(text => /انتظر/.test(text)), 'Arabic countdown text');
      }
      assert.deepEqual(errors, []);
      result.errors = errors;
      result.ok = true;
      fs.writeFileSync(path.join(evidence, `result-${mode}.json`), JSON.stringify(result, null, 2));
      try { standIn?.server.closeAllConnections(); standIn?.server.close(); } catch {}
      clearTimeout(hardTimeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      try { await (async () => { win.webContents.invalidate(); fs.writeFileSync(path.join(evidence, `${mode}-failure.png`), (await win.webContents.capturePage()).toPNG()); })(); } catch {}
      fs.writeFileSync(path.join(evidence, `failure-${mode}.txt`), `${String(error?.stack || error)}\n${JSON.stringify(result, null, 2)}`);
      try { standIn?.server.closeAllConnections(); standIn?.server.close(); } catch {}
      clearTimeout(hardTimeout);
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
