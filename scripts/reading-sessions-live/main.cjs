// See run.mjs.
const { app } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY499_DIR);
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 200)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(100); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-400)')); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const goTo = async number => {
    await evaluate(`(() => { const e = document.querySelector('[data-reader-go-to]'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${number}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    win.webContents.focus();
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await until(`Number(document.querySelector('[data-reader-page]').dataset.readerPage) === ${number}`, 'page ' + number, 80);
  };
  const open = async id => { win.webContents.send('study:navigate', `book:${id}#p=1`); await until('!!document.querySelector("[data-reader-go-to]")', 'reader'); await pause(3000); };
  const close = async () => { await evaluate("[...document.querySelectorAll('[data-reader-shared-header] button')].find(b => /close|back/i.test(b.getAttribute('aria-label') || '')).click()"); await pause(1500); };
  (async () => {
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    await evaluate("localStorage.setItem('baglib-lang', 'en')");
    for (const [id, format] of [['pdf', 'PDF'], ['epub', 'EPUB']]) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id, title: 'Book ' + id, author: 'A', workType: 'book', bookType: 'digital', digitalFormat: format, filePath: path.join(directory, 'book.' + id) })})`);
    await win.loadURL('http://localhost:3000');
    await until("document.documentElement.lang === 'en' && !!document.querySelector('[data-app-shell]')");
    await open('pdf'); await close();
    await open('pdf'); await pause(6000); await goTo(12); await pause(800); await close();
    await open('epub'); await goTo(20); await pause(800); await close();
    // Reading sessions: a start and an end, once per reading, with the pages really turned; nothing while another tab is open.
    const sessions = id => evaluate(`window.electronAPI.reader.getSessions('${id}')`);
    const before = await sessions('pdf');
    console.log('sessions', JSON.stringify(before));
    assert.ok(before.length >= 1 && before.every(row => Date.parse(row.endedAt) > Date.parse(row.startedAt)));
    await open('pdf'); await goTo(30); await pause(1200); await goTo(31); await pause(5200); await goTo(32); await pause(600);
    await evaluate("document.querySelector('[data-nav-item=settings]').click()");
    await pause(9000);
    const hidden = (await sessions('pdf')).filter(row => !before.some(old => old.id === row.id));
    console.log('hidden', JSON.stringify(hidden));
    assert.equal(hidden.length, 1, 'ends when another tab is shown');
    const seconds = (Date.parse(hidden[0].endedAt) - Date.parse(hidden[0].startedAt)) / 1000;
    assert.ok(seconds > 6 && seconds < 20, seconds + ' s');
    assert.ok(hidden[0].pagesRead >= 2 && hidden[0].pagesRead <= 3, 'pages ' + hidden[0].pagesRead);
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(error => { console.error(error, errors); app.exit(1); });
});
require('../../dist/main/index.js');
