// KEY-64: see run.mjs. Google is replaced before the app is loaded: `fetch` for its three hosts, and the system browser.
require('tsx/cjs');
const { FakeGoogle } = require('../../tests/helpers/fake-google.ts');
const { FakeOneDrive, FakeDropbox, FakeNextcloud } = require('../../tests/helpers/fake-clouds.ts');
const { translations } = require('../../src/renderer/translations.ts');
const { app, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = path.resolve(process.env.BAGLIB_KEY64_DIR);
const evidence = process.env.BAGLIB_KEY64_EVIDENCE;
const phase = process.env.BAGLIB_KEY64_PHASE;
assert.equal(path.dirname(profile), path.resolve('.baglib-data'));
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const google = new FakeGoogle();
const onedrive = new FakeOneDrive(), dropbox = new FakeDropbox(), nextcloud = new FakeNextcloud('https://cloud.example.invalid/nc');
const realFetch = globalThis.fetch;
const standIns = [[/^https:\/\/(?:www|oauth2)\.googleapis\.com\/(?!books)/u, google], [/^https:\/\/(?:graph\.microsoft\.com|login\.microsoftonline\.com|up\.my\.microsoftpersonalcontent\.com)\//u, onedrive], [/^https:\/\/(?:api|content)\.dropboxapi\.com\//u, dropbox], [/^https:\/\/cloud\.example\.invalid\//u, nextcloud]];
globalThis.fetch = (input, init) => { const url = String(input?.url ?? input); const found = standIns.find(([pattern]) => pattern.test(url)); return found ? found[1].fetch(input, init) : realFetch(input, init); };
const pages = [];
shell.openExternal = url => { pages.push(url); const host = new URL(url).hostname; return (host === 'accounts.google.com' ? google : host === 'login.microsoftonline.com' ? onedrive : host === 'www.dropbox.com' ? dropbox : nextcloud).openBrowser(url); };
let relaunched = false;
app.relaunch = () => { relaunched = true; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const TITLE = 'عِلْمُ الحديث — Hadith science (KEY-64)';
let started = false, finished = false;
app.on('will-quit', event => { if (!finished) { event.preventDefault(); console.error('Error: quit too early'); app.exit(1); } });
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3 && !message.includes('favicon')) errors.push(message); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 150) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate("(document.querySelector('[role=dialog]') || document.body).innerText.slice(0, 1500)")); };
  const exists = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
  const click = async selector => { await until(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); return !!e && !e.disabled; })()`, 'enabled ' + selector); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); };
  const type = (selector, value, tag = 'HTMLInputElement') => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(${tag}.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const shot = async name => { await pause(600); win.webContents.invalidate(); await pause(250); fs.writeFileSync(path.join(evidence, `${phase}-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const fits = async label => { const scroll = await evaluate("(() => { const e = document.querySelector('[data-sync-scroll]'); if (!e) return true; e.scrollTop = 1e6; const r = e.getBoundingClientRect(), last = e.firstElementChild.getBoundingClientRect(), d = e.closest('[role=dialog]').getBoundingClientRect(); const ok = last.bottom <= r.bottom + 1 && r.bottom < d.bottom && d.top >= 88; e.scrollTop = 0; return ok; })()"); assert.equal(scroll, true, 'everything can be scrolled to: ' + label); assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, label); assert.deepEqual(await evaluate("[...document.querySelectorAll('[role=dialog] button, [role=dialog] input, [role=dialog] p')].filter(e => { const r = e.getBoundingClientRect(), d = e.closest('[role=dialog]').getBoundingClientRect(); return r.width && !e.closest('.overflow-x-auto') && (r.left < d.left - 1 || r.right > d.right + 1); }).map(e => e.textContent.slice(0, 40))"), [], label); };
  const titles = async () => (await evaluate('window.electronAPI.getAllBooks()')).map(book => book.title);
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const load = async lang => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && ${exists('[data-nav-item=settings]')} && !document.querySelector('[data-splash-brand]')`, 'load ' + lang, 300);
    assert.equal(await evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
    await pause(500);
  };
  const settings = async entry => {
    await click('[data-nav-item=settings]');
    await until(exists(`[data-settings-entry=${entry}]`), 'settings ' + entry);
    await evaluate(`(() => { const e = document.querySelector('[data-settings-entry=${entry}]'); const d = e.closest('details'); if (d) d.open = true; e.click(); })()`);
    await until(exists(entry === 'advanced' ? '[data-advanced-user]' : '[data-drive-backup]'), entry);
  };
  const idle = () => until("!document.querySelector('[data-drive-progress]') && [...document.querySelectorAll('[data-drive-backup-now],[data-drive-connect]')].every(e => !e.disabled)", 'idle');
  const restart = async () => { await click('[data-pending-restart]'); for (let i = 0; i < 100 && !relaunched; i++) await pause(100); assert.equal(relaunched, true); };
  const expectError = async code => { await until(exists(`[data-drive-error="${code}"]`), 'error ' + code); };
  const query = async sql => { await type('[data-sql-input]', sql, 'HTMLTextAreaElement'); await click('[data-sql-run]'); await until("!!document.querySelector('[data-sql-result],[data-sql-error]')", 'sql'); return evaluate("(() => { const r = document.querySelector('[data-sql-result]'), e = document.querySelector('[data-sql-error]'); return r ? { rows: Number(r.dataset.sqlResult), text: r.innerText } : { error: e.dataset.sqlError }; })()"); };
  const done = report => { console.log('PASS', phase, JSON.stringify(report)); assert.deepEqual(errors, []); finished = true; };

  const phases = {
    async backup() {
      const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
      const files = ['ar', 'en'].map(lang => manifest.files.find(file => file.kind === 'pdf' && file.lang === lang && file.path.includes('/text-layer/')));
      const imported = await evaluate('window.electronAPI.importDigitalFiles(' + JSON.stringify(files.map(file => ({ filePath: path.resolve('tests/real-files', file.path), duplicateAction: 'import_anyway' }))) + ',"key-64")');
      assert.equal(imported.successfulImports, 2);
      const [book] = await evaluate('window.electronAPI.getAllBooks()');
      await evaluate('window.electronAPI.updateBook(' + JSON.stringify({ ...book, title: TITLE }) + ')');
      for (const lang of ['ar', 'en']) {
        await load(lang);
        await settings('driveBackup');
        await shot(`disconnected-${lang}`);
        assert.equal(await evaluate("document.querySelector('[data-drive-state]').dataset.driveState"), 'disconnected');
        // Google asks for the client secret: the setup opens by itself. The value below exists only in the stand-in.
        google.requireSecret = 'stand-in-only';
        assert.equal(await evaluate("!!document.querySelector('[data-drive-secret]') || !!document.querySelector('[data-drive-setup]')"), false, 'no field for an ordinary user');
        await click('[data-drive-connect]');
        await expectError('client-secret');
        assert.equal(await evaluate("document.querySelector('[data-drive-setup]').open"), true);
        await shot(`secret-${lang}`);
        await type('[data-drive-secret]', 'stand-in-only');
        await click('[data-drive-secret-save]');
        await until(exists('[data-drive-secret-stored]'), 'secret stored');
        assert.equal(await evaluate("document.querySelector('[data-drive-secret]').value"), '');
        // Cancelled on Google's page, then cancelled here while waiting, then no network.
        google.browser = 'deny'; await click('[data-drive-connect]'); await expectError('cancelled');
        google.browser = 'ignore'; await click('[data-drive-connect]'); await until(exists('[data-drive-cancel]'), 'waiting'); await shot(`waiting-${lang}`); { const before = pages.length; await click('[data-drive-reopen]'); for (let i = 0; i < 30 && pages.length === before; i++) await pause(100); assert.equal(pages.length, before + 1); assert.equal(pages.at(-1), pages.at(-2)); } await pause(300); await click('[data-drive-cancel]'); await expectError('cancelled');
        google.browser = 'accept'; google.offline = true; await click('[data-drive-connect]'); await expectError('offline'); google.offline = false;
        await idle(); await click('[data-drive-connect]');
        await until("document.querySelector('[data-drive-state]').dataset.driveState === 'connected' && document.querySelector('[data-drive-account]').textContent.includes('reader@example.invalid')", 'connected');
        const count = await evaluate("document.querySelectorAll('[data-drive-item]').length");
        await click('[data-drive-backup-now]');
        await until(exists('[data-drive-saved]'), 'saved', 300);
        assert.equal(await evaluate("document.querySelectorAll('[data-drive-item]').length"), count + 1);
        await shot(`saved-${lang}`);
        await fits('1280 ' + lang);
        win.setContentSize(480, 900); await pause(400); await fits('480 ' + lang); await shot(`narrow-${lang}`); win.setContentSize(1280, 900);
        google.partFailures = [403]; await click('[data-drive-backup-now]'); await expectError('drive-full');
        google.offline = true; await idle(); await click('[data-drive-refresh]'); await expectError('offline'); google.offline = false;
        google.refreshValid = false; google.expireAccess(); await idle(); await click('[data-drive-refresh]'); await expectError('sign-in-expired');
        await until("document.querySelector('[data-drive-state]').dataset.driveState === 'disconnected'", 'asks to sign in');
        await shot(`expired-${lang}`);
        await click('[data-drive-connect]');
        await until("document.querySelector('[data-drive-state]').dataset.driveState === 'connected' && !!document.querySelector('[data-drive-item]')", 'again');
        if (lang === 'ar') { await idle(); await click('[data-drive-disconnect]'); await until("document.querySelector('[data-drive-state]').dataset.driveState === 'disconnected'", 'disconnected'); assert.equal(google.revoked, true); await evaluate("window.electronAPI.driveBackup.setSecret('google', '')"); }
      }
      // The other providers: not set up, then (advanced user) set up and used; Nextcloud needs only its address.
      for (const lang of ['ar', 'en']) {
        await load(lang);
        await evaluate("window.electronAPI.settings.set('advanced.user.v1', false)");
        await settings('driveBackup');
        for (const name of ['microsoft', 'dropbox']) {
          await click(`[data-backup-provider=${name}]`);
          await until(exists(`[data-drive-backup=${name}]`), name);
          if (lang === 'ar') { assert.equal(await evaluate(exists('[data-drive-not-set-up]')), true); assert.equal(await evaluate("document.querySelectorAll('[data-drive-backup] input').length"), 0, 'nothing to type'); await shot(`not-set-up-${name}-${lang}`); }
        }
        await evaluate("window.electronAPI.settings.set('advanced.user.v1', true)");
        await load(lang);
        await settings('driveBackup');
        for (const [name, fake] of [['microsoft', onedrive], ['dropbox', dropbox], ['nextcloud', nextcloud]]) {
          await click(`[data-backup-provider=${name}]`);
          await until(exists(`[data-drive-backup=${name}]`), name);
          if (name === 'nextcloud') { if (lang === 'ar') await type('[data-drive-server]', 'cloud.example.invalid/nc'); await shot(`nextcloud-${lang}`); }
          else if (lang === 'ar') {
            await evaluate("document.querySelector('[data-drive-setup]').open = true");
            await type('[data-drive-app-id]', 'stand-in-app');
            await click('[data-drive-app-id-save]');
            await until(exists('[data-drive-connect]'), 'set up');
            await shot(`set-up-${name}-${lang}`);
          }
          if (await evaluate("document.querySelector('[data-drive-state]').dataset.driveState") === 'disconnected') await click('[data-drive-connect]');
          await until("document.querySelector('[data-drive-state]').dataset.driveState === 'connected' && document.querySelector('[data-drive-account]').textContent.includes('reader@example.invalid')", name + ' connected');
          const count = await evaluate("document.querySelectorAll('[data-drive-item]').length");
          await click('[data-drive-backup-now]');
          await until(exists('[data-drive-saved]'), name + ' saved', 300);
          await until(`document.querySelectorAll('[data-drive-item]').length === ${count + 1}`, name + ' listed');
          assert.equal(fake.files.size, count + 1);
          win.setContentSize(480, 900); await pause(300); await fits(`480 ${name} ${lang}`); await shot(`${name}-narrow-${lang}`); win.setContentSize(1280, 900);
          await click('[data-drive-restore]'); await click('[data-drive-restore-confirm]');
          await until(exists('[data-pending-library=restore]'), name + ' pending', 300);
          await click('[data-pending-cancel]'); await until("!document.querySelector('[data-pending-library]')", 'not replaced');
          if (name === 'dropbox' && lang === 'en') { await idle(); await click('[data-drive-disconnect]'); await until("document.querySelector('[data-drive-state]').dataset.driveState === 'disconnected'", 'dropbox off'); }
        }
        // The manual forms: no token box for a service with a browser sign-in, unless one was saved before.
        await evaluate(`[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === ${JSON.stringify(translations[lang].tabCloudStorage)}).click()`);
        for (const name of ['gdrive', 'onedrive', 'dropbox', 'nextcloud']) {
          await evaluate(`(() => { const e = [...document.querySelectorAll('[role=dialog] select')].find(s => [...s.options].some(o => o.value === 'onedrive')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '${name}'); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
          await until(exists('[data-sign-in-elsewhere]'), 'pointer ' + name);
          assert.equal(await evaluate("document.querySelectorAll('[role=dialog] input[type=password]').length"), 0, name);
        }
        await shot(`manual-${lang}`);
        await evaluate("window.electronAPI.settings.set('advanced.user.v1', false)");
      }
      assert.ok(pages.every(url => url.startsWith('https://')));
      await load('en');
      await settings('driveBackup');
      await until(exists('[data-drive-item]'), 'google list');
      // After the backup the library changes; the restore brings the earlier state, at the restart only.
      const [changed] = (await evaluate('window.electronAPI.getAllBooks()')).filter(item => item.title === TITLE);
      await evaluate('window.electronAPI.updateBook(' + JSON.stringify({ ...changed, title: 'changed later' }) + ')');
      // A damaged backup is refused first.
      const newest = [...google.files.values()].filter(file => file.appProperties.baglib === 'backup').at(-1), bytes = newest.bytes;
      newest.bytes = Buffer.concat([bytes.subarray(0, -9), Buffer.alloc(9)]);
      await idle(); await click('[data-drive-restore]'); await until(exists('[data-drive-restore-confirm]'), 'confirm'); await shot('confirm-en'); await click('[data-drive-restore-confirm]');
      await expectError('damaged');
      assert.equal(await evaluate(exists('[data-pending-library]')), false);
      newest.bytes = bytes;
      await idle(); await click('[data-drive-restore]'); await click('[data-drive-restore-confirm]');
      await until(exists('[data-pending-library=restore]'), 'pending', 300);
      await shot('pending-en');
      assert.ok((await titles()).includes('changed later'), 'nothing is replaced before the restart');
      done({ requests: google.requests.length, backupBytes: bytes.length });
      await restart();
    },
    async restored() {
      const now = await titles();
      assert.ok(now.includes(TITLE) && !now.includes('changed later'), JSON.stringify(now));
      for (const lang of ['ar', 'en']) {
        await load(lang);
        await settings('driveBackup');
        await until(exists('[data-last-swap=true]'), 'restored notice');
        await load(lang);
        await settings('advanced');
        if (lang === 'en') { await click('[data-advanced-user]'); await until("!document.querySelector('[data-sql-console]')", 'off'); }
        else assert.equal(await evaluate(exists('[data-sql-console]')), false, 'off by default');
        assert.equal(await evaluate("window.electronAPI.advanced.query('SELECT 1').then(() => 'answered', () => 'refused')"), 'refused', 'closed in the main process too');
        assert.equal(await evaluate(`window.electronAPI.advanced.prepareReset(${JSON.stringify(translations[lang].advancedResetPhrase)}, '${lang}').then(r => r.error)`), 'invalid-request');
        await click('[data-advanced-user]');
        await until(exists('[data-sql-console]'), 'console');
        const found = await query(`SELECT title FROM work WHERE title LIKE '%KEY-64%'`);
        assert.ok(found.rows === 1 && found.text.includes('Hadith science'), JSON.stringify(found));
        await evaluate("document.querySelector('[data-sql-console]').scrollIntoView()");
        await shot(`sql-${lang}`);
        assert.equal((await query('DELETE FROM work')).error, 'not-reading');
        assert.equal((await query('SELECT 1; DELETE FROM work')).error, 'one-statement');
        assert.equal((await query('SELECT * FROM nothing')).error, 'sql');
        // A query that never ends is stopped and the window stays usable.
        await type('[data-sql-input]', 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n) SELECT count(*) FROM n', 'HTMLTextAreaElement');
        await click('[data-sql-run]'); await until(exists('[data-sql-stop]'), 'stop'); await pause(800); await click('[data-sql-stop]');
        await until(exists('[data-sql-error=cancelled]'), 'stopped');
        assert.equal((await query('SELECT 1')).rows, 1);
        win.setContentSize(480, 900); await pause(400); await fits('480 ' + lang); await shot(`advanced-narrow-${lang}`); win.setContentSize(1280, 900);
        assert.equal(await evaluate("document.querySelectorAll('[data-kept-library]').length"), 1);
        assert.equal(await evaluate("document.querySelector('[data-reset-prepare]').disabled"), true);
        await type('[data-reset-phrase]', translations[lang].advancedResetPhrase);
        await click('[data-reset-prepare]');
        await until(exists('[data-pending-library=reset]'), 'reset pending');
        await evaluate("document.querySelector('[data-pending-library]').scrollIntoView()");
        await shot(`reset-pending-${lang}`);
        if (lang === 'ar') { await click('[data-pending-cancel]'); await until("!document.querySelector('[data-pending-library]')", 'cancelled'); }
      }
      assert.ok((await titles()).includes(TITLE));
      done({});
      await restart();
    },
    async reset() {
      const now = await titles();
      assert.ok(!now.includes(TITLE), 'a new library');
      await load('ar');
      await settings('advanced');
      await click('[data-advanced-user]');
      await until("document.querySelectorAll('[data-kept-library]').length === 2", 'kept');
      // The newest kept library is the one the reset replaced.
      await click('[data-kept-library$="-reset.db"] [data-put-back]');
      await until(exists('[data-pending-library=restore]'), 'put back');
      await evaluate("document.querySelector('[data-pending-library]').scrollIntoView()");
      await shot('put-back-ar');
      done({ seeded: now.length });
      await restart();
    },
    async back() {
      assert.ok((await titles()).includes(TITLE), 'the earlier library is back');
      assert.equal((await evaluate('window.electronAPI.advanced.health()')).integrity[0], 'ok');
      // Its sign-in had ended (and was forgotten) before the reset.
      await load('en');
      await settings('driveBackup');
      assert.equal(await evaluate("document.querySelector('[data-drive-state]').dataset.driveState"), 'disconnected');
      done({});
      app.exit(0);
    },
  };
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    win.setContentSize(1280, 900);
    await until("!!window.electronAPI && !!document.querySelector('[data-app-shell]')", 'start', 400);
    await phases[phase]();
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } catch {} finished = true; app.exit(1); });
});
require('../../dist/main/index.js');
