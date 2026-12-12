// KEY-488: every QUL resource can be downloaded, and what QUL says about its rights is a note beside it.
// Run through run.mjs with BAGLIB_KEY487_ENTRY=scripts/quran-views-live/rights.cjs. The network is blocked.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_KEY487_DIR);
const evidence = process.env.BAGLIB_KEY487_EVIDENCE;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => callback({ cancel: !['localhost', '127.0.0.1'].includes(new URL(details.url).hostname) }));
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code) => { for (let i = 0; i < 150; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(200); } throw Error('Timeout: ' + label + '\n' + await evaluate('document.body.innerText.slice(0, 700)')); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setMinimumSize(320, 400);
    win.show();
    await until("!!document.querySelector('[data-app-shell]')");
    const report = {};
    for (const lang of ['ar', 'en']) for (const width of [1280, 480]) {
      win.setContentSize(1280, 900);
      await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
      await win.loadURL('http://localhost:3000');
      await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`);
      await evaluate("document.querySelector('[data-nav-item=quran]').click()");
      await until("!!document.querySelector('[data-quran-reader]')", 'reader');
      const label = lang === 'ar' ? 'موارد القرآن' : 'quran resources';
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim().toLowerCase() === '${label}').click()`);
      await until("!!document.querySelector('[data-quran-rights]')", 'resources');
      win.setContentSize(width, 900);
      for (const [title, rights] of [['The Clear Quran', 'copyrighted'], ['German wbw', 'copyrighted'], ['Ayah theme', 'unstated']]) {
        await evaluate(`(() => { const e = [...document.querySelectorAll('input[maxlength="200"]')].find(i => i.offsetParent); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(title)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        const find = `[...document.querySelectorAll('article')].find(a => a.offsetParent && a.querySelector('h3')?.textContent.includes(${JSON.stringify(title)}) && a.querySelector('[data-quran-rights]'))`;
        await until(`!!${find}`, title);
        await pause(700);
        const card = await evaluate(`(() => { const a = ${find}; a.scrollIntoView({ block: 'center' }); const p = a.querySelector('[data-quran-rights]'); return { rights: p.dataset.quranRights, text: p.textContent, disabled: [...a.querySelectorAll('button, input')].filter(e => e.disabled).length, buttons: a.querySelectorAll('button').length, clipped: p.scrollWidth > p.clientWidth + 1 }; })()`);
        report[`${lang}-${width} ${title}`] = card;
        assert.equal(card.rights, rights);
        assert.deepEqual([card.disabled, card.buttons, card.clipped], [0, 2, false], title);
        assert.match(card.text, rights === 'copyrighted' ? (lang === 'ar' ? /لا تمنع التنزيل/u : /does not stop the download/u) : (lang === 'ar' ? /لا يذكر QUL/u : /no copyright information/u));
        if (title !== 'German wbw') { win.webContents.invalidate(); await pause(300); fs.writeFileSync(path.join(evidence, `rights-${lang}-${width}-${rights}.png`), (await win.webContents.capturePage()).toPNG()); }
      }
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, 'width');
    }
    console.log(JSON.stringify(report, null, 1));
    assert.deepEqual(errors, []);
    app.exit(0);
  })().catch(error => { console.error(error, errors); app.exit(1); });
});
require('../../dist/main/index.js');
