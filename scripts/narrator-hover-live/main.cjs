// See run.mjs.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const directory = path.resolve(process.env.BAGLIB_LIVE_DIR), evidence = process.env.BAGLIB_LIVE_EVIDENCE, lang = process.env.BAGLIB_LIVE_LANG;
assert.equal(path.dirname(directory), path.resolve('.baglib-data'));
app.setPath('userData', directory);
app.setAppPath(path.resolve(__dirname, '../..'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;
app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const evaluate = code => win.webContents.executeJavaScript(code, true).catch(error => { throw Error(error.message + ': ' + code.slice(0, 160)); });
  const until = async (code, label = code, tries = 200) => { for (let i = 0; i < tries; i++) { try { const value = await evaluate(code); if (value) return value; } catch {} await pause(150); } throw Error('Timeout: ' + label); };
  const shot = async name => { win.webContents.invalidate(); await pause(400); fs.writeFileSync(path.join(evidence, `${name}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1', {seen: true})").catch(() => {}); });
  (async () => {
    win.setContentSize(1300, 900); win.show();
    await until('!!window.electronAPI?.sunnah && !!document.querySelector("[data-app-shell]")', 'app');
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}')`);
    await win.loadURL('app://-/');
    await until(`document.documentElement.lang === '${lang}'`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1500);
    const results = [];
    const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
    await evaluate("document.querySelector('[data-nav-item=sunnah]').click()");
    await until("document.querySelectorAll('[data-hadith-research] [data-narrator-name]').length > 0", 'isnad names', 300);
    check('isnad names carry no dictionary hover', await evaluate("document.querySelectorAll('[data-isnad] [data-card-hover]').length === 0"));
    // Bukhari 1: «عَلَى الْمِنْبَرِ» comes after the honorific and is not a narrator.
    check('words after an honorific are not a name', await evaluate("(() => { const names = [...document.querySelectorAll('[data-hadith-research] [data-narrator-name]')].map(name => name.textContent.replace(/[\\u064B-\\u0652]/gu, '')); return names.length > 0 && !names.some(name => name.includes('المنبر')); })()"));
    // Since 2026-12-27 a name only says that information about the narrators is coming soon.
    const soon = lang === 'ar' ? 'معلومات الرواة قادمة قريبًا إن شاء الله.' : 'Information about the narrators is coming soon.';
    await evaluate(`(() => { const name = document.querySelectorAll('[data-hadith-research] [data-narrator-name]')[2]; name.scrollIntoView({ block: 'center' }); document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); name.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); })()`);
    const card = await until("(() => { const c = document.querySelector('[data-narrator-hover-card]'); return c ? { text: c.innerText, soon: c.querySelector('[data-narrators-soon]')?.textContent, more: !!c.querySelector('button') } : null; })()", 'hover card', 40).catch(() => null);
    check('a name says that the information is coming soon', card?.soon === soon && !card.more, card);
    check('no dictionary card opened from the isnad', await evaluate("!document.querySelector('[data-knowledge-card]')"));
    await shot('hover');
    // A link to an ayah names the surah and the ayah, never the script the text came from.
    // Opening the Quran once sets it up in a new profile.
    await evaluate("document.querySelector('[data-nav-item=quran]').click()");
    await until("window.electronAPI.quran.readerCatalog().then(r => r.ok && r.data.sources.some(s => s.kind === 'script' && s.profile === 'hafs'))", 'the Quran is set up', 500);
    await evaluate("document.querySelector('[data-nav-item=home], [data-nav-item=dashboard]').click()");
    const opened = await until("(() => { const box = document.querySelector('[data-dashboard-module=quick-note-scratchpad]'); if (!box) return false; box.scrollIntoView({ block: 'center' }); if (box.querySelector('[data-study-link-picker]')) return true; const add = box.querySelector('[data-scratchpad-add-source]') || box.querySelector('[data-note-tools-toggle]'); if (add) add.click(); else box.querySelector('[data-note-box] button, [data-note-box] [role=textbox], [data-note-box] textarea')?.click(); return false; })()", 'the link box of the quick note', 20).catch(() => false);
    if (opened) {
      await evaluate("(() => { const input = document.querySelector('[data-study-link-picker] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '/quran رحمة'); input.dispatchEvent(new Event('input', { bubbles: true })); })()");
      const labels = await until("(() => { const all = [...document.querySelectorAll('[data-study-link-picker] .overflow-y-auto button')].map(b => b.textContent); return all.length ? all : null; })()", 'ayat to link', 80).catch(() => null);
      check('a link to an ayah does not name the script', Boolean(labels?.length) && !labels.some(text => /KFGQPC|Hafs script|خط/u.test(text)), labels?.slice(0, 2));
      await shot('ayah-link');
    } else check('the quick note is on Home', false);
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { await shot('failure'); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
