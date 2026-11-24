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
const hardTimeout = setTimeout(() => { console.error(`coursera-embed hard timeout (${language})`); process.exit(1); }, 150_000);

// Never open the user's real browser: record the request instead.
const externalOpened = [];
shell.openExternal = async url => { externalOpened.push(url); };

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My learning | Coursera stand-in</title></head>
<body style="font:16px sans-serif;margin:24px">
<h1>Coursera Local Stand-In</h1>
<p id="lesson">Ibn Khaldun describes asabiyyah as the bond of social cohesion.</p>
<p><a id="outside" href="https://example.com/outside">An outside link</a> · <a id="lesson2" href="/learn/second">Next lesson</a></p>
</body></html>`;

function startStandIn() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const signed = String(req.headers.cookie || '').includes('CAUTH=mock-cauth-token');
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/' || url.pathname === '/learn/second') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'CAUTH=mock-cauth-token; Path=/; HttpOnly' });
      res.end(url.pathname === '/' ? PAGE : PAGE.replace('My learning', 'Second lesson'));
      return;
    }
    if (url.pathname === '/api/memberships.v1') {
      if (!signed) return json(401, { error: 'unauthorized' });
      return json(200, { elements: [{ id: 'u1~c-a', courseId: 'c-a' }, { id: 'u1~c-b', courseId: 'c-b' }], linked: { 'courses.v1': [{ id: 'c-a', slug: 'a', name: 'مقدمة ابن خلدون', courseType: 'Course' }, { id: 'c-b', slug: 'b', name: 'Islamic History', courseType: 'Course' }] } });
    }
    if (url.pathname === '/api/onDemandCourseProgresses.v1') {
      if (!signed) return json(401, { error: 'unauthorized' });
      return json(200, { elements: [{ courseId: 'c-a', progressPercentage: 40 }, { courseId: 'c-b', progressPercentage: 100, completed: true }] });
    }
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
        throw new Error(`Timeout waiting for embedded page: ${label}`);
      };
      const state = () => evalPage('window.__cembedState');

      await until('!!window.electronAPI?.courses && !!document.querySelector("footer")');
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
      await until("!!document.querySelector('[data-companion-pane]') && document.querySelector('[data-companion-pane]').textContent.includes('asabiyyah')", 15_000);
      const companionText = await evalPage("(() => { const pane = document.querySelector('[data-companion-pane]'); const field = pane.querySelector('textarea'); return (field ? field.value : '') + ' | ' + pane.textContent + ' | ' + [...pane.querySelectorAll('a[href]')].map(a => a.href).join(' '); })()");
      result.companionText = companionText.slice(0, 600);
      assert.ok(companionText.includes(standIn.origin) || companionText.includes('Coursera stand-in'), 'clip carries the page link');
      result.clipped = true;

      // 4. Sync progress reads the two stand-in courses.
      await evalPage("document.querySelector('[data-coursera-sync]').click()");
      await until("/2/.test(document.querySelector('[data-coursera-message]')?.textContent || '')", 15_000);
      result.synced = (await evalPage('window.electronAPI.courses.snapshot()')).courses.length;
      assert.equal(result.synced, 2);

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

      // 8. Another workspace view hides the page; coming back shows it again.
      await evalPage(`document.querySelector('[data-nav-item="dashboard"]').click()`);
      await until('window.__cembedState?.attached === false');
      await evalPage(`document.querySelector('[data-nav-item="coursera"]').click()`);
      await until('window.__cembedState?.attached === true');
      result.tabSwitch = true;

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
