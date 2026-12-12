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
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}'`, 'language'); await until("!document.querySelector('[data-splash-brand]')", 'splash'); await pause(1500);
    const results = [];
    const check = (name, value, more) => { results.push(Boolean(value)); console.log('CHECK', lang, name, value ? 'ok' : 'FAULT', more === undefined ? '' : JSON.stringify(more)); };
    await evaluate("document.querySelector('[data-nav-item=sunnah]').click()");
    await until("document.querySelectorAll('[data-hadith-research] [data-narrator-name]').length > 0", 'isnad names', 300);
    check('isnad names carry no dictionary hover', await evaluate("document.querySelectorAll('[data-isnad] [data-card-hover]').length === 0"));
    // Bukhari 1: «عَلَى الْمِنْبَرِ» comes after the honorific and is not a narrator.
    check('words after an honorific are not a name', await evaluate("(() => { const names = [...document.querySelectorAll('[data-hadith-research] [data-narrator-name]')].map(name => name.textContent.replace(/[\\u064B-\\u0652]/gu, '')); return names.length > 0 && !names.some(name => name.includes('المنبر')); })()"));
    // Rest the pointer on isnad names until one is identified in its chain.
    let card = null, tried = 0;
    const count = await evaluate("document.querySelectorAll('[data-hadith-research] [data-narrator-name]').length");
    for (let index = 0; index < Math.min(count, 25) && !card; index++) {
      tried++;
      await evaluate(`(() => { const name = document.querySelectorAll('[data-hadith-research] [data-narrator-name]')[${index}]; name.scrollIntoView({ block: 'center' }); document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); name.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); })()`);
      await pause(150);
      const shown = await until("(() => { const c = document.querySelector('[data-narrator-hover-card]'); return c && c.querySelector('strong') && !c.querySelector('[role=status]') ? { name: c.querySelector('strong')?.textContent, text: c.innerText, more: c.querySelector('[data-narrator-view-more]')?.textContent } : null; })()", 'hover card', 80).catch(() => null);
      if (shown && /^(View more|عرض المزيد)$/u.test((shown.more ?? '').trim())) card = { index, ...shown };
      else if (index === 0) await shot('hover-first');
    }
    check('a hover on an identified name shows its narrator card', Boolean(card?.name), { tried, card });
    check('no dictionary card opened from the isnad', await evaluate("!document.querySelector('[data-knowledge-card]')"));
    await shot('hover');
    if (card) {
      await evaluate("document.querySelector('[data-narrator-view-more]').click()");
      const full = await until("(() => { const w = document.querySelector('[data-narrator-window] [data-sunnah-narrator]'); return w ? w.innerText.slice(0, 300) : null; })()", 'narrator window', 120).catch(() => null);
      check('View more opens the full narrator window', Boolean(full), full);
      await shot('window');
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await pause(500);
    }
    console.log('RESULT', lang, results.every(Boolean) ? 'PASS' : 'FAIL', `${results.filter(Boolean).length}/${results.length}`);
    app.exit(results.every(Boolean) ? 0 : 1);
  })().catch(async error => { console.log('RESULT', lang, 'ERROR', error.message); try { await shot('failure'); } catch {} app.exit(2); });
});
require('../../dist/main/index.js');
