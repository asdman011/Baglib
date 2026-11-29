// KEY-64: see run.mjs. Google is replaced before the app is loaded: `fetch` for its three hosts, and the system browser.
require('tsx/cjs');
const { FakeGoogle } = require('../../tests/helpers/fake-google.ts');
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
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => /^https:\/\/(?:www|oauth2)\.googleapis\.com\/(?!books)/u.test(String(input?.url ?? input)) ? google.fetch(input, init) : realFetch(input, init);
shell.openExternal = url => google.openBrowser(url);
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
  const fits = async label => { assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, label); assert.deepEqual(await evaluate("[...document.querySelectorAll('[role=dialog] button, [role=dialog] input, [role=dialog] p')].filter(e => { const r = e.getBoundingClientRect(), d = e.closest('[role=dialog]').getBoundingClientRect(); return r.width && !e.closest('.overflow-x-auto') && (r.left < d.left - 1 || r.right > d.right + 1); }).map(e => e.textContent.slice(0, 40))"), [], label); };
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
        google.browser = 'ignore'; await click('[data-drive-connect]'); await until(exists('[data-drive-cancel]'), 'waiting'); await shot(`waiting-${lang}`); await pause(300); await click('[data-drive-cancel]'); await expectError('cancelled');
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
        if (lang === 'ar') { await idle(); await click('[data-drive-disconnect]'); await until("document.querySelector('[data-drive-state]').dataset.driveState === 'disconnected'", 'disconnected'); assert.equal(google.revoked, true); await evaluate("window.electronAPI.driveBackup.setSecret('')"); }
      }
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
    await until("!!window.electronAPI && !!document.querySelector('footer')", 'start', 400);
    await phases[phase]();
  })().catch(async error => { console.error(error, errors); try { await shot('failure'); } catch {} finished = true; app.exit(1); });
});
require('../../dist/main/index.js');
