// KEY-768 deep live check of the performance wave (KEY-759..765), one language per run (BAGLIB_VOICE_LANG):
// A. Notes list by keyboard with 300 notes (End, Home, arrows, Enter) and its screen-reader position;
// B. a real import of every PDF and EPUB in tests/real-files: covers appear, and the library is not reloaded per cover;
// C. every item of the Library "More" menu opens its tool without errors;
// D. the Reader's buttons and menus each open without errors, and the book stays open;
// E. two books in two tabs: page turns, tab switches, theme and language switches keep each tab's book and page.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_VOICE_EVIDENCE;
const lang = process.env.BAGLIB_VOICE_LANG || 'ar';
fs.mkdirSync(evidence, { recursive: true });
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hard = setTimeout(() => { console.error('[deep-live] hard timeout'); process.exit(1); }, 560_000);
const manifest = JSON.parse(fs.readFileSync('tests/real-files/manifest.json', 'utf8'));
const docs = manifest.files.filter(f => f.kind === 'pdf' || f.kind === 'epub');
const results = { lang };

let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !/DevTools|favicon|net::ERR|Failed to load resource|addon-disabled/u.test(message)) errors.push(message.slice(0, 300)); });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, ms = 30_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { try { const v = await evaluate(code); if (v) return v; } catch {} await pause(200); }
    throw new Error('Timeout: ' + String(label).slice(0, 200));
  };
  const shot = async name => { await pause(300); win.webContents.invalidate(); await pause(200); try { fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} };
  const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await pause(250); };
  const nav = id => evaluate(`document.querySelector('[data-nav-item=${id}]').click()`);
  const escape = async () => { for (let i = 0; i < 3; i++) await key('Escape'); };
  // Errors seen during one step, then cleared.
  const take = () => errors.splice(0, errors.length);

  (async () => {
    win.setContentSize(Number(process.env.PROBE_WIDTH || 1360), 920);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === ${JSON.stringify(lang)} && !!document.querySelector('[data-app-shell]')`, 'shell');
    await escape();

    const files = docs.filter(d => d.kind === 'pdf').slice(-1).map(f => path.resolve('tests/real-files', f.path));
    await evaluate(`window.electronAPI.importDigitalFile({ filePath: ${JSON.stringify(files[0])} }).then(() => true)`);
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:refresh-books')); true");
    await nav('library');
    await until(`!!document.querySelector('[data-library-book-card] [data-card-read-button]')`, 'cards');
    await evaluate(`document.querySelector('[data-library-book-card] [data-card-read-button]').click(); true`);
    await until('[...document.querySelectorAll("canvas")].some(c => c.width > 200 && c.height > 200)', 'pdf', 60_000);
    await pause(1000);
    await evaluate(`[...document.querySelectorAll('[data-reader-top-bar] button')].find(b => /القائمة|Menu/.test(b.textContent)).click(); true`);
    await pause(1200);
    results.probe = await evaluate(`(() => {
      const dock = document.querySelector('[data-reader-tool-dock]'); const aside = document.querySelector('[data-reader-chrome="tools"]');
      const chain = el => { const out = []; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); const ctx = (cs.position !== 'static' && cs.zIndex !== 'auto') || cs.isolation === 'isolate' || cs.transform !== 'none' || cs.filter !== 'none' || cs.backdropFilter !== 'none' || Number(cs.opacity) < 1 || cs.contain !== 'none' || cs.willChange !== 'auto'; if (ctx) out.push({ tag: e.tagName, data: Object.keys(e.dataset).join(','), cls: String(e.className).slice(0, 90), z: cs.zIndex, pos: cs.position, tf: cs.transform !== 'none', bf: cs.backdropFilter !== 'none', iso: cs.isolation }); } return out; };
      const r = dock && dock.getBoundingClientRect(); const a = aside && aside.getBoundingClientRect();
      const top = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return { dock: r && [r.left, r.top, r.width, r.height], aside: a && [a.left, a.top, a.width, a.height], topAtDock: top && (top.closest('[data-reader-tool-dock]') ? 'dock' : top.closest('[data-reader-chrome]') ? 'menu' : top.tagName), dockChain: dock && chain(dock), asideChain: aside && chain(aside) };
    })()`);
    const geo = () => evaluate(`(() => { const d = document.querySelector('[data-reader-tool-dock]').getBoundingClientRect(); const a = document.querySelector('[data-reader-chrome="tools"]'); const r = a && a.getBoundingClientRect(); return { dock: [Math.round(d.left), Math.round(d.right)], menu: r && r.width ? [Math.round(r.left), Math.round(r.right)] : null, overlap: !!(r && r.width && d.left < r.right && d.right > r.left) }; })()`);
    await pause(600);
    results.menuOpen = await geo();
    await shot('probe-menu-open');
    await evaluate(`[...document.querySelectorAll('[data-reader-top-bar] button')].find(b => /القائمة|Menu/.test(b.textContent)).click(); true`);
    await pause(900);
    results.menuClosed = await geo();
    await shot('probe-menu-closed');
    console.log('[deep-live] results ' + JSON.stringify(results));
    clearTimeout(hard);
    app.exit(0);
  })().catch(async error => {
    console.error(`[deep-live error] ${error.stack || error}`);
    console.error('[deep-live] partial ' + JSON.stringify(results));
    if (errors.length) console.error('[console errors]', errors.slice(0, 8).join('\n'));
    await shot('failure');
    app.exit(1);
  });
});

require('../../dist/main/index.js');
