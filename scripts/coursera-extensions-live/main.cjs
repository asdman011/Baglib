// See run.mjs.
const { app, webContents } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), fs.realpathSync('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const gone = [];
app.on('render-process-gone', (_e, wc, d) => gone.push(`${d.reason} ${wc.getURL().slice(0, 80)}`));
app.on('child-process-gone', (_e, d) => gone.push(`${d.type} ${d.reason}`));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 300) => { for (let i = 0; i < tries; i++) { try { if (await evaluate(code)) return true; } catch {} await pause(200); } throw Error('Timeout: ' + label); };
  const results = [];
  const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
  const courseraView = () => win.contentView.children.find(v => v.webContents && !v.webContents.isDestroyed() && v.webContents.session.getStoragePath()?.includes('coursera'));
  const courseraBackground = () => webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getType() === 'backgroundPage' && w.getURL().includes('background.html') && w.session.getStoragePath()?.includes('coursera'));
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.addBook && !!document.querySelector("[data-app-shell]")', 'boot');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', {seen: true})");
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    for (const dir of process.env.BAGLIB_EXT_DIRS.split(';')) {
      const added = await evaluate(`window.electronAPI.browserExtensions.addPath(${JSON.stringify(dir)})`);
      console.log('EXT', JSON.stringify(added && (added.error || added.data?.name)));
    }
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-shell]')`, 'app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(800);
    const viaNav = await evaluate("(() => { const e = document.querySelector('[data-nav-item=coursera]'); if (!e) return false; e.click(); return true; })()");
    console.log('OPENED-VIA-NAV', viaNav);
    let view = null;
    for (let i = 0; i < 120 && !view; i++) { await pause(500); view = courseraView(); }
    check('Coursera opens in its tab', Boolean(view), viaNav);
    if (!view) throw Error('no Coursera view');
    const wc = view.webContents;
    for (let i = 0; i < 60 && (wc.isLoading() || !wc.getURL()); i++) await pause(500); // first page (sign-in redirect)
    await pause(2000);
    const pages = (process.env.BAGLIB_COURSERA_PAGES || 'https://www.coursera.org/,https://www.coursera.org/instructor/barbaraoakley').split(',');
    for (const page of pages) {
      await evaluate(`window.electronAPI.courses.viewOpen(${JSON.stringify(page)})`);
      await pause(4000);
      for (let i = 0; i < 30 && wc.isLoading(); i++) await pause(500);
      let state = null;
      for (let i = 0; i < 50; i++) {
        state = await wc.executeJavaScript(`({ url: location.href, stylesheet: !!document.getElementById('hb-stylesheet'), blurred: document.querySelectorAll('img.hb-blur, video.hb-blur').length, images: document.images.length })`).catch(e => ({ error: e.message }));
        if (state && state.blurred > 0) break;
        if (i % 10 === 9) await wc.executeJavaScript('window.scrollBy(0, 700)').catch(() => {});
        await pause(500);
      }
      check(`HaramBlur runs on ${page}`, state && state.stylesheet, state);
      console.log('HB', page, JSON.stringify(state));
      fs.writeFileSync(path.join(evidence, `coursera-${page.split('/').filter(Boolean).pop()}-${lang}.png`), (await wc.capturePage()).toPNG());
    }
    const bg = courseraBackground();
    const counts = bg ? await bg.executeJavaScript(`(() => { const ps = µBlock.pageStoreFromTabId(${wc.id}); return ps ? { blocked: ps.counts.blocked.any, allowed: ps.counts.allowed.any, unprocessed: vAPI.net.hasUnprocessedRequest(${wc.id}) } : null; })()`).catch(e => ({ error: e.message })) : 'no uBlock in the Coursera session';
    check('uBlock filters Coursera from its first request', counts && counts.blocked > 0 && counts.unprocessed === false, counts);
    check('nothing crashed', gone.length === 0, gone);
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message, JSON.stringify(gone)); try { fs.writeFileSync(path.join(evidence, `failure-${lang}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
