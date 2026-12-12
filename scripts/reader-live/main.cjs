// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY508_DIR);
const evidence = process.env.BAGLIB_KEY508_EVIDENCE;
const phase = process.env.BAGLIB_KEY508_PHASE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const files = JSON.parse(fs.readFileSync(path.join(directory, 'files.json'), 'utf8'));
const TITLES = { arPdf: 'كتاب عربي', enPdf: 'English magazine', scan: 'كتاب مصور', epub: 'Cost accounting', epub2: 'Feminists' };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 300)); });
  const until = async (code, label = code, tries = 150) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(-300)')); };
  const image = async () => { win.webContents.invalidate(); await pause(120); return win.webContents.capturePage(); };
  const shot = async name => { await pause(350); fs.writeFileSync(path.join(evidence, name + '.png'), (await image()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const wheel = (x, y, deltaY, modifiers = []) => win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY, canScroll: true, modifiers });
  const load = async (lang, theme = 'light') => {
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}')`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]') && !!document.querySelector('[data-nav-item=library]')`);
    await pause(1200);
  };
  const open = async (key, lang) => {
    await evaluate("document.querySelector('[data-nav-item=library]').click()");
    const title = JSON.stringify(TITLES[key]);
    await until(`[...document.querySelectorAll('h3,h4')].some(e => e.textContent.trim() === ${title})`, 'book ' + key);
    await pause(400);
    const read = JSON.stringify(lang === 'ar' ? 'قراءة' : 'Read');
    await evaluate(`(() => { let e = [...document.querySelectorAll('h3,h4')].find(e => e.textContent.trim() === ${title}); while (e) { const b = [...e.querySelectorAll('button')].find(b => b.title === ${read} || b.textContent.trim() === ${read}); if (b) { b.click(); return; } e = e.parentElement; } throw Error('no read button'); })()`);
    await until("!!document.querySelector('[data-reader-shared-header]')", 'reader');
    await until(key.startsWith('epub') ? "!!document.querySelector('[data-study-epub-page]')" : "!!document.querySelector('canvas[data-pdf-painted-at]')", 'page of ' + key, 250);
    await pause(1500);
  };
  const page = number => evaluate(`(() => { const i = document.querySelector('[data-reader-go-to]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${number}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`);
  const box = selector => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null; })()`);
  const H = { evaluate, until, shot, image, mouse, wheel, load, open, page, box, pause, win, assert, fs, path, evidence, files, errors };
  (async () => {
    win.setContentSize(1400, 900);
    win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")');
    for (const [key, file] of Object.entries(files)) await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: 'live-' + key, title: TITLES[key], author: 'x', workType: 'book', bookType: 'digital', digitalFormat: key.startsWith('epub') ? 'EPUB' : 'PDF', filePath: file })})`).catch(() => {});
    await require('./phases.cjs')[phase](H);
    console.log(phase, 'errors', JSON.stringify(errors.slice(0, 5)));
    app.exit(0);
  })().catch(async error => { console.error(error, errors.slice(0, 5)); try { await shot('failure-' + phase); } catch {} app.exit(1); });
});
require('../../dist/main/index.js');
