// KEY-825, KEY-834 live check: the titles of the ayah themes in the margin of the Mushaf, short and opened by a press; Arabic greyed as coming soon, its old installed copy gone.
// Runs the built app off-screen on the profile of scripts/note-box-live (it is large, so there is one for both). Exit code 0 = passed; pictures are in .baglib-data/ayah-themes-evidence.
// Run: npx electron scripts/ayah-themes-live/main.cjs en   (add "dark", "narrow"; one run looks at the English interface, then the Arabic one; after npm run build:renderer and build:main)
const { app } = require('electron');
const path = require('node:path'), fs = require('node:fs');
const root = path.resolve(__dirname, '../..'), args = process.argv;
const lang = args.includes('ar') ? 'ar' : 'en', theme = args.includes('dark') ? 'dark' : 'light', narrow = args.includes('narrow');
const profile = path.join(root, '.baglib-data', `note-box-live-${lang}`), evidence = path.join(root, '.baglib-data', 'ayah-themes-evidence');
for (const folder of [profile, evidence]) fs.mkdirSync(folder, { recursive: true });
app.setPath('userData', profile); app.setAppPath(root);
Object.assign(process.env, { BAGLIB_RENDERER: 'export', BAGLIB_REGISTER_PROTOCOL: '0' });
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 420_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)), failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${lang} ${theme}${narrow ? ' narrow' : ''}: ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); if (!ok) failures.push(name); };
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(async error => { console.log('FAIL', error.message); failures.push('error'); fs.writeFileSync(path.join(evidence, 'fault.png'), (await win.webContents.capturePage()).toPNG()); }).finally(() => app.exit(failures.length ? 1 : 0)));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true).catch(error => { throw new Error(`${error.message}: ${code.slice(0, 200)}`); });
  const until = async (code, label, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return; await pause(100); } throw new Error(`timed out: ${label}`); };
  const shot = async name => { await pause(250); fs.writeFileSync(path.join(evidence, `${name}-${lang}-${theme}${narrow ? '-narrow' : ''}.png`), (await win.webContents.capturePage()).toPNG()); };
  const mouse = (x, y, button = 'left') => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 }); };
  const press = async selector => { const at = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.checkVisibility() && e.getBoundingClientRect().width > 1); const r = e?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); if (!at) throw new Error('nothing to press: ' + selector); mouse(at.x, at.y); await pause(200); };
  const key = async (keyCode, modifiers = []) => { for (const kind of ['keyDown', ...(keyCode === 'Return' && !modifiers.length ? ['char'] : []), 'keyUp']) win.webContents.sendInputEvent({ type: kind, keyCode, modifiers }); await pause(250); };
  const go = async place => { await js("document.querySelector('[data-app-launcher]').click()"); await until(`!!document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${place}"]')`, 'the places'); await js(`document.querySelector('[data-app-launcher-panel=open] [data-nav-item="${place}"]').click()`); await pause(1200); await js("document.querySelector('[data-tour-offer-no]')?.click()"); };
    win.setContentSize(narrow ? 820 : 1440, 900);
  await until('!!window.electronAPI?.settings', 'the app', 60_000);
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true, quran: true, bayan: true } })");
  await js(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib-theme', '${theme}'); setTimeout(() => location.reload(), 30)`); await pause(1500);
  await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-app-launcher]')`, 'the language', 40_000);

  // A new profile unpacks the Quran first; this waits for it once.
  await js("document.querySelector('[data-welcome-leave]')?.click()");
  await until("window.electronAPI.quran.readerCatalog().then(r => r.ok && ['mushaf-layout', 'tafsir', 'ayah-topics'].every(kind => r.data.sources.some(s => s.kind === kind)))", 'the Quran is unpacked', 150_000);


  await go('quran'); await until("document.querySelectorAll('[data-quran-mushaf=\"\"] .mushaf-svg-surface [data-aya]').length > 5", 'the mushaf', 30_000); await pause(600);
  const page = async number => {
    await js(`(() => { const e = document.querySelector('[data-quran-page-input]'); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${number}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await key('Return');
    await until(`!!document.querySelector('[data-quran-slot="${number}"] [data-quran-mushaf=""] [data-aya]')`, 'page ' + number, 15_000); await pause(1500);
  };
  const titles = () => js("[...document.querySelectorAll('[data-quran-mushaf=\"\"] [data-quran-theme-title]')].filter(e => e.checkVisibility({ visibilityProperty: true })).map(e => ({ at: e.dataset.quranThemeTitle, text: e.innerText, cut: e.scrollHeight > e.clientHeight + 2, top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom, right: e.getBoundingClientRect().right }))");
  const options = async () => { await press('[data-quran-options]'); await until("!!document.querySelector('[data-quran-options-panel]')", 'the options', 5000); };
  const speak = async to => {
    await js(`localStorage.setItem('baglib-lang', '${to}'); setTimeout(() => location.reload(), 30)`); await pause(1500);
    await until(`document.documentElement.lang === '${to}' && !!document.querySelector('[data-app-launcher]')`, 'the language', 40_000);
    await go('quran'); await until("document.querySelectorAll('[data-quran-mushaf=\"\"] .mushaf-svg-surface [data-aya]').length > 5", 'the mushaf', 30_000); await pause(900);
  };
  const choice = async (to, soon) => {
    await options(); check(to + ': the button is there', await js("!!document.querySelector('[data-quran-option=themes]')"));
    if (await js("document.querySelector('[data-quran-option=themes]').getAttribute('aria-checked') !== 'true'")) await press('[data-quran-option=themes]');
    const at = await js("(() => { const r = document.querySelector('[data-quran-themes-in=ar]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()");
    win.webContents.sendInputEvent({ type: 'mouseMove', x: at.x - 90, y: at.y }); win.webContents.sendInputEvent({ type: 'mouseMove', ...at }); await pause(400);
    check(to + ': Arabic is greyed and says when', await js("document.querySelector('[data-quran-themes-in=ar]').getAttribute('aria-disabled') === 'true' && document.querySelector('[data-quran-hint]')?.textContent") === soon); await shot('options-' + to);
    await press('[data-quran-themes-in=ar]'); check(to + ': a press on it changes nothing', await js("document.querySelector('[data-quran-themes-in=en]').getAttribute('aria-checked') === 'true'")); await key('Escape'); await pause(500);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 500 }); await pause(200);
  };
  const apart = seen => seen.length > 0 && seen.every((title, index) => !/[\u0621-\u064a]/u.test(title.text) && (!index || title.top >= seen[index - 1].bottom - 1));
  const look = async (number, to) => {
    await page(number); const seen = await titles(), more = "[data-quran-mushaf=\"\"] [data-quran-theme-more]", keys = await js(`[...document.querySelectorAll('${more}')].map(e => e.dataset.quranThemeMore)`);
    check(`${to} page ${number}: short, in English, apart`, apart(seen) && seen.every(title => title.bottom - title.top < 100), seen.map(title => Math.round(title.bottom - title.top)));
    for (const one of keys) {
      const words = `document.querySelector('[data-quran-mushaf=""] [data-quran-theme-title="${one}"] p')`, cut = `${words}.scrollHeight > ${words}.clientHeight + 2`, was = await js(cut);
      await press(`[data-quran-mushaf=""] [data-quran-theme-more="${one}"]`); await pause(250); const now = await titles();
      const end = await js(`(() => { const e = document.querySelector('[data-quran-slot="${number}"]'); return e.getBoundingClientRect().top + e.scrollHeight; })()`);
      check(`${to} page ${number}: a press opens ${one}, whole and clear of the others`, was && !await js(cut) && apart(now) && now.every(title => title.bottom <= end + 1)); if (one === keys.at(-1)) await shot(`open-${number}-${to}`);
      await press(`[data-quran-mushaf=""] [data-quran-theme-more="${one}"]`); await pause(200); check('and another folds it', await js(cut));
    }
    return keys.length;
  };
  check('no Arabic copy is installed any more, nor in the list', await js("Promise.all([window.electronAPI.quran.readerCatalog(), window.electronAPI.quran.library({ search: 'محاور' })]).then(([r, l]) => r.data.sources.filter(s => s.kind === 'ayah-theme').length === 1 && !JSON.stringify(l.data ?? {}).includes('ayah-theme/ar-baglib'))"));
  await choice('en', 'Coming soon, inshallah');
  let opened = 0; for (const number of [2, 50, 293, 326, 492, 538]) opened += await look(number, 'en');
  check('there were long ones to open', opened > 5, String(opened));
  await speak('ar'); await choice('ar', 'قريبًا إن شاء الله'); await look(326, 'ar');
}
require(path.join(root, require(path.join(root, 'package.json')).main));
