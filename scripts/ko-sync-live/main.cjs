// See run.mjs.
const { app } = require('electron');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY498_DIR);
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const puts = [];
let remote = null;
const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', part => { body += part; });
  request.on('end', () => {
    response.setHeader('Content-Type', 'application/json');
    if (request.method === 'PUT') { puts.push(JSON.parse(body)); response.end('{}'); return; }
    response.end(JSON.stringify(request.url.startsWith('/syncs/progress') ? remote ?? {} : { authorized: 'OK' }));
  });
});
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
  const progress = async id => (await evaluate('window.electronAPI.getAllBooks()')).find(book => book.id === id).readingProgress;
  (async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    win.setContentSize(1280, 900);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("footer")');
    await evaluate("localStorage.setItem('baglib-lang', 'en')");
    for (const [id, format] of [['pdf', 'PDF'], ['epub', 'EPUB']]) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id, title: 'KO ' + id, author: 'A', workType: 'book', bookType: 'digital', digitalFormat: format, filePath: path.join(directory, 'book.' + id) })})`);
    const config = { serverUrl: `http://127.0.0.1:${server.address().port}`, username: 'reader', password: 'test-only', deviceName: 'BagLib live', autoSyncOnOpenClose: true };
    await evaluate(`window.electronAPI.cloudSync.saveKoSyncConfig(${JSON.stringify(config)})`);
    await win.loadURL('http://localhost:3000');
    await until("document.documentElement.lang === 'en' && !!document.querySelector('footer')");
    // Opened and closed without reading: nothing is sent.
    await open('pdf'); await close();
    console.log('unread', JSON.stringify(puts));
    assert.deepEqual(puts, []);
    await open('pdf'); await pause(6000); await goTo(12); await pause(800); await close();
    console.log('pdf', JSON.stringify(puts));
    assert.deepEqual([puts.length, puts[0].progress, puts[0].percentage], [1, '12', 0.05]);
    assert.equal(puts[0].document, require('node:crypto').createHash('md5').update(Buffer.concat([0, 1, 4, 16, 64, 256, 1024, 4096].map(at => require('node:fs').readFileSync(path.join(directory, 'book.pdf')).subarray(at * 1024, at * 1024 + 1024)))).digest('hex'));
    await open('epub'); await goTo(20); await pause(800); await close();
    console.log('epub', JSON.stringify(puts[1]));
    assert.match(puts[1].progress, /^\/body\/DocFragment\[\d+\]\/body$/u);
    assert.ok(puts[1].percentage > 0.03 && puts[1].percentage < 0.2);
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
    // An older position on the server does not take the reader back; a further one does move it on.
    const here = await progress('pdf');
    remote = { document: 'x', progress: '3', percentage: 0.01, timestamp: 1 };
    await evaluate("window.electronAPI.cloudSync.pullKoSyncProgress('pdf')");
    assert.equal(await progress('pdf'), here);
    remote = { document: 'x', progress: '120', percentage: 0.5, timestamp: 1 };
    await evaluate("window.electronAPI.cloudSync.pullKoSyncProgress('pdf')");
    assert.equal(await progress('pdf'), 50);
    console.log('errors', JSON.stringify(errors));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(error => { console.error(error, JSON.stringify(puts), errors); app.exit(1); });
});
require('../../dist/main/index.js');
