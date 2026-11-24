const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { app, dialog } = require('electron');
const { zipSync, strToU8 } = require('fflate');

const language = process.env.BAGLIB_KEY257_MODE || 'ar';
const profile = process.env.BAGLIB_KEY257_PROFILE;
const evidence = process.env.BAGLIB_KEY257_EVIDENCE;

if (!profile || !evidence) {
  console.error('Missing BAGLIB_KEY257_PROFILE or BAGLIB_KEY257_EVIDENCE');
  process.exit(1);
}

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
process.env.BAGLIB_LIVE_OFFSCREEN = '1';

const hardTimeout = setTimeout(() => {
  console.error(`KEY-257 live harness hard timeout (${language})`);
  process.exit(1);
}, 120_000);

const tempZipPath = path.join(profile, 'mock-coursera-export.zip');
fs.writeFileSync(tempZipPath, Buffer.from(zipSync({
  'course_progress.json': strToU8(JSON.stringify([
    { id: 'exp-1', name: 'مقدمة في أصول الفقه', slug: 'usul-intro', progress: 35 },
  ])),
})));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [tempZipPath] });

let standInServer;
function startStandInServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const hasCauth = String(req.headers.cookie || '').includes('CAUTH=mock-cauth-token');

    if (url.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'CAUTH=mock-cauth-token; Path=/; HttpOnly',
      });
      res.end('<!doctype html><html><body><h1>Coursera Local Stand-In</h1></body></html>');
      return;
    }

    if (url.pathname === '/api/memberships.v1') {
      if (!hasCauth) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        elements: [
          { id: 'u1~c-hadith', courseId: 'c-hadith', role: 'LEARNER' },
          { id: 'u1~c-history', courseId: 'c-history', role: 'LEARNER' },
        ],
        linked: {
          'courses.v1': [
            { id: 'c-hadith', slug: 'hadith-foundations', name: 'أساسيات علم الحديث', courseType: 'Course' },
            { id: 'c-history', slug: 'islamic-civilisation', name: 'Islamic History & Civilisation', courseType: 'Course' },
          ],
        },
      }));
      return;
    }

    if (url.pathname === '/api/onDemandCourseProgresses.v1') {
      if (!hasCauth) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        elements: [
          { id: 'u1~c-hadith', courseId: 'c-hadith', progressPercentage: 48, completed: false, lastActivityTimestamp: 1732400000000 },
          { id: 'u1~c-history', courseId: 'c-history', progressPercentage: 100, completed: true, lastActivityTimestamp: 1732450000000 },
        ],
      }));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let started = false;
app.on('browser-window-created', (_ev, win) => {
  if (started) return;
  started = true;

  (async () => {
    try {
      const standIn = await startStandInServer();
      standInServer = standIn.server;
      process.env.BAGLIB_COURSERA_WEB = standIn.origin;

      const errors = [];
      win.webContents.on('console-message', (_e, level, msg) => {
        if (level >= 3 && /uncaught|hydration|error/iu.test(msg)) errors.push(msg);
      });
      win.webContents.on('render-process-gone', (_e, details) => {
        errors.push(`render-process-gone:${details.reason}`);
      });

      const evalPage = js => win.webContents.executeJavaScript(js, true);
      const until = async (expr, ms = 25_000) => {
        const start = Date.now();
        while (Date.now() - start < ms) {
          try {
            if (await evalPage(expr)) return;
          } catch {}
          await new Promise(r => setTimeout(r, 200));
        }
        throw new Error(`Timeout waiting for: ${expr}`);
      };

      await until('!!window.electronAPI?.courses && !!document.querySelector("footer")');
      win.setContentSize(1280, 900);
      await evalPage(`
        localStorage.setItem('baglib-lang', ${JSON.stringify(language)});
        window.electronAPI?.settings?.set?.('onboarding.v1', { seen: true }).catch(() => {});
      `);
      await win.loadURL('http://localhost:3000');
      await until(`!!window.electronAPI?.courses && document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-nav-item="pathways"]')`);
      await evalPage("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");

      const expectedDir = language === 'ar' ? 'rtl' : 'ltr';
      assert.equal(await evalPage('document.documentElement.dir'), expectedDir);

      await evalPage(`document.querySelector('[data-nav-item="pathways"]').click()`);
      await until("!!document.querySelector('[data-online-courses]')");
      await evalPage("document.querySelector('[data-online-courses]').open = true");

      // Option (a): import export file
      await evalPage("document.querySelector('[data-courses-import-export]').click()");
      await until("document.querySelectorAll('[data-online-courses] li[data-course-item]').length === 1");

      // Option (b): sign in -> sync -> screenshot -> sign out
      // KEY-461 replaced the panel's sign-in button with "Open Coursera inside BagLib"; the separate sign-in
      // window stays available through the API, so this phase opens it directly.
      await evalPage('window.electronAPI.courses.openSignIn().then(() => true)');
      await until('window.electronAPI.courses.sessionStatus().then(s => s.signedIn)');
      await evalPage("document.querySelector('[data-courses-sync]').click()");
      await until("document.querySelectorAll('[data-online-courses] li[data-course-item]').length === 2");
      await until("document.querySelector('[data-courses-signout]') !== null");

      await evalPage("document.querySelector('[data-online-courses]').scrollIntoView({ block: 'center' })");
      await new Promise(r => setTimeout(r, 400));
      win.webContents.invalidate();
      await new Promise(r => setTimeout(r, 200));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, `courses-personal-${language}-1280.png`), img.toPNG());

      await evalPage("document.querySelector('[data-courses-signout]').click()");
      await until("document.querySelector('[data-courses-signout]') === null");

      const status = await evalPage('window.electronAPI.courses.sessionStatus()');
      assert.equal(status.signedIn, false);
      assert.equal(status.windowOpen, false);
      assert.deepEqual(errors, []);

      fs.writeFileSync(path.join(evidence, `result-${language}.json`), JSON.stringify({
        language,
        dir: expectedDir,
        exportImported: 1,
        sessionSynced: 2,
        signedOut: true,
        errors,
      }, null, 2));

      clearTimeout(hardTimeout);
      standInServer?.close();
      app.exit(0);
    } catch (err) {
      console.error(err);
      fs.writeFileSync(path.join(evidence, `failure-${language}.txt`), String(err?.stack || err));
      clearTimeout(hardTimeout);
      standInServer?.close();
      app.exit(1);
    }
  })();
});

require(path.resolve('dist/main/index.js'));
