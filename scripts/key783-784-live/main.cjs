// Live check for KEY-783 (hadith commentary tab) and KEY-784 (readable Editor buttons), in Arabic and English, light and dark.
// Runs the built app off-screen with a throwaway profile and the local merged hadith data. Exit code 0 = passed.
// Run: npx electron scripts/key783-784-live/main.cjs   (after npm run build)
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const profile = path.join(root, '.baglib-data', `key783-784-live-${process.pid}`);
fs.mkdirSync(path.join(profile, 'sunnah'), { recursive: true });
fs.writeFileSync(path.join(profile, 'sunnah', 'research-source.json'), JSON.stringify({ filename: path.join(root, 'tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite') }));
app.setPath('userData', profile);
app.setAppPath(root);
process.env.BAGLIB_RENDERER = 'export';
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 85_000).unref();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); if (!ok) failures.push(name); };
app.on('browser-window-created', (_event, win) => {
  if (app.checkStarted) return;
  app.checkStarted = true;
  win.webContents.once('did-finish-load', () => run(win).catch(error => { console.log('FAIL', error); failures.push('error'); }).finally(() => app.exit(failures.length ? 1 : 0)));
});
async function run(win) {
  const js = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code).catch(() => false)) return true; await pause(200); } return false; };
  const shot = async name => fs.writeFileSync(path.join(profile, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const open = async id => { await js("document.querySelector('[data-app-launcher]').click()"); await until(`!!document.querySelector('[data-nav-item="${id}"]')`); await js(`document.querySelector('[data-nav-item="${id}"]').click()`); };
  win.setSize(1500, 900);
  await until("!!window.electronAPI?.settings");
  await js("window.electronAPI.settings.set('onboarding.v1', { seen: true, introDone: true, guides: { library: true, reader: true, notes: true, cards: true, sunnah: true } })");
  let notes = 0;
  for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']]) {
    await js(`localStorage.setItem('baglib-lang', '${lang}'); location.reload()`).catch(() => {});
    await pause(1500);
    await until("!!document.querySelector('[data-app-launcher]')");
    if (await js("document.documentElement.classList.contains('dark')") !== (theme === 'dark')) { await js(`document.documentElement.classList.toggle('dark', ${theme === 'dark'})`); }
    const at = `${lang} ${theme}`;
    check(`${at}: page language`, await js("document.documentElement.lang") === lang);
    // Editor: the "create" button and its text colour.
    await open('notes-editor');
    const label = lang === 'en' ? 'New Manuscript' : 'مخطوط';
    await until(`[...document.querySelectorAll('button')].some(b => (b.title + b.ariaLabel + b.textContent).includes('${label}'))`);
    await js(`[...document.querySelectorAll('button')].find(b => (b.title + b.ariaLabel + b.textContent).includes('${label}')).click()`);
    await until("!!document.querySelector('form button[type=submit], button.bg-primary.text-primary-contrast')");
    const contrast = await js(`(() => {
      const button = [...document.querySelectorAll('button.bg-primary')].find(b => b.className.includes('text-primary-contrast') && b.offsetWidth);
      if (!button) return null;
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const light = colour => { canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0); };
      const style = getComputedStyle(button), [a, b] = [light(style.color), light(style.backgroundColor)].sort((x, y) => y - x);
      return { text: button.textContent, ratio: (a + .05) / (b + .05) };
    })()`);
    check(`${at}: Editor button is readable (4.5 or more)`, !!contrast && contrast.ratio >= 4.5, JSON.stringify(contrast));
    await pause(300); await shot(`editor-${lang}`);
    // Sunnah: the commentary tab next to what the data holds.
    await open('sunnah');
    await until("!!document.querySelector('[data-reader-panel-toggle]')");
    await pause(1500);
    await js("document.querySelector('[data-reader-panel-toggle]').click()");
    for (let n = 1; n <= 4; n++) {
      const shown = await until("(() => { const e = document.querySelector('[data-sunnah-commentary]'); return !!e && !e.querySelector('[role=status]'); })()");
      const text = shown ? await js("document.querySelector('[data-sunnah-commentary]').innerText") : '';
      const long = await js("(document.querySelector('[data-sunnah-commentary] .sunnah-research-text')?.textContent || '').length");
      const empty = await js("!!document.querySelector('[data-sunnah-commentary] .sunnah-research-empty')");
      if (!shown) { await shot(`failed-${lang}-${n}`); console.log('state:', await js("JSON.stringify([document.querySelector('[data-sunnah-commentary]')?.outerHTML.slice(0, 300), document.querySelector('[data-reader-panel-tab]')?.closest('aside,section,div')?.innerText.slice(0, 200), document.querySelectorAll('.sunnah-hadith').length])")); }
      if (await js("!!document.querySelector('[data-sunnah-own-note]')")) { if (long > 100) notes++; await shot(`note-${lang}`); }
      check(`${at}: hadith ${n} in turn, commentary tab`, shown && (long > 100 || empty || await js("!!document.querySelector('[data-sunnah-own-note]')")), `${long} letters${empty ? ', says none is linked' : ''}: ${text.slice(0, 60).replace(/\n/g, ' ')}`);
      if (n === 2) { check(`${at}: the second one shows its commentary`, long > 100); await shot(`sunnah-${lang}`); }
      await js("document.querySelectorAll('.sunnah-navigation .sunnah-icon-button')[1].click()"); await pause(1200);
    }
  }
  // Bukhari 7 has both; Bukhari 4 has only its note, and the data links no commentary to it.
  check('a hadith with its own note also shows the linked commentary', notes > 0);
  console.log('pictures in', profile);
}
require(path.join(root, 'dist/main/index.js'));
